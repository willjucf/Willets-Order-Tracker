"""Unwrap forwarded order emails.

When someone forwards a store email ("Fwd: Your Costco.com order N is confirmed!"), the
message's From is the forwarder and its Date is when it was forwarded. Parsers key off the
store's sender and use the email date for shipped/delivered dates, so a forward has to be
read as the original: the **innermost** forwarded header block (forwards are often nested —
Apple Mail → Gmail → this inbox) gives the real sender, subject and sent time.

Recognized header blocks:
  Gmail     "---------- Forwarded message ---------"  From / Date / Subject / To
  Apple     "Begin forwarded message:"                From / Subject / Date / To
  Outlook   "-----Original Message-----" or "From: … Sent: …"
"""
import re
from datetime import date, datetime, timedelta, timezone
from typing import Optional, Tuple

from bs4 import BeautifulSoup

try:
    import lxml  # noqa: F401
    HTML_PARSER = 'lxml'
except ImportError:
    HTML_PARSER = 'html.parser'


_FWD_SUBJECT = re.compile(r'^\s*(?:(?:fwd?|fw)\s*:\s*)+', re.IGNORECASE)
_MARKER = re.compile(
    r'-{2,}\s*Forwarded message\s*-{2,}|Begin forwarded message:|-{2,}\s*Original Message\s*-{2,}',
    re.IGNORECASE)
_FIELD = re.compile(r'^\s*(From|Date|Sent|Subject|To|Cc)\s*:\s*(.*)$', re.IGNORECASE)

_MONTHS = {m: i for i, m in enumerate(
    ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'], 1)}
_TZ_OFFSETS = {'utc': 0, 'gmt': 0, 'est': -5, 'edt': -4, 'cst': -6, 'cdt': -5,
               'mst': -7, 'mdt': -6, 'pst': -8, 'pdt': -7, 'akst': -9, 'akdt': -8, 'hst': -10}
# "December 16, 2026 at 3:18:32 PM EST" / "Wed, Dec 16, 2026 at 11:13 PM" /
# "Wednesday, December 16, 2026 11:13 PM" / "16 Dec 2026 15:18:32 -0500"
_DATE_MDY = re.compile(
    r'(?P<mon>[A-Za-z]{3,9})\.?\s+(?P<day>\d{1,2}),?\s+(?P<year>\d{4})'
    r'(?:\s*(?:at|,)?\s*(?P<h>\d{1,2}):(?P<mi>\d{2})(?::(?P<s>\d{2}))?\s*(?P<ap>[AaPp]\.?[Mm]\.?)?'
    r'\s*(?P<tz>[A-Za-z]{2,4}|[+-]\d{4})?)?')
_DATE_DMY = re.compile(
    r'(?P<day>\d{1,2})\s+(?P<mon>[A-Za-z]{3,9})\.?\s+(?P<year>\d{4})'
    r'(?:\s+(?P<h>\d{1,2}):(?P<mi>\d{2})(?::(?P<s>\d{2}))?\s*(?P<ap>[AaPp][Mm])?\s*(?P<tz>[A-Za-z]{2,4}|[+-]\d{4})?)?')


def is_forward(subject: str) -> bool:
    return bool(_FWD_SUBJECT.match(subject or ''))


def strip_forward_prefix(subject: str) -> str:
    return _FWD_SUBJECT.sub('', subject or '').strip()


def unwrap(subject: str, body_html: str, body_text: str
           ) -> Optional[Tuple[str, str, Optional[datetime], Optional[date]]]:
    """Return (original_sender, original_subject, sent_utc, sent_local_date) for a
    forwarded email, or None if it isn't one / no header block is found. ``sent_utc`` is
    naive UTC (for ordering); ``sent_local_date`` is the calendar date as the sender's
    clock showed it, matching how normal emails' dates are read."""
    if not is_forward(subject):
        return None
    text = _to_lines(body_html) if body_html else (body_text or '')
    markers = list(_MARKER.finditer(text))
    if not markers:
        return None

    # Innermost block = the last marker that is followed by a parsable From line
    for marker in reversed(markers):
        fields = _read_fields(text[marker.end():marker.end() + 1500])
        sender = fields.get('from', '')
        if not sender:
            continue
        sent_utc, sent_local = parse_forward_date(fields.get('date') or fields.get('sent') or '')
        orig_subject = strip_forward_prefix(fields.get('subject', '')) or strip_forward_prefix(subject)
        return sender, orig_subject, sent_utc, sent_local
    return None


def _to_lines(html: str) -> str:
    soup = BeautifulSoup(html, HTML_PARSER)
    for br in soup.find_all('br'):
        br.replace_with('\n')
    text = soup.get_text('\n')
    return text.replace('\xa0', ' ').replace('\u200b', '')


def _read_fields(segment: str) -> dict:
    """Header fields right after a marker. Lines may wrap ("From: Costco Orders\\n<a@b>"),
    so a non-field line continues the previous field until a blank gap ends the block."""
    fields, current, blank_run = {}, None, 0
    for raw in segment.split('\n'):
        line = raw.strip()
        if not line:
            blank_run += 1
            if fields and blank_run >= 3:
                break
            continue
        blank_run = 0
        m = _FIELD.match(line)
        if m:
            current = m.group(1).lower()
            if current in fields:       # a second From: = next (outer) block's leftovers
                break
            fields[current] = m.group(2).strip()
        elif current and len(fields[current]) < 200:
            fields[current] = (fields[current] + ' ' + line).strip()
        elif fields:
            break
    return {k: re.sub(r'\s+', ' ', v) for k, v in fields.items()}


def parse_forward_date(value: str) -> Tuple[Optional[datetime], Optional[date]]:
    """→ (naive UTC datetime, local calendar date); (None, None) if unparsable."""
    if not value:
        return None, None
    m = _DATE_MDY.search(value) or _DATE_DMY.search(value)
    if not m:
        return None, None
    mon = _MONTHS.get(m.group('mon')[:3].lower())
    if not mon:
        return None, None
    try:
        dt = datetime(int(m.group('year')), mon, int(m.group('day')))
    except ValueError:
        return None, None
    local_day = dt.date()
    if m.group('h'):
        h, mi, s = int(m.group('h')), int(m.group('mi')), int(m.group('s') or 0)
        ap = (m.group('ap') or '').lower().replace('.', '')
        if ap == 'pm' and h < 12:
            h += 12
        elif ap == 'am' and h == 12:
            h = 0
        if h > 23 or mi > 59:
            return dt, local_day
        dt = dt.replace(hour=h, minute=mi, second=s)
        tz = (m.group('tz') or '').lower()
        if tz in _TZ_OFFSETS:
            dt -= timedelta(hours=_TZ_OFFSETS[tz])
        elif re.fullmatch(r'[+-]\d{4}', tz):
            sign = 1 if tz[0] == '+' else -1
            dt -= sign * timedelta(hours=int(tz[1:3]), minutes=int(tz[3:]))
    return dt, local_day


def header_datetime_utc(value: str) -> Optional[datetime]:
    """RFC 2822 Date header → naive UTC datetime."""
    from email.utils import parsedate_to_datetime
    try:
        dt = parsedate_to_datetime(value)
    except (TypeError, ValueError, IndexError):
        return None
    if dt is None:
        return None
    if dt.tzinfo is not None:
        dt = dt.astimezone(timezone.utc).replace(tzinfo=None)
    return dt
