"""Scan router with WebSocket progress streaming."""
import asyncio
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta
from typing import List, Optional, Set, Tuple

from fastapi import APIRouter, WebSocket, WebSocketDisconnect, HTTPException
from pydantic import BaseModel

from routers.email import get_email_client, get_connected_email
from services.parsers.walmart_parser import WalmartParser
from services.parsers.target_parser import TargetParser
from services.parsers.pokemon_parser import PokemonParser
from services.parsers.bestbuy_parser import BestBuyParser
from services.parsers.costco_parser import CostcoParser
from services.parsers.samsclub_parser import SamsClubParser
from services.database.models import (
    Order, Item, Scan, get_order_statistics, get_store_breakdown,
)
from services.database.db import clear_orders
from utils.config import EXTENDED_SEARCH_DAYS, STORE_CONFIGS

# Pseudo-store: scan every enabled store over the same date range in one run.
ALL_STORES = "All stores"

# Parser + subject hints per store
_STORE_PARSERS = {
    "Walmart": {
        "parser": WalmartParser,
        "subject_hints": [
            "Thanks for your",
            "Shipped:",
            "Arrived:",
            "Canceled:",
            "was canceled",
            "preorder is preparing",
            "double-check your address",
        ],
    },
    "Target": {
        "parser": TargetParser,
        "subject_hints": TargetParser.SUBJECT_HINTS,
    },
    "Pokemon Center": {
        "parser": PokemonParser,
        "subject_hints": PokemonParser.SUBJECT_HINTS,
    },
    "Best Buy": {
        "parser": BestBuyParser,
        "subject_hints": BestBuyParser.SUBJECT_HINTS,
    },
    "Sam's Club": {
        "parser": SamsClubParser,
        "subject_hints": SamsClubParser.SUBJECT_HINTS,
        "sender_subject_hints": SamsClubParser.SENDER_SUBJECT_HINTS,
    },
    "Costco": {
        "parser": CostcoParser,
        "subject_hints": CostcoParser.SUBJECT_HINTS,
    },
}

# Progress weight of each phase within one store's slice of the bar
_PHASE_SPAN = {
    "searching": (0.0, 0.02),
    "fetching": (0.02, 0.35),
    "parsing": (0.35, 0.5),
    "extended": (0.5, 0.52),
    "extended_fetch": (0.52, 0.75),
    "updating": (0.75, 1.0),
}

router = APIRouter(tags=["scan"])

# Track active scans
_active_scans = {}


def scannable_stores() -> List[str]:
    """Enabled stores that have a parser, in STORE_CONFIGS order."""
    return [name for name, cfg in STORE_CONFIGS.items()
            if cfg.get("enabled") and name in _STORE_PARSERS]


class ScanRequest(BaseModel):
    startDate: str  # YYYY-MM-DD
    endDate: str    # YYYY-MM-DD
    store: str = "Walmart"  # a store name, or "All stores"


class ScanResponse(BaseModel):
    scanId: str


@router.post("/api/scan/start", response_model=ScanResponse)
async def start_scan(req: ScanRequest):
    """Start a new email scan."""
    client = get_email_client()
    if not client:
        raise HTTPException(status_code=400, detail="Not connected to email")

    if any(s["status"] in ("pending", "running") for s in _active_scans.values()):
        raise HTTPException(status_code=409, detail="A scan is already running")

    try:
        start = datetime.strptime(req.startDate, "%Y-%m-%d").date()
        end = datetime.strptime(req.endDate, "%Y-%m-%d").date()
    except ValueError:
        raise HTTPException(status_code=400, detail="Dates must be YYYY-MM-DD")
    if start > end:
        raise HTTPException(status_code=400, detail="Start date is after end date")

    if req.store == ALL_STORES:
        stores = scannable_stores()
    else:
        store_config = STORE_CONFIGS.get(req.store)
        if not store_config or not store_config.get("enabled") or req.store not in _STORE_PARSERS:
            raise HTTPException(status_code=400, detail="Store not supported")
        stores = [req.store]

    # Reestablish the IMAP connection if it went stale since the last scan. This lets a
    # repeat scan work without a manual disconnect/reconnect and catches missed email.
    if not client.ensure_connected():
        raise HTTPException(status_code=400, detail="Email connection lost. Please reconnect.")

    scan_id = str(uuid.uuid4())
    _active_scans[scan_id] = {
        "status": "pending",
        "progress": [],
        "start_date": start,
        "end_date": end,
        "label": req.store,
        "stores": stores,
    }

    asyncio.get_event_loop().run_in_executor(None, _run_scan, scan_id)
    return ScanResponse(scanId=scan_id)


