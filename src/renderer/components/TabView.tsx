import React, { useState } from 'react'
import ResultsTab from './ResultsTab'
import HistoryTab from './HistoryTab'
import ThemesTab from './ThemesTab'
import type { ThemeName } from '../hooks/useTheme'

interface TabViewProps {
  refreshKey: number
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

type Tab = 'results' | 'history' | 'customize'

const TABS: { key: Tab; label: string }[] = [
  { key: 'results', label: 'Results' },
  { key: 'history', label: 'History' },
  { key: 'customize', label: 'Customize' },
]

export default function TabView({ refreshKey, themeCtx, backgroundPath, onBackgroundChange, username, onUsernameChange }: TabViewProps) {
  const [activeTab, setActiveTab] = useState<Tab>('results')

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      <header className="panel-header" style={{
        display: 'flex',
        alignItems: 'stretch',
        justifyContent: 'space-between',
        height: 46,
        padding: '0 8px 0 6px',
        flexShrink: 0,
      }}>
        <nav className="tabs" role="tablist">
          {TABS.map(tab => (
            <button
              key={tab.key}
              role="tab"
              className="tab tab-label"
              aria-selected={activeTab === tab.key}
              onClick={() => setActiveTab(tab.key)}
            >
              {tab.label}
            </button>
          ))}
        </nav>
        {username && (
          <div style={{ display: 'flex', alignItems: 'center', paddingRight: 8, minWidth: 0 }}>
            <span className="username-display truncate" style={{ maxWidth: 320 }}>{username}</span>
          </div>
        )}
      </header>

      <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', paddingTop: 12 }}>
        {activeTab === 'results' && (
          <ResultsTab refreshKey={refreshKey} username={username} backgroundPath={backgroundPath} />
        )}
        {activeTab === 'history' && <HistoryTab refreshKey={refreshKey} />}
        {activeTab === 'customize' && (
          <ThemesTab
            themeCtx={themeCtx}
            backgroundPath={backgroundPath}
            onBackgroundChange={onBackgroundChange}
            username={username}
            onUsernameChange={onUsernameChange}
          />
        )}
      </div>
    </div>
  )
}
