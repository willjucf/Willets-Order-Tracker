"""Data models and database operations."""
import json
import re
from dataclasses import dataclass, field
from datetime import date, datetime
from typing import List, Optional, Union, Dict
from services.database.db import get_db

# Label used for orders whose store is unknown (saved before the store column existed).
UNLABELED_STORE = "Unlabeled"


def parse_db_date(value: Union[str, date, None]) -> Optional[date]:
    """Parse a date from database (could be string or date)."""
    if value is None:
        return None
    if isinstance(value, date):
        return value
    if isinstance(value, str):
        try:
            return datetime.strptime(value, "%Y-%m-%d").date()
        except ValueError:
            return None
    return None


def _row_val(row, key, default=None):
    """Safely read a column that may not exist on older DB rows."""
    return row[key] if key in row.keys() and row[key] is not None else default


@dataclass
class Item:
    """Represents an item in an order."""
    name: str
    quantity: int = 1
    unit_price: float = 0.0
    item_type: str = ""
    image_url: str = ""
    sku: str = ""
    # Quantity of this line cancelled while the rest of the order stood (partial
    # cancellation). A fully cancelled order keeps this at 0 and uses order.status instead.
    cancelled_quantity: int = 0
    id: Optional[int] = None
    order_id: Optional[int] = None

    @property
    def total_price(self) -> float:
        return self.quantity * self.unit_price

    @property
    def active_quantity(self) -> int:
        return max(0, (self.quantity or 0) - (self.cancelled_quantity or 0))

    @staticmethod
    def clean_name(name: str) -> str:
        """Clean item name: drop 'Pokemon'/'Pokémon' (plus a following 'TCG:' brand tag,
        e.g. "Pokémon TCG: Elite Trainer Box" -> "Elite Trainer Box") and extra whitespace."""
        cleaned = re.sub(r'\bPok[eé]?mon\b(?:\s+TCG\b)?\s*:?\s*', '', name, flags=re.IGNORECASE)
        # A bare leading "TCG:" — left behind in history saved before the rule above
        cleaned = re.sub(r'^\s*TCG\s*:\s*', '', cleaned, flags=re.IGNORECASE)
        cleaned = re.sub(r'\s+', ' ', cleaned).strip(' :-')
        return cleaned if cleaned else name

    @classmethod
    def from_row(cls, row) -> 'Item':
        return cls(
            id=row['id'],
            order_id=row['order_id'],
            name=row['name'],
            quantity=row['quantity'] or 1,
            unit_price=row['unit_price'] or 0.0,
            item_type=row['item_type'] or "",
            image_url=_row_val(row, 'image_url', ""),
            sku=_row_val(row, 'sku', ""),
            cancelled_quantity=_row_val(row, 'cancelled_quantity', 0),
        )