@router.websocket("/ws/scan/{scan_id}")
async def scan_websocket(websocket: WebSocket, scan_id: str):
    """WebSocket endpoint for scan progress updates."""
    await websocket.accept()

    if scan_id not in _active_scans:
        await websocket.send_json({"error": "Scan not found"})
        await websocket.close()
        return

    scan_data = _active_scans[scan_id]
    last_index = 0

    try:
        while True:
            progress = scan_data["progress"]
            while last_index < len(progress):
                await websocket.send_json(progress[last_index])
                last_index += 1

            if scan_data["status"] in ("complete", "error"):
                while last_index < len(progress):
                    await websocket.send_json(progress[last_index])
                    last_index += 1
                break

            await asyncio.sleep(0.1)
    except WebSocketDisconnect:
        pass
    finally:
        if scan_id in _active_scans and _active_scans[scan_id]["status"] in ("complete", "error"):
            del _active_scans[scan_id]


class _StoreContext:
    """Per-store state for one pass of a scan (progress slice + idempotency)."""

    def __init__(self, scan_id: str, store: str, index: int, count: int):
        self.scan_id = scan_id
        self.store = store
        self.index = index
        self.count = count
        # (order_number, email uid) pairs whose partial cancellation was already applied.
        # The extended pass re-parses every cached email, so without this a partial
        # cancellation would be counted twice.
        self.applied_partials: Set[Tuple[str, str]] = set()

    def emit(self, phase: str, current: int, total: int, status: str):
        lo, hi = _PHASE_SPAN.get(phase, (0.0, 0.0))
        frac = (current / total) if total else (1.0 if phase in ("parsing", "updating") else 0.0)
        within = lo + (hi - lo) * min(1.0, frac)
        overall = (self.index + within) / self.count
        prefix = f"{self.store} · " if self.count > 1 else ""
        _emit(self.scan_id, phase, current, total, prefix + status,
              store=self.store, store_index=self.index, store_count=self.count,
              progress=overall)


def _uid_key(em):
    """Processing order for an order's emails: when they were *sent*, then mailbox order.

    Mailbox (UID) order alone breaks for forwarded mail — a batch of forwards arrives at
    once in arbitrary order, so a cancellation can land before the confirmation it cancels
    (and be dropped, since there's no order yet to cancel)."""
    uid = int(em.uid) if str(em.uid).isdigit() else 0
    sent = getattr(em, 'sent_at', None)
    if sent is None and getattr(em, 'date', None):
        sent = datetime.combine(em.date, datetime.min.time())
    return (sent.timestamp() if sent else float('inf'), uid)


def _run_scan(scan_id: str):
    """Run the email scan (runs in thread pool)."""
    scan_data = _active_scans[scan_id]
    scan_data["status"] = "running"
    stores: List[str] = scan_data["stores"]
    start: date = scan_data["start_date"]
    end: date = scan_data["end_date"]
    client = get_email_client()

    try:
        clear_orders()
        failures = []
        found_total = 0

        for index, store in enumerate(stores):
            ctx = _StoreContext(scan_id, store, index, len(stores))
            try:
                found_total += _scan_store(ctx, client, start, end)
            except Exception as e:  # one store failing shouldn't sink an all-stores scan
                print(f"Scan error for {store}: {e}")
                failures.append(store)
                if len(stores) == 1:
                    raise
                # The connection may be what failed; try to recover for the next store.
                try:
                    client.ensure_connected()
                except Exception:
                    pass

        # Reconcile statuses against recorded dates (deterministic, independent of which
        # emails this scan happened to fetch)
        _reconcile_order_statuses()

        stats = get_order_statistics()
        scan = Scan(
            email_used=get_connected_email(),
            start_date=start,
            end_date=end,
            total_orders=stats['total_orders'],
            total_confirmed=stats['confirmed'],
            total_cancelled=stats['cancelled'],
            total_shipped=stats['shipped'],
            total_delivered=stats['delivered'],
            total_spent=stats['total_spent'],
            store=scan_data["label"],
            store_breakdown=get_store_breakdown(),
        )
        scan.save()
        _save_scan_items(scan.id)

        msg = f"Scan complete · {stats['total_orders']} orders"
        if failures:
            msg += f" ({', '.join(failures)} failed)"
        _emit(scan_id, "complete", 1, 1, msg, progress=1.0)
        scan_data["status"] = "complete"

    except Exception as e:
        _emit(scan_id, "error", 0, 0, f"Error: {str(e)}")
        scan_data["status"] = "error"


