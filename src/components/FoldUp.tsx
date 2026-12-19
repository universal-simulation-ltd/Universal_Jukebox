import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { useT } from '../i18n'
import { markTipSeen, useHintTurn } from '../lib/tips'
import { FoldOpen } from './foldOpen'
import type { TipId } from '../stores/settingsStore'

// The last row of Now Playing on a PHONE — shuffle, the repeats, a shelf, the
// "i" — folded away under the records waiting to go on, and pulled up into view
// with your finger (James, 2026-09-13: "on scrolling down stop the page after
// the record queue and then if swipe again show the options, a reverse of how
// the search bar works").
//
// `PhoneSearch` upside down: that folds away above the tabs and is pulled DOWN
// from the top of the page; this folds away below the last thing on the page
// and is swiped UP from its end. Unlike the search box it does not follow the
// finger: a swipe of `POP_AT` pops it open, and a swipe back down pops it shut
// (2026-10-03, see the swipe below). The height is written on the element, not
// through React; a touch that starts on something that swipes sideways
// (`data-swipe-x`) is never ours.
//
// ⚠️ TWO DIFFERENCES, both because this end of the page is the END.
//   - A box growing at the top pushes the page down under the finger and is
//     seen; one growing at the bottom grows below the screen, unseen. So every
//     step of the opening also moves the page down by exactly as much as the
//     box grew.
//   - The swipe is decided on the FIRST move, and claimed then (a non-passive
//     `touchmove`). At the bottom iOS rubber-bands the page on an upward drag,
//     and once it has started it will not let a later `preventDefault` stop it
//     — the bounce and the pull would fight for the whole gesture.
//
// ⚠️ ONE UPDATE PER PAINTED FRAME, AND THE PAGE MOVES BY A MEASURED DELTA
// (James, 2026-09-19: "when I scroll down to reveal the shuffle repeat etc bar
// the screen keeps flashing until it's fully open"). Both halves of that rule
// were what flashed:
//   - `touchmove` arrives faster than the screen refreshes — 120Hz on a recent
//     iPhone, and in coalesced bursts — so writing the height and scrolling the
//     page straight out of the handler moved the page several times between two
//     paints, and what landed on the glass was a frame torn between them. The
//     swipe now draws nothing at all (2026-10-03): it starts `settle`, whose
//     `requestAnimationFrame` moves the page once per frame.
//   - The page used to be kept at its end by slamming it to
//     `scrollHeight` every frame, during the pull and again for the whole of
//     the opening. That reads a layout that is still moving and fights both
//     iOS's rubber band and the momentum left over from the flick, and the two
//     take turns winning for as long as it lasts — "until it's fully open".
//     Now the page is moved by `scrollBy` by the exact number of pixels the
//     box just grew. The document grew by that much and we were at its end, so
//     it lands on the new end with nothing to argue with.
// That is also why the opening is drawn here rather than by a CSS `height`
// transition: only by setting the height ourselves do we know, each frame, how
// far to move the page with it.
//
// ⚠️ IT FOLDS BACK WHEN YOU LEAVE THE END OF THE PAGE (James, 2026-09-15: "when
// scrolling back up when additional buttons revealed (shuffle etc) then re-hide
// the box so they need to swipe down to bottom then down again to reveal"). It
// used to stay open for the rest of the visit, which sounds harmless and is
// not: this row is the whole reason the page has an end worth pulling from, so
// leaving it open leaves the pull with nothing to do — scroll back down and the
// row is simply there, and the gesture that put it there never happens again.
// Folding it back makes the pull the way in every time.
//
// Wider than a phone it is not folded at all.
//
// ⚠️ NOT HIDDEN FROM A SCREEN READER, unlike the search box. These are the play
// controls, not a shortcut to something reachable elsewhere, and a pull is a
// gesture VoiceOver users cannot easily make. Focus arriving inside (VoiceOver,
// a keyboard) opens it instead.

