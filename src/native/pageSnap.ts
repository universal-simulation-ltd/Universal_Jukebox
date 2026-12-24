import { useLayoutEffect } from 'react'

/** The screen between the top bar and the dock (the mini player and tabs). */
export function openScreen(): { top: number; bottom: number } {
  const top = document.querySelector('.jx-top')?.getBoundingClientRect().bottom ?? 0
  const dock = document.querySelector('.jx-dock')?.getBoundingClientRect().top
  return { top, bottom: dock && dock > top ? dock : window.innerHeight }
}

/**
 * ⚠️ THE PAGE SPRINGS TO EACH SHELF (James, 2026-12-20: "Instead of a free
 * scroll, have a spring to each shelf on record bins"; 2026-12-24, the same
 * for the albums' shelves): while `on`, the document snaps, so a flick comes
 * to rest with a shelf in the middle of the open screen (`native.css`,
 * `html.jx-page-snap`). The page's top is a snap point too, or it could not be
 * reached.
 */
export function usePageSnap(on = true): void {
  useLayoutEffect(() => {
    if (!on) return
    const root = document.documentElement
    // The open screen, for the snap to centre in; again whenever the dock
    // changes (the mini player comes and goes).
    const measure = () => {
      const { top, bottom } = openScreen()
      root.style.setProperty('--jx-bar-h', `${Math.round(top)}px`)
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
