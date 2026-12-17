import React, { useRef, useState } from 'react'
import { api, getBackgroundUrl } from '../hooks/useApi'
import type { ThemeName } from '../hooks/useTheme'
import Icon from './ui/Icon'

interface ThemesTabProps {
  themeCtx: {
    theme: ThemeName
    setTheme: (t: ThemeName) => void
    panelOpacity: number
    setPanelOpacity: (o: number) => void
  }
  backgroundPath: string | null
  onBackgroundChange: (path: string | null) => void
  username: string
  onUsernameChange: (name: string) => void
}

// [page, card, raised, accent] — mirrors the theme files for the previews
const THEMES: { key: ThemeName; label: string; colors: [string, string, string, string] }[] = [
  { key: 'dark', label: 'Dark', colors: ['#121212', '#1e1e1e', '#2d2d2d', '#e94560'] },
  { key: 'light', label: 'Light', colors: ['#f5f5f5', '#ffffff', '#e8e8e8', '#e94560'] },
  { key: 'blue', label: 'Blue', colors: ['#1a1a2e', '#16213e', '#0f3460', '#e94560'] },
  { key: 'red', label: 'Red', colors: ['#1a0a0a', '#2a1215', '#3d1a1e', '#ef4444'] },
  { key: 'purple', label: 'Purple', colors: ['#120e1a', '#1e1730', '#2d2248', '#a855f7'] },
  { key: 'green', label: 'Green', colors: ['#0a1a0e', '#122a18', '#1a3d22', '#22c55e'] },
  { key: 'rose', label: 'Rosé', colors: ['#1a0e14', '#2a1522', '#3d1e32', '#f43f5e'] },
  { key: 'nord', label: 'Nord', colors: ['#2e3440', '#3b4252', '#434c5e', '#88c0d0'] },
  { key: 'midnight', label: 'Midnight', colors: ['#0a0a14', '#10101e', '#18182a', '#6366f1'] },
  { key: 'sunset', label: 'Sunset', colors: ['#1a120e', '#2a1c15', '#3d281e', '#f97316'] },
]

function Row({ title, desc, children, last }: { title: string; desc?: React.ReactNode; children: React.ReactNode; last?: boolean }) {
  return (
    <div style={{
      display: 'grid',
      gridTemplateColumns: '220px minmax(0, 1fr)',
      gap: 24,
      padding: '18px 18px',
      borderBottom: last ? undefined : '1px solid var(--hairline)',
    }}>
      <div>
        <div style={{ fontWeight: 600 }}>{title}</div>
        {desc && <div className="muted" style={{ fontSize: 12, marginTop: 3, lineHeight: 1.45 }}>{desc}</div>}
      </div>
      <div style={{ minWidth: 0 }}>{children}</div>
    </div>
  )
}

function ThemePreview({ colors }: { colors: [string, string, string, string] }) {
  const [page, card, raised, accent] = colors
  return (
    <div style={{ background: page, borderRadius: 6, padding: 6, height: 54, display: 'flex', gap: 4 }}>
      <div style={{ width: 18, background: card, borderRadius: 3 }} />
      <div style={{ flex: 1, background: card, borderRadius: 3, padding: 5, display: 'flex', flexDirection: 'column', gap: 4 }}>
        <div style={{ height: 4, width: '55%', background: raised, borderRadius: 2 }} />
        <div style={{ height: 4, width: '80%', background: raised, borderRadius: 2 }} />
        <div style={{ marginTop: 'auto', height: 5, width: 22, background: accent, borderRadius: 2 }} />
      </div>
    </div>
  )
}