def _scan_store(ctx: _StoreContext, client, start: date, end: date) -> int:
    """Search, fetch, parse and save one store's orders. Returns orders found."""
    store_info = _STORE_PARSERS[ctx.store]
    parser = store_info["parser"]()
    subject_hints = store_info.get("subject_hints")
    sender_subject_hints = store_info.get("sender_subject_hints")
    sender_filter = STORE_CONFIGS[ctx.store]["sender_filter"]
    email_cache = {}

    # Add one day to end date to make it inclusive
    end_inclusive = end + timedelta(days=1)

    ctx.emit("searching", 0, 0, "Searching emails…")
    emails = client.search_and_fetch(
        start, end_inclusive,
        sender_filter=sender_filter,
        subject_hints=subject_hints,
        sender_subject_hints=sender_subject_hints,
        progress_callback=lambda c, t: ctx.emit("fetching", c, t, f"Downloading emails ({c}/{t})"),
    )
    # Parallel fetch returns chunks in completion order; process in mailbox (arrival)
    # order so a confirmation is saved before the shipped/cancelled mail that follows it.
    emails.sort(key=_uid_key)
    for em in emails:
        email_cache[em.uid] = em

    total_emails = len(emails)
    with ThreadPoolExecutor(max_workers=8) as executor:
        parsed_results = list(executor.map(parser.parse, emails))

    seen_order_numbers = set()
    for i, (em, parsed) in enumerate(zip(emails, parsed_results)):
        if parsed:
            _save_parsed_order(parsed, ctx, em.uid)
            seen_order_numbers.add(parsed.order_number)
        if i % 5 == 0 or i == total_emails - 1:
            ctx.emit("parsing", i + 1, total_emails, f"Parsing email {i + 1}/{total_emails}")

    orders_found = len(seen_order_numbers)
    ctx.emit("extended", 0, 0, f"Found {orders_found} orders · checking statuses")
    _extended_status_search(ctx, client, parser, email_cache, sender_filter, subject_hints,
                            sender_subject_hints)
    ctx.emit("updating", 1, 1, f"{orders_found} orders")
    return orders_found


def _extended_status_search(ctx: _StoreContext, client, parser, email_cache, sender_filter,
                            subject_hints=None, sender_subject_hints=None):
    """Search for shipped/delivered/cancelled emails for this store's active orders."""
    active_orders = Order.get_active_orders(ctx.store)
    if not active_orders:
        return

    earliest_date = None
    latest_date = date.today() + timedelta(days=1)

    for order in active_orders:
        order_start = order.order_date or date.today() - timedelta(days=60)
        if earliest_date is None or order_start < earliest_date:
            earliest_date = order_start
        if order.expected_delivery_date:
            extended_end = order.expected_delivery_date + timedelta(days=EXTENDED_SEARCH_DAYS)
            if extended_end > latest_date:
                latest_date = min(extended_end, date.today() + timedelta(days=1))

    if earliest_date is None:
        return

    ctx.emit("extended", 0, 0, "Searching extended date range…")

    try:
        cached_uids = set(email_cache.keys())
        all_uids = client.search_emails(earliest_date, latest_date, sender_filter=sender_filter,
                                        subject_hints=subject_hints,
                                        sender_subject_hints=sender_subject_hints)
        new_uids = [uid for uid in all_uids if uid not in cached_uids]

        if new_uids:
            fetched = client.fetch_emails_batch(
                new_uids,
                progress_callback=lambda c, t: ctx.emit("extended_fetch", c, t, f"Fetching extended {c}/{t}")
            )
            for em in fetched:
                email_cache[em.uid] = em

        active_numbers = {order.order_number for order in active_orders}
        cached_emails = sorted(email_cache.values(), key=_uid_key)
        total_cached = len(cached_emails)

        with ThreadPoolExecutor(max_workers=8) as executor:
            ext_parsed = list(executor.map(parser.parse, cached_emails))

        for i, (em, parsed) in enumerate(zip(cached_emails, ext_parsed)):
            if parsed and parsed.order_number in active_numbers:
                # Reload: an earlier email in this loop may have changed the order.
                order = Order.get_by_order_number(parsed.order_number)
                if order:
                    _apply_extended_update(order, parsed, ctx, em.uid)
            if i % 5 == 0 or i == total_cached - 1:
                ctx.emit("updating", i + 1, total_cached, f"Updating statuses {i + 1}/{total_cached}")

    except Exception as e:
        print(f"Error in extended search ({ctx.store}): {e}")


