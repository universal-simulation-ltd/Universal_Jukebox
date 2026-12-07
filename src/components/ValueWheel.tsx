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

type WheelProps<T> = {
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
}

/**
 * TEST (James, 2026-12-07: "Do a test of the spinner in the form of the one
 * used on bipolar bear"): the Bipolar Bear journal's dial, a sideways row of
 * pills on the rim of a big wheel under a pointer. `DIAL` false puts back the
 * upright column (`ColumnWheel`).
 */
const DIAL = true

export function ValueWheel<T>(props: WheelProps<T>) {
  return DIAL ? <DialWheel {...props} /> : <ColumnWheel {...props} />
}

function ColumnWheel<T>({ values, value, format, icon, label, onChange, onTapChosen, same = Object.is }: {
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

/** One pill's width, px: a picture and a short word. */
const PILL = 84

/**
 * The Bipolar Bear dial (`fm-wheel` in its journal.css / `_fmInitWheel`): the
 * choices side by side, scroll-snapped, each a pill with its picture over its
 * word. They sit on an arc (dipping and tilting further from the middle), the
 * one in the middle is framed with a ring under a fixed pointer, and the one
 * chosen is filled. A tick as each comes into the middle; taken as the wheel
 * comes to rest; a tap spins to a pill, a tap on the chosen one closes.
 */
function DialWheel<T>({ values, value, format, icon, label, onChange, onTapChosen, same = Object.is }: WheelProps<T>) {
  const box = useRef<HTMLDivElement>(null)
  const at = useRef(Math.max(0, values.findIndex((v) => same(v, value))))
  const settle = useRef(0)
  const frame = useRef(0)

  const paint = () => {
    const el = box.current
    if (!el) return
    const middle = el.scrollLeft / (PILL + 10)
    const half = el.clientWidth / 2 / (PILL + 10)
    el.querySelectorAll<HTMLElement>('[data-i]').forEach((pill) => {
      const off = Number(pill.dataset.i) - middle
      const d = Math.max(-1, Math.min(1, off / Math.max(1, half)))
      pill.style.setProperty('--arc-y', `${(Math.min(1, d * d) * 26).toFixed(1)}px`)
      pill.style.setProperty('--arc-rot', `${(d * 9).toFixed(2)}deg`)
      pill.classList.toggle('center', Math.round(middle) === Number(pill.dataset.i))
    })
  }

  useEffect(() => {
    const el = box.current
    if (el) {
      el.style.scrollSnapType = 'none'
      el.scrollLeft = at.current * (PILL + 10)
      window.setTimeout(() => { el.style.scrollSnapType = '' }, 50)
    }
    paint()
    return () => {
      window.clearTimeout(settle.current)
      cancelAnimationFrame(frame.current)
    }
  }, [])

  const onScroll = () => {
    const el = box.current
    if (!el) return
    cancelAnimationFrame(frame.current)
    frame.current = requestAnimationFrame(paint)
    const i = Math.max(0, Math.min(values.length - 1, Math.round(el.scrollLeft / (PILL + 10))))
    if (i !== at.current) {
      at.current = i
      haptic('tap')
    }
    window.clearTimeout(settle.current)
    settle.current = window.setTimeout(() => {
      if (!same(values[at.current], value)) onChange(values[at.current])
    }, 140)
  }

  const spinTo = (i: number) => {
    const n = Math.max(0, Math.min(values.length - 1, i))
    box.current?.scrollTo({ left: n * (PILL + 10), behavior: 'smooth' })
  }

  return (
    <div className="jx-dial">
      <span className="jx-dial-arrow" aria-hidden />
      <div
        ref={box}
        className="jx-dial-scroll"
        data-swipe-x="wheel"
        role="listbox"
        aria-label={label}
        tabIndex={0}
        onScroll={onScroll}
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { e.preventDefault(); spinTo(at.current + 1) }
          if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { e.preventDefault(); spinTo(at.current - 1) }
        }}
        style={{ paddingInline: `calc(50% - ${PILL / 2}px)` }}
      >
        {values.map((v, i) => (
          <button
            key={i}
            type="button"
            role="option"
            aria-selected={same(v, value)}
            data-i={i}
            className={`jx-dial-pill${same(v, value) ? ' sel' : ''}`}
            style={{ width: PILL }}
            onClick={() => {
              const el = box.current
              const resting = !!el && Math.abs(el.scrollLeft - i * (PILL + 10)) < 4
              if (i === at.current && resting && onTapChosen) {
                window.clearTimeout(settle.current)
                if (!same(values[i], value)) onChange(values[i])
                onTapChosen()
              } else spinTo(i)
            }}
          >
            {icon && <span className="jx-dial-icon" aria-hidden>{icon(v)}</span>}
            <span className="jx-dial-word">{format(v)}</span>
          </button>
        ))}
      </div>
    </div>
  )
}