export default function ThemesTab({ themeCtx, backgroundPath, onBackgroundChange, username, onUsernameChange }: ThemesTabProps) {
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [uploading, setUploading] = useState(false)
  const [uploadError, setUploadError] = useState<string | null>(null)
  const bgUrl = getBackgroundUrl(backgroundPath)

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    setUploading(true)
    setUploadError(null)

    const formData = new FormData()
    formData.append('file', file)
    try {
      const base = window.electronAPI?.backendUrl ?? 'http://127.0.0.1:8420'
      const res = await fetch(`${base}/api/themes/upload-bg`, { method: 'POST', body: formData })
      const data = await res.json()
      if (data.path) onBackgroundChange(data.path)
      else setUploadError(data.detail || 'Upload failed')
    } catch (err) {
      console.error('Upload failed:', err)
      setUploadError('Upload failed')
    } finally {
      setUploading(false)
      if (fileInputRef.current) fileInputRef.current.value = ''
    }
  }

  const handleRemoveBackground = async () => {
    try {
      await api('/api/themes/bg', { method: 'DELETE' })
      onBackgroundChange(null)
    } catch {}
  }

  return (
    <div className="transparent-element" style={{ maxWidth: 860 }}>
      <div className="card-head" style={{ borderBottom: '1px solid var(--hairline)', paddingBottom: 14 }}>
        <div>
          <div className="h-section">Customize</div>
          <div className="sub">Saved automatically on this PC.</div>
        </div>
      </div>

      <Row title="Display name" desc="Shown in the header and on snapshots.">
        <input
          type="text"
          value={username}
          onChange={e => onUsernameChange(e.target.value)}
          placeholder="Your name or handle"
          maxLength={40}
          style={{ maxWidth: 320 }}
        />
      </Row>

      <Row title="Theme" desc="Colors for the whole app and your snapshots.">
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(112px, 1fr))', gap: 10 }} role="radiogroup" aria-label="Theme">
          {THEMES.map(t => {
            const selected = themeCtx.theme === t.key
            return (
              <button
                key={t.key}
                role="radio"
                aria-checked={selected}
                onClick={() => themeCtx.setTheme(t.key)}
                style={{
                  padding: 6,
                  borderRadius: 'var(--radius)',
                  border: `1px solid ${selected ? 'var(--accent)' : 'var(--hairline-strong)'}`,
                  boxShadow: selected ? '0 0 0 2px rgba(var(--accent-rgb), 0.35)' : undefined,
                  textAlign: 'left',
                }}
              >
                <ThemePreview colors={t.colors} />
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '7px 2px 1px' }}>
                  <span style={{ fontSize: 12.5, fontWeight: selected ? 600 : 500, color: selected ? 'var(--text-primary)' : 'var(--text-secondary)' }}>
                    {t.label}
                  </span>
                  {selected && <Icon name="check" size={14} style={{ color: 'var(--accent)' }} />}
                </div>
              </button>
            )
          })}
        </div>
      </Row>

      <Row
        title="Background image"
        desc={<>Covers the results area (the sidebar stays solid). JPG, PNG, WebP or an animated GIF — snapshots of a GIF come out animated.</>}
        last={!backgroundPath}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/gif"
          onChange={handleUpload}
          style={{ display: 'none' }}
        />
        <div style={{ display: 'flex', gap: 14, alignItems: 'center' }}>
          {bgUrl && (
            <img src={bgUrl} alt="Current background" style={{
              width: 132, height: 74, objectFit: 'cover', borderRadius: 'var(--radius-sm)',
              border: '1px solid var(--hairline-strong)',
            }} />
          )}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, alignItems: 'flex-start' }}>
            <div style={{ display: 'flex', gap: 8 }}>
              <button className="btn btn-secondary" onClick={() => fileInputRef.current?.click()} disabled={uploading}>
                <Icon name="upload" size={15} />
                {uploading ? 'Uploading…' : backgroundPath ? 'Replace' : 'Upload image'}
              </button>
              {backgroundPath && (
                <button className="btn btn-ghost" onClick={handleRemoveBackground}>Remove</button>
              )}
            </div>
            {backgroundPath && (
              <p className="help">The image fills the panel and crops if its proportions differ from the window.</p>
            )}
            {uploadError && <p style={{ color: 'var(--danger)', fontSize: 12.5 }}>{uploadError}</p>}
          </div>
        </div>
      </Row>

      {backgroundPath && (
        <Row title="Panel opacity" desc="How much of the background shows through cards." last>
          <div style={{ display: 'flex', alignItems: 'center', gap: 14, maxWidth: 420 }}>
            <span className="muted" style={{ fontSize: 12 }}>Clear</span>
            <input
              type="range"
              min="0.01"
              max="1"
              step="0.01"
              value={themeCtx.panelOpacity}
              onChange={e => themeCtx.setPanelOpacity(parseFloat(e.target.value))}
              aria-label="Panel opacity"
            />
            <span className="muted" style={{ fontSize: 12 }}>Solid</span>
            <span className="num" style={{ minWidth: 40, textAlign: 'right', fontWeight: 600 }}>
              {Math.round(themeCtx.panelOpacity * 100)}%
            </span>
          </div>
        </Row>
      )}
    </div>
  )
}
