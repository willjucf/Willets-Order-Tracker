"""Sam's Club (SamsClub.com) email parser implementation."""
import re
from datetime import date, datetime, timedelta
from typing import Optional, List, Tuple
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
_MONEY = r'\$\s?([\d,]+\.\d{2})'


class SamsClubParser(BaseParser):
    """Parser for SamsClub.com order emails.

    Two templates, both verified against real samples:

    **Legacy** — ``transaction@info.samsclub.com`` (through mid 2026)
      - "Thanks for your Sam's Club order N"        confirmation, 11-digit order number
      - "Your SamsClub.com order has shipped"       number only in the body ("Order N")
      - "Order #N is out for delivery."
      - "Your SamsClub.com order was delivered[ early]!"
      - "Your recent order N has been canceled"
      Item lines read ``<name> Item <sku> [Shipping: <method>] Qty <n> $<line> $<unit> each``.

    **Current** — ``no-reply@transaction.samsclub.com`` (late 2026). This is Walmart's
    order-mail platform (w-mt.co links, i5.walmartimages.com images):
      - "<first name>, thanks for your order" / "Your drawing order is confirmed"
      - "Shipped: <item> and N other items"
      - "Order update: your delivery is delayed."  — sent *before* shipping, ignored
      Order number ``8000-0010-8950-931``. Items exist only as product images whose alt
      reads "quantity <n> item <name>"; only the order total is printed, so unit prices are
      the total spread over the units (the per-item spend split uses the total anyway).

    iCloud "Hide My Email" rewrites senders to e.g.
    ``transaction_at_info_samsclub_com_...@icloud.com`` — Gmail's token-based FROM search
    can't see "samsclub" inside that, which is why the scan relies on SUBJECT_HINTS.
    ``can_parse`` keys off the ``samsclub`` substring; marketing (``em.samsclub.com``) and
    survey (``medallia``) senders share it and are excluded explicitly.

    Sam's Club's own HTML drops the é ("Pokmon") and some spaces ("Collectionwith",
    "TCGScarlet"); ``_fix_name`` repairs those so names match the other stores.
    """

    # IMAP subject filtering (sender-agnostic, so iCloud-forwarded mail is found). Measured
    # against the live mailbox: legacy iCloud forwards show as "Sam's Club", which Gmail's
    # FROM search can't match, so they need these. Current-template forwards keep the
    # display name "SamsClub.com", which FROM "samsclub" does match — that's why the
    # broad Walmart-platform prefixes ("Shipped:", "Arrived:", "Canceled:", ~1,800 hits a
    # year, nearly all Walmart) are deliberately left out.
    # Apostrophes are avoided: Gmail's SUBJECT search found nothing for "Sam's Club order".
    SUBJECT_HINTS = [
        "Club order",             # legacy confirmation ("Thanks for your Sam's Club order N")
        "SamsClub.com order",     # legacy shipped / delivered
        "out for delivery",       # legacy carrier update
        "has been canceled",      # legacy cancellation ("Your recent order N has been canceled")
        "thanks for your order",  # current confirmation
        "order is confirmed",     # current drawing (raffle) order
    ]

    # Current-template subjects shared with Walmart's platform. Only searched together
    # with FROM "samsclub" (see ImapClient.search_emails) — iCloud forwards of this
    # template keep the "SamsClub.com" display name, which that FROM search matches.
    SENDER_SUBJECT_HINTS = [
        "Shipped:",
        "Arrived:",
        "Delivered:",
        "Canceled:",
        "delivered",
        "canceled",
    ]

    _ORDER_NUM_NEW = re.compile(r'Order\s+number\s*:?\s*(\d{4}-\d{4}-\d{4}-\d{3,4})', re.IGNORECASE)
    _ORDER_NUM_SUBJECT = re.compile(r'\border\s*#?\s*(\d{10,12})\b', re.IGNORECASE)
    _ORDER_NUM_TEXT = re.compile(r'\bOrder\s+(?:number\s*:?\s*)?#?\s*(\d{10,12})\b', re.IGNORECASE)

    _ITEM_SKU = re.compile(r'\bItem\s+(\d{6,12})\b')
    _QTY = re.compile(r'\bQty:?\s*(\d+)', re.IGNORECASE)
    _UNIT_EACH = re.compile(rf'{_MONEY}\s*each\b', re.IGNORECASE)
    _LINE_PRICE = re.compile(rf'\bQty:?\s*\d+\s*{_MONEY}', re.IGNORECASE)
    _ALT_ITEM = re.compile(r'quantity\s+(\d+)\s+item\s+(.+)', re.IGNORECASE)

    _TOTAL_NEW = re.compile(rf'\bOrder\s+total\b.{{0,80}}?{_MONEY}', re.IGNORECASE)
    _TOTAL_OLD = re.compile(rf'\bPaid\s+online\s*{_MONEY}', re.IGNORECASE)

    _ORDER_DATE = re.compile(
        rf'Order\s+date\s*:?\s*(?:{_WEEKDAY})?({_MONTH}\s+\d{{1,2}},?\s+\d{{4}})', re.IGNORECASE)
    _ARRIVES = re.compile(
        rf'(?:\bArrives\s+(?:by\s+)?|should\s+arrive\s+by\s+|will\s+be\s+there\s+)'
        rf'(?:{_WEEKDAY})?({_MONTH}\s+\d{{1,2}}(?:,?\s+20\d\d\b)?)', re.IGNORECASE)
    _DELIVERED_ON = re.compile(
        rf'\bdelivered\s+(?:on\s+)?(?:{_WEEKDAY})?({_MONTH}\s+\d{{1,2}}(?:,?\s+20\d\d\b)?)', re.IGNORECASE)

    # A cancellation email that only removes some items (wording not yet seen in a real
    # sample — every observed one cancels the whole order). Anything else is a full cancel.
    _PARTIAL_HINT = re.compile(
        r'\b(?:some\s+(?:of\s+your\s+)?items|items?\s+(?:was|were|has\s+been|have\s+been)\s+cancel'
        r'|part\s+of\s+your\s+order)', re.IGNORECASE)
    _FULL_HINT = re.compile(r'\b(?:your\s+(?:recent\s+)?order\s+(?:was|has\s+been)\s+cancel)', re.IGNORECASE)

    _EXCLUDED_SENDERS = ('em.samsclub', 'em_samsclub', 'medallia')

    def get_store_name(self) -> str:
        return "Sam's Club"

    def can_parse(self, email: RawEmail) -> bool:
        sender = (email.sender or '').lower()
        return 'samsclub' in sender and not any(x in sender for x in self._EXCLUDED_SENDERS)

    def detect_email_type(self, subject: str, text: str = '') -> Tuple[str, str]:
        """Return (email_type, cancel_scope)."""
        s = subject.lower()
        if 'delayed' in s and 'shipped' not in s:
            # "Order update: your delivery is delayed." arrives before the order ships
            # ("We'll contact you when your order is on the way") — not a status change.
            return 'unknown', ''
        if 'cancel' in s:
            partial = bool(self._PARTIAL_HINT.search(text)) and not self._FULL_HINT.search(text)
            return 'cancelled', 'partial' if partial else 'full'
        if 'out for delivery' in s:
            return 'shipped', ''
        if 'delivered' in s or s.startswith('arrived:'):
            return 'delivered', ''
        if s.startswith('shipped:') or 'has shipped' in s or 'order shipped' in s:
            return 'shipped', ''
        if 'thanks for your' in s or 'order is confirmed' in s:
            return 'confirmation', ''
        return 'unknown', ''

    def parse(self, email: RawEmail) -> Optional[ParsedOrder]:
        if not self.can_parse(email):
            return None

        body = email.body_html or email.body_text
        if not body:
            return None
        soup = BeautifulSoup(body, HTML_PARSER) if email.body_html else None
        text = self._normalize(soup.get_text(separator=' ', strip=True) if soup else body)

        email_type, cancel_scope = self.detect_email_type(email.subject or '', text)
        if email_type == 'unknown':
            return None

        order_number = self._extract_order_number(email.subject or '', text)
        if not order_number:
            return None

        parsed = ParsedOrder(order_number=order_number, email_type=email_type)
        total = self._extract_total(text)
        items = self._extract_items(soup, text, total) if soup else []

        if email_type == 'confirmation':
            parsed.order_date = self._extract_date(self._ORDER_DATE, text, email.date) or email.date
            parsed.expected_delivery_date = self._extract_date(self._ARRIVES, text, email.date)
            parsed.total_amount = total
            parsed.items = items
        elif email_type == 'shipped':
            # Out-for-delivery mail is a carrier update on an order that already shipped;
            # the merge keeps the earlier shipped_date only if this one is missing, so use
            # the email date either way.
            parsed.shipped_date = email.date
            parsed.expected_delivery_date = self._extract_date(self._ARRIVES, text, email.date)
            parsed.order_date = self._extract_date(self._ORDER_DATE, text, email.date)
            parsed.items = items
        elif email_type == 'delivered':
            parsed.delivered_date = self._extract_date(self._DELIVERED_ON, text, email.date) or email.date
            parsed.order_date = self._extract_date(self._ORDER_DATE, text, email.date)
            parsed.items = items
        elif email_type == 'cancelled':
            parsed.cancel_scope = cancel_scope
            # Only matters if the confirmation was never seen (merge keeps a non-zero total)
            parsed.total_amount = total or self._cancelled_amount(text)
            parsed.items = items

        return parsed

    # --- Extraction helpers ---

    def _extract_order_number(self, subject: str, text: str) -> Optional[str]:
        m = self._ORDER_NUM_NEW.search(text) or self._ORDER_NUM_NEW.search(subject)
        if m:
            return m.group(1)
        m = self._ORDER_NUM_SUBJECT.search(subject) or self._ORDER_NUM_TEXT.search(text)
        return m.group(1) if m else None

    def _extract_total(self, text: str) -> float:
        for pattern in (self._TOTAL_NEW, self._TOTAL_OLD):
            m = pattern.search(text)
            if m:
                return self._to_float(m.group(1))
        return 0.0

    def _cancelled_amount(self, text: str) -> float:
        m = self._LINE_PRICE.search(text)
        return self._to_float(m.group(1)) if m else 0.0

    def _extract_items(self, soup: BeautifulSoup, text: str, total: float) -> List[ParsedItem]:
        items = self._legacy_items(soup)
        if not items:
            items = self._image_alt_items(soup, total)
        return items[:30]

    def _legacy_items(self, soup: BeautifulSoup) -> List[ParsedItem]:
        """Legacy template: a bold name paragraph, then "Item <sku>", "Qty n", prices."""
        items: List[ParsedItem] = []
        seen = set()
        for node in soup.find_all(string=self._ITEM_SKU):
            m = self._ITEM_SKU.search(self._normalize(str(node)))
            if not m or m.group(1) in seen:
                continue
            sku = m.group(1)

            # The name is the first paragraph of the item's own (innermost) table; qty and
            # prices sit several tables further out, so walk up until a "Qty" appears.
            name_table = node.find_parent('table')
            name = ''
            if name_table is not None:
                for p in name_table.find_all('p'):
                    t = self._normalize(p.get_text(separator=' ', strip=True))
                    if len(t) >= 5 and not self._ITEM_SKU.search(t) \
                            and not t.startswith(('Qty', '$', 'Shipping')):
                        name = t
                        break
            container, block = node.parent, ''
            for _ in range(16):
                container = container.parent if container is not None else None
                if container is None:
                    break
                block = self._normalize(container.get_text(separator=' ', strip=True))
                if self._QTY.search(block[block.find(m.group(0)):] if m.group(0) in block else ''):
                    break
            if not block:
                continue
            # Restrict qty/price parsing to the text after this sku
            tail = block[block.find(m.group(0)):] if m.group(0) in block else block
            qty_m = self._QTY.search(tail)
            qty = int(qty_m.group(1)) if qty_m else 1
            unit_m = self._UNIT_EACH.search(tail)
            if unit_m:
                unit = self._to_float(unit_m.group(1))
            else:
                line_m = self._LINE_PRICE.search(tail)
                unit = round(self._to_float(line_m.group(1)) / qty, 2) if line_m and qty else 0.0

            seen.add(sku)
            name = self._fix_name(name) or f"Sam's Club item {sku}"
            items.append(ParsedItem(
                name=name[:150],
                quantity=qty,
                unit_price=unit,
                item_type=self._categorize_item(name),
                image_url=self._nearby_image(name_table),
                sku=sku,
            ))
        return items

    def _image_alt_items(self, soup: BeautifulSoup, total: float) -> List[ParsedItem]:
        """Current template: product images with alt "quantity <n> item <name>"."""
        found: List[Tuple[str, int, str]] = []
        for img in soup.find_all('img'):
            m = self._ALT_ITEM.search(self._normalize(img.get('alt') or ''))
            if m:
                found.append((self._fix_name(m.group(2)), int(m.group(1)), (img.get('src') or '').strip()))
        if not found:
            return []
        units = sum(q for _, q, _ in found) or 1
        unit = round(total / units, 2) if total else 0.0
        return [ParsedItem(name=name[:150], quantity=qty, unit_price=unit,
                           item_type=self._categorize_item(name), image_url=src)
                for name, qty, src in found]

    @staticmethod
    def _nearby_image(container) -> str:
        node = container
        for _ in range(6):
            if node is None:
                break
            for img in node.find_all('img'):
                src = (img.get('src') or '').strip()
                if 'scene7.samsclub.com' in src or 'walmartimages.com/asr' in src:
                    return src
            node = node.parent
        return ''

    def _extract_date(self, pattern, text: str, ref: Optional[date]) -> Optional[date]:
        m = pattern.search(text)
        return self._parse_date_string(m.group(1), ref) if m else None

    @staticmethod
    def _fix_name(name: str) -> str:
        if not name:
            return ''
        name = re.sub(r'\bPok(?:e|é)?mon\b', 'Pokémon', name)
        name = re.sub(r'\bTCG(?=[A-Z][a-z])', 'TCG ', name)
        name = re.sub(r'\b(Collection|Bundle|Box|Tin|Tins|Pack|Set)(with)\b', r'\1 \2', name)
        return re.sub(r'\s+', ' ', name).strip(' -|:')

    @staticmethod
    def _normalize(text: str) -> str:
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
        """"Dec 11, 2026" / "Mon, Dec 21" (year-less dates take the year that keeps them
        near the email's own date)."""
        if not date_str:
            return None
        s = self._normalize(date_str).rstrip('.').replace(',', '')
        for fmt in ("%b %d %Y", "%B %d %Y"):
            try:
                return datetime.strptime(s, fmt).date()
            except ValueError:
                continue
        for fmt in ("%b %d", "%B %d"):
            try:
                parsed = datetime.strptime(s, fmt)
            except ValueError:
                continue
            anchor = ref or date.today()
            try:
                candidate = date(anchor.year, parsed.month, parsed.day)
                if candidate < anchor - timedelta(days=60):
                    candidate = date(anchor.year + 1, parsed.month, parsed.day)
            except ValueError:  # Feb 29 in a non-leap year
                return None
            return candidate
        return None
