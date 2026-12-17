"""Costco.com email parser implementation."""
import re
from datetime import date, datetime, timedelta
from typing import Optional, List, Dict, Tuple
from bs4 import BeautifulSoup

from services.parsers.base_parser import BaseParser, ParsedOrder, ParsedItem
from services.email_client.base_client import RawEmail

try:
    import lxml  # noqa: F401
    HTML_PARSER = 'lxml'
except ImportError:
    HTML_PARSER = 'html.parser'


_MONTH = r'(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?'
_WEEKDAY = r'(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)[a-z]*\.?,?\s+'
# "Mar 3, 2025" / "March 07, 2025" / "11/13/2026"
_FULL_DATE = rf'(?:{_MONTH}\s+\d{{1,2}},?\s+\d{{4}}|\d{{1,2}}/\d{{1,2}}/\d{{4}})'


class CostcoParser(BaseParser):
    """Parser for Costco.com order emails.

    Costco has two generations of transactional mail, both verified against real samples:

    **Legacy (through early 2026)**
      - ``orderstatus@costco.com``  "Your Costco.com Order Number N is Confirmed." / "... Was Shipped"
      - ``order-cancel@costco.com`` "Your Costco.com Order #N Was Cancelled" (whole order),
        "Partial Cancellation to your Costco.com Order N" and
        "Your Costco.com Order N has been changed" (both cancel only the listed items)
      - ``Costco@trx.costco.com``   "Delayed in Transit" (already shipped)

    **Current (late 2026)**
      - ``Costco@orders.costco.com`` "Your Costco.com order N is confirmed!" / "has shipped!" /
        "was delivered!" / "was cancelled."

    **Both**
      - ``deliverystatus@logistics.costco.com`` "Your Costco shipment is on its way" /
        "... is out for delivery" (carrier updates; treated as shipped)

    iCloud "Hide My Email" rewrites senders to e.g.
    ``Costco_at_orders_costco_com_...@icloud.com``, so ``can_parse`` keys off the broad
    ``costco`` substring. Marketing mail (``digital.costco.com``) shares that substring but
    never matches a transactional subject, so it falls out at ``detect_email_type``.

    Item lines read ``<name> Item # <sku> [Price] $<unit> Quantity <n>``; the current template
    wraps the sku and price in soft hyphens (U+00AD), stripped by ``_normalize``. Costco prints
    the **unit** price (verified: legacy "$123.99 Quantity 10" with Subtotal $1,239.90). The
    sku ("Item #") is stable across every email for an order, while names are not, so the
    sku is what partial cancellations are matched on.
    """

    # IMAP server-side subject filtering. Verified against a live Gmail mailbox: these three
    # phrases match every transactional Costco email and almost nothing else (Gmail's SUBJECT
    # search is token-based, so "Costco.com Order" also matches "Costco.com order number").
    SUBJECT_HINTS = [
        "Costco.com Order",     # confirmed / shipped / delivered / cancelled / partial / changed
        "Costco shipment",      # logistics: on its way / out for delivery
        "Delayed in Transit",   # legacy carrier delay (order already shipped)
    ]

    _ORDER_NUM_SUBJECT = re.compile(r'\border\s+(?:number\s+)?#?\s*(\d{9,12})\b', re.IGNORECASE)
    _ORDER_NUM_TEXT = re.compile(r'\bOrder\s+Number\s*:?\s*#?\s*(\d{9,12})\b', re.IGNORECASE)

    # "<name> Item # 1916742 $99.99 Quantity 1"          (legacy confirmation)
    # "<name> Item 2007497 Price $125.99 Quantity 1"     (current template)
    # "<name> Item #1916742 Quantity 1"                  (shipped / logistics / cancellation)
    _ITEM = re.compile(
        r'\bItem\s*#?\s*(?P<sku>\d{4,9})\s*'
        r'(?:Price\s*)?(?:\$\s?(?P<price>[\d,]+\.\d{2})\s*)?'
        r'Quantity\s*(?P<qty>\d+)',
        re.IGNORECASE,
    )

    _TOTAL = re.compile(r'\bTotal\s*\$\s?([\d,]+\.\d{2})', re.IGNORECASE)
    _SUBTOTAL = re.compile(r'\bSubtotal\s*\$\s?([\d,]+\.\d{2})', re.IGNORECASE)

    _ORDER_DATE = re.compile(rf'Order\s+(?:Placed|Date)\s*:?\s*({_FULL_DATE})', re.IGNORECASE)
    _SHIPPED_DATE = re.compile(r'\bShipped\s+(\d{1,2}/\d{1,2}/\d{4})')
    _ESTIMATED_DELIVERY = re.compile(
        rf'(?:Estimated\s+Delivery\s*:?\s*|estimated\s+to\s+deliver\s+by\s+)'
        rf'(?:{_WEEKDAY})?'
        rf'({_MONTH}\s+\d{{1,2}}(?:,?\s+\d{{4}})?)',
        re.IGNORECASE,
    )

    # Text that sits immediately before an item name in the various templates. Used only by
    # the text fallback when no product image carries the name.
    _NAME_ANCHORS = re.compile(
        r'(?:Shipping\s*&\s*Handling\s+Included|Items\s+Ordered|detailed\s+shipping\s+info\.|'
        r'Your\s+Order|Cancellation\s+Reason|regarding\s+this\s+order\s+only\.|View\s+Order)\s*',
        re.IGNORECASE,
    )

    # Image alts on the order template that are not products
    _SKIP_ALTS = ('costco wholesale', 'alt_text', 'barcode', 'shipped icon', 'delivered icon',
                  'track', 'logo')

    # Non-merchandise "orders" (e.g. buying a membership on Costco.com)
    _MEMBERSHIP = re.compile(r'\bmembership\b', re.IGNORECASE)

    def get_store_name(self) -> str:
        return "Costco"

    def can_parse(self, email: RawEmail) -> bool:
        return 'costco' in email.sender.lower()

    def detect_email_type(self, subject: str, text: str = '') -> Tuple[str, str]:
        """Return (email_type, cancel_scope)."""
        s = subject.lower()

        if 'partial cancellation' in s:
            return 'cancelled', 'partial'
        if 'has been changed' in s:
            # "Order Changed" mail lists cancelled items; anything else it might say is
            # not a status change we can act on.
            return ('cancelled', 'partial') if 'cancel' in text.lower() else ('unknown', '')
        if 'cancel' in s:
            return 'cancelled', 'full'
        if 'out for delivery' in s:
            return 'shipped', ''
        if 'delivered' in s:
            return 'delivered', ''
        if ('shipped' in s or 'shipment is on its way' in s or 'delayed in transit' in s):
            return 'shipped', ''
        if 'confirmed' in s:
            return 'confirmation', ''
        return 'unknown', ''

    def parse(self, email: RawEmail) -> Optional[ParsedOrder]:
        if not self.can_parse(email):
            return None

        body = email.body_html or email.body_text
        if not body:
            return None

        soup = BeautifulSoup(body, HTML_PARSER) if email.body_html else None
        raw_text = soup.get_text(separator=' ', strip=True) if soup else body
        text = self._normalize(raw_text)

        email_type, cancel_scope = self.detect_email_type(email.subject or '', text)
        if email_type == 'unknown':
            return None

        order_number = self._extract_order_number(email.subject or '', text)
        if not order_number:
            return None

        parsed = ParsedOrder(order_number=order_number, email_type=email_type)
        items = self._extract_items(soup, text)

        if email_type == 'confirmation':
            # A Costco.com membership purchase is an "order" too, but it's not merchandise
            # and would pollute spend / stick rate.
            if items and all(self._MEMBERSHIP.search(i.name) for i in items):
                return None
            parsed.order_date = self._extract_order_date(text, email.date) or email.date
            parsed.expected_delivery_date = self._extract_estimated_delivery(text, email.date)
            parsed.total_amount = self._extract_total(text)
            parsed.items = items
        elif email_type == 'shipped':
            parsed.shipped_date = self._extract_shipped_date(text) or email.date
            parsed.expected_delivery_date = self._extract_estimated_delivery(text, email.date)
            parsed.order_date = self._extract_order_date(text, email.date)
            parsed.items = items
        elif email_type == 'delivered':
            parsed.delivered_date = email.date
            parsed.order_date = self._extract_order_date(text, email.date)
            parsed.items = items
        elif email_type == 'cancelled':
            parsed.cancel_scope = cancel_scope or 'full'
            # Cancellation item names are warehouse abbreviations ("D28 RESERVED"); only
            # the sku + quantity are trusted — they're matched against the order's items.
            parsed.items = items

        return parsed

    # --- Extraction helpers ---

    def _extract_order_number(self, subject: str, text: str) -> Optional[str]:
        m = self._ORDER_NUM_SUBJECT.search(subject)
        if m:
            return m.group(1)
        m = self._ORDER_NUM_TEXT.search(text)
        return m.group(1) if m else None

    def _extract_total(self, text: str) -> float:
        m = self._TOTAL.search(text)
        if m:
            return self._to_float(m.group(1))
        m = self._SUBTOTAL.search(text)
        return self._to_float(m.group(1)) if m else 0.0

    def _extract_items(self, soup: Optional[BeautifulSoup], text: str) -> List[ParsedItem]:
        matches = list(self._ITEM.finditer(text))
        if not matches:
            return []

        images = self._product_images(soup) if soup else {}
        subtotal_m = self._SUBTOTAL.search(text)
        subtotal = self._to_float(subtotal_m.group(1)) if subtotal_m else 0.0
        prices_are_line_totals = self._prices_are_line_totals(matches, subtotal)

        items: List[ParsedItem] = []
        seen = set()
        prev_end = 0
        for m in matches:
            sku = m.group('sku')
            if sku in seen:
                prev_end = m.end()
                continue
            seen.add(sku)

            qty = int(m.group('qty'))
            price = self._to_float(m.group('price')) if m.group('price') else 0.0
            if prices_are_line_totals and qty > 1 and price:
                price = round(price / qty, 2)

            name, image_url = images.get(sku, ('', ''))
            if not name:
                name = self._name_from_text(text[prev_end:m.start()])
            prev_end = m.end()
            if not name:
                name = f"Costco item {sku}"

            items.append(ParsedItem(
                name=name[:150],
                quantity=qty,
                unit_price=price,
                item_type=self._categorize_item(name),
                image_url=image_url,
                sku=sku,
            ))
            if len(items) >= 30:
                break
        return items

    @staticmethod
    def _prices_are_line_totals(matches, subtotal: float) -> bool:
        """Costco prints unit prices; guard against a template that prints line totals.

        Decided against the order subtotal: if sum(price) matches it but sum(price*qty)
        doesn't, the printed figure must be the line total.
        """
        priced = [(float(m.group('price').replace(',', '')), int(m.group('qty')))
                  for m in matches if m.group('price')]
        if not priced or not subtotal or all(q == 1 for _, q in priced):
            return False
        as_unit = sum(p * q for p, q in priced)
        as_line = sum(p for p, _ in priced)
        return abs(as_line - subtotal) < 0.05 and abs(as_unit - subtotal) >= 0.05

    def _product_images(self, soup: BeautifulSoup) -> Dict[str, Tuple[str, str]]:
        """Map sku -> (name, image_url) from product images.

        Product images carry the item name as alt text. "Members Also Like" recommendation
        tiles use the same CDN but have no alt and never sit next to a Quantity, so the
        walk-up-to-Quantity check (same idea as the Target / Best Buy parsers) excludes them.
        """
        found: Dict[str, Tuple[str, str]] = {}
        for img in soup.find_all('img'):
            alt = self._normalize(img.get('alt') or '')
            if len(alt) < 5 or alt.lower().startswith(self._SKIP_ALTS):
                continue
            node = img
            for _ in range(10):
                node = node.parent
                if node is None:
                    break
                block = self._normalize(node.get_text(separator=' ', strip=True))
                if 'Quantity' not in block:
                    continue
                m = self._ITEM.search(block)
                if m and m.group('sku') not in found:
                    found[m.group('sku')] = (alt, (img.get('src') or '').strip())
                break
        return found

    def _name_from_text(self, segment: str) -> str:
        """Best-effort name from the text preceding an item's "Item #"."""
        anchors = list(self._NAME_ANCHORS.finditer(segment))
        if anchors:
            segment = segment[anchors[-1].end():]
        segment = segment.strip(' -|:')
        return segment[-150:].strip() if 4 < len(segment) <= 220 else ''

    def _extract_order_date(self, text: str, ref: Optional[date]) -> Optional[date]:
        m = self._ORDER_DATE.search(text)
        return self._parse_date_string(m.group(1), ref) if m else None

    def _extract_shipped_date(self, text: str) -> Optional[date]:
        m = self._SHIPPED_DATE.search(text)
        return self._parse_date_string(m.group(1), None) if m else None

    def _extract_estimated_delivery(self, text: str, ref: Optional[date]) -> Optional[date]:
        m = self._ESTIMATED_DELIVERY.search(text)
        return self._parse_date_string(m.group(1), ref) if m else None

    @staticmethod
    def _normalize(text: str) -> str:
        """Flatten the invisible characters Costco's templates are full of.

        U+00AD (soft hyphen) wraps skus and prices in the current template; U+200C / U+034F
        are preheader padding; &nbsp; appears throughout.
        """
        if not text:
            return ''
        for ch in ('\u00ad', '\u200c', '\u200b', '\u034f', '\ufeff'):
            text = text.replace(ch, '')
        text = text.replace('\xa0', ' ').replace('\ufffd', '')
        return re.sub(r'\s+', ' ', text).strip()

    @staticmethod
    def _categorize_item(name: str) -> str:
        n = name.lower()
        if 'pokemon' in n or 'pokémon' in n:
            if any(kw in n for kw in ['card', 'tcg', 'booster', 'tin', 'box', 'collection',
                                      'bundle', 'pack', 'etb']):
                return 'Pokemon TCG'
            return 'Pokemon'
        if 'trading card' in n:
            return 'Trading Cards'
        if any(kw in n for kw in ['ps5', 'playstation', 'xbox', 'nintendo', 'switch',
                                  'controller', 'dualsense']):
            return 'Gaming'
        return 'Other'

    @staticmethod
    def _to_float(value: str) -> float:
        try:
            return float(value.replace(',', ''))
        except (ValueError, AttributeError):
            return 0.0

    def _parse_date_string(self, date_str: str, ref: Optional[date]) -> Optional[date]:
        """Parse a Costco date. Year-less dates ("Thursday, November 19") take the year
        that puts them closest to (and not long before) the email's own date."""
        if not date_str:
            return None
        s = self._normalize(date_str).rstrip('.').replace(',', '')

        for fmt in ("%m/%d/%Y", "%B %d %Y", "%b %d %Y"):
            try:
                return datetime.strptime(s, fmt).date()
            except ValueError:
                continue

        for fmt in ("%B %d", "%b %d"):
            try:
                parsed = datetime.strptime(s, fmt)
            except ValueError:
                continue
            anchor = ref or date.today()
            try:
                candidate = date(anchor.year, parsed.month, parsed.day)
                # A delivery estimate is never months before the email; roll into next
                # year (e.g. a Dec 28 email estimating "January 3").
                if candidate < anchor - timedelta(days=60):
                    candidate = date(anchor.year + 1, parsed.month, parsed.day)
            except ValueError:  # Feb 29 in a non-leap year
                return None
            return candidate
        return None
