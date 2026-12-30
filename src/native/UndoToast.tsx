// UndoToast.tsx — the chip above the tabs that says what just went and offers
// Undo for a few seconds: a tab hidden, the pill put away, a show unfollowed.
//
// It goes early when it is swiped, in any direction (James, 2026-12-27, the
// suite rule in BRANDING.md; asked for here 2026-12-30). It follows the
// finger, a nudge springs back, and a swipe that starts on Undo does not press
// it. Swiped away is exactly as if its seconds were up, so a delete waiting on
// it (Downloads) is carried out. The same as Workplace Assess's `UndoChip`
// (`native/swipe.jsx`).

import { useEffect, useLayoutEffect, useRef } from 'react'
import { useT } from '../i18n'

/** Travel before it is a drag, not a tap. */
const SLOP_PX = 6
/** Let go past this and it goes. */
const AWAY_PX = 56
/** A quick flick goes from less: this far, at this speed (px a millisecond). */
const FLICK_PX = 18
const FLICK_SPEED = 0.5
const LEAVE_MS = 180

export function UndoToast({ text, of, onUndo, onDismiss, low = false }: {
  text: string
  /** What is on offer: a new one arriving while the last is still flying off takes its place. */
  of: unknown
  /** Left out for a plain notice with nothing to undo. */
  onUndo?(): void
  onDismiss(): void
  /** Nearer the tabs, for when there is no pill to sit above. */
  low?: boolean
}) {
  const t = useT()
  const el = useRef<HTMLDivElement>(null)
  const drag = useRef<{ id: number; x: number; y: number; at: number; moved: boolean } | null>(null)
  const dragged = useRef(false)
  const leaving = useRef<number | undefined>(undefined)

  // A new offer starts at rest, whatever the last one was doing.
  useLayoutEffect(() => {
    const node = el.current
    if (node) node.style.transform = node.style.opacity = node.style.pointerEvents = node.style.transition = ''
    drag.current = null
    return () => window.clearTimeout(leaving.current)
  }, [of])

  // The page's own touch gestures (swipe back, pull down) keep off the chip.
  useEffect(() => {
    const node = el.current
    if (!node) return
    const stop = (e: TouchEvent) => e.stopPropagation()
    node.addEventListener('touchstart', stop, { passive: true })
    node.addEventListener('touchmove', stop, { passive: true })
    return () => {
      node.removeEventListener('touchstart', stop)
      node.removeEventListener('touchmove', stop)
    }
  }, [])

  const down = (e: React.PointerEvent) => {
    if (drag.current || (e.pointerType === 'mouse' && e.button !== 0)) return
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, at: e.timeStamp, moved: false }
    dragged.current = false
  }
  const move = (e: React.PointerEvent) => {
    const d = drag.current
    const node = el.current
    if (!d || !node || d.id !== e.pointerId) return
    const dx = e.clientX - d.x
    const dy = e.clientY - d.y
    if (!d.moved) {
      if (Math.hypot(dx, dy) < SLOP_PX) return
      d.moved = dragged.current = true
      node.setPointerCapture(e.pointerId)
      node.style.transition = 'none'
    }
    node.style.transform = `translate(${dx}px, ${dy}px)`
    node.style.opacity = String(Math.max(0.35, 1 - Math.hypot(dx, dy) / 260))
  }
  const up = (e: React.PointerEvent, cancelled: boolean) => {
    const d = drag.current
    const node = el.current
    if (!d || !node || d.id !== e.pointerId) return
    drag.current = null
    const dx = e.clientX - d.x
    const dy = e.clientY - d.y
    const far = Math.hypot(dx, dy)
    const flick = far > FLICK_PX && far / Math.max(1, e.timeStamp - d.at) > FLICK_SPEED
    node.style.transition = ''
    if (cancelled || !d.moved || (far < AWAY_PX && !flick)) {
      node.style.transform = node.style.opacity = ''
      return
    }
    // On out the way it was thrown, then gone.
    const reach = Math.max(window.innerWidth, 320) / far
    node.style.pointerEvents = 'none'
    node.style.transform = `translate(${dx * reach}px, ${dy * reach}px)`
    node.style.opacity = '0'
    leaving.current = window.setTimeout(onDismiss, LEAVE_MS)
  }

  return (
    <div
      ref={el}
      className={`jx-undo${low ? ' low' : ''}`}
      role="status"
      data-swipe-x
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={(e) => up(e, false)}
      onPointerCancel={(e) => up(e, true)}
      onClickCapture={(e) => {
        // The click a drag ends with is not a press of Undo.
        if (!dragged.current) return
        dragged.current = false
        e.stopPropagation()
        e.preventDefault()
      }}
    >
      <span>{text}</span>
      {onUndo && <button type="button" onClick={onUndo}>{t('common.undo')}</button>}
    </div>
  )
}
