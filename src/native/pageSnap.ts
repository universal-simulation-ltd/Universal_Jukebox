import { useLayoutEffect } from 'react'
import { driveShelves } from './shelfDrag'

/** How far a crate's sleeve stands up out of it (`.jx-bin-rec.up`): part of the crate as it is seen. */
export const RECORD_UP = 76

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

const SHELVES = '.jx-main .jx-web [data-shelf], .jx-main .jx-bins > .jx-bin'

/** The middle of a shelf (or crate) on the screen, a crate's record standing up counted in. */
function middleOf(el: HTMLElement): number {
  const box = el.getBoundingClientRect()
  return (box.top - (el.classList.contains('jx-bin') ? RECORD_UP : 0) + box.bottom) / 2
}

/**
 * A SPOTLIGHT ON THE SHELF IN FOCUS (James, 2026-12-24: "slightly fade the
 * other rows out"): the rest carry `data-dim`, which `native.css` fades. Set
 * here, not through React: it follows every scroll, on both pages.
 */
function lightShelves(page: HTMLElement): () => void {
  let frame = 0
  const light = () => {
    const line = focusLine()
    const shelves = Array.from(document.querySelectorAll<HTMLElement>(SHELVES))
    const gaps = shelves.map((el) => Math.abs(middleOf(el) - line))
    const lit = gaps.indexOf(Math.min(...gaps))
    shelves.forEach((el, i) => el.toggleAttribute('data-dim', i !== lit))
  }
  const soon = () => {
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(light)
  }
  light()
  window.addEventListener('scroll', soon, { passive: true })
  window.addEventListener('resize', soon)
  // Shelves arriving, or a search leaving fewer of them.
  const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(soon)
  ro?.observe(page)
  return () => {
    cancelAnimationFrame(frame)
    window.removeEventListener('scroll', soon)
    window.removeEventListener('resize', soon)
    ro?.disconnect()
    document.querySelectorAll('[data-dim]').forEach((el) => el.removeAttribute('data-dim'))
  }
}

/** Every scroll position a shelf (or crate) rests on `focusLine` at: the page's top for the first, then one each, then its end. */
function shelfStops(): number[] {
  const line = focusLine() - window.scrollY
  const max = Math.max(0, document.documentElement.scrollHeight - window.innerHeight)
  const stops = [0]
  document.querySelectorAll<HTMLElement>(SHELVES).forEach((el, i) => {
    if (i > 0) stops.push(Math.min(max, Math.round(middleOf(el) - line)))
  })
  // "Show more", under the last crate.
  if (max - stops[stops.length - 1] > 40) stops.push(max)
  return stops
}

/**
 * ⚠️ THE PAGE SPRINGS TO EACH SHELF (James, 2026-12-20: "Instead of a free
 * scroll, have a spring to each shelf on record bins"; 2026-12-24, the same
 * for the albums' shelves): while `on`, the document snaps, so a flick comes
 * to rest with a shelf on `focusLine` (`native.css`,
 * `html.jx-page-snap`). The page's top is a snap point too, or it could not be
 * reached. Under a finger the page is moved by `driveShelves` instead, which
 * says why; the snapping is for a mouse or trackpad.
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
    const page = document.querySelector<HTMLElement>('.jx-main')
    const byTouch = page && window.matchMedia('(pointer: coarse)').matches ? page : null
    const unlight = page ? lightShelves(page) : undefined
    let letGo: (() => void) | undefined
    let frame = 0
    const after = (frames: number) => {
      frame = requestAnimationFrame(() => {
        if (frames > 1) after(frames - 1)
        else if (byTouch) {
          root.classList.add('jx-page-drag')
          letGo = driveShelves(byTouch, shelfStops)
        } else root.classList.add('jx-page-snap')
      })
    }
    after(3)
    const dock = document.querySelector('.jx-dock')
    const ro = dock && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null
    if (dock) ro?.observe(dock)
    return () => {
      cancelAnimationFrame(frame)
      ro?.disconnect()
      letGo?.()
      unlight?.()
      root.classList.remove('jx-page-snap', 'jx-page-drag')
      root.style.removeProperty('--jx-bar-h')
      root.style.removeProperty('--jx-dock-h')
    }
  }, [on])
}