/** How far the finger travels before the row pops open, or shut. */
const POP_AT = 24
/** The strip along the bottom of the glass that belongs to the phone's own swipe up (home, app switcher). */
const SYSTEM_EDGE = 48
/** How long the opening takes — and so how long the page is moved along with it. */
const OPEN_MS = 240
/** Near enough the end of the page to count as at it: a fractional scroll, a hair of bounce. */
const AT_END = 2
/**
 * How little of the row may still show before it counts as scrolled back up:
 * its TOP this close to the bottom of the screen.
 *
 * ⚠️ MEASURED FROM THE ROW'S TOP, NOT FROM THE PAGE'S END (James, 2026-09-29,
 * a screen recording: "Hidden box bouncing back on reveal"). It used to be
 * "more than 96px from the end of the page", which was only ever the same
 * thing while the row was shorter than 96px. Since the Output, Quiet/Loud and
 * Bedside buttons joined it, it is some 250px tall, and an opening that left
 * its last line below the screen — iOS clamps a `scrollBy` made while the page
 * is still growing to the page's OLD length — was already "96px from the end"
 * the moment it finished, and folded straight back. From the top it cannot
 * matter how tall the row is: it folds once it has really gone.
 */
const CLOSE_LEFT = 24

/** Fast away, gentle in — the shape the CSS transition used to have. */
const ease = (t: number) => 1 - (1 - t) ** 3

/** The page is scrolled to its very end. */
const atEnd = () =>
  window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - AT_END

