// SpeedWheel.tsx — the podcast speed as a spinning wheel (James, 2026-12-05:
// "Instead of number chips for 1x have a spinner to choose between them").
//
// The phone's own picker wheel, drawn with a scroll-snapped column: the
// speeds scroll through a band in the middle, the one in the band is the
// speed, with a tick as each one passes. The speed changes as the wheel
// settles, so there is nothing to confirm (suite rule: no Done); the sheet
// closes as any other does. A tap on a speed spins to it; the arrow keys step.
//
// ⚠️ `data-swipe-x`: a pull that starts on the wheel is the wheel's, never
// the sheet's swipe-down-to-close (the SDK's `PULL_EXEMPT`).

import { useEffect, useRef } from 'react'
import { haptic } from '../lib/haptics'
import { SPEEDS, formatSpeed } from '../lib/podcasts/speed'

/** One row's height, px. */
const ROW = 44
/** Rows on show: the chosen one and two either side. */
const SHOWN = 5

export function SpeedWheel({ speed, locale, label, onChange }: {
  speed: number
  locale?: string
  label: string
  onChange(speed: number): void
}) {
  const box = useRef<HTMLDivElement>(null)
  const at = useRef(Math.max(0, SPEEDS.findIndex((s) => Math.abs(s - speed) < 0.001)))
  const settle = useRef(0)

  // Opened on the speed playing now, without a spin.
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
    const i = Math.max(0, Math.min(SPEEDS.length - 1, Math.round(el.scrollTop / ROW)))
    if (i !== at.current) {
      at.current = i
      haptic('tap')
    }
    // Chosen once the wheel comes to rest on it.
    window.clearTimeout(settle.current)
    settle.current = window.setTimeout(() => {
      if (Math.abs(SPEEDS[at.current] - speed) > 0.001) onChange(SPEEDS[at.current])
    }, 140)
  }

  const spinTo = (i: number) => {
    const n = Math.max(0, Math.min(SPEEDS.length - 1, i))
    box.current?.scrollTo({ top: n * ROW, behavior: 'smooth' })
  }

  return (
    <div className="jx-wheel" style={{ height: ROW * SHOWN }}>
      {/* The band the chosen speed sits in. */}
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
        {SPEEDS.map((s, i) => (
          <button
            key={s}
            type="button"
            role="option"
            aria-selected={Math.abs(s - speed) < 0.001}
            data-i={i}
            className="jx-wheel-row"
            style={{ height: ROW }}
            onClick={() => spinTo(i)}
          >
            {formatSpeed(s, locale)}
          </button>
        ))}
      </div>
    </div>
  )
}
