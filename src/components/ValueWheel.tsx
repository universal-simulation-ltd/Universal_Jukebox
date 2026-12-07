// ValueWheel.tsx — a choice as a spinning wheel, the phone's own picker
// (James, 2026-12-05, for the podcast speed: "a spinner to choose between
// them"; 2026-12-06: "on all the rotating icons on click open up a drawer with
// a spinner like we did for x speed. Do this for quiet and loud too").
//
// A scroll-snapped column: the values scroll through a band in the middle, the
// one in the band is the choice, with a tick as each passes. It is taken as the
// wheel comes to rest, so there is nothing to confirm (suite rule: no Done);
// the sheet closes as any other does. A tap on a value spins to it, and a tap
// on the one already in the band closes the sheet (James, 2026-12-06: "If
// clicking a selected option on the wheel then close the drawer"); the arrow
// keys step.
//
// ⚠️ `data-swipe-x`: a pull that starts on the wheel is the wheel's, never the
// sheet's swipe-down-to-close (the SDK's `PULL_EXEMPT`).

import { useEffect, useRef, type ReactNode } from 'react'
import { BottomSheet } from '@unisim/sdk'
import { haptic } from '../lib/haptics'
import './valueWheel.css'

/** One row's height, px. */
const ROW = 44
/** Rows on show: the chosen one and two either side. */
const SHOWN = 5

export function ValueWheel<T>({ values, value, format, icon, label, onChange, onTapChosen, same = Object.is }: {
  values: readonly T[]
  value: T
  format(value: T): string
  /** A picture beside each value's word (the Player wheel's machines). */
  icon?: (value: T) => ReactNode
  label: string
  onChange(value: T): void
  /** The value already in the band was tapped: the sheet closes. */
  onTapChosen?: () => void
  /** Whether two values are the one choice (numbers that should match closely, say). */
  same?: (a: T, b: T) => boolean
}) {
  const box = useRef<HTMLDivElement>(null)
  const at = useRef(Math.max(0, values.findIndex((v) => same(v, value))))
  const settle = useRef(0)

  // Opened on the value chosen now, without a spin.
  useEffect(() => {
    if (box.current) box.current.scrollTop = at.current * ROW
    paint()
    return () => window.clearTimeout(settle.current)
  }, [])

  /** The rows' fade and tilt by their distance from the middle band. */
  const paint = () => {
    const el = box.current
    if (!el) return
    const middle = el.scrollTop / ROW
    el.querySelectorAll<HTMLElement>('[data-i]').forEach((row) => {
      const off = Number(row.dataset.i) - middle
      const d = Math.min(Math.abs(off), 2.5)
      row.style.opacity = String(1 - d * 0.32)
      row.style.transform = `perspective(400px) rotateX(${-off * 18}deg) scale(${1 - d * 0.06})`
    })
  }

  const onScroll = () => {
    const el = box.current
    if (!el) return
    paint()
    const i = Math.max(0, Math.min(values.length - 1, Math.round(el.scrollTop / ROW)))
    if (i !== at.current) {
      at.current = i
      haptic('tap')
    }
    // Chosen once the wheel comes to rest on it.
    window.clearTimeout(settle.current)
    settle.current = window.setTimeout(() => {
      if (!same(values[at.current], value)) onChange(values[at.current])
    }, 140)
  }

  const spinTo = (i: number) => {
    const n = Math.max(0, Math.min(values.length - 1, i))
    box.current?.scrollTo({ top: n * ROW, behavior: 'smooth' })
  }

  return (
    <div className="jx-wheel" style={{ height: ROW * SHOWN }}>
      {/* The band the chosen value sits in. */}
      <div className="jx-wheel-band" style={{ top: ROW * Math.floor(SHOWN / 2), height: ROW }} aria-hidden />
      <div
        ref={box}
        className="jx-wheel-scroll"
        data-swipe-x="wheel"
        role="listbox"
        aria-label={label}
        tabIndex={0}
        onScroll={onScroll}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowRight') { e.preventDefault(); spinTo(at.current + 1) }
          if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') { e.preventDefault(); spinTo(at.current - 1) }
        }}
        style={{ paddingBlock: ROW * Math.floor(SHOWN / 2) }}
      >
        {values.map((v, i) => (
          <button
            key={i}
            type="button"
            role="option"
            aria-selected={same(v, value)}
            data-i={i}
            className="jx-wheel-row"
            style={{ height: ROW }}
            onClick={() => {
              const el = box.current
              const resting = !!el && Math.abs(el.scrollTop - i * ROW) < 4
              if (i === at.current && resting && onTapChosen) {
                // Taken now, not after the settle, then closed.
                window.clearTimeout(settle.current)
                if (!same(values[i], value)) onChange(values[i])
                onTapChosen()
              } else spinTo(i)
            }}
          >
            {icon ? (
              <span className="jx-wheel-pair">
                <span className="jx-wheel-icon" aria-hidden>{icon(v)}</span>
                <span>{format(v)}</span>
              </span>
            ) : (
              format(v)
            )}
          </button>
        ))}
      </div>
    </div>
  )
}

/** A wheel in a sheet from the bottom: what a cycling button opens. */
export function WheelSheet<T>({ title, onClose, ...wheel }: Parameters<typeof ValueWheel<T>>[0] & { title: string; onClose(): void }) {
  return (
    // No `jx` wrapper: that class is a whole screen tall; the phone's colours
    // are on the page root (`html.jx-phone`), the website's are the fallbacks.
    <BottomSheet label={title} title={title} onClose={onClose}>
      <ValueWheel {...wheel} onTapChosen={onClose} />
    </BottomSheet>
  )
}