def _apply_extended_update(order: Order, parsed, ctx: _StoreContext, uid: str):
    """Apply a status email found by the extended search to an active order."""
    if parsed.email_type == 'shipped' and not order.shipped_date:
        order.shipped_date = parsed.shipped_date
        # Don't downgrade an already delivered/cancelled order back to shipped
        if order.status not in ('delivered', 'cancelled'):
            order.status = 'shipped'
        if parsed.expected_delivery_date:
            order.expected_delivery_date = parsed.expected_delivery_date
        order.save()
    elif parsed.email_type == 'delivered' and order.status != 'cancelled':
        # Self-heal: a delivered email always wins over shipped, even if delivered_date
        # was already recorded (repairs orders whose status got clobbered back to
        # 'shipped' by a later shipped email during a previous scan).
        changed = False
        if not order.delivered_date:
            order.delivered_date = parsed.delivered_date
            changed = True
        if order.status != 'delivered':
            order.status = 'delivered'
            changed = True
        if changed:
            order.save()
    elif parsed.email_type == 'cancelled' and order.status != 'cancelled':
        if parsed.cancel_scope == 'partial':
            if _apply_partial_cancel(order, parsed, ctx, uid):
                order.save()
        else:
            order.status = 'cancelled'
            order.save()


def _apply_partial_cancel(order: Order, parsed, ctx: _StoreContext, uid: str) -> bool:
    """Cancel only the quantities listed in a partial-cancellation email.

    Items are matched by sku. The order total is scaled by the remaining share of the
    item subtotal (tax is proportional, shipping on these orders is $0), so spend reflects
    what's actually charged. If nothing is left the order becomes fully cancelled.
    Returns True if the order changed.
    """
    key = (order.order_number, str(uid))
    if key in ctx.applied_partials:
        return False

    by_sku = {it.sku: it for it in order.items if it.sku}
    if not parsed.items or not by_sku:
        return False

    def active_subtotal() -> float:
        return sum(it.unit_price * it.active_quantity for it in order.items)

    before = active_subtotal()
    changed = False
    for cancelled in parsed.items:
        item = by_sku.get(cancelled.sku)
        if not item:
            continue
        new_qty = min(item.quantity, (item.cancelled_quantity or 0) + cancelled.quantity)
        if new_qty != item.cancelled_quantity:
            item.cancelled_quantity = new_qty
            changed = True
    if not changed:
        return False
    ctx.applied_partials.add(key)

    if all(it.active_quantity == 0 for it in order.items):
        # Everything was cancelled piecemeal: record it as a whole-order cancellation
        # (status carries it; per-item counters reset so units aren't double-counted).
        for it in order.items:
            it.cancelled_quantity = 0
        order.status = 'cancelled'
    elif before > 0 and order.total_amount:
        order.total_amount = round(order.total_amount * active_subtotal() / before, 2)
    return True


