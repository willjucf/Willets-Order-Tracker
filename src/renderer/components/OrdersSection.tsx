import React, { useState } from 'react'
import { api } from '../hooks/useApi'
import type { Order } from '../types'
import { fmtCount, fmtDay, fmtMoney } from '../utils/format'
import { STATUS_META } from './StatsBar'
import Icon from './ui/Icon'
import Modal from './ui/Modal'

interface OrdersSectionProps {
  orders: Order[]
  showStore?: boolean
  // Called after an order is deleted so the parent can refresh stats/spending/orders.
  onOrderDeleted?: () => void
}

const PAGE = 10

export function StatusLabel({ status }: { status: string }) {
  const meta = STATUS_META.find(s => s.key === status)
  return (
    <span className="status">
      <span className="dot" style={{ color: meta?.color ?? 'var(--text-muted)' }} />
      <span>{meta?.label ?? status}</span>
    </span>
  )
}

function timeline(o: Order): string {
  if (o.status === 'cancelled') return 'Cancelled'
  if (o.deliveredDate) return `Delivered ${fmtDay(o.deliveredDate)}`
  const parts: string[] = []
  if (o.shippedDate) parts.push(`Shipped ${fmtDay(o.shippedDate)}`)
  if (o.expectedDeliveryDate) parts.push(`Est. ${fmtDay(o.expectedDeliveryDate)}`)
  return parts.join(' · ') || '—'
}

function itemSummary(o: Order): string {
  const items = o.items ?? []
  if (!items.length) return '—'
  const first = items[0]
  const qty = first.quantity > 1 ? `${first.quantity}× ` : ''
  return items.length > 1 ? `${qty}${first.name} +${items.length - 1} more` : `${qty}${first.name}`
}

