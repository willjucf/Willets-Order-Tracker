import React, { useState, useEffect, useRef } from 'react'
import { api, getWsUrl } from '../hooks/useApi'
import { ALL_STORES } from '../types'
import type { Store, ScanProgress } from '../types'
import Select from './ui/Select'
import Icon from './ui/Icon'
import { addDays, toInputDate } from '../utils/format'

interface ScanControlsProps {
  connected: boolean
  onScanComplete: () => void
}

const PRESETS: { key: string; label: string; days: number }[] = [
  { key: '3d', label: '3D', days: 3 },
  { key: '7d', label: '7D', days: 7 },
  { key: '30d', label: '30D', days: 30 },
  { key: '90d', label: '90D', days: 90 },
  { key: '1y', label: '1Y', days: 365 },
]

const PREFS_KEY = 'scanPrefs'

function presetRange(days: number) {
  const end = new Date()
  return { start: toInputDate(addDays(end, -(days - 1))), end: toInputDate(end) }
}

function loadPrefs(): { store: string; preset: string | null; start: string; end: string } {
  const fallback = { store: ALL_STORES, preset: '3d', ...presetRange(3) }
  try {
    const saved = JSON.parse(localStorage.getItem(PREFS_KEY) || 'null')
    if (!saved) return fallback
    // A saved preset is re-anchored to today; a custom range is kept as-is.
    const p = PRESETS.find(x => x.key === saved.preset)
    return p
      ? { store: saved.store || ALL_STORES, preset: p.key, ...presetRange(p.days) }
      : { store: saved.store || ALL_STORES, preset: null, start: saved.start || fallback.start, end: saved.end || fallback.end }
  } catch {
    return fallback
  }
}

type RunState = 'idle' | 'scanning' | 'done' | 'error'

