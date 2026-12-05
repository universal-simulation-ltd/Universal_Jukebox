// Opened content scrolls fully into view (suite rule, `ai-instructions.md` §4;
// James, 2026-12-05: "All things should scroll down when opening content …
// clicking chapters reveals the chapters and should scroll down to it").
//
// The SDK's `revealExpanded` does the scrolling: the least movement that
// shows the whole of it, none when it already shows, and its header kept on
// screen when it is taller than the screen. What it can't know is the phone
// app's tab bar and mini player docked over the foot of the page, so the room
// they cover is handed to it as the bottom margin.

import { useEffect, useRef } from 'react'
import { revealExpanded } from '@unisim/sdk'

/** How much of the foot of the window the docked bars cover. */
export function coveredBelow(): number {
  let covered = 0
  document.querySelectorAll<HTMLElement>('.jx-tabs, .jx-dock').forEach((bar) => {
    const r = bar.getBoundingClientRect()
    if (r.height > 0 && r.top < window.innerHeight) covered = Math.max(covered, window.innerHeight - r.top)
  })
  return covered
}

/** `el` (and `header`, the row that opened it) fully on screen, above the bars. */
export function revealAboveBars(el: Element, header?: Element | null): void {
  revealExpanded(el, header ?? null, { bottomOffset: coveredBelow() + 12 })
}

/**
 * A ref for content shown by a tap: when `open` turns true it is revealed,
 * a frame later (once it has its height). Never on the first render, so a
 * page that opens with it already showing doesn't move.
 */
export function useRevealWhenOpened<T extends Element>(open: boolean, header?: React.RefObject<Element | null>) {
  const ref = useRef<T>(null)
  const first = useRef(true)
  useEffect(() => {
    if (first.current) {
      first.current = false
      return
    }
    if (!open) return
    const frame = requestAnimationFrame(() => {
      if (ref.current) revealAboveBars(ref.current, header?.current ?? null)
    })
    return () => cancelAnimationFrame(frame)
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps
  return ref
}