def _reconcile_order_statuses():
    """Enforce status invariants against recorded dates.

    A previous scan could leave an order with a delivered_date but a stale
    'shipped' status (e.g. a shipped email parsed after the delivered one).
    This pass repairs such orders deterministically, without depending on the
    delivered/shipped email being re-fetched in the current scan.
    Order of precedence: cancelled > delivered > shipped > confirmed.
    """
    for order in Order.get_all():
        if order.status == 'cancelled':
            continue
        new_status = order.status
        if order.delivered_date:
            new_status = 'delivered'
        elif order.shipped_date and order.status in ('confirmed', ''):
            new_status = 'shipped'
        if new_status != order.status:
            order.status = new_status
            order.save()


def _to_items(parsed_items) -> List[Item]:
    return [
        Item(name=item.name, quantity=item.quantity, unit_price=item.unit_price,
             item_type=item.item_type, image_url=item.image_url, sku=item.sku)
        for item in parsed_items
    ]


def _save_parsed_order(parsed, ctx: _StoreContext, uid: str):
    """Save parsed order to database."""
    existing = Order.get_by_order_number(parsed.order_number)

    if existing:
        if not existing.store:
            existing.store = ctx.store
        if parsed.email_type == 'confirmation':
            if not existing.order_date and parsed.order_date:
                existing.order_date = parsed.order_date
            if not existing.expected_delivery_date and parsed.expected_delivery_date:
                existing.expected_delivery_date = parsed.expected_delivery_date
            if parsed.total_amount and parsed.total_amount > existing.total_amount:
                existing.total_amount = parsed.total_amount
            if not existing.items and parsed.items:
                existing.items = _to_items(parsed.items)
        elif parsed.email_type == 'shipped':
            # First shipped email wins: later carrier updates (out for delivery, delayed in
            # transit) are also 'shipped' and must not move the ship date forward.
            if parsed.shipped_date and not existing.shipped_date:
                existing.shipped_date = parsed.shipped_date
            if existing.status in ('confirmed', ''):
                existing.status = 'shipped'
            if parsed.expected_delivery_date:
                existing.expected_delivery_date = parsed.expected_delivery_date
            if parsed.order_date and not existing.order_date:
                existing.order_date = parsed.order_date
        elif parsed.email_type == 'delivered':
            existing.delivered_date = parsed.delivered_date
            existing.status = 'delivered'
            if parsed.order_date and not existing.order_date:
                existing.order_date = parsed.order_date
            if parsed.total_amount and existing.total_amount == 0:
                existing.total_amount = parsed.total_amount
        elif parsed.email_type == 'cancelled':
            if parsed.cancel_scope == 'partial':
                if existing.status != 'cancelled':
                    _apply_partial_cancel(existing, parsed, ctx, uid)
            else:
                existing.status = 'cancelled'
                if parsed.total_amount and existing.total_amount == 0:
                    existing.total_amount = parsed.total_amount
        existing.save()
    else:
        if parsed.email_type != 'confirmation':
            return

        order = Order(
            order_number=parsed.order_number,
            order_date=parsed.order_date,
            expected_delivery_date=parsed.expected_delivery_date,
            shipped_date=parsed.shipped_date,
            delivered_date=parsed.delivered_date,
            total_amount=parsed.total_amount,
            status='confirmed',
            store=ctx.store,
            items=_to_items(parsed.items) if parsed.items else [],
        )
        order.save()


def _save_scan_items(scan_id: int):
    """Save item breakdown for the scan."""
    from services.database.models import get_spending_by_item_name
    from services.database.db import get_db

    items = get_spending_by_item_name()
    with get_db() as conn:
        cursor = conn.cursor()
        for item in items:
            cursor.execute("""
                INSERT INTO scan_items (scan_id, item_name, total_quantity, cancelled_quantity, total_spent, image_url)
                VALUES (?, ?, ?, ?, ?, ?)
            """, (
                scan_id,
                item['name'],
                item['active_quantity'] + item['cancelled_quantity'],
                item['cancelled_quantity'],
                item['total_spent'],
                item.get('image_url', '')
            ))


def _emit(scan_id: str, phase: str, current: int, total: int, status: str, **extra):
    """Emit a progress message for a scan."""
    if scan_id in _active_scans:
        msg = {
            "phase": phase,
            "current": current,
            "total": total,
            "status": status,
        }
        msg.update({k: v for k, v in extra.items() if v is not None})
        _active_scans[scan_id]["progress"].append(msg)
