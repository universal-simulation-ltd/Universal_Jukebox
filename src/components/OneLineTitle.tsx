// OneLineTitle.tsx — a Now Playing title on one line, ending "…" when it is
// longer, and the whole of it on a tap (James, 2026-12-06: "For the titles on
// the now playing of songs or podcasts, only let it be one line long and then
// do the ... When you click it, then see the whole title"). A tap again folds
// it back; a new song or episode starts folded.
//
// The words are a button inside the heading, so the tap is a real control
// (aria-expanded), and only a title that IS cut short does anything.

import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'

export default function OneLineTitle({ text, className = '', buttonClassName = '', children }: {
  /** The title: what is compared to start folded again when it changes. */
  text: string
  className?: string
  buttonClassName?: string
  children?: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const [cut, setCut] = useState(false)
  const words = useRef<HTMLButtonElement>(null)
  useLayoutEffect(() => setOpen(false), [text])
  // Whether one line cuts it short: measured folded, again as the width changes.
  useLayoutEffect(() => {
    const el = words.current
    if (!el || open) return
    const measure = () => setCut(el.scrollWidth > el.clientWidth + 1)
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const watch = new ResizeObserver(measure)
    watch.observe(el)
    return () => watch.disconnect()
  }, [text, open])
  return (
    <h1 data-w="title" className={`max-w-full min-w-0 ${className}`}>
      <button
        ref={words}
        type="button"
        className={`block w-full ${open ? 'whitespace-normal break-words' : 'truncate'} ${buttonClassName}`}
        style={{ font: 'inherit', color: 'inherit', textAlign: 'inherit', cursor: cut || open ? 'pointer' : 'default' }}
        aria-expanded={cut || open ? open : undefined}
        onClick={() => { if (cut || open) setOpen((v) => !v) }}
      >
        {children ?? text}
      </button>
    </h1>
  )
}
