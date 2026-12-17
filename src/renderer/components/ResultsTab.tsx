import React, { useEffect, useState, useRef, useCallback } from 'react'
import { createPortal } from 'react-dom'
import html2canvas from 'html2canvas'
import { buildAnimatedGif, buildGifStillPng, isGifPath } from '../utils/gifSnapshot'
import { api, getBackgroundUrl } from '../hooks/useApi'
import StatsBar from './StatsBar'
import StoreBreakdown from './StoreBreakdown'
import SpendingTable from './SpendingTable'
import OrdersSection from './OrdersSection'
import SnapshotView from './SnapshotView'
import Icon from './ui/Icon'
import Modal from './ui/Modal'
import { ALL_STORES } from '../types'
import type { Stats, SpendingItem, Order, Breakdown } from '../types'
import { fmtDateTime, fmtRange, parseServerTimestamp } from '../utils/format'

interface ResultsTabProps {
  refreshKey: number
  username: string
  backgroundPath?: string | null
}

/** full = totals + stores + items · items = totals + items · breakdown = totals + stores */
type SnapshotMode = 'full' | 'items' | 'breakdown'

/** Items shown in a 'full' / 'items' snapshot (two columns) */
const SNAPSHOT_ITEMS = 24

interface PendingSnapshot {
  url: string
  ext: 'png' | 'gif'
  copied: boolean
}

function SnapshotMenu({ onPick, disabled, multiStore }: { onPick: (m: SnapshotMode) => void; disabled?: boolean; multiStore: boolean }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false) }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey) }
  }, [open])

  const pick = (m: SnapshotMode) => { setOpen(false); onPick(m) }

  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <button className="btn btn-secondary" onClick={() => setOpen(o => !o)} disabled={disabled} aria-haspopup="menu" aria-expanded={open}>
        <Icon name="camera" size={15} />
        Snapshot
        <Icon name="chevron-down" size={13} style={{ marginLeft: -2, opacity: 0.7 }} />
      </button>
      {open && (
        <div className="menu" role="menu" style={{ right: 0, top: 'calc(100% + 6px)' }}>
          <button className="menu-item" role="menuitem" onClick={() => pick('full')}>
            <span className="t">Full results</span>
            <span className="d">Totals{multiStore ? ', every store' : ''} and your top {SNAPSHOT_ITEMS} items</span>
          </button>
          {multiStore && (
            <button className="menu-item" role="menuitem" onClick={() => pick('items')}>
              <span className="t">Totals & items</span>
              <span className="d">Totals and your top {SNAPSHOT_ITEMS} items, no store table</span>
            </button>
          )}
          <button className="menu-item" role="menuitem" onClick={() => pick('breakdown')}>
            <span className="t">{multiStore ? 'Store breakdown' : 'Totals only'}</span>
            <span className="d">{multiStore ? 'Totals and per-store numbers, no item list' : 'Headline numbers, no item list'}</span>
          </button>
        </div>
      )}
    </div>
  )
}

/** Resolve once every <img> inside `root` has loaded or failed (max ~3s). */
function waitForImages(root: HTMLElement | null): Promise<void> {
  if (!root) return Promise.resolve()
  const imgs = Array.from(root.querySelectorAll('img')).filter(i => !i.complete)
  if (!imgs.length) return Promise.resolve()
  return Promise.race([
    Promise.all(imgs.map(i => new Promise<void>(r => { i.onload = i.onerror = () => r() }))).then(() => {}),
    new Promise<void>(r => setTimeout(r, 3000)),
  ])
}