export default function ScanControls({ connected, onScanComplete }: ScanControlsProps) {
  const initial = useRef(loadPrefs()).current
  const [stores, setStores] = useState<Record<string, Store>>({})
  const [selectedStore, setSelectedStore] = useState(initial.store)
  const [preset, setPreset] = useState<string | null>(initial.preset)
  const [startDate, setStartDate] = useState(initial.start)
  const [endDate, setEndDate] = useState(initial.end)
  const [state, setState] = useState<RunState>('idle')
  const [progress, setProgress] = useState(0)
  const [statusText, setStatusText] = useState('')
  const wsRef = useRef<WebSocket | null>(null)

  useEffect(() => {
    api<Record<string, Store>>('/api/stores').then(setStores).catch(() => {})
    return () => wsRef.current?.close()
  }, [])

  useEffect(() => {
    localStorage.setItem(PREFS_KEY, JSON.stringify({ store: selectedStore, preset, start: startDate, end: endDate }))
  }, [selectedStore, preset, startDate, endDate])

  const enabledStores = Object.entries(stores).filter(([, s]) => s.enabled).map(([n]) => n)
  const disabledStores = Object.entries(stores).filter(([, s]) => !s.enabled).map(([n]) => n)

  // Drop a remembered store that's no longer scannable
  useEffect(() => {
    if (enabledStores.length && selectedStore !== ALL_STORES && !enabledStores.includes(selectedStore)) {
      setSelectedStore(ALL_STORES)
    }
  }, [enabledStores.join('|')]) // eslint-disable-line react-hooks/exhaustive-deps

  const applyPreset = (key: string) => {
    const p = PRESETS.find(x => x.key === key)
    if (!p) return
    const r = presetRange(p.days)
    setPreset(key)
    setStartDate(r.start)
    setEndDate(r.end)
  }

  const rangeInvalid = !startDate || !endDate || startDate > endDate
  const scanning = state === 'scanning'

  const handleScan = async () => {
    if (!connected || scanning || rangeInvalid) return

    setState('scanning')
    setProgress(0)
    setStatusText('Starting…')

    try {
      const { scanId } = await api<{ scanId: string }>('/api/scan/start', {
        method: 'POST',
        body: JSON.stringify({ startDate, endDate, store: selectedStore }),
      })

      const ws = new WebSocket(getWsUrl(`/ws/scan/${scanId}`))
      wsRef.current = ws
      let finished = false

      ws.onmessage = (event) => {
        const data: ScanProgress = JSON.parse(event.data)
        if (data.error) {
          finished = true
          setState('error')
          setStatusText(data.error)
          return
        }
        setStatusText(data.status)
        if (typeof data.progress === 'number') {
          setProgress(p => Math.max(p, data.progress!))
        }
        if (data.phase === 'complete') {
          finished = true
          setProgress(1)
          setState('done')
          onScanComplete()
        } else if (data.phase === 'error') {
          finished = true
          setState('error')
        }
      }

      ws.onerror = () => {
        if (finished) return
        finished = true
        setState('error')
        setStatusText('Lost connection to the scanner')
      }

      ws.onclose = () => {
        wsRef.current = null
        if (!finished) {
          setState('error')
          setStatusText('Scan ended unexpectedly')
        }
      }
    } catch (err: any) {
      setStatusText(err.message || 'Scan failed')
      setState('error')
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div className="h-section">Scan</div>

      <div className="field">
        <label className="label" htmlFor="store">Store</label>
        <Select id="store" value={selectedStore} onChange={e => setSelectedStore(e.target.value)} disabled={scanning}>
          <option value={ALL_STORES}>All stores</option>
          {enabledStores.map(name => <option key={name} value={name}>{name}</option>)}
          {disabledStores.map(name => <option key={name} value={name} disabled>{name} — coming soon</option>)}
        </Select>
      </div>

      <div className="field">
        <span className="label">Order dates</span>
        <div className="segmented" role="group" aria-label="Date presets" style={{ display: 'flex', marginBottom: 8 }}>
          {PRESETS.map(p => (
            <button
              key={p.key}
              aria-pressed={preset === p.key}
              onClick={() => applyPreset(p.key)}
              disabled={scanning}
              title={`Last ${p.days} days`}
              style={{ flex: 1 }}
            >
              {p.label}
            </button>
          ))}
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          <input
            type="date"
            aria-label="Start date"
            value={startDate}
            max={endDate || undefined}
            onChange={e => { setStartDate(e.target.value); setPreset(null) }}
            disabled={scanning}
          />
          <input
            type="date"
            aria-label="End date"
            value={endDate}
            min={startDate || undefined}
            onChange={e => { setEndDate(e.target.value); setPreset(null) }}
            disabled={scanning}
          />
        </div>
        <p className="help" style={{ marginTop: 6 }}>
          {rangeInvalid
            ? <span style={{ color: 'var(--danger)' }}>Start date must be on or before the end date.</span>
            : 'Orders placed in this range. Shipping, delivery and cancellation emails are followed up to 30 days past expected delivery.'}
        </p>
      </div>

      <button
        className="btn btn-primary btn-lg btn-block"
        onClick={handleScan}
        disabled={!connected || scanning || rangeInvalid}
        title={!connected ? 'Connect your email first' : undefined}
      >
        <Icon name="search" size={15} />
        {scanning ? 'Scanning…' : selectedStore === ALL_STORES ? 'Scan all stores' : `Scan ${selectedStore}`}
      </button>

      {!connected && state === 'idle' && (
        <p className="help" style={{ textAlign: 'center' }}>Connect your email to start scanning.</p>
      )}

      {state !== 'idle' && (
        <div aria-live="polite" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div className={`progress-bar${scanning && progress === 0 ? ' indeterminate' : ''}`}>
            <div
              className="progress-bar-fill"
              style={{
                width: `${progress * 100}%`,
                backgroundColor: state === 'error' ? 'var(--danger)' : state === 'done' ? 'var(--success)' : undefined,
              }}
            />
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 12 }}>
            <span className="truncate" style={{ color: state === 'error' ? 'var(--danger)' : 'var(--text-secondary)' }} title={statusText}>
              {statusText}
            </span>
            {scanning && <span className="num faint">{Math.round(progress * 100)}%</span>}
          </div>
        </div>
      )}
    </div>
  )
}