@dataclass
class Order:
    """Represents an order from any supported store."""
    order_number: str
    order_date: Optional[date] = None
    expected_delivery_date: Optional[date] = None
    shipped_date: Optional[date] = None
    delivered_date: Optional[date] = None
    total_amount: float = 0.0
    status: str = "confirmed"  # confirmed, shipped, delivered, cancelled
    email_source: str = ""
    store: str = ""
    items: List[Item] = field(default_factory=list)
    id: Optional[int] = None

    def save(self) -> int:
        """Save order to database. Returns order ID."""
        with get_db() as conn:
            cursor = conn.cursor()

            if self.id:
                cursor.execute("""
                    UPDATE orders SET
                        order_date = ?,
                        expected_delivery_date = ?,
                        shipped_date = ?,
                        delivered_date = ?,
                        total_amount = ?,
                        status = ?,
                        email_source = ?,
                        store = COALESCE(?, store),
                        updated_at = CURRENT_TIMESTAMP
                    WHERE id = ?
                """, (
                    self.order_date, self.expected_delivery_date,
                    self.shipped_date, self.delivered_date,
                    self.total_amount, self.status, self.email_source,
                    self.store or None, self.id
                ))
            else:
                cursor.execute("""
                    INSERT OR REPLACE INTO orders
                    (order_number, order_date, expected_delivery_date, shipped_date,
                     delivered_date, total_amount, status, email_source, store)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """, (
                    self.order_number, self.order_date, self.expected_delivery_date,
                    self.shipped_date, self.delivered_date, self.total_amount,
                    self.status, self.email_source, self.store or None
                ))
                self.id = cursor.lastrowid

            # Save items (replace the set wholesale)
            if self.items and self.id:
                cursor.execute("DELETE FROM items WHERE order_id = ?", (self.id,))
                for item in self.items:
                    cursor.execute("""
                        INSERT INTO items (order_id, name, quantity, unit_price, item_type,
                                           image_url, sku, cancelled_quantity)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                    """, (self.id, item.name, item.quantity, item.unit_price, item.item_type,
                          item.image_url, item.sku or None, item.cancelled_quantity or 0))

            return self.id

    @classmethod
    def _from_row(cls, row) -> 'Order':
        return cls(
            id=row['id'],
            order_number=row['order_number'],
            order_date=parse_db_date(row['order_date']),
            expected_delivery_date=parse_db_date(row['expected_delivery_date']),
            shipped_date=parse_db_date(row['shipped_date']),
            delivered_date=parse_db_date(row['delivered_date']),
            total_amount=row['total_amount'] or 0.0,
            status=row['status'] or 'confirmed',
            email_source=row['email_source'] or '',
            store=_row_val(row, 'store', ''),
        )

    @classmethod
    def get_by_order_number(cls, order_number: str) -> Optional['Order']:
        """Find order by order number (with items)."""
        with get_db() as conn:
            cursor = conn.cursor()
            cursor.execute("SELECT * FROM orders WHERE order_number = ?", (order_number,))
            row = cursor.fetchone()
            if not row:
                return None
            order = cls._from_row(row)
            cursor.execute("SELECT * FROM items WHERE order_id = ? ORDER BY id", (order.id,))
            order.items = [Item.from_row(r) for r in cursor.fetchall()]
            return order

    @classmethod
    def get_all(cls, store: Optional[str] = None, with_items: bool = False) -> List['Order']:
        """Get all orders, newest first. Optionally filter by store and load items."""
        with get_db() as conn:
            cursor = conn.cursor()
            where, params = _store_where(store, alias='')
            cursor.execute(f"SELECT * FROM orders {where} ORDER BY order_date DESC, id DESC", params)
            orders = [cls._from_row(r) for r in cursor.fetchall()]
            if with_items and orders:
                by_id: Dict[int, Order] = {o.id: o for o in orders}
                cursor.execute("SELECT * FROM items ORDER BY id")
                for r in cursor.fetchall():
                    o = by_id.get(r['order_id'])
                    if o:
                        o.items.append(Item.from_row(r))
            return orders

    @classmethod
    def delete(cls, order_number: str) -> bool:
        """Delete an order and its items by order number. Returns True if a row was removed.

        Items are removed explicitly rather than relying on ON DELETE CASCADE, since SQLite
        only enforces foreign keys when PRAGMA foreign_keys is ON (not guaranteed here).
        All live views (stats, spending, item breakdown) recompute from these tables, so
        removing the order here makes it disappear everywhere on the next fetch.
        """
        with get_db() as conn:
            cursor = conn.cursor()
            cursor.execute("SELECT id FROM orders WHERE order_number = ?", (order_number,))
            row = cursor.fetchone()
            if not row:
                return False
            order_id = row['id']
            cursor.execute("DELETE FROM items WHERE order_id = ?", (order_id,))
            cursor.execute("DELETE FROM orders WHERE id = ?", (order_id,))
            return True

    @classmethod
    def get_active_orders(cls, store: Optional[str] = None) -> List['Order']:
        """Get orders that are not cancelled or delivered (optionally for one store)."""
        with get_db() as conn:
            cursor = conn.cursor()
            params: list = []
            sql = "SELECT * FROM orders WHERE status NOT IN ('cancelled', 'delivered')"
            if store:
                sql += " AND store = ?"
                params.append(store)
            cursor.execute(sql + " ORDER BY order_date DESC", params)
            return [cls._from_row(r) for r in cursor.fetchall()]


def _store_where(store: Optional[str], alias: str = 'o') -> tuple:
    """WHERE clause for an optional store filter ("Unlabeled" matches NULL)."""
    if not store:
        return "", []
    col = f"{alias}.store" if alias else "store"
    if store == UNLABELED_STORE:
        return f"WHERE {col} IS NULL", []
    return f"WHERE {col} = ?", [store]


