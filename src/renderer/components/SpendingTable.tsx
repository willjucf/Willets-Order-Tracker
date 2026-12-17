import React, { useState } from 'react'
import type { SpendingItem } from '../types'
import { fmtCount, fmtMoney, fmtPct } from '../utils/format'
import { stickColor } from './StatsBar'
import Icon from './ui/Icon'

interface SpendingTableProps {
  items: SpendingItem[]
  /** Show which store(s) each item came from (multi-store results) */
  showStores?: boolean
  /** Rows shown before "Show all"; undefined = all */
  limit?: number
  /** Static rendering (snapshots): no toggle, just an "N more" note under the cut */
  staticRender?: boolean
}

function Thumb({ src, alt }: { src: string; alt: string }) {
  const [failed, setFailed] = useState(false)
  if (!src || failed) {
    return <div className="thumb empty"><Icon name="package" size={16} /></div>
  }
  return <img className="thumb" src={src} alt={alt} onError={() => setFailed(true)} />
}

export default function SpendingTable({ items, showStores, limit, staticRender }: SpendingTableProps) {
  const [expanded, setExpanded] = useState(false)
  const visible = limit && !expanded ? items.slice(0, limit) : items
  const hidden = items.length - visible.length

  return (
    <div className="transparent-element">
      <div className="card-head">
        <div>
          <div className="h-section">Items</div>
          <div className="sub">{fmtCount(items.length)} products · spend includes each order's tax & shipping</div>
        </div>
      </div>
      <table className="data-table">
        <thead>
          <tr>
            <th>Item</th>
            <th className="r" style={{ width: 70 }}>Kept</th>
            <th className="r" style={{ width: 84 }}>Cancelled</th>
            <th className="r" style={{ width: 110 }}>Stick</th>
            <th className="r" style={{ width: 110 }}>Spent</th>
          </tr>
        </thead>
        <tbody>
          {visible.map(item => {
            const units = item.active_quantity + item.cancelled_quantity
            return (
              <tr key={item.name}>
                <td>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
                    <Thumb src={item.image_url} alt={item.name} />
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 500, lineHeight: 1.35, overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' }}
                           title={item.name}>
                        {item.name}
                      </div>
                      {showStores && item.stores && item.stores.length > 0 && (
                        <div style={{ display: 'flex', gap: 4, marginTop: 4, flexWrap: 'wrap' }}>
                          {item.stores.map(s => <span key={s} className="tag">{s}</span>)}
                        </div>
                      )}
                    </div>
                  </div>
                </td>
                <td className="r strong">{fmtCount(item.active_quantity)}</td>
                <td className="r" style={{ color: item.cancelled_quantity ? undefined : 'var(--text-muted)' }}>
                  {fmtCount(item.cancelled_quantity)}
                </td>
                <td className="r">
                  {units > 0 ? (
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                      <span className="meter stick-bar-fill" style={{ width: 40, color: stickColor(item.stick_rate) }}>
                        <span style={{ width: `${Math.max(item.stick_rate, 2)}%` }} />
                      </span>
                      <span className="num" style={{ minWidth: 34, textAlign: 'right' }}>{fmtPct(item.stick_rate)}</span>
                    </span>
                  ) : <span className="faint">—</span>}
                </td>
                <td className="r strong">{fmtMoney(item.total_spent)}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
      {limit && items.length > limit && staticRender && (
        <div className="muted" style={{ padding: '10px 18px 14px', borderTop: '1px solid var(--hairline)', fontSize: 12.5 }}>
          + {fmtCount(hidden)} more {hidden === 1 ? 'item' : 'items'}
        </div>
      )}
      {limit && items.length > limit && !staticRender && (
        <div style={{ padding: '10px 18px 14px', borderTop: '1px solid var(--hairline)' }}>
          <button className="link-btn" onClick={() => setExpanded(e => !e)}>
            {expanded ? 'Show fewer' : `Show all ${fmtCount(items.length)} items (${fmtCount(hidden)} more)`}
          </button>
        </div>
      )}
    </div>
  )
}
