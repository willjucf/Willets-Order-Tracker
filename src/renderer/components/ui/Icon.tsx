import React from 'react'

// Small stroke icon set (24px grid, 1.75 stroke). Inline SVG so icons inherit
// currentColor, render in snapshots, and need no font/asset loading.

export type IconName =
  | 'camera' | 'trash' | 'eye' | 'eye-off' | 'chevron-down' | 'chevron-right' | 'x'
  | 'check' | 'download' | 'search' | 'image' | 'upload' | 'mail' | 'logout' | 'alert'
  | 'package' | 'info'

const PATHS: Record<IconName, React.ReactNode> = {
  camera: <>
    <path d="M4 8.5A1.5 1.5 0 0 1 5.5 7h2.1l1.4-2h6l1.4 2h2.1A1.5 1.5 0 0 1 20 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5z" />
    <circle cx="12" cy="13" r="3.25" />
  </>,
  trash: <>
    <path d="M4.5 7h15" />
    <path d="M9.5 7V5.5a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1V7" />
    <path d="M6.5 7l.8 11.2a1.5 1.5 0 0 0 1.5 1.3h6.4a1.5 1.5 0 0 0 1.5-1.3L17.5 7" />
  </>,
  eye: <>
    <path d="M2.5 12s3.5-6.5 9.5-6.5S21.5 12 21.5 12s-3.5 6.5-9.5 6.5S2.5 12 2.5 12z" />
    <circle cx="12" cy="12" r="2.75" />
  </>,
  'eye-off': <>
    <path d="M10 5.7A9.6 9.6 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a16 16 0 0 1-2.6 3.4" />
    <path d="M6.3 6.9C3.9 8.6 2.5 12 2.5 12s3.5 6.5 9.5 6.5a9.3 9.3 0 0 0 4.4-1.1" />
    <path d="M9.9 9.9a2.75 2.75 0 0 0 3.9 3.9" />
    <path d="M3.5 3.5l17 17" />
  </>,
  'chevron-down': <path d="M7 10l5 5 5-5" />,
  'chevron-right': <path d="M10 7l5 5-5 5" />,
  x: <path d="M6.5 6.5l11 11M17.5 6.5l-11 11" />,
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  download: <>
    <path d="M12 4.5v10.5" />
    <path d="M7.5 10.5L12 15l4.5-4.5" />
    <path d="M5 19.5h14" />
  </>,
  upload: <>
    <path d="M12 15V4.5" />
    <path d="M7.5 9L12 4.5 16.5 9" />
    <path d="M5 19.5h14" />
  </>,
  search: <>
    <circle cx="11" cy="11" r="6" />
    <path d="M15.5 15.5L20 20" />
  </>,
  image: <>
    <rect x="4" y="5" width="16" height="14" rx="1.5" />
    <circle cx="9" cy="10" r="1.5" />
    <path d="M20 15.5l-4.5-4.5L7 19" />
  </>,
  mail: <>
    <rect x="3.5" y="5.5" width="17" height="13" rx="1.5" />
    <path d="M4 7l8 6 8-6" />
  </>,
  logout: <>
    <path d="M14 4.5h3.5A1.5 1.5 0 0 1 19 6v12a1.5 1.5 0 0 1-1.5 1.5H14" />
    <path d="M10 8l-4 4 4 4" />
    <path d="M6 12h9" />
  </>,
  alert: <>
    <path d="M12 4.5L21 19.5H3z" />
    <path d="M12 10v4" />
    <path d="M12 16.8v.2" />
  </>,
  package: <>
    <path d="M4 7.5L12 3.5l8 4v9l-8 4-8-4z" />
    <path d="M4 7.5l8 4 8-4" />
    <path d="M12 11.5v9" />
  </>,
  info: <>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 11v5" />
    <path d="M12 7.8v.2" />
  </>,
}

interface IconProps {
  name: IconName
  size?: number
  strokeWidth?: number
  style?: React.CSSProperties
  className?: string
}

export default function Icon({ name, size = 16, strokeWidth = 1.75, style, className }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      style={{ flexShrink: 0, ...style }}
      className={className}
    >
      {PATHS[name]}
    </svg>
  )
}
