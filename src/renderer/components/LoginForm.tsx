import React, { useState, useEffect } from 'react'
import { api } from '../hooks/useApi'
import type { Provider } from '../types'
import Icon from './ui/Icon'
import Select from './ui/Select'
import { maskEmail } from '../utils/format'

interface LoginFormProps {
  connected: boolean
  connectedEmail: string
  onConnect: (email: string) => void
  onDisconnect: () => void
}

type SavedCred = {
  email: string
  provider: string
  password: string
  host?: string | null
  port?: number | null
  use_ssl?: boolean | null
} | null

export default function LoginForm({ connected, connectedEmail, onConnect, onDisconnect }: LoginFormProps) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [provider, setProvider] = useState('gmail')
  const [host, setHost] = useState('')
  const [port, setPort] = useState('')
  const [useSsl, setUseSsl] = useState(false)
  const [providers, setProviders] = useState<Record<string, Provider>>({})
  const [remember, setRemember] = useState(true)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  // Privacy toggles (handy when streaming / screen sharing)
  const [emailVisible, setEmailVisible] = useState(true)
  const [passwordVisible, setPasswordVisible] = useState(false)

  useEffect(() => {
    api<Record<string, Provider>>('/api/providers')
      .then(setProviders)
      .catch(() => {})

    api<SavedCred>('/api/credentials/with-password')
      .then(cred => {
        if (cred) {
          setEmail(cred.email)
          setProvider(cred.provider)
          if (cred.password) setPassword(cred.password)
          if (cred.host) setHost(cred.host)
          if (cred.port) setPort(String(cred.port))
          if (cred.use_ssl != null) setUseSsl(cred.use_ssl)
        }
      })
      .catch(() => {})
  }, [])

  const selectedProvider = providers[provider]
  const isCustom = !!selectedProvider?.custom

  // Switching providers recalls that provider's own saved credentials (each provider is
  // remembered separately), so fields never carry across — e.g. going back to Gmail won't
  // keep the AYCD values. When a provider has nothing saved, the fields reset, and custom
  // providers (AYCD Inbox) pre-fill their host/port defaults + Unified Inbox username.
  const handleProviderChange = (key: string) => {
    setProvider(key)
    setError('')
    const p = providers[key]
    api<SavedCred>(`/api/credentials/with-password?provider=${encodeURIComponent(key)}`)
      .then(cred => {
        if (cred) {
          setEmail(cred.email || '')
          setPassword(cred.password || '')
          setHost(cred.host || (p?.custom ? (p.defaultHost || '127.0.0.1') : ''))
          setPort(cred.port != null ? String(cred.port) : (p?.custom && p.defaultPort ? String(p.defaultPort) : ''))
          setUseSsl(cred.use_ssl ?? false)
        } else if (p?.custom) {
          setEmail('inbox@aycd.me')
          setPassword('')
          setHost(p.defaultHost || '127.0.0.1')
          setPort(p.defaultPort ? String(p.defaultPort) : '')
          setUseSsl(false)
        } else {
          setEmail('')
          setPassword('')
          setHost('')
          setPort('')
          setUseSsl(false)
        }
      })
      .catch(() => {})
  }

  const handleConnect = async (e?: React.FormEvent) => {
    e?.preventDefault()
    if (!email.trim() || !password.trim()) {
      setError(isCustom ? 'Enter the username and IMAP server password.' : 'Enter your email and app password.')
      return
    }

    setLoading(true)
    setError('')

    // host/port only apply to custom_connection providers (AYCD Inbox).
    const connOverrides = isCustom
      ? { host: host.trim() || undefined, port: port.trim() ? Number(port) : undefined, use_ssl: useSsl }
      : {}

    try {
      await api('/api/email/connect', {
        method: 'POST',
        body: JSON.stringify({ email, password, provider, ...connOverrides }),
      })
      await api('/api/credentials', {
        method: 'POST',
        body: JSON.stringify({ email, provider, password, remember, ...connOverrides }),
      })
      onConnect(email)
    } catch (err: any) {
      setError(err.message || 'Connection failed')
    } finally {
      setLoading(false)
    }
  }

  const handleDisconnect = async () => {
    try {
      await api('/api/email/disconnect', { method: 'POST' })
    } catch {}
    onDisconnect()
  }

  const enabledProviders = Object.entries(providers).filter(([, p]) => p.enabled)

  if (connected) {
    const shown = connectedEmail || email
    return (
      <div>
        <div className="h-section" style={{ marginBottom: 10 }}>Email</div>
        <div style={{
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          padding: '10px 10px 10px 12px',
          borderRadius: 'var(--radius)',
          background: 'var(--fill-subtle)',
          border: '1px solid var(--hairline)',
        }}>
          <span className="dot" style={{ color: 'var(--success)' }} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="truncate" style={{ fontWeight: 600 }} title={emailVisible ? shown : undefined}>
              {emailVisible ? shown : maskEmail(shown)}
            </div>
            <div className="muted" style={{ fontSize: 12 }}>
              Connected · {selectedProvider?.name ?? provider}
            </div>
          </div>
          <button
            className="btn btn-icon"
            onClick={() => setEmailVisible(v => !v)}
            title={emailVisible ? 'Hide email address' : 'Show email address'}
            aria-label={emailVisible ? 'Hide email address' : 'Show email address'}
          >
            <Icon name={emailVisible ? 'eye' : 'eye-off'} />
          </button>
          <button className="btn btn-icon" onClick={handleDisconnect} title="Disconnect" aria-label="Disconnect">
            <Icon name="logout" />
          </button>
        </div>
      </div>
    )
  }

  return (
    <form onSubmit={handleConnect} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div className="h-section">Email</div>

      <div className="field">
        <label className="label" htmlFor="provider">Provider</label>
        <Select id="provider" value={provider} onChange={e => handleProviderChange(e.target.value)}>
          {enabledProviders.map(([key, p]) => (
            <option key={key} value={key}>{p.name}</option>
          ))}
        </Select>
      </div>

      <div className="field">
        <label className="label" htmlFor="email">{isCustom ? 'Username' : 'Email address'}</label>
        <div className="input-affix">
          <input
            id="email"
            type={emailVisible ? 'text' : 'password'}
            value={email}
            onChange={e => setEmail(e.target.value)}
            placeholder={isCustom ? 'inbox@aycd.me' : 'you@gmail.com'}
            autoComplete="off"
            spellCheck={false}
          />
          <button type="button" className="affix" onClick={() => setEmailVisible(v => !v)}
                  title={emailVisible ? 'Hide' : 'Show'} aria-label={emailVisible ? 'Hide email' : 'Show email'}>
            <Icon name={emailVisible ? 'eye' : 'eye-off'} size={15} />
          </button>
        </div>
      </div>

      {/* Host / Port / TLS — only for custom_connection providers (AYCD Inbox) */}
      {isCustom && (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 96px', gap: 8 }}>
            <div className="field">
              <label className="label" htmlFor="host">Host</label>
              <input id="host" type="text" value={host} onChange={e => setHost(e.target.value)} placeholder="127.0.0.1" spellCheck={false} />
            </div>
            <div className="field">
              <label className="label" htmlFor="port">Port</label>
              <input id="port" type="number" value={port} onChange={e => setPort(e.target.value)} placeholder="43828" />
            </div>
          </div>
          <label className="checkbox">
            <input type="checkbox" checked={useSsl} onChange={e => setUseSsl(e.target.checked)} />
            Use TLS/SSL
          </label>
          <p className="help">
            From AYCD Inbox → Settings → IMAP Server. Use <b>127.0.0.1</b> on the same PC, or your
            Tailscale/UpLink host remotely. Log in as <b>inbox@aycd.me</b> to read every synced
            account. Leave TLS <b>off</b> for the local server; turn it <b>on</b> for UpLink if its
            protocol shows TLS/SSL.
          </p>
        </>
      )}

      <div className="field">
        <label className="label" htmlFor="password">{isCustom ? 'IMAP server password' : 'App password'}</label>
        <div className="input-affix">
          <input
            id="password"
            type={passwordVisible ? 'text' : 'password'}
            value={password}
            onChange={e => setPassword(e.target.value)}
            placeholder={isCustom ? '' : 'xxxx xxxx xxxx xxxx'}
            autoComplete="off"
            spellCheck={false}
          />
          <button type="button" className="affix" onClick={() => setPasswordVisible(v => !v)}
                  title={passwordVisible ? 'Hide' : 'Show'} aria-label={passwordVisible ? 'Hide password' : 'Show password'}>
            <Icon name={passwordVisible ? 'eye' : 'eye-off'} size={15} />
          </button>
        </div>
        <p className="help" style={{ marginTop: 6 }}>
          {isCustom
            ? 'Copy it from the AYCD Inbox IMAP Server page.'
            : "Create one in your email provider's security settings — not your normal password."}
        </p>
      </div>

      <label className="checkbox">
        <input type="checkbox" checked={remember} onChange={e => setRemember(e.target.checked)} />
        Remember on this PC
      </label>

      <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={loading}>
        {loading ? 'Connecting…' : 'Connect'}
      </button>

      {error && (
        <div role="alert" style={{ display: 'flex', gap: 8, fontSize: 12.5, color: 'var(--danger)' }}>
          <Icon name="alert" size={15} style={{ marginTop: 1 }} />
          <span>{error}</span>
        </div>
      )}
    </form>
  )
}
