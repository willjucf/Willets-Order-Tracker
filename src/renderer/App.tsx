import React, { useState, useEffect, useCallback } from 'react'
import { useTheme } from './hooks/useTheme'
import { api, getBackgroundUrl } from './hooks/useApi'
import Sidebar from './components/Sidebar'
import TabView from './components/TabView'
import UpdateBanner from './components/UpdateBanner'
import './styles/global.css'

export default function App() {
  const themeCtx = useTheme()
  const [connected, setConnected] = useState(false)
  const [connectedEmail, setConnectedEmail] = useState('')
  const [refreshKey, setRefreshKey] = useState(0)
  const [backgroundPath, setBackgroundPath] = useState<string | null>(null)
  const [username, setUsername] = useState('')

  useEffect(() => {
    api<{ username?: string }>('/api/settings')
      .then(settings => { if (settings.username) setUsername(settings.username) })
      .catch(() => {})

    api<{ path: string | null }>('/api/themes/bg')
      .then(data => { if (data.path) setBackgroundPath(data.path) })
      .catch(() => {})

    // Pick up an existing backend connection (e.g. after a renderer reload in dev)
    api<{ connected: boolean; email: string }>('/api/email/status')
      .then(s => { if (s.connected) { setConnected(true); setConnectedEmail(s.email) } })
      .catch(() => {})
  }, [])

  const handleConnect = useCallback((email: string) => {
    setConnected(true)
    setConnectedEmail(email)
  }, [])

  const handleDisconnect = useCallback(() => {
    setConnected(false)
    setConnectedEmail('')
  }, [])

  const handleScanComplete = useCallback(() => {
    setRefreshKey(k => k + 1)
  }, [])

  const handleUsernameChange = useCallback((name: string) => {
    setUsername(name)
    api('/api/settings', {
      method: 'PUT',
      body: JSON.stringify({ username: name }),
    }).catch(() => {})
  }, [])

  const bgUrl = getBackgroundUrl(backgroundPath)

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100vh' }}>
      <UpdateBanner />
      <div style={{
        display: 'grid',
        gridTemplateColumns: '300px minmax(0, 1fr)',
        gap: '12px',
        padding: '12px',
        flex: 1,
        minHeight: 0,
      }}>
        <Sidebar
          connected={connected}
          connectedEmail={connectedEmail}
          onConnect={handleConnect}
          onDisconnect={handleDisconnect}
          onScanComplete={handleScanComplete}
        />
        {/* Background image covers the right panel only; the sidebar stays solid. */}
        <div
          className={`right-panel${bgUrl ? ' has-background' : ''}`}
          style={{
            minHeight: 0,
            minWidth: 0,
            overflow: 'hidden',
            ...(bgUrl ? {
              backgroundImage: `url(${bgUrl})`,
              backgroundSize: 'cover',
              backgroundPosition: 'center',
              backgroundRepeat: 'no-repeat',
              borderRadius: '12px',
              padding: '10px',
            } : {}),
          }}
        >
          <TabView
            refreshKey={refreshKey}
            themeCtx={themeCtx}
            backgroundPath={backgroundPath}
            onBackgroundChange={setBackgroundPath}
            username={username}
            onUsernameChange={handleUsernameChange}
          />
        </div>
      </div>
    </div>
  )
}
