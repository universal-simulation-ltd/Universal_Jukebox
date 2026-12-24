import { useLayoutEffect } from 'react'

/** The screen between the top bar and the dock (the mini player and tabs). */
export function openScreen(): { top: number; bottom: number } {
  const top = document.querySelector('.jx-top')?.getBoundingClientRect().bottom ?? 0
  const dock = document.querySelector('.jx-dock')?.getBoundingClientRect().top
  return { top, bottom: dock && dock > top ? dock : window.innerHeight }
}

/** How far under the middle the shelf in focus rests, as a share of the open screen. */
const DROP = 0.1

/**
 * ⚠️ A BIT BELOW THE MIDDLE, in reach of a thumb (James, 2026-12-24: "have the
 * focused shelves a bit lower down on the page so easier to navigate with one
 * hand"): the line on the screen the middle of the shelf in focus rests on.
 */
export function focusLine(): number {
  const { top, bottom } = openScreen()
  return (top + bottom) / 2 + (bottom - top) * DROP
}

/**
 * ⚠️ THE PAGE SPRINGS TO EACH SHELF (James, 2026-12-20: "Instead of a free
 * scroll, have a spring to each shelf on record bins"; 2026-12-24, the same
 * for the albums' shelves): while `on`, the document snaps, so a flick comes
 * to rest with a shelf on `focusLine` (`native.css`,
 * `html.jx-page-snap`). The page's top is a snap point too, or it could not be
 * reached.
 */
export function usePageSnap(on = true): void {
  useLayoutEffect(() => {
    if (!on) return
    const root = document.documentElement
    // The box the snap centres in, its middle on `focusLine`; again whenever
    // the dock changes (the mini player comes and goes).
    const measure = () => {
      const { bottom } = openScreen()
      root.style.setProperty('--jx-bar-h', `${Math.round(2 * focusLine() - bottom)}px`)
      root.style.setProperty('--jx-dock-h', `${Math.round(window.innerHeight - bottom)}px`)
    }
    measure()
    // ⚠️ ONLY ONCE THE PAGE IS BACK WHERE IT WAS. Coming back to the tab, the
    // scroll is put back at once and again two frames on (`NativeApp`), as the
    // shelves find their heights. Snapping before that caught the wrong shelf
    // as they grew, and Back came down one shelf too far.
    let frame = 0
    const after = (frames: number) => {
      frame = requestAnimationFrame(() => {
        if (frames > 1) after(frames - 1)
        else root.classList.add('jx-page-snap')
      })
    }
    after(3)
    const dock = document.querySelector('.jx-dock')
    const ro = dock && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null
    if (dock) ro?.observe(dock)
    return () => {
      cancelAnimationFrame(frame)
      ro?.disconnect()
      root.classList.remove('jx-page-snap')
      root.style.removeProperty('--jx-bar-h')
      root.style.removeProperty('--jx-dock-h')
    }
  }, [on])
}
