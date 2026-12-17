import React from 'react'
import Icon from './Icon'

type SelectProps = React.SelectHTMLAttributes<HTMLSelectElement>

/** Native <select> (keyboard + a11y for free) with a theme-colored chevron. */
export default function Select({ children, style, ...rest }: SelectProps) {
  return (
    <div className="select-wrap" style={style}>
      <select {...rest}>{children}</select>
      <Icon name="chevron-down" size={14} className="chev" />
    </div>
  )
}
