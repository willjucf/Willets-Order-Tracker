import React, { useState, useEffect } from 'react'
import { api } from '../hooks/useApi'
import type { UpdateInfo } from '../types'
import Icon from './ui/Icon'

export default function UpdateBanner() {
  const [update, setUpdate] = useState<UpdateInfo | null>(null)
  const [dismissed, setDismissed] = useState(false)

  useEffect(() => {
    api<UpdateInfo>('/api/update-check').then(data => {
      if (data.updateAvailable) setUpdate(data)
    }).catch(() => {})
  }, [])

  if (!update || dismissed) return null

  return (
    <div style={{
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 12,
      position: 'relative',
      height: 38,
      padding: '0 12px',
      backgroundColor: 'var(--accent)',
      color: 'var(--accent-contrast, #fff)',
      fontSize: 13,
      flexShrink: 0,
    }}>
      <span style={{ fontWeight: 600 }}>Version {update.latestVersion} is available.</span>
      <button
        className="btn btn-sm"
        onClick={() => window.open(update.downloadUrl, '_blank')}
        style={{ background: 'rgba(0,0,0,0.18)', color: 'inherit' }}
      >
        <Icon name="download" size={14} />
        Download
      </button>
      <button
        className="btn btn-sm"
        onClick={() => setDismissed(true)}
        aria-label="Dismiss"
        style={{ position: 'absolute', right: 8, color: 'inherit', width: 26, padding: 0 }}
      >
        <Icon name="x" size={14} />
      </button>
    </div>
  )
}
