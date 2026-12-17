import React, { useEffect } from 'react'
import { createPortal } from 'react-dom'
import Icon from './Icon'

interface ModalProps {
  title: React.ReactNode
  subtitle?: React.ReactNode
  onClose: () => void
  children?: React.ReactNode
  footer?: React.ReactNode
  width?: number
  /** Disable closing via overlay click / Escape (e.g. while an action is in flight). */
  locked?: boolean
}

export default function Modal({ title, subtitle, onClose, children, footer, width = 440, locked }: ModalProps) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !locked) onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, locked])

  // Portal to <body>: cards use backdrop-filter, which would otherwise become the
  // containing block for this fixed overlay and trap it inside the card.
  return createPortal(
    <div className="modal-overlay" onMouseDown={() => { if (!locked) onClose() }}>
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        style={{ maxWidth: width }}
        onMouseDown={e => e.stopPropagation()}
      >
        <div className="modal-header">
          <div style={{ minWidth: 0 }}>
            <div className="modal-title">{title}</div>
            {subtitle && <div className="modal-sub">{subtitle}</div>}
          </div>
          <button className="btn btn-icon" onClick={onClose} disabled={locked} aria-label="Close" style={{ marginTop: -4, marginRight: -6 }}>
            <Icon name="x" />
          </button>
        </div>
        {children && <div className="modal-body">{children}</div>}
        {footer && <div className="modal-footer">{footer}</div>}
      </div>
    </div>,
    document.body,
  )
}