export default function ResultsTab({ refreshKey, username, backgroundPath }: ResultsTabProps) {
  const [breakdown, setBreakdown] = useState<Breakdown | null>(null)
  const [storeFilter, setStoreFilter] = useState<string | null>(null)
  const [stats, setStats] = useState<Stats | null>(null)
  const [spending, setSpending] = useState<SpendingItem[]>([])
  const [orders, setOrders] = useState<Order[]>([])
  const [loaded, setLoaded] = useState(false)

  const [capturing, setCapturing] = useState(false)
  const [snapshotMode, setSnapshotMode] = useState<SnapshotMode>('full')
  const [gifBusy, setGifBusy] = useState(false)
  const [pending, setPending] = useState<PendingSnapshot | null>(null)
  const [captureError, setCaptureError] = useState<string | null>(null)

  const contentRef = useRef<HTMLDivElement>(null)
  // Fixed output width of the snapshot canvas
  const captureWidthRef = useRef<number>(1400)
  // Data URL of the bg image so html2canvas never needs to re-fetch it
  const bgDataUrlRef = useRef<string | null>(null)
  // True while capturing over an animated GIF (foreground kept transparent so the GIF
  // frames can be composited behind it afterwards)
  const isGifCaptureRef = useRef<boolean>(false)

  const bgFilename = backgroundPath ? backgroundPath.split(/[\\/]/).pop() : null
  const bgUrl = getBackgroundUrl(backgroundPath ?? null)

  // New scan → back to the unfiltered view
  useEffect(() => { setStoreFilter(null) }, [refreshKey])

  const loadData = useCallback(() => {
    const q = storeFilter ? `?store=${encodeURIComponent(storeFilter)}` : ''
    Promise.all([
      api<Breakdown>('/api/breakdown').then(setBreakdown),
      api<Stats>(`/api/stats${q}`).then(setStats),
      api<SpendingItem[]>(`/api/spending${q}`).then(setSpending),
      api<Order[]>(`/api/orders${q}`).then(setOrders),
    ]).catch(() => {}).finally(() => setLoaded(true))
  }, [storeFilter])

  useEffect(() => { loadData() }, [refreshKey, loadData])

  const stores = breakdown?.stores ?? []
  const multiStore = stores.length > 1
  const scan = breakdown?.scan ?? null
  const scopeLabel = scan?.store || (stores.length === 1 ? stores[0].store : multiStore ? ALL_STORES : 'Results')
  const rangeLabel = scan ? fmtRange(scan.startDate, scan.endDate) : ''
  const scannedAt = parseServerTimestamp(scan?.scannedAt)
  const hasResults = !!breakdown && breakdown.totals.total_orders > 0

  const handleCapture = useCallback(async (mode: SnapshotMode) => {
    if (capturing) return
    setCaptureError(null)
    setSnapshotMode(mode)

    // Animated GIF background → capture a transparent foreground and composite it over
    // the GIF's frames afterwards. Skip the still-image data-URL path so the GIF area is
    // left transparent during html2canvas.
    const isGif = !!bgUrl && isGifPath(bgFilename)
    isGifCaptureRef.current = isGif
    captureWidthRef.current = 1400

    if (bgUrl && !isGif) {
      const img = new Image()
      img.crossOrigin = 'anonymous'
      await new Promise<void>(resolve => {
        img.onload = () => resolve()
        img.onerror = () => resolve()
        img.src = bgUrl
      })
      try {
        const offscreen = document.createElement('canvas')
        offscreen.width = img.naturalWidth
        offscreen.height = img.naturalHeight
        offscreen.getContext('2d')?.drawImage(img, 0, 0)
        bgDataUrlRef.current = offscreen.toDataURL('image/jpeg', 0.9)
      } catch {
        bgDataUrlRef.current = bgUrl // fall back to the URL if canvas conversion fails
      }
    } else {
      bgDataUrlRef.current = null
    }

    setCapturing(true)
    // Let React mount the off-screen snapshot copy, and its thumbnails load
    await new Promise(r => setTimeout(r, 150))
    await waitForImages(contentRef.current)

    try {
      const el = contentRef.current
      if (!el) throw new Error('snapshot view did not mount')
      const canvas = await html2canvas(el, {
        scale: 2,
        useCORS: true,
        backgroundColor: (bgDataUrlRef.current || isGifCaptureRef.current)
          ? null
          : (getComputedStyle(document.documentElement).getPropertyValue('--bg-primary').trim() || '#121212'),
        logging: false,
        windowWidth: el.scrollWidth,
        windowHeight: el.scrollHeight,
      })

      const finishPng = (blob: Blob) => new Promise<void>(async resolve => {
        let copied = false
        try {
          await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
          copied = true
        } catch {}
        setPending({ url: URL.createObjectURL(blob), ext: 'png', copied })
        resolve()
      })

      const toPngBlob = () => new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'))

      if (isGifCaptureRef.current && bgUrl) {
        setGifBusy(true)
        try {
          const blob = await buildAnimatedGif(canvas, bgUrl)
          // Browsers only accept PNG on the clipboard, so GIFs are save-only.
          setPending({ url: URL.createObjectURL(blob), ext: 'gif', copied: false })
        } catch (gifErr) {
          // Animated encode failed — fall back to a still PNG composited over the GIF's
          // first frame, so the snapshot never comes out with a missing background.
          console.error('GIF build failed, falling back to still PNG:', gifErr)
          try {
            await finishPng(await buildGifStillPng(canvas, bgUrl))
          } catch (stillErr) {
            console.error('Still fallback failed too:', stillErr)
            const b = await toPngBlob()
            if (b) await finishPng(b)
          }
        } finally {
          setGifBusy(false)
        }
      } else {
        const b = await toPngBlob()
        if (b) await finishPng(b)
      }
    } catch (err) {
      console.error('Capture failed:', err)
      setCaptureError('The snapshot could not be created. Try again, or switch to a still background image.')
    } finally {
      setCapturing(false)
    }
  }, [capturing, bgUrl, bgFilename])

  const discardPending = useCallback(() => {
    if (pending) URL.revokeObjectURL(pending.url)
    setPending(null)
  }, [pending])

  const savePending = useCallback(() => {
    if (!pending) return
    const a = document.createElement('a')
    a.href = pending.url
    const scope = (storeFilter || scopeLabel).toLowerCase().replace(/[^a-z0-9]+/g, '-')
    a.download = `order-tracker-${scope}-${new Date().toISOString().slice(0, 10)}.${pending.ext}`
    a.click()
    discardPending()
  }, [pending, discardPending, storeFilter, scopeLabel])

  const withBg = !!(bgDataUrlRef.current || isGifCaptureRef.current)
  // The snapshot is rendered as a separate copy, off-screen and at a fixed width, so
  // the live view never reflows while a capture runs.
  const captureStyle: React.CSSProperties = {
    position: 'fixed',
    left: -20000,
    top: 0,
    display: 'flex',
    flexDirection: 'column',
    gap: 20,
    width: `${captureWidthRef.current}px`,
    padding: withBg ? '56px 64px' : '48px 52px',
    ...(bgDataUrlRef.current ? {
      backgroundImage: `url(${bgDataUrlRef.current})`,
      backgroundSize: 'cover',
      backgroundPosition: 'center',
      backgroundRepeat: 'no-repeat',
    } : {}),
  }

  if (loaded && !hasResults) {
    return (
      <div className="transparent-element">
        <div className="empty-state">
          <div className="t">No results yet</div>
          <div className="d">
            Connect your email, choose a store — or <b>All stores</b> for a cross-site breakdown — and a date range, then scan.
          </div>
        </div>
      </div>
    )
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {/* Toolbar: what these results are + filter + snapshot (never captured) */}
      {breakdown && (
        // z-index: cards with backdrop-filter are stacking contexts; keep the snapshot
        // menu above the cards that follow.
        <div className="transparent-element" style={{ position: 'relative', zIndex: 5 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, padding: '12px 14px 12px 18px' }}>
            <div style={{ minWidth: 0 }}>
              <div className="truncate" style={{ fontSize: 15, fontWeight: 600 }}>
                {scopeLabel}
                {rangeLabel && <span className="muted" style={{ fontWeight: 400 }}> · {rangeLabel}</span>}
              </div>
              {scannedAt && <div className="muted" style={{ fontSize: 12, marginTop: 1 }}>Scanned {fmtDateTime(scannedAt)}</div>}
            </div>
            <SnapshotMenu onPick={handleCapture} disabled={capturing || gifBusy || !stats} multiStore={multiStore} />
          </div>
          {multiStore && (
            <div style={{ padding: '10px 18px 12px', borderTop: '1px solid var(--hairline)', display: 'flex', alignItems: 'center', gap: 12 }}>
              <span className="muted" style={{ fontSize: 12 }}>Showing</span>
              <div className="segmented" role="group" aria-label="Filter by store">
                <button aria-pressed={storeFilter === null} onClick={() => setStoreFilter(null)}>All stores</button>
                {stores.map(s => (
                  <button key={s.store} aria-pressed={storeFilter === s.store} onClick={() => setStoreFilter(s.store)}>
                    {s.store}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {captureError && (
        <div className="transparent-element" role="alert" style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px', color: 'var(--danger)' }}>
          <Icon name="alert" size={15} />
          <span style={{ flex: 1, fontSize: 12.5 }}>{captureError}</span>
          <button className="btn btn-icon" onClick={() => setCaptureError(null)} aria-label="Dismiss"><Icon name="x" size={14} /></button>
        </div>
      )}

      {/* Live view */}
      {stats && <StatsBar stats={stats} />}

      {multiStore && breakdown && (
        <StoreBreakdown
          rows={stores}
          totals={breakdown.totals}
          selected={storeFilter}
          onSelect={setStoreFilter}
          subtitle="Click a store to filter the numbers above and the lists below"
        />
      )}

      {spending.length > 0 && (
        <SpendingTable items={spending} showStores={multiStore && !storeFilter} limit={15} />
      )}

      {/* Snapshot copy: header row + stats + breakdown (+ all items in 'full' mode) */}
      {capturing && createPortal(
        <div
          ref={contentRef}
          className={`snapshot-root${withBg ? ' right-panel has-background' : ''}`}
          style={captureStyle}
          aria-hidden="true"
        >
          {stats && (
            <SnapshotView
              scope={storeFilter || scopeLabel}
              range={rangeLabel}
              username={username}
              stats={stats}
              stores={multiStore && snapshotMode !== 'items' ? stores : undefined}
              totals={breakdown?.totals}
              selectedStore={storeFilter}
              items={snapshotMode !== 'breakdown' ? spending.slice(0, SNAPSHOT_ITEMS) : undefined}
              hiddenItems={snapshotMode !== 'breakdown' ? Math.max(0, spending.length - SNAPSHOT_ITEMS) : 0}
              showItemStores={multiStore && !storeFilter}
            />
          )}
        </div>,
        document.body,
      )}

      {orders.length > 0 && (
        <OrdersSection orders={orders} showStore={multiStore && !storeFilter} onOrderDeleted={loadData} />
      )}

      {gifBusy && (
        <Modal title="Rendering animated GIF…" subtitle="Compositing your results over each frame. This can take a few seconds." onClose={() => {}} locked width={380}>
          <div className="progress-bar indeterminate" style={{ marginTop: 6 }}><div className="progress-bar-fill" /></div>
        </Modal>
      )}

      {pending && (
        <Modal
          title={pending.ext === 'gif' ? 'Animated GIF ready' : pending.copied ? 'Copied to clipboard' : 'Snapshot ready'}
          subtitle={pending.ext === 'gif'
            ? 'GIFs can’t go on the clipboard — save it to share.'
            : pending.copied ? 'Paste it anywhere, or save a copy to your PC.' : 'Save it to your PC to share.'}
          onClose={discardPending}
          width={640}
          footer={<>
            <button className="btn btn-secondary" onClick={discardPending}>{pending.copied ? 'Done' : 'Discard'}</button>
            <button className="btn btn-primary" onClick={savePending}>
              <Icon name="download" size={15} />
              Save {pending.ext.toUpperCase()}
            </button>
          </>}
        >
          <div style={{ borderRadius: 'var(--radius)', overflow: 'hidden', border: '1px solid var(--hairline)', background: 'var(--bg-primary)' }}>
            <img src={pending.url} alt="Snapshot preview" style={{ width: '100%', maxHeight: '52vh', objectFit: 'contain' }} />
          </div>
        </Modal>
      )}
    </div>
  )
}