export default function OrdersSection({ orders, showStore, onOrderDeleted }: OrdersSectionProps) {
  const [shown, setShown] = useState(PAGE)
  const [showOrderNumbers, setShowOrderNumbers] = useState(true)
  const [open, setOpen] = useState<string | null>(null)
  // Order awaiting delete confirmation (drives the modal); null when closed.
  const [confirmOrder, setConfirmOrder] = useState<Order | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)

  const visible = orders.slice(0, shown)
  const colCount = showStore ? 8 : 7

  const confirmDelete = async () => {
    if (!confirmOrder) return
    setDeleting(true)
    setDeleteError(null)
    try {
      await api(`/api/orders/${encodeURIComponent(confirmOrder.orderNumber)}`, { method: 'DELETE' })
      setConfirmOrder(null)
      onOrderDeleted?.()
    } catch (err: any) {
      setDeleteError(err?.message || 'Failed to delete order')
    } finally {
      setDeleting(false)
    }
  }

  const masked = (n: string) => (showOrderNumbers ? n : '•'.repeat(Math.min(n.length, 12)))

  return (
    <div className="transparent-element">
      <div className="card-head">
        <div>
          <div className="h-section">Orders</div>
          <div className="sub">{fmtCount(orders.length)} orders · newest first</div>
        </div>
        <button className="btn btn-ghost btn-sm" onClick={() => setShowOrderNumbers(v => !v)}>
          <Icon name={showOrderNumbers ? 'eye-off' : 'eye'} size={14} />
          {showOrderNumbers ? 'Hide order numbers' : 'Show order numbers'}
        </button>
      </div>

      <table className="data-table">
        <thead>
          <tr>
            <th style={{ width: 118 }}>Status</th>
            <th>Order</th>
            {showStore && <th>Store</th>}
            <th>Items</th>
            <th style={{ width: 90 }}>Placed</th>
            <th>Progress</th>
            <th className="r" style={{ width: 96 }}>Total</th>
            <th style={{ width: 44 }} aria-label="Actions" />
          </tr>
        </thead>
        <tbody>
          {visible.map(order => {
            const isOpen = open === order.orderNumber
            const cancelled = order.status === 'cancelled'
            return (
              <React.Fragment key={order.orderNumber}>
                <tr className="clickable" onClick={() => setOpen(isOpen ? null : order.orderNumber)} aria-expanded={isOpen}>
                  <td><StatusLabel status={order.status} /></td>
                  <td>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <Icon name={isOpen ? 'chevron-down' : 'chevron-right'} size={14} style={{ color: 'var(--text-muted)' }} />
                      <span className="mono">{masked(order.orderNumber)}</span>
                    </span>
                  </td>
                  {showStore && <td className="muted" style={{ whiteSpace: 'nowrap' }}>{order.store ?? 'Unlabeled'}</td>}
                  <td style={{ maxWidth: 280 }}>
                    <div className="truncate" title={itemSummary(order)}>{itemSummary(order)}</div>
                  </td>
                  <td className="muted num" style={{ whiteSpace: 'nowrap' }}>{fmtDay(order.orderDate)}</td>
                  <td className="muted" style={{ whiteSpace: 'nowrap' }}>{timeline(order)}</td>
                  <td className="r strong" style={cancelled ? { color: 'var(--text-muted)', textDecoration: 'line-through' } : undefined}>
                    {fmtMoney(order.totalAmount)}
                  </td>
                  <td className="r" style={{ paddingLeft: 0 }}>
                    <button
                      className="btn btn-icon danger"
                      onClick={e => { e.stopPropagation(); setDeleteError(null); setConfirmOrder(order) }}
                      title="Remove from tracker"
                      aria-label={`Remove order ${order.orderNumber}`}
                    >
                      <Icon name="trash" size={15} />
                    </button>
                  </td>
                </tr>
                {isOpen && (
                  <tr>
                    <td colSpan={colCount} style={{ background: 'var(--fill-subtle)', padding: '10px 18px 12px 44px' }}>
                      {(order.items ?? []).length === 0 ? (
                        <span className="muted">No line items were found in this order's emails.</span>
                      ) : (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                          {(order.items ?? []).map((it, idx) => {
                            const cancelledQty = it.cancelledQuantity ?? 0
                            return (
                              <div key={idx} style={{ display: 'flex', alignItems: 'center', gap: 12, fontSize: 12.5 }}>
                                <span className="num muted" style={{ minWidth: 28 }}>{it.quantity}×</span>
                                <span className="truncate" style={{ flex: 1 }}>{it.name}</span>
                                {cancelledQty > 0 && (
                                  <span className="tag" style={{ color: 'var(--danger)' }}>
                                    {cancelledQty} cancelled
                                  </span>
                                )}
                                {it.sku && <span className="faint mono">#{it.sku}</span>}
                                <span className="num muted" style={{ minWidth: 80, textAlign: 'right' }}>
                                  {it.unitPrice ? `${fmtMoney(it.unitPrice)} ea` : ''}
                                </span>
                              </div>
                            )
                          })}
                        </div>
                      )}
                    </td>
                  </tr>
                )}
              </React.Fragment>
            )
          })}
        </tbody>
      </table>

      {orders.length > PAGE && (
        <div style={{ display: 'flex', gap: 16, padding: '10px 18px 14px', borderTop: '1px solid var(--hairline)' }}>
          {shown < orders.length && (
            <button className="link-btn" onClick={() => setShown(s => s + 25)}>
              Show {fmtCount(Math.min(25, orders.length - shown))} more
            </button>
          )}
          {orders.length - shown > 25 && (
            <button className="link-btn" onClick={() => setShown(orders.length)}>
              Show all {fmtCount(orders.length)}
            </button>
          )}
          {shown >= orders.length && (
            <button className="link-btn" onClick={() => setShown(PAGE)}>Show fewer</button>
          )}
        </div>
      )}

      {confirmOrder && (
        <Modal
          title="Remove this order?"
          subtitle={`${confirmOrder.store ? `${confirmOrder.store} · ` : ''}#${confirmOrder.orderNumber} · ${fmtMoney(confirmOrder.totalAmount)}`}
          onClose={() => setConfirmOrder(null)}
          locked={deleting}
          width={400}
          footer={<>
            <button className="btn btn-secondary" onClick={() => setConfirmOrder(null)} disabled={deleting}>Cancel</button>
            <button className="btn btn-danger" onClick={confirmDelete} disabled={deleting}>
              {deleting ? 'Removing…' : 'Remove order'}
            </button>
          </>}
        >
          <p className="muted" style={{ fontSize: 13 }}>
            It's removed from the current results, spending and item breakdown. Scan history isn't changed,
            and a new scan will pick the order up again.
          </p>
          {deleteError && <p style={{ color: 'var(--danger)', fontSize: 12.5, marginTop: 10 }}>{deleteError}</p>}
        </Modal>
      )}
    </div>
  )
}
