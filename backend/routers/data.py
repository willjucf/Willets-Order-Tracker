"""Data retrieval router for stats, spending, orders, breakdown and history."""
from fastapi import APIRouter, HTTPException
from typing import Optional

from services.database.models import (
    get_order_statistics,
    get_spending_by_item_name,
    get_spending_by_item_type,
    get_store_breakdown,
    Item,
    Order,
    Scan,
)
from services.database.db import get_db

router = APIRouter(prefix="/api", tags=["data"])


def _order_out(o: Order, with_items: bool = False) -> dict:
    out = {
        "id": o.id,
        "orderNumber": o.order_number,
        "store": o.store or None,
        "orderDate": str(o.order_date) if o.order_date else None,
        "expectedDeliveryDate": str(o.expected_delivery_date) if o.expected_delivery_date else None,
        "shippedDate": str(o.shipped_date) if o.shipped_date else None,
        "deliveredDate": str(o.delivered_date) if o.delivered_date else None,
        "totalAmount": o.total_amount,
        "status": o.status,
    }
    if with_items:
        out["items"] = [_item_out(i) for i in o.items]
    return out


def _item_out(i: Item) -> dict:
    return {
        "name": Item.clean_name(i.name),
        "quantity": i.quantity,
        "cancelledQuantity": i.cancelled_quantity or 0,
        "unitPrice": i.unit_price,
        "itemType": i.item_type,
        "imageUrl": i.image_url,
        "sku": i.sku or None,
    }


def _scan_out(s: Scan) -> dict:
    return {
        "id": s.id,
        "emailUsed": s.email_used,
        "store": s.store or None,
        "startDate": str(s.start_date) if s.start_date else None,
        "endDate": str(s.end_date) if s.end_date else None,
        "totalOrders": s.total_orders,
        "totalConfirmed": s.total_confirmed,
        "totalShipped": s.total_shipped,
        "totalDelivered": s.total_delivered,
        "totalCancelled": s.total_cancelled,
        "totalSpent": s.total_spent,
        "scannedAt": str(s.scanned_at) if s.scanned_at else None,
    }


@router.get("/stats")
def get_stats(store: Optional[str] = None):
    """Order statistics summary (optionally for one store)."""
    return get_order_statistics(store)


@router.get("/spending")
def get_spending(store: Optional[str] = None):
    """Spending breakdown by item name with stick rates (optionally for one store)."""
    return get_spending_by_item_name(store)


@router.get("/spending/by-type")
def get_spending_by_type(store: Optional[str] = None):
    """Spending breakdown by item type."""
    return get_spending_by_item_type(store)


@router.get("/breakdown")
def get_breakdown():
    """Per-store breakdown of the current results, plus the scan they came from."""
    latest = Scan.get_latest()
    return {
        "scan": _scan_out(latest) if latest else None,
        "stores": get_store_breakdown(),
        "totals": get_order_statistics(),
    }


@router.get("/orders")
def get_orders(store: Optional[str] = None, items: bool = True):
    """All orders (newest first), with their items unless items=false."""
    return [_order_out(o, with_items=items) for o in Order.get_all(store=store, with_items=items)]


@router.get("/orders/{order_number}")
def get_order(order_number: str):
    """Get a specific order with items."""
    order = Order.get_by_order_number(order_number)
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")
    return _order_out(order, with_items=True)


@router.delete("/orders/{order_number}")
def delete_order(order_number: str):
    """Delete a single order (and its items) by order number.

    Live stats/spending/item-breakdown are computed from the orders+items tables, so they
    update automatically once the row is gone. Past scan-history snapshots are left as-is.
    """
    if not Order.delete(order_number):
        raise HTTPException(status_code=404, detail="Order not found")
    return {"success": True}


@router.get("/history")
def get_history():
    """Get all scan history."""
    return [_scan_out(s) for s in Scan.get_all()]


@router.get("/history/{scan_id}")
def get_scan_detail(scan_id: int):
    """Detailed scan information: item breakdown and per-store breakdown at scan time.

    Orders aren't stored per scan (each scan rewrites the orders table), so they're only
    included for the most recent scan — the one the current orders actually belong to.
    """
    scan = Scan.get_by_id(scan_id)
    if not scan:
        raise HTTPException(status_code=404, detail="Scan not found")

    scan_items = []
    with get_db() as conn:
        cursor = conn.cursor()
        cursor.execute("SELECT * FROM scan_items WHERE scan_id = ? ORDER BY total_spent DESC", (scan_id,))
        for row in cursor.fetchall():
            scan_items.append({
                "itemName": Item.clean_name(row['item_name']),
                "totalQuantity": row['total_quantity'],
                "cancelledQuantity": row['cancelled_quantity'],
                "totalSpent": row['total_spent'],
                "imageUrl": row['image_url'] or "",
            })

    latest = Scan.get_latest()
    is_latest = bool(latest and latest.id == scan.id)
    orders = [_order_out(o) for o in Order.get_all()] if is_latest else []

    return {
        **_scan_out(scan),
        "isLatest": is_latest,
        "items": scan_items,
        "stores": scan.store_breakdown,
        "orders": orders,
    }


@router.delete("/history/{scan_id}")
def delete_scan(scan_id: int):
    """Remove a scan from history (does not touch current results)."""
    if not Scan.delete(scan_id):
        raise HTTPException(status_code=404, detail="Scan not found")
    return {"success": True}