export default function FoldUp({
  open, held = false, onOpen, onClose, children, hint,
}: {
  open: boolean
  /** The first-run pill: its tip and words. The Now Playing drawer's by default. */
  hint?: { tip: TipId; label: string }
  /** Open and staying open: the parent will refuse `onClose`, so a swipe down is never ours. */
  held?: boolean
  onOpen(): void
  onClose(): void
  children: ReactNode
}) {
  const phone = usePhone()
  const box = useRef<HTMLDivElement>(null)
  const inner = useRef<HTMLDivElement>(null)
  const opener = useRef(onOpen)
  const closer = useRef(onClose)
  useEffect(() => {
    opener.current = onOpen
    closer.current = onClose
  })

  /** The frame the opening (or folding) is drawn on, and where it is headed. */
  const frame = useRef(0)
  const target = useRef<number | null>(null)

  const full = useCallback(() => Math.max(1, inner.current?.offsetHeight ?? 80), [])

  const stop = useCallback(() => {
    if (frame.current) cancelAnimationFrame(frame.current)
    frame.current = 0
  }, [])

  /**
   * To `to` pixels over `OPEN_MS`, drawn a frame at a time so the page can be
   * moved by exactly as much as the box grows — see the note on the delta above.
   *
   * ⚠️ Only while it GROWS, and only from the end of the page. Shrinking needs
   * no help (the browser pulls the scroll in as the document gets shorter, and
   * a `scrollBy` on top of that would move it twice), and a box opened by focus
   * from halfway up the page must not drag the page anywhere.
   */
  const settle = useCallback((to: number) => {
    const el = box.current
    if (!el) return
    // Already on its way there — a second call (the pull's, then the effect's)
    // must not restart it, which would lose the anchor it is scrolling from.
    if (frame.current && target.current === to) return
    stop()
    target.current = to
    // Clipped while it moves (that is the fold) — see `done` for why not after.
    el.style.overflow = ''
    const from = el.offsetHeight
    const tall = full()
    const follow = to > from && atEnd()
    // ⚠️ NO FURTHER THAN ITS TOP (2026-12-05): a tall fold (a show's older
    // episodes) followed all the way would land the page on its LAST row,
    // with the first ones it revealed scrolled off above. The page follows
    // until the fold's top reaches the bar under the light strip, and stops.
    const bar = document.querySelector('.jx-top')?.getBoundingClientRect().bottom ?? 0
    const furthest = window.scrollY + Math.max(0, el.getBoundingClientRect().top - bar - 8)
    let at = from
    const draw = (h: number) => {
      el.style.height = `${h}px`
      el.style.opacity = String(Math.min(1, h / tall))
      if (follow && h !== at) window.scrollTo(0, Math.min(furthest, window.scrollY + h - at))
      at = h
    }
    // Once open the height is let go, so a row that wraps on a narrow screen is
    // never clipped.
    const done = () => {
      frame.current = 0
      if (to > 0) el.style.height = 'auto'
      // ⚠️ AND NOTHING CLIPPED ONCE OPEN (James, 2026-11-02: "When tapping ♥
      // the green comment gets cut off by the line of the reveal"): the "On
      // your Loved shelf" / "Added to shelf" bubbles stand above their
      // buttons, over the fold's top edge.
      if (to > 0) el.style.overflow = 'visible'
      // ⚠️ ONE last anchor, once the height has stopped moving. On iOS a
      // `scrollBy` made while the page grows is clamped to the length the
      // scroller last heard about, so the steps above can fall short, and the
      // row ends with its bottom below the screen. The page is finished
      // growing now, so its end is where it will stay.
      if (follow) requestAnimationFrame(() => window.scrollTo(0, Math.min(furthest, document.documentElement.scrollHeight)))
    }
    let reduced = false
    try {
      reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    } catch { /* animate */ }
    if (reduced || from === to) {
      draw(to)
      done()
      return
    }
    const began = performance.now()
    const step = (now: number) => {
      const t = Math.min(1, (now - began) / OPEN_MS)
      draw(Math.round(from + (to - from) * ease(t)))
      if (t < 1) frame.current = requestAnimationFrame(step)
      else done()
    }
    frame.current = requestAnimationFrame(step)
  }, [full, stop])

  // Folded or open, as `open` says.
  //
  // ⚠️ NOTHING IS CANCELLED HERE. The pull starts the opening itself, on the
  // release, and only then tells the parent — so by the time this runs the
  // animation is already going and `settle` sees its own target and leaves it
  // alone. Cancelling first would throw away the anchor it is scrolling the
  // page from. The frame is dropped on unmount instead, just below.
  useLayoutEffect(() => {
    if (!phone) return
    settle(open ? full() : 0)
  }, [phone, open, settle, full])

  useEffect(() => stop, [stop])

  // Scrolled back up: fold it away, so the pull is the way in next time too.
  //
  // ⚠️ Hung on the page's SCROLL rather than on the pull's own `touchend`,
  // because the row can be left behind by a scroll that never touched it — a
  // flick that carries on under its own momentum, the keyboard, a link that
  // jumps. Cheap: one `requestAnimationFrame` per scroll burst, and only while
  // it is open at all.
  useEffect(() => {
    if (!phone || !open) return
    let waiting = false
    const look = () => {
      waiting = false
      const el = box.current
      if (!el) return
      // ⚠️ Never out from under a cursor or VoiceOver. Focus inside is the
      // other way this opens (see the note above), and folding it then would
      // take the focused control off the page mid-read.
      if (el.contains(document.activeElement)) return
      if (el.getBoundingClientRect().top > window.innerHeight - CLOSE_LEFT) closer.current()
    }
    const scrolled = () => {
      if (waiting) return
      waiting = true
      requestAnimationFrame(look)
    }
    window.addEventListener('scroll', scrolled, { passive: true })
    return () => window.removeEventListener('scroll', scrolled)
  }, [phone, open])

  // The swipe. One finger, on a phone: up from the very end of the page pops it
  // open, and once it is open and in sight, down pops it shut.
  //
  // ⚠️ A POP, NOT A PULL (James, 2026-10-03: "pop open when swiping instead of
  // scrolling and pop close when swiping backwards"). The row used to follow
  // the finger at a little over half its speed and decide on the release, which read
  // as the page scrolling. Now the swipe is claimed on its first move and, the
  // moment it has gone `POP_AT`, the row opens (or folds) by itself, the way it
  // does from focus. The rest of that gesture is swallowed, so the page does not
  // scroll under it.
  useEffect(() => {
    if (!phone) return
    let startY: number | null = null
    let startX = 0
    let decided = false
    let popped = false
    /**
     * Some of the open row is on the screen — the same line the fold-back uses.
     *
     * ⚠️ AND NOT SCROLLED OFF THE TOP (James, 2026-10-06: "When scrolling down
     * to the about I couldn't scroll upwards only keep going down"). A row
     * above the screen has its top above the line too, so every drag down the
     * About card below it was taken for a close and swallowed.
     */
    const showing = () => {
      const el = box.current
      if (el === null) return false
      const r = el.getBoundingClientRect()
      // ⚠️ AND ITS TOP ON SCREEN (2026-12-05): a tall fold (a show's older
      // episodes) is read by scrolling up and down inside it, and a drag down
      // there is a scroll, not a close. Closing needs its top in sight.
      return r.top >= 0 && r.top <= window.innerHeight - CLOSE_LEFT && r.bottom > 0
    }

    const start = (e: TouchEvent) => {
      // A list row (the SDK's SwipeRow, `data-swipe-x="row"`) may start one:
      // it only takes sideways swipes, and a show's episodes are all rows
      // (2026-12-05), as the pull-down drawer already allows.
      const onSwiper = e.target instanceof Element && e.target.closest('[data-swipe-x]:not([data-swipe-x="row"])') !== null
      // Opening needs the end of the page; closing only needs the row in sight,
      // because the page can grow under an open row (a taller machine from the
      // Player button) and leave it short of the end.
      // ⚠️ Never while `held`: the close would be refused, the swipe swallowed
      // all the same, and the page could not be scrolled back up at all.
      const ready = open ? !held && showing() : atEnd()
      // ⚠️ NOT THE PHONE'S OWN SWIPE (James, 2026-12-05: "When swiping up from
      // the bottom to show all apps or go to your home screen, it reveals the
      // hidden drawer at the same time"). A swipe that starts on the bottom
      // edge, or on the tab bar and mini player docked there, is the system's
      // home / app-switcher gesture or the dock's, never the drawer's.
      const y = e.touches[0]?.clientY ?? 0
      const onDock = e.target instanceof Element && e.target.closest('.jx-dock, .jx-tabs') !== null
      // ⚠️ NOT INSIDE A SHEET OR DIALOG (James, 2026-12-19: "show notes get
      // cut when too long and you can't scroll them in the drawer"). An open
      // sheet locks the page, which then always reads as at its end, so every
      // upward scroll in an episode's sheet was taken for this pull and
      // swallowed. The SDK's pull-down drawer skips the same targets.
      const inSheet = e.target instanceof Element &&
        e.target.closest('dialog, [role="dialog"], [role="alertdialog"], [aria-modal="true"], [data-phone-layer]') !== null
      const fromEdge = y >= window.innerHeight - SYSTEM_EDGE
      startY = !onSwiper && !onDock && !inSheet && !fromEdge && e.touches.length === 1 && ready ? y : null
      startX = e.touches[0]?.clientX ?? 0
      decided = false
      popped = false
    }
    const move = (e: TouchEvent) => {
      if (startY === null || e.touches.length !== 1 || !box.current) return
      // Towards what this swipe would do: up to open, down to close.
      const up = startY - e.touches[0].clientY
      const toward = open ? -up : up
      const dx = e.touches[0].clientX - startX
      if (!decided) {
        if (dx === 0 && up === 0) return
        decided = true
        // The other way, or more across than along: a scroll or a swipe.
        if (toward <= 0 || Math.abs(dx) > toward) {
          startY = null
          return
        }
      }
      // Ours from here — see the note on the rubber band above.
      if (e.cancelable) e.preventDefault()
      if (popped || toward < POP_AT) return
      popped = true
      if (open) {
        // A button just tapped in the row still has focus, and focus inside
        // is the other way in — let it go, or the row could not be focused
        // open again.
        const focused = document.activeElement
        if (focused instanceof HTMLElement && box.current.contains(focused)) focused.blur()
        settle(0)
        closer.current()
      } else {
        stop()
        settle(full())
        opener.current()
      }
    }
    const end = () => {
      startY = null
    }
    window.addEventListener('touchstart', start, { passive: true })
    window.addEventListener('touchmove', move, { passive: false })
    window.addEventListener('touchend', end)
    window.addEventListener('touchcancel', end)
    return () => {
      window.removeEventListener('touchstart', start)
      window.removeEventListener('touchmove', move)
      window.removeEventListener('touchend', end)
      window.removeEventListener('touchcancel', end)
    }
  }, [phone, open, held, settle, full, stop])

  if (!phone) return <>{children}</>
  return (
    <>
      <div
        ref={box}
        className="h-0 overflow-hidden opacity-0"
        onFocus={() => {
          if (!open) opener.current()
        }}
      >
        {/* `flow-root`, so the row's own top margin is inside the height measured. */}
        <div ref={inner} className="flow-root pb-2">
          <FoldOpen.Provider value={open}>{children}</FoldOpen.Provider>
        </div>
      </div>
      <FoldHint
        open={open}
        tip={hint?.tip ?? 'foldUp'}
        label={hint?.label}
        onOpen={() => {
          opener.current()
          // The row opens at the END of the page: go there to see it, or (a
          // tall fold) to its top, so what it revealed is what shows first.
          requestAnimationFrame(() => {
            const bar = document.querySelector('.jx-top')?.getBoundingClientRect().bottom ?? 0
            const top = box.current ? window.scrollY + box.current.getBoundingClientRect().top - bar - 8 : Infinity
            window.scrollTo({ top: Math.min(top, document.documentElement.scrollHeight), behavior: 'smooth' })
          })
        }}
      />
    </>
  )
}