@dataclass
class Credential:
    """Represents stored email credentials."""
    email: str
    provider: str
    app_password_encrypted: bytes = b""
    host: Optional[str] = None
    port: Optional[int] = None
    use_ssl: Optional[bool] = None
    id: Optional[int] = None

    def save(self):
        """Save credential to database."""
        with get_db() as conn:
            cursor = conn.cursor()
            use_ssl_val = None if self.use_ssl is None else int(self.use_ssl)
            cursor.execute("""
                INSERT OR REPLACE INTO credentials (email, provider, app_password_encrypted, host, port, use_ssl)
                VALUES (?, ?, ?, ?, ?, ?)
            """, (self.email, self.provider, self.app_password_encrypted, self.host, self.port, use_ssl_val))
            self.id = cursor.lastrowid

    @staticmethod
    def _row_val(row, key):
        """Safely read a column that may not exist on older DB rows."""
        return row[key] if key in row.keys() else None

    @staticmethod
    def _to_bool(val):
        """Convert a stored 0/1/NULL flag back to bool/None."""
        return None if val is None else bool(val)

    @classmethod
    def _from_row(cls, row) -> 'Credential':
        return cls(
            id=row['id'],
            email=row['email'],
            provider=row['provider'],
            app_password_encrypted=row['app_password_encrypted'],
            host=cls._row_val(row, 'host'),
            port=cls._row_val(row, 'port'),
            use_ssl=cls._to_bool(cls._row_val(row, 'use_ssl')),
        )

    @classmethod
    def get_by_email(cls, email: str) -> Optional['Credential']:
        """Get credential by email."""
        with get_db() as conn:
            cursor = conn.cursor()
            cursor.execute("SELECT * FROM credentials WHERE email = ?", (email,))
            row = cursor.fetchone()
            return cls._from_row(row) if row else None

    @classmethod
    def get_by_provider(cls, provider: str) -> Optional['Credential']:
        """Get the most recently saved credential for a given provider (or None).

        Credentials are keyed per-email, so a user can have separate saved logins for
        Gmail, AYCD, etc. This lets the UI recall the right one when the provider dropdown
        changes instead of carrying fields across providers.
        """
        with get_db() as conn:
            cursor = conn.cursor()
            cursor.execute(
                "SELECT * FROM credentials WHERE provider = ? ORDER BY id DESC LIMIT 1",
                (provider,),
            )
            row = cursor.fetchone()
            return cls._from_row(row) if row else None

    @classmethod
    def get_all(cls) -> List['Credential']:
        """Get all saved credentials, most recently saved first.

        Ordering matters: auto-fill uses the first row, and INSERT OR REPLACE assigns a
        fresh (higher) id on each save, so ``id DESC`` deterministically returns the
        credential the user connected with most recently rather than a stale one.
        """
        with get_db() as conn:
            cursor = conn.cursor()
            cursor.execute("SELECT * FROM credentials ORDER BY id DESC")
            return [cls._from_row(r) for r in cursor.fetchall()]

    @classmethod
    def delete_by_email(cls, email: str):
        """Delete a single saved credential by email (forget just this login)."""
        with get_db() as conn:
            conn.cursor().execute("DELETE FROM credentials WHERE email = ?", (email,))

    @classmethod
    def delete_all(cls):
        """Delete all saved credentials."""
        with get_db() as conn:
            conn.cursor().execute("DELETE FROM credentials")


# --- Aggregations -----------------------------------------------------------------------
#
# Quantities: an item line contributes `quantity - cancelled_quantity` active units and
# `cancelled_quantity` cancelled units; a fully cancelled order contributes all of its
# quantity as cancelled. Spend: an order's total_amount (incl. shipping + tax, already
# reduced on partial cancellation) is distributed across its *active* item units in
# proportion to their subtotals.

def _item_rows(store: Optional[str] = None) -> List[dict]:
    """Every item line joined with its order, with active/cancelled units and the item's
    share of its order's total spend."""
    with get_db() as conn:
        cursor = conn.cursor()
        where, params = _store_where(store)
        cursor.execute(f"""
            SELECT i.order_id, i.name, i.image_url, i.quantity, i.unit_price,
                   i.item_type, i.cancelled_quantity, i.sku,
                   o.status, o.total_amount, o.store
            FROM items i
            JOIN orders o ON i.order_id = o.id
            {where}
        """, params)
        rows = [dict(r) for r in cursor.fetchall()]

    # Per-order active subtotal / active qty, for proportional spend distribution
    order_sub: Dict[int, float] = {}
    order_qty: Dict[int, int] = {}
    for r in rows:
        qty = r['quantity'] or 1
        cancelled = min(qty, r['cancelled_quantity'] or 0)
        r['active'] = 0 if r['status'] == 'cancelled' else qty - cancelled
        r['cancelled'] = qty if r['status'] == 'cancelled' else cancelled
        if r['active']:
            order_qty[r['order_id']] = order_qty.get(r['order_id'], 0) + r['active']
            if r['unit_price'] and r['unit_price'] > 0:
                order_sub[r['order_id']] = order_sub.get(r['order_id'], 0.0) + r['unit_price'] * r['active']

    for r in rows:
        total = r['total_amount'] or 0.0
        if not r['active']:
            r['spent'] = 0.0
            continue
        sub = order_sub.get(r['order_id'], 0.0)
        if r['unit_price'] and r['unit_price'] > 0:
            line = r['unit_price'] * r['active']
            r['spent'] = (line / sub) * total if total > 0 and sub > 0 else line
        elif total > 0 and order_qty.get(r['order_id']):
            r['spent'] = (total / order_qty[r['order_id']]) * r['active']
        else:
            r['spent'] = 0.0
    return rows


