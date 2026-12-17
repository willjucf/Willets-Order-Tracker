import React from 'react'
import type { Stats, StoreBreakdownRow, SpendingItem } from '../types'
import { fmtCount, fmtMoney, fmtPct } from '../utils/format'
import { STATUS_META, stickColor } from './StatsBar'
import Icon from './ui/Icon'

/**
 * The shareable snapshot: same data as the Results view (header, totals, status mix,
 * per-store table, top items), laid out for a 1400px image instead of a dashboard.
 * Rendered off-screen by ResultsTab and captured with html2canvas, so it avoids what
 * html2canvas draws badly: no line-clamp (names are truncated here), no backdrop blur,
 * no color-mix().
 */
interface SnapshotViewProps {
  scope: string
  range: string
  username: string
  stats: Stats
  stores?: StoreBreakdownRow[]          // shown when there is more than one store
  totals?: Stats
  selectedStore?: string | null
  items?: SpendingItem[]                // already limited; undefined = totals-only mode
  hiddenItems?: number
  showItemStores?: boolean
}

const CARD: React.CSSProperties = { borderRadius: 18, padding: '28px 32px' }
const LABEL: React.CSSProperties = {
  fontSize: 13, fontWeight: 600, letterSpacing: '0.08em', textTransform: 'uppercase',
  color: 'var(--text-muted)',
}

function clip(s: string, n: number) {
  return s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s
}

function Meter({ rate, color, width, height = 8 }: { rate: number; color: string; width?: number; height?: number }) {
  return (
    <span className="meter" style={{ height, borderRadius: height / 2, color, ...(width ? { width } : { flex: 1, minWidth: 0 }) }}>
      <span style={{ width: `${Math.max(Math.min(rate, 100), 2)}%`, borderRadius: height / 2 }} />
    </span>
  )
}

function Figure({ label, value, sub, hero }: { label: string; value: string; sub?: string; hero?: boolean }) {
  return (
    <div style={{ minWidth: 0 }}>
      <div style={LABEL}>{label}</div>
      <div className="num" style={{
        fontFamily: 'var(--font-display)',
        fontSize: hero ? 76 : 44,
        fontWeight: 700,
        lineHeight: 1.05,
        letterSpacing: hero ? '-0.03em' : '-0.02em',
        marginTop: hero ? 10 : 12,
        color: 'var(--text-primary)',
      }}>
        {value}
      </div>
      {sub && <div className="muted" style={{ fontSize: 15, marginTop: hero ? 10 : 8 }}>{sub}</div>}
    </div>
  )
}

function Header({ scope, range, username }: { scope: string; range: string; username: string }) {
  return (
    <div className="transparent-element" style={{ ...CARD, display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 32 }}>
      <div style={{ minWidth: 0 }}>
        <div style={{ ...LABEL, color: 'var(--accent)' }}>Willet's Order Tracker</div>
        <div style={{ fontFamily: 'var(--font-display)', fontSize: 44, fontWeight: 700, letterSpacing: '-0.02em', lineHeight: 1.1, marginTop: 8 }}>
          {scope}
        </div>
        {range && <div className="muted" style={{ fontSize: 19, marginTop: 6 }}>{range}</div>}
      </div>
      {username && (
        <div style={{ fontFamily: 'var(--font-display)', fontSize: 30, fontWeight: 700, letterSpacing: '-0.01em', textAlign: 'right' }}>
          {username}
        </div>
      )}
    </div>
  )
}

