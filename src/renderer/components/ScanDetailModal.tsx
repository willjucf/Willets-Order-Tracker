import React, { useState, useEffect } from 'react'
import { api } from '../hooks/useApi'
import StatsBar, { stickColor } from './StatsBar'
import StoreBreakdown from './StoreBreakdown'
import { StatusLabel } from './OrdersSection'
import Modal from './ui/Modal'
import Icon from './ui/Icon'
import type { ScanDetail, Stats } from '../types'
import { fmtCount, fmtDateTime, fmtDay, fmtMoney, fmtPct, fmtRange, parseServerTimestamp } from '../utils/format'

interface ScanDetailModalProps {
  scanId: number
  onClose: () => void
  onDeleted?: () => void
}

export default function ScanDetailModal({ scanId, onClose, onDeleted }: ScanDetailModalProps) {
  const [detail, setDetail] = useState<ScanDetail | null>(null)
  const [failed, setFailed] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)

  useEffect(() => {
    api<ScanDetail>(`/api/history/${scanId}`).then(setDetail).catch(() => setFailed(true))
  }, [scanId])

  const handleDelete = async () => {
    setDeleting(true)
    try {
      await api(`/api/history/${scanId}`, { method: 'DELETE' })
      onDeleted?.()
    } catch {
      setDeleting(false)
    }
  }

  if (!detail) {
    return (
      <Modal title="Scan details" onClose={onClose} width={420}>
        <p className="muted">{failed ? 'This scan could not be loaded.' : 'Loading…'}</p>
      </Modal>
    )
  }

  // Unit counts at scan time come from the saved item breakdown
  const unitsTotal = detail.items.reduce((s, i) => s + i.totalQuantity, 0)
  const unitsCancelled = detail.items.reduce((s, i) => s + i.cancelledQuantity, 0)
  const stats: Stats = {
    total_orders: detail.totalOrders,
    confirmed: detail.totalConfirmed,
    shipped: detail.totalShipped,
    delivered: detail.totalDelivered,
    cancelled: detail.totalCancelled,
    total_spent: detail.totalSpent,
    items_active: unitsTotal - unitsCancelled,
    items_cancelled: unitsCancelled,
    stick_rate: unitsTotal ? ((unitsTotal - unitsCancelled) / unitsTotal) * 100 : 0,
  }
  const at = parseServerTimestamp(detail.scannedAt)
  const storeRows = detail.stores ?? []

  return (
    <Modal
      title={`${detail.store || 'Scan'} · ${fmtRange(detail.startDate, detail.endDate)}`}
      subtitle={`Scanned ${fmtDateTime(at)}${detail.emailUsed ? ` · ${detail.emailUsed}` : ''}`}
      onClose={onClose}
      width={980}
      locked={deleting}
      footer={confirmDelete ? (
        <>
          <span className="muted" style={{ marginRight: 'auto', alignSelf: 'center', fontSize: 12.5 }}>
            Remove this scan from history? Current results aren't affected.
          </span>
          <button className="btn btn-secondary" onClick={() => setConfirmDelete(false)} disabled={deleting}>Keep</button>
          <button className="btn btn-danger" onClick={handleDelete} disabled={deleting}>{deleting ? 'Removing…' : 'Remove scan'}</button>
        </>
      ) : (
        <>
          <button className="btn btn-ghost" onClick={() => setConfirmDelete(true)} style={{ marginRight: 'auto' }}>
            <Icon name="trash" size={15} /> Remove from history
          </button>
          <button className="btn btn-secondary" onClick={onClose}>Close</button>
        </>
      )}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <StatsBar stats={stats} />

        {storeRows.length > 1 && <StoreBreakdown rows={storeRows} />}

        {detail.items.length > 0 && (
          <div className="transparent-element">
            <div className="card-head"><div className="h-section">Items · {fmtCount(detail.items.length)}</div></div>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Item</th>
                  <th className="r">Kept</th>
                  <th className="r">Cancelled</th>
                  <th className="r">Stick</th>
                  <th className="r">Spent</th>
                </tr>
              </thead>
              <tbody>
                {detail.items.map((item, i) => {
                  const kept = item.totalQuantity - item.cancelledQuantity
                  const rate = item.totalQuantity > 0 ? (kept / item.totalQuantity) * 100 : 0
                  return (
                    <tr key={i}>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                          {item.imageUrl
                            ? <img className="thumb" style={{ width: 32, height: 32 }} src={item.imageUrl} alt=""
                                   onError={e => { (e.target as HTMLImageElement).style.visibility = 'hidden' }} />
                            : <div className="thumb empty" style={{ width: 32, height: 32 }}><Icon name="package" size={14} /></div>}
                          <span>{item.itemName}</span>
                        </div>
                      </td>
                      <td className="r strong">{fmtCount(kept)}</td>
                      <td className="r">{fmtCount(item.cancelledQuantity)}</td>
                      <td className="r">
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                          <span className="meter stick-bar-fill" style={{ width: 40, color: stickColor(rate) }}>
                            <span style={{ width: `${Math.max(rate, 2)}%` }} />
                          </span>
                          <span className="num" style={{ minWidth: 34, textAlign: 'right' }}>{fmtPct(rate)}</span>
                        </span>
                      </td>
                      <td className="r strong">{fmtMoney(item.totalSpent)}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}

        {detail.isLatest && detail.orders.length > 0 && (
          <div className="transparent-element">
            <div className="card-head"><div className="h-section">Orders · {fmtCount(detail.orders.length)}</div></div>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Status</th>
                  <th>Order</th>
                  <th>Store</th>
                  <th>Placed</th>
                  <th className="r">Total</th>
                </tr>
              </thead>
              <tbody>
                {detail.orders.map(o => (
                  <tr key={o.orderNumber}>
                    <td><StatusLabel status={o.status} /></td>
                    <td className="mono">{o.orderNumber}</td>
                    <td className="muted">{o.store ?? '—'}</td>
                    <td className="muted">{fmtDay(o.orderDate)}</td>
                    <td className="r strong">{fmtMoney(o.totalAmount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {!detail.isLatest && (
          <p className="help">Order-level detail is kept only for the most recent scan.</p>
        )}
      </div>
    </Modal>
  )
}