def _stick(active: int, cancelled: int) -> float:
    total = active + cancelled
    return (active / total * 100) if total > 0 else 0.0


def get_order_statistics(store: Optional[str] = None) -> dict:
    """Summary statistics of all orders (optionally one store)."""
    with get_db() as conn:
        cursor = conn.cursor()
        where, params = _store_where(store, alias='')

        stats = {
            'total_orders': 0,
            'confirmed': 0,
            'shipped': 0,
            'delivered': 0,
            'cancelled': 0,
            'total_spent': 0.0,
        }
        cursor.execute(f"SELECT status, COUNT(*) AS n, SUM(total_amount) AS amt FROM orders {where} GROUP BY status", params)
        for row in cursor.fetchall():
            stats['total_orders'] += row['n']
            if row['status'] in stats:
                stats[row['status']] = row['n']
            if row['status'] != 'cancelled':
                stats['total_spent'] += row['amt'] or 0.0

    rows = _item_rows(store)
    active = sum(r['active'] for r in rows)
    cancelled = sum(r['cancelled'] for r in rows)
    stats['items_active'] = active
    stats['items_cancelled'] = cancelled
    stats['stick_rate'] = _stick(active, cancelled)
    return stats


def get_spending_by_item_type(store: Optional[str] = None) -> List[dict]:
    """Spending grouped by item type."""
    groups: Dict[str, dict] = {}
    for r in _item_rows(store):
        key = r['item_type'] or 'Unknown'
        g = groups.setdefault(key, {'item_type': key, 'total_quantity': 0, 'total_spent': 0.0})
        g['total_quantity'] += r['active']
        g['total_spent'] += r['spent']
    return sorted(groups.values(), key=lambda g: g['total_spent'], reverse=True)


def get_spending_by_item_name(store: Optional[str] = None) -> List[dict]:
    """Spending grouped by (cleaned) item name, with stick rate and the stores involved."""
    item_data: Dict[str, dict] = {}
    for r in _item_rows(store):
        name = Item.clean_name(r['name'])
        d = item_data.setdefault(name, {
            'image_url': '',
            'active_quantity': 0,
            'cancelled_quantity': 0,
            'total_spent': 0.0,
            'stores': set(),
        })
        if not d['image_url'] and r['image_url']:
            d['image_url'] = r['image_url']
        d['active_quantity'] += r['active']
        d['cancelled_quantity'] += r['cancelled']
        d['total_spent'] += r['spent']
        d['stores'].add(r['store'] or UNLABELED_STORE)

    results = [{
        'name': name,
        'image_url': d['image_url'],
        'active_quantity': d['active_quantity'],
        'cancelled_quantity': d['cancelled_quantity'],
        'total_spent': d['total_spent'],
        'stick_rate': _stick(d['active_quantity'], d['cancelled_quantity']),
        'stores': sorted(d['stores']),
    } for name, d in item_data.items()]
    results.sort(key=lambda x: (x['total_spent'], x['active_quantity']), reverse=True)
    return results