function Totals({ stats }: { stats: Stats }) {
  const total = stats.total_orders
  const live = total - stats.cancelled
  const avg = live > 0 ? stats.total_spent / live : 0
  const kept = stats.items_active ?? 0
  const cancelledUnits = stats.items_cancelled ?? 0
  const units = kept + cancelledUnits

  return (
    <div className="transparent-element" style={{ ...CARD, padding: '32px 36px' }}>
      <div style={{ display: 'grid', gridTemplateColumns: '1.7fr 1fr 1fr 1fr', alignItems: 'end', columnGap: 36 }}>
        <Figure hero label="Total spent" value={fmtMoney(stats.total_spent)} sub="Incl. tax & shipping · excl. cancelled" />
        <Figure label="Orders" value={fmtCount(total)} sub={live > 0 ? `${fmtMoney(avg)} avg` : undefined} />
        <Figure label="Stick rate" value={units > 0 ? fmtPct(stats.stick_rate ?? 0) : '—'} sub="Units kept of ordered" />
        <Figure label="Units kept" value={fmtCount(kept)} sub={`${fmtCount(cancelledUnits)} cancelled`} />
      </div>

      <div style={{ marginTop: 30 }}>
        <div className="seg-bar" style={{ height: 14, borderRadius: 7, gap: 3 }}>
          {total > 0 && STATUS_META.filter(s => stats[s.key] > 0).map(s => (
            <span key={s.key} style={{ flexGrow: stats[s.key], flexBasis: 0, backgroundColor: s.color }} />
          ))}
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', columnGap: 32, rowGap: 8, marginTop: 16 }}>
          {STATUS_META.map(s => (
            <span key={s.key} style={{ display: 'inline-flex', alignItems: 'center', gap: 10, fontSize: 17 }}>
              <span className="dot" style={{ width: 12, height: 12, color: s.color }} />
              <span className="muted">{s.label}</span>
              <span className="num" style={{ fontWeight: 700 }}>{fmtCount(stats[s.key])}</span>
            </span>
          ))}
        </div>
      </div>
    </div>
  )
}

function Stores({ rows, totals, selected }: { rows: StoreBreakdownRow[]; totals?: Stats; selected?: string | null }) {
  const grand = rows.reduce((s, r) => s + r.total_spent, 0)
  const sum = (k: keyof StoreBreakdownRow) => rows.reduce((s, r) => s + (Number(r[k]) || 0), 0)
  const unitsA = totals?.items_active ?? sum('items_active')
  const unitsC = totals?.items_cancelled ?? sum('items_cancelled')
  const stickAll = totals?.stick_rate ?? (unitsA + unitsC ? (unitsA / (unitsA + unitsC)) * 100 : 0)

  const th: React.CSSProperties = { ...LABEL, fontSize: 12, padding: '0 0 14px', textAlign: 'right', fontWeight: 600 }
  const td: React.CSSProperties = { padding: '16px 0', fontSize: 18, textAlign: 'right' }
  const cols = '1.5fr 0.7fr 0.85fr 0.8fr 0.85fr 0.85fr 1.25fr 1.1fr 1.6fr'

  // Rule lines sit on the row (not the cells) so they run unbroken across the column gaps
  const row = (cells: React.ReactNode[], style: React.CSSProperties, key: string,
               opts: { rule?: string; highlight?: boolean } = {}) => (
    <div key={key} style={{
      display: 'grid', gridTemplateColumns: cols, columnGap: 18, alignItems: 'center',
      ...(opts.rule ? { borderTop: opts.rule } : {}),
      ...(opts.highlight ? { background: 'rgba(var(--accent-rgb), 0.10)', margin: '0 -16px', padding: '0 16px', borderRadius: 10 } : {}),
    }}>
      {cells.map((c, i) => <div key={i} className="num" style={{ ...style, minWidth: 0, ...(i === 0 ? { textAlign: 'left' } : {}) }}>{c}</div>)}
    </div>
  )

  return (
    <div className="transparent-element" style={CARD}>
      <div style={{ fontFamily: 'var(--font-display)', fontSize: 24, fontWeight: 700, marginBottom: 20 }}>By store</div>
      {row(['Store', 'Orders', 'Confirmed', 'Shipped', 'Delivered', 'Cancelled', 'Stick', 'Spent', 'Share of spend'],
        th, 'head')}
      {rows.map(r => {
        const share = grand > 0 ? (r.total_spent / grand) * 100 : 0
        const units = (r.items_active ?? 0) + (r.items_cancelled ?? 0)
        return row([
          <span style={{ fontWeight: 700 }}>{r.store}</span>,
          fmtCount(r.total_orders),
          fmtCount(r.confirmed),
          fmtCount(r.shipped),
          fmtCount(r.delivered),
          fmtCount(r.cancelled),
          units ? (
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10, justifyContent: 'flex-end' }}>
              <Meter rate={r.stick_rate ?? 0} color={stickColor(r.stick_rate ?? 0)} width={56} />
              <span style={{ minWidth: 52 }}>{fmtPct(r.stick_rate ?? 0)}</span>
            </span>
          ) : <span className="faint">—</span>,
          <span style={{ fontWeight: 700 }}>{fmtMoney(r.total_spent)}</span>,
          <span style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Meter rate={share} color="var(--accent)" />
            <span className="muted" style={{ fontSize: 15, minWidth: 44, textAlign: 'right' }}>{fmtPct(share)}</span>
          </span>,
        ], td, r.store, { rule: '1px solid var(--hairline)', highlight: selected === r.store })
      })}
      {rows.length > 1 && row([
        'All stores',
        fmtCount(sum('total_orders')),
        fmtCount(sum('confirmed')),
        fmtCount(sum('shipped')),
        fmtCount(sum('delivered')),
        fmtCount(sum('cancelled')),
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10, justifyContent: 'flex-end' }}>
          <Meter rate={stickAll} color={stickColor(stickAll)} width={56} />
          <span style={{ minWidth: 52 }}>{fmtPct(stickAll)}</span>
        </span>,
        fmtMoney(grand),
        '',
      ], { ...td, fontWeight: 700 }, 'total', { rule: '2px solid var(--hairline-strong)' })}
    </div>
  )
}

