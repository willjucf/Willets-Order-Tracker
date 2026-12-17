import React from 'react'
import type { Stats, StoreBreakdownRow } from '../types'
import { fmtCount, fmtMoney, fmtPct } from '../utils/format'
import { stickColor } from './StatsBar'

interface StoreBreakdownProps {
  rows: StoreBreakdownRow[]
  totals?: Stats
  /** Highlighted store (the active filter), if any */
  selected?: string | null
  onSelect?: (store: string | null) => void
  title?: string
  subtitle?: string
}

function StickCell({ rate, units }: { rate: number; units: number }) {
  if (!units) return <span className="faint">—</span>
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, justifyContent: 'flex-end' }}>
      <span className="meter stick-bar-fill" style={{ width: 36, color: stickColor(rate) }}>
        <span style={{ width: `${Math.max(rate, 2)}%` }} />
      </span>
      <span className="num" style={{ minWidth: 34, textAlign: 'right' }}>{fmtPct(rate)}</span>
    </span>
  )
}

/** Per-store totals over the scanned range, ranked by spend. */
export default function StoreBreakdown({ rows, totals, selected, onSelect, title = 'By store', subtitle }: StoreBreakdownProps) {
  const grand = rows.reduce((s, r) => s + r.total_spent, 0)
  const sum = (k: keyof StoreBreakdownRow) => rows.reduce((s, r) => s + (Number(r[k]) || 0), 0)
  const unitsActive = totals?.items_active ?? sum('items_active')
  const unitsCancelled = totals?.items_cancelled ?? sum('items_cancelled')
  const totalStick = totals?.stick_rate ?? (unitsActive + unitsCancelled ? (unitsActive / (unitsActive + unitsCancelled)) * 100 : 0)

  return (
    <div className="transparent-element">
      <div className="card-head">
        <div>
          <div className="h-section">{title}</div>
          {subtitle && <div className="sub">{subtitle}</div>}
        </div>
      </div>
      <table className="data-table">
        <thead>
          <tr>
            <th>Store</th>
            <th className="r">Orders</th>
            <th className="r">Confirmed</th>
            <th className="r">Shipped</th>
            <th className="r">Delivered</th>
            <th className="r">Cancelled</th>
            <th className="r">Stick</th>
            <th className="r">Spent</th>
            <th style={{ width: 150 }}>Share of spend</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(r => {
            const share = grand > 0 ? (r.total_spent / grand) * 100 : 0
            const isSel = selected === r.store
            return (
              <tr
                key={r.store}
                className={`${onSelect ? 'clickable' : ''}${isSel ? ' selected' : ''}`}
                onClick={onSelect ? () => onSelect(isSel ? null : r.store) : undefined}
                title={onSelect ? (isSel ? 'Show all stores' : `Show only ${r.store}`) : undefined}
              >
                <td className="strong">{r.store}</td>
                <td className="r">{fmtCount(r.total_orders)}</td>
                <td className="r">{fmtCount(r.confirmed)}</td>
                <td className="r">{fmtCount(r.shipped)}</td>
                <td className="r">{fmtCount(r.delivered)}</td>
                <td className="r">{fmtCount(r.cancelled)}</td>
                <td className="r">
                  <StickCell rate={r.stick_rate ?? 0} units={(r.items_active ?? 0) + (r.items_cancelled ?? 0)} />
                </td>
                <td className="r strong">{fmtMoney(r.total_spent)}</td>
                <td>
                  <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span className="meter" style={{ flex: 1, color: 'var(--accent)' }}>
                      <span style={{ width: `${share}%` }} />
                    </span>
                    <span className="num muted" style={{ fontSize: 12, minWidth: 32, textAlign: 'right' }}>{fmtPct(share)}</span>
                  </span>
                </td>
              </tr>
            )
          })}
        </tbody>
        {rows.length > 1 && (
          <tfoot>
            <tr>
              <td>All stores</td>
              <td className="r">{fmtCount(sum('total_orders'))}</td>
              <td className="r">{fmtCount(sum('confirmed'))}</td>
              <td className="r">{fmtCount(sum('shipped'))}</td>
              <td className="r">{fmtCount(sum('delivered'))}</td>
              <td className="r">{fmtCount(sum('cancelled'))}</td>
              <td className="r"><StickCell rate={totalStick} units={unitsActive + unitsCancelled} /></td>
              <td className="r">{fmtMoney(grand)}</td>
              <td />
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  )
}