def get_store_breakdown() -> List[dict]:
    """Per-store summary: order counts by status, spend, units and stick rate.

    Sorted by spend (largest first). Stores with no orders are omitted.
    """
    stores: Dict[str, dict] = {}

    def bucket(name: str) -> dict:
        return stores.setdefault(name, {
            'store': name, 'total_orders': 0, 'confirmed': 0, 'shipped': 0,
            'delivered': 0, 'cancelled': 0, 'total_spent': 0.0,
            'items_active': 0, 'items_cancelled': 0,
        })

    with get_db() as conn:
        cursor = conn.cursor()
        cursor.execute("""
            SELECT store, status, COUNT(*) AS n, SUM(total_amount) AS amt
            FROM orders GROUP BY store, status
        """)
        for row in cursor.fetchall():
            b = bucket(row['store'] or UNLABELED_STORE)
            b['total_orders'] += row['n']
            if row['status'] in ('confirmed', 'shipped', 'delivered', 'cancelled'):
                b[row['status']] += row['n']
            if row['status'] != 'cancelled':
                b['total_spent'] += row['amt'] or 0.0

    for r in _item_rows():
        b = bucket(r['store'] or UNLABELED_STORE)
        b['items_active'] += r['active']
        b['items_cancelled'] += r['cancelled']

    out = []
    for b in stores.values():
        b['stick_rate'] = _stick(b['items_active'], b['items_cancelled'])
        live_orders = b['total_orders'] - b['cancelled']
        b['avg_order'] = b['total_spent'] / live_orders if live_orders else 0.0
        out.append(b)
    out.sort(key=lambda b: (b['total_spent'], b['total_orders']), reverse=True)
    return out


@dataclass
class Scan:
    """Represents a completed scan."""
    email_used: str
    start_date: date
    end_date: date
    total_orders: int = 0
    total_confirmed: int = 0
    total_cancelled: int = 0
    total_shipped: int = 0
    total_delivered: int = 0
    total_spent: float = 0.0
    store: str = ""
    store_breakdown: List[dict] = field(default_factory=list)
    scanned_at: Optional[datetime] = None
    id: Optional[int] = None

    def save(self) -> int:
        """Save scan to database."""
        with get_db() as conn:
            cursor = conn.cursor()
            cursor.execute("""
                INSERT INTO scans
                (email_used, start_date, end_date, total_orders, total_confirmed,
                 total_cancelled, total_shipped, total_delivered, total_spent,
                 store, store_breakdown)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """, (
                self.email_used, self.start_date, self.end_date,
                self.total_orders, self.total_confirmed, self.total_cancelled,
                self.total_shipped, self.total_delivered, self.total_spent,
                self.store or None,
                json.dumps(self.store_breakdown) if self.store_breakdown else None,
            ))
            self.id = cursor.lastrowid
            return self.id

    @classmethod
    def _from_row(cls, row) -> 'Scan':
        scanned_at = None
        if row['scanned_at']:
            try:
                scanned_at = datetime.strptime(row['scanned_at'], "%Y-%m-%d %H:%M:%S")
            except ValueError:
                pass
        breakdown = []
        raw = _row_val(row, 'store_breakdown')
        if raw:
            try:
                breakdown = json.loads(raw)
            except (ValueError, TypeError):
                breakdown = []
        return cls(
            id=row['id'],
            email_used=row['email_used'] or '',
            start_date=parse_db_date(row['start_date']),
            end_date=parse_db_date(row['end_date']),
            total_orders=row['total_orders'] or 0,
            total_confirmed=_row_val(row, 'total_confirmed', 0),
            total_cancelled=row['total_cancelled'] or 0,
            total_shipped=row['total_shipped'] or 0,
            total_delivered=row['total_delivered'] or 0,
            total_spent=_row_val(row, 'total_spent', 0.0),
            store=_row_val(row, 'store', ''),
            store_breakdown=breakdown,
            scanned_at=scanned_at,
        )

    @classmethod
    def get_all(cls) -> List['Scan']:
        """Get all scans ordered by most recent first."""
        with get_db() as conn:
            cursor = conn.cursor()
            cursor.execute("SELECT * FROM scans ORDER BY scanned_at DESC, id DESC")
            return [cls._from_row(r) for r in cursor.fetchall()]

    @classmethod
    def get_by_id(cls, scan_id: int) -> Optional['Scan']:
        with get_db() as conn:
            cursor = conn.cursor()
            cursor.execute("SELECT * FROM scans WHERE id = ?", (scan_id,))
            row = cursor.fetchone()
            return cls._from_row(row) if row else None

    @classmethod
    def get_latest(cls) -> Optional['Scan']:
        with get_db() as conn:
            cursor = conn.cursor()
            cursor.execute("SELECT * FROM scans ORDER BY id DESC LIMIT 1")
            row = cursor.fetchone()
            return cls._from_row(row) if row else None

    @classmethod
    def delete(cls, scan_id: int) -> bool:
        with get_db() as conn:
            cursor = conn.cursor()
            cursor.execute("DELETE FROM scan_items WHERE scan_id = ?", (scan_id,))
            cursor.execute("DELETE FROM scans WHERE id = ?", (scan_id,))
            return cursor.rowcount > 0