function ItemTile({ item, showStores }: { item: SpendingItem; showStores?: boolean }) {
  const units = item.active_quantity + item.cancelled_quantity
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 16, padding: '14px 0', borderTop: '1px solid var(--hairline)', minWidth: 0 }}>
      {item.image_url
        ? <img className="thumb" src={item.image_url} alt="" style={{ width: 60, height: 60, borderRadius: 10 }} />
        : <div className="thumb empty" style={{ width: 60, height: 60, borderRadius: 10 }}><Icon name="package" size={24} /></div>}
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 16, fontWeight: 600, lineHeight: 1.35 }}>{clip(item.name, 64)}</div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 6, fontSize: 14 }}>
          {showStores && item.stores?.map(s => <span key={s} className="tag" style={{ height: 22, fontSize: 12, padding: '0 8px' }}>{s}</span>)}
          <span className="muted num">
            {fmtCount(item.active_quantity)} kept{item.cancelled_quantity ? ` · ${fmtCount(item.cancelled_quantity)} cancelled` : ''}
          </span>
        </div>
      </div>
      <div style={{ textAlign: 'right', flexShrink: 0 }}>
        <div className="num" style={{ fontSize: 19, fontWeight: 700 }}>{fmtMoney(item.total_spent)}</div>
        {units > 0 && (
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, marginTop: 8 }}>
            <Meter rate={item.stick_rate} color={stickColor(item.stick_rate)} width={44} height={6} />
            <span className="num muted" style={{ fontSize: 13, minWidth: 38 }}>{fmtPct(item.stick_rate)}</span>
          </div>
        )}
      </div>
    </div>
  )
}

function Items({ items, hidden, showStores }: { items: SpendingItem[]; hidden: number; showStores?: boolean }) {
  // Two columns, filled top-to-bottom so the ranking reads down the left column first
  const half = Math.ceil(items.length / 2)
  const columns = [items.slice(0, half), items.slice(half)]
  return (
    <div className="transparent-element" style={CARD}>
      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', marginBottom: 8 }}>
        <div style={{ fontFamily: 'var(--font-display)', fontSize: 24, fontWeight: 700 }}>Top items</div>
        <div className="muted" style={{ fontSize: 15 }}>Spend includes each order's tax & shipping</div>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', columnGap: 40 }}>
        {columns.map((col, i) => (
          <div key={i} style={{ minWidth: 0 }}>
            {col.map(item => <ItemTile key={item.name} item={item} showStores={showStores} />)}
          </div>
        ))}
      </div>
      {hidden > 0 && (
        <div className="muted" style={{ fontSize: 15, paddingTop: 16, borderTop: '1px solid var(--hairline)' }}>
          + {fmtCount(hidden)} more {hidden === 1 ? 'item' : 'items'}
        </div>
      )}
    </div>
  )
}

export default function SnapshotView({
  scope, range, username, stats, stores, totals, selectedStore, items, hiddenItems = 0, showItemStores,
}: SnapshotViewProps) {
  return (
    <>
      <Header scope={scope} range={range} username={username} />
      <Totals stats={stats} />
      {stores && stores.length > 1 && <Stores rows={stores} totals={totals} selected={selectedStore} />}
      {items && items.length > 0 && <Items items={items} hidden={hiddenItems} showStores={showItemStores} />}
    </>
  )
}
