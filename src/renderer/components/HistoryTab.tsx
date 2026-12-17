import React, { useState, useEffect, useCallback } from 'react'
import { api } from '../hooks/useApi'
import ScanDetailModal from './ScanDetailModal'
import type { ScanHistory } from '../types'
import { fmtCount, fmtMoney, fmtRange, parseServerTimestamp } from '../utils/format'
import Icon from './ui/Icon'

interface HistoryTabProps {
  refreshKey?: number
}

export default function HistoryTab({ refreshKey }: HistoryTabProps) {
  const [scans, setScans] = useState<ScanHistory[] | null>(null)
  const [modalScanId, setModalScanId] = useState<number | null>(null)

  const load = useCallback(() => {
    api<ScanHistory[]>('/api/history').then(setScans).catch(() => setScans([]))
  }, [])

  useEffect(() => { load() }, [load, refreshKey])

  if (scans === null) return null

  if (scans.length === 0) {
    return (
      <div className="transparent-element">
        <div className="empty-state">
          <div className="t">No scans yet</div>
          <div className="d">Every scan you run is saved here with its totals and item breakdown.</div>
        </div>
      </div>
    )
  }

  return (
    <div className="transparent-element">
      <div className="card-head">
        <div>
          <div className="h-section">Scan history</div>
          <div className="sub">{fmtCount(scans.length)} scans · select one for its full breakdown</div>
        </div>
      </div>
      <table className="data-table">
        <thead>
          <tr>
            <th style={{ width: 150 }}>Scanned</th>
            <th>Store</th>
            <th>Order dates</th>
            <th>Account</th>
            <th className="r">Orders</th>
            <th className="r">Cancelled</th>
            <th className="r">Spent</th>
            <th style={{ width: 36 }} aria-label="Open" />
          </tr>
        </thead>
        <tbody>
          {scans.map(scan => {
            const at = parseServerTimestamp(scan.scannedAt)
            return (
              <tr key={scan.id} className="clickable" onClick={() => setModalScanId(scan.id)}
                  tabIndex={0} onKeyDown={e => { if (e.key === 'Enter') setModalScanId(scan.id) }}>
                <td>
                  <div className="num" style={{ fontWeight: 500 }}>
                    {at ? at.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '—'}
                  </div>
                  <div className="muted num" style={{ fontSize: 12 }}>
                    {at ? at.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) : ''}
                  </div>
                </td>
                <td>{scan.store || <span className="faint">—</span>}</td>
                <td className="muted" style={{ whiteSpace: 'nowrap' }}>{fmtRange(scan.startDate, scan.endDate)}</td>
                <td className="muted" style={{ maxWidth: 200 }}><div className="truncate">{scan.emailUsed || '—'}</div></td>
                <td className="r">{fmtCount(scan.totalOrders)}</td>
                <td className="r">{fmtCount(scan.totalCancelled)}</td>
                <td className="r strong">{fmtMoney(scan.totalSpent)}</td>
                <td className="r faint" style={{ paddingLeft: 0 }}><Icon name="chevron-right" size={15} /></td>
              </tr>
            )
          })}
        </tbody>
      </table>

      {modalScanId !== null && (
        <ScanDetailModal
          scanId={modalScanId}
          onClose={() => setModalScanId(null)}
          onDeleted={() => { setModalScanId(null); load() }}
        />
      )}
    </div>
  )
}
