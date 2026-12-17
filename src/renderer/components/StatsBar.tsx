import React from 'react'
import type { Stats } from '../types'
import { fmtCount, fmtMoney, fmtPct } from '../utils/format'

interface StatsBarProps {
  stats: Stats
}

export const STATUS_META: { key: 'confirmed' | 'shipped' | 'delivered' | 'cancelled'; label: string; color: string }[] = [
  { key: 'confirmed', label: 'Confirmed', color: 'var(--stat-confirmed)' },
  { key: 'shipped', label: 'Shipped', color: 'var(--stat-shipped)' },
  { key: 'delivered', label: 'Delivered', color: 'var(--stat-delivered)' },
  { key: 'cancelled', label: 'Cancelled', color: 'var(--stat-cancelled)' },
]

export function stickColor(rate: number): string {
  if (rate >= 80) return 'var(--success)'
  if (rate >= 50) return 'var(--yellow)'
  return 'var(--danger)'
}

function Tile({ label, value, sub, hero, first }: { label: string; value: string; sub?: string; hero?: boolean; first?: boolean }) {
  return (
    <div style={{
      padding: first ? '0 18px 0 0' : '0 18px',
      borderLeft: first ? undefined : '1px solid var(--hairline)',
      minWidth: 0,
    }}>
      <div className="muted" style={{ fontSize: 12, marginBottom: 4 }}>{label}</div>
      <div className="num" style={{
        fontFamily: 'var(--font-display)',
        fontSize: hero ? 28 : 22,
        fontWeight: 600,
        lineHeight: 1.1,
        letterSpacing: '-0.01em',
      }}>
        {value}
      </div>
      {sub && <div className="faint num truncate" style={{ fontSize: 12, marginTop: 4 }}>{sub}</div>}
    </div>
  )
}

/** Headline numbers + order-status distribution, in one card. */
export default function StatsBar({ stats }: StatsBarProps) {
  const live = stats.total_orders - stats.cancelled
  const avg = live > 0 ? stats.total_spent / live : 0
  const kept = stats.items_active ?? 0
  const cancelledUnits = stats.items_cancelled ?? 0
  const stick = stats.stick_rate ?? 0
  const total = stats.total_orders

  return (
    <div className="transparent-element" style={{ padding: '16px 18px' }}>
      <div style={{ display: 'grid', gridTemplateColumns: '1.3fr 1fr 1fr 1fr' }}>
        <Tile first hero label="Total spent" value={fmtMoney(stats.total_spent)} sub="Incl. tax & shipping · excl. cancelled" />
        <Tile label="Orders" value={fmtCount(total)} sub={live > 0 ? `${fmtMoney(avg)} avg` : undefined} />
        <Tile label="Stick rate" value={kept + cancelledUnits > 0 ? fmtPct(stick) : '—'} sub="Units kept of units ordered" />
        <Tile label="Units kept" value={fmtCount(kept)} sub={`${fmtCount(cancelledUnits)} cancelled`} />
      </div>

      <div style={{ marginTop: 16 }}>
        <div className={`seg-bar${total ? '' : ' is-empty'}`} role="img"
             aria-label={STATUS_META.map(s => `${s.label} ${stats[s.key]}`).join(', ')}>
          {total > 0 && STATUS_META.filter(s => stats[s.key] > 0).map(s => (
            <span
              key={s.key}
              title={`${s.label} · ${fmtCount(stats[s.key])} (${fmtPct((stats[s.key] / total) * 100)})`}
              style={{ flexGrow: stats[s.key], flexBasis: 0, backgroundColor: s.color }}
            />
          ))}
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', columnGap: 20, rowGap: 4, marginTop: 10 }}>
          {STATUS_META.map(s => (
            <span key={s.key} className="status">
              <span className="dot" style={{ color: s.color }} />
              <span className="muted">{s.label}</span>
              <span className="num" style={{ fontWeight: 600 }}>{fmtCount(stats[s.key])}</span>
            </span>
          ))}
        </div>
      </div>
    </div>
  )
}