/**
 * The first-run hint that the row is here (James, 2026-10-11: "for a new
 * user, give a hint so they know to swipe up to reveal the additional buttons
 * on the now playing screen"). A pill at the foot of the screen, a moment
 * after Now Playing opens; tapping it opens the row too. Once the row has been
 * opened — by the swipe or the pill — it is gone for good (the `foldUp` tip;
 * "Show the tips again" brings it back, like the others).
 */
function FoldHint({ open, onOpen, tip, label }: { open: boolean; onOpen(): void; tip: TipId; label?: string }) {
  const t = useT()
  const [shown, setShown] = useState(false)
  // Waits its turn behind "Tap here" on the record (`useHintTurn`).
  const turn = useHintTurn(tip, shown && !open)
  useEffect(() => {
    if (open) markTipSeen(tip)
  }, [open, tip])
  useEffect(() => {
    const timer = window.setTimeout(() => setShown(true), 1600)
    return () => window.clearTimeout(timer)
  }, [])
  if (!turn) return null
  // Above the tab bar and mini player when they are docked at the foot
  // (a show's page has both): under them, it could not be seen.
  let lift = 0
  document.querySelectorAll<HTMLElement>('.jx-tabs, .jx-dock').forEach((bar) => {
    const r = bar.getBoundingClientRect()
    if (r.height > 0 && r.top < window.innerHeight) lift = Math.max(lift, window.innerHeight - r.top)
  })
  return (
    <button
      type="button"
      onClick={onOpen}
      style={lift ? { bottom: lift + 14 } : undefined}
      className="fixed bottom-[calc(env(safe-area-inset-bottom)+14px)] left-1/2 z-30 flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-orange-600 px-4 py-2 text-[13px] font-semibold whitespace-nowrap text-white shadow-lg motion-safe:animate-[jb-tip-bob_1.6s_ease-in-out_infinite]"
    >
      <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M5 12l5-5 5 5" />
      </svg>
      {label ?? t('player.foldup_hint')}
    </button>
  )
}

/** A phone — the width below which the search box folds away too. */
function usePhone(): boolean {
  const query = '(max-width: 639px)'
  const [phone, setPhone] = useState(() => typeof window !== 'undefined' && window.matchMedia(query).matches)
  useEffect(() => {
    const media = window.matchMedia(query)
    const change = () => setPhone(media.matches)
    change()
    media.addEventListener('change', change)
    return () => media.removeEventListener('change', change)
  }, [])
  return phone
}
