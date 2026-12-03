import { useEffect, useState } from 'react'
import { parseNum } from '../lib/util'

/** Numeric input that keeps the raw text while typing (so "12," isn't lost) and accepts comma decimals. */
export function NumInput({
  value,
  onChange,
  placeholder,
  ariaLabel,
  integer,
  className,
}: {
  value: number | null
  onChange: (v: number | null) => void
  placeholder?: string
  ariaLabel: string
  integer?: boolean
  className?: string
}) {
  const [text, setText] = useState(value == null ? '' : String(value).replace('.', ','))
  const [focused, setFocused] = useState(false)
  useEffect(() => {
    if (!focused) setText(value == null ? '' : String(value).replace('.', ','))
  }, [value, focused])
  return (
    <input
      className={className}
      inputMode={integer ? 'numeric' : 'decimal'}
      aria-label={ariaLabel}
      placeholder={placeholder}
      value={text}
      onFocus={(e) => {
        setFocused(true)
        e.target.select()
      }}
      onBlur={() => setFocused(false)}
      onChange={(e) => {
        const t = e.target.value.replace(/[^0-9.,-]/g, '')
        setText(t)
        const n = parseNum(t)
        if (t.trim() === '') onChange(null)
        else if (n != null) onChange(integer ? Math.round(n) : n)
      }}
    />
  )
}
