// shelfDrag.ts — up and down between the shelves, by touch (Albums' jukebox
// layout and the Record bin; `usePageSnap` turns it on).
//
// ⚠️ OURS, NOT THE PHONE'S OWN SCROLLING (James, 2026-12-24: "After a swipe I
// find it too easy to accidentally swipe up or down again when trying to swipe
// left right"). Seen in the iOS Simulator, with the page's own scroll snapping:
//   - The page took about 0.8 s to come to rest after a flick, and until it
//     had, iOS gave it every touch: a sideways swipe never reached the shelf
//     (no touchstart at all), and any drift in it moved the page on.
//   - A swipe a little past 45 degrees counted as up or down, a whole shelf's
//     worth.
// CSS changes neither. So here `touch-action: pan-x` (native.css) leaves the
// sideways swipe native, and the page is moved by this: only for a swipe that
// is CLEARLY up or down, coming to rest in about a third of that time, and
// taking no touches from the shelves while it does.
//
// ⚠️ A SIDEWAYS SWIPE ALWAYS TURNS THE SHELF IN FOCUS. The phone moves the row
// itself when the swipe starts on it and is less than 45 degrees off level.
// Three others would do nothing, so they are moved from here (`turn`): one
// drifting a little past 45, one starting on the shelf's name or rail, and one
// made while the page is still coming to rest, whatever is under the finger.

/** The first this-many px of a touch decide which way it goes. */
const DECIDE_AT = 10
/** Up or down only when it goes this many times further that way than across. */
const CLEARLY = 1.4
/** Px per ms: let go at this speed or faster, and it is a flick to the next shelf. */
const FLICK = 0.25
/** How far a flick carries, in ms of its speed: a hard one passes several shelves. */
const CARRY_MS = 200
/** Let go slowly, it goes on to the next shelf past this share of the way there. */
const PAST = 0.35
/** The spring's pull, per second. */
const PULL = 20
/** Resting off a shelf this long (a scroll from outside the page's own drags) brings it to one. */
const IDLE_MS = 160

/** Where a page let go at `y`, moving at `v` px/ms, having started at `from`, comes to rest. */
export function restFor(stops: readonly number[], from: number, y: number, v: number): number {
  const nearest = (at: number) => stops.reduce((a, b) => (Math.abs(b - at) < Math.abs(a - at) ? b : a), stops[0] ?? at)
  const home = nearest(from)
  const way = Math.sign(y - from)
  if (way === 0) return home
  const ahead = stops.filter((s) => (s - home) * way > 1)
  const next = way > 0 ? ahead[0] : ahead[ahead.length - 1]
  if (next === undefined) return home
  const flicked = v * way >= FLICK
  // Turned back before letting go: it stays.
  if (v * way <= -FLICK) return home
  const reach = nearest(flicked ? y + v * CARRY_MS : y)
  if ((reach - next) * way > 0) return reach
  return flicked || Math.abs(y - home) > Math.abs(next - home) * PAST ? next : home
}

/** The finger has the open drawer, which moves (or freezes) the page itself (the SDK's PullDrawer). */
function drawerHasIt(): boolean {
  const drawer = document.querySelector<HTMLElement>('.jx-main [data-pull-drawer="open"]')
  if (!drawer || window.scrollY > 1) return false
  return !drawer.querySelector('input')?.value.trim()
}

/** ⚠️ Kept within the page: iOS lets `scrollTo` pull it past its ends, which stopped the pull-down drawer opening. */
function scrollPage(y: number): void {
  const max = Math.max(0, document.documentElement.scrollHeight - window.innerHeight)
  window.scrollTo(0, Math.max(0, Math.min(max, y)))
}

/** A shelf or crate, its row of records, and one record in it. */
const SHELF = '[data-shelf], .jx-bin'
const ROW = '[data-swipe-x]'
const RECORD = '[data-shelf-item], .jx-bin-rec'

/** Where the row's scroll puts each of its records in the middle. */
function recordStops(row: HTMLElement): number[] {
  const box = row.getBoundingClientRect()
  const middle = box.left + row.clientWidth / 2 - row.scrollLeft
  return Array.from(row.querySelectorAll(RECORD), (el) => {
    const r = el.getBoundingClientRect()
    return Math.round(r.left + r.width / 2 - middle)
  })
}

/** Moves something to `to` on a critically damped spring: it carries the finger's speed on, with no bounce. */
function spring(from: number, to: number, v: number, put: (at: number) => void, done: () => void): () => void {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    put(to)
    done()
    return () => {}
  }
  const off = from - to
  const push = v * 1000 + PULL * off
  const began = performance.now()
  let frame = 0
  const step = (now: number) => {
    const s = Math.max(0, now - began) / 1000
    const left = (off + push * s) * Math.exp(-PULL * s)
    const there = s > 0.1 && Math.abs(left) < 0.5
    put(there ? to : to + left)
    if (there) done()
    else frame = requestAnimationFrame(step)
  }
  frame = requestAnimationFrame(step)
  return () => cancelAnimationFrame(frame)
}

interface Drag {
  id: number
  target: Element
  x: number
  y: number
  way: 'none' | 'down' | 'across'
  /** The shelf's row a sideways swipe turns, and whether the finger is on it. */
  row: HTMLElement | null
  onRow: boolean
  /** Kept from the phone from its first movement: it will not move the row, so we must. */
  ours: boolean
  /** Moving that row from here (`turn`), and where it was last put. */
  turning: boolean
  put: number
  /** Where the page (or the row) was, and the finger, as it was decided. */
  from: number
  grabbed: number
  at: { p: number; t: number }[]
}

/** Drives the page between `stopsNow()` by touch until the returned function is called. The stops are the shelves', in order. */
export function driveShelves(page: HTMLElement, stopsNow: () => number[]): () => void {
  let idle = 0
  let touching = false
  let drag: Drag | null = null
  /** Where the page is gliding to, and what stops it. */
  let gliding: { to: number; stop(): void } | null = null
  /** The row coming to rest from `turn`, and what stops it. */
  let settling: { row: HTMLElement; stop(): void } | null = null

  const stopPage = () => {
    gliding?.stop()
    gliding = null
  }
  const stopRow = () => {
    if (!settling) return
    settling.stop()
    settling.row.style.scrollSnapType = ''
    settling = null
  }
  const glide = (to: number, v: number) => {
    stopPage()
    let over = false
    const stop = spring(window.scrollY, to, v, scrollPage, () => {
      over = true
      gliding = null
    })
    if (!over) gliding = { to, stop }
  }
  /** The row of the shelf in focus, or of the one the page is on its way to. */
  const focusedRow = (): HTMLElement | null => {
    const y = gliding?.to ?? window.scrollY
    const stops = stopsNow()
    const near = stops.reduce((best, s, i) => (Math.abs(s - y) < Math.abs(stops[best] - y) ? i : best), 0)
    const shelves = page.querySelectorAll<HTMLElement>('.jx-web [data-shelf], .jx-bins > .jx-bin')
    return shelves[Math.min(near, shelves.length - 1)]?.querySelector<HTMLElement>(ROW) ?? null
  }

  /** Stops following the element touched. */
  let unfollow = () => {}
  /**
   * ⚠️ iOS keeps sending a touch to the element it began on, even once that is
   * gone from the page, and then it reaches nothing above it. Turning a crate
   * redraws the label under the finger, so the finger lifting was never heard:
   * the row stopped between records and the press counted as a hold.
   */
  const follow = (target: Element) => {
    unfollow()
    const gone = (fn: (e: TouchEvent) => void) => (e: Event) => { if (!page.contains(target)) fn(e as TouchEvent) }
    const [m, u] = [gone(move), gone(end)]
    target.addEventListener('touchmove', m, { passive: false })
    target.addEventListener('touchend', u)
    target.addEventListener('touchcancel', u)
    unfollow = () => {
      target.removeEventListener('touchmove', m)
      target.removeEventListener('touchend', u)
      target.removeEventListener('touchcancel', u)
    }
  }

  const start = (e: TouchEvent) => {
    touching = true
    // A second finger: the first one still has it.
    if (e.touches.length > 1) return
    const touch = e.touches[0]
    const target = e.target
    // A hair off the top is the top: the pull-down drawer opens only from 0.
    if (!gliding && window.scrollY !== 0 && Math.abs(window.scrollY) < 3) window.scrollTo(0, 0)
    drag = null
    if (!(target instanceof Element) || target.closest('dialog, [role="dialog"]') || drawerHasIt()) return
    const shelf = target.closest(SHELF)
    const row = gliding ? focusedRow() : shelf?.querySelector<HTMLElement>(ROW) ?? null
    drag = {
      id: touch.identifier, target, x: touch.clientX, y: touch.clientY, way: 'none',
      row, onRow: !!row && row.contains(target), ours: false, turning: false, put: 0, from: 0, grabbed: 0, at: [],
    }
    follow(target)
    if (settling && settling.row === row) stopRow()
  }
  const track = (at: Drag['at'], p: number, t: number) => [...at.filter((x) => t - x.t < 80), { p, t }]
  const move = (e: TouchEvent) => {
    const touch = Array.from(e.touches).find((t) => t.identifier === drag?.id)
    if (!drag || !touch) return
    // On a shelf going past, not the one it will rest on: the phone must not turn that one.
    if (drag.row && !drag.onRow && e.cancelable) e.preventDefault()
    if (drag.way === 'none') {
      const across = touch.clientX - drag.x
      const down = touch.clientY - drag.y
      // ⚠️ Steep: iOS claims the row for it, puts it back where it was, and
      // then does not move it. Refused at the start, it never does.
      if (drag.onRow && e.cancelable && down !== 0 && Math.abs(down) >= Math.abs(across)) {
        e.preventDefault()
        drag.ours = true
      }
      if (Math.hypot(across, down) < DECIDE_AT) return
      drag.way = Math.abs(down) > Math.abs(across) * CLEARLY ? 'down' : 'across'
      // A swipe, so not a press held: the phone says so only for the swipes it
      // moves itself.
      drag.target.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true, pointerType: 'touch' }))
      if (drag.way === 'down') {
        stopPage()
        drag.from = window.scrollY
        // From here, not from where it touched down: no jump of DECIDE_AT px.
        drag.grabbed = touch.clientY
      } else if (drag.row && (!drag.onRow || drag.ours || Math.abs(down) >= Math.abs(across))) {
        // Across, and the phone won't move the row: we do. A page still
        // coming to rest carries on under it.
        stopRow()
        drag.turning = true
        drag.row.style.scrollSnapType = 'none'
        // Laid out without its snapping before it is first moved, or that
        // first move is snapped back.
        void drag.row.offsetWidth
        drag.from = drag.put = drag.row.scrollLeft
        drag.grabbed = touch.clientX
      }
    }
    if (drag.way === 'down') {
      drag.at = track(drag.at, touch.clientY, e.timeStamp)
      scrollPage(drag.from + drag.grabbed - touch.clientY)
    } else if (drag.turning && drag.row) {
      // The phone took it after all: leave it to it.
      if (drag.onRow && !drag.ours && Math.abs(drag.row.scrollLeft - drag.put) > 8) {
        drag.row.style.scrollSnapType = ''
        drag.turning = false
        return
      }
      drag.at = track(drag.at, touch.clientX, e.timeStamp)
      drag.row.scrollLeft = drag.from + drag.grabbed - touch.clientX
      drag.put = drag.row.scrollLeft
    }
  }
  const end = (e: TouchEvent) => {
    touching = e.touches.length > 0
    if (drag && !Array.from(e.changedTouches).some((t) => t.identifier === drag?.id)) return
    unfollow()
    const was = drag
    drag = null
    if (!was || (was.way !== 'down' && !was.turning)) return
    const first = was.at[0]
    const last = was.at[was.at.length - 1]
    // Held still before letting go is no flick.
    const fresh = first && last && last.t > first.t && e.timeStamp - last.t < 60
    const v = fresh ? (first.p - last.p) / (last.t - first.t) : 0
    if (was.way === 'down') {
      glide(restFor(stopsNow(), was.from, window.scrollY, v), v)
      return
    }
    const row = was.row
    if (!row) return
    const to = restFor(recordStops(row), was.from, row.scrollLeft, v)
    let over = false
    const stop = spring(row.scrollLeft, to, v, (x) => { row.scrollLeft = x }, () => {
      over = true
      row.style.scrollSnapType = ''
      settling = null
    })
    if (!over) settling = { row, stop }
  }
  // Scrolled some other way (from the bar, a keyboard, VoiceOver), or the page
  // changed height above the shelf (as it is drawn again on Back): once it has
  // stopped, to the nearest shelf.
  const onScroll = () => {
    window.clearTimeout(idle)
    idle = window.setTimeout(() => {
      if (touching || gliding || drawerHasIt()) return
      const y = window.scrollY
      const to = stopsNow().reduce((a, b) => (Math.abs(b - y) < Math.abs(a - y) ? b : a), Infinity)
      if (Number.isFinite(to) && Math.abs(to - y) > 0.5) glide(to, 0)
    }, IDLE_MS)
  }

  page.addEventListener('touchstart', start, { passive: true })
  page.addEventListener('touchmove', move, { passive: false })
  page.addEventListener('touchend', end, { passive: true })
  page.addEventListener('touchcancel', end, { passive: true })
  window.addEventListener('scroll', onScroll, { passive: true })
  const grew = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(onScroll)
  grew?.observe(page)
  return () => {
    grew?.disconnect()
    stopPage()
    stopRow()
    unfollow()
    window.clearTimeout(idle)
    page.removeEventListener('touchstart', start)
    page.removeEventListener('touchmove', move)
    page.removeEventListener('touchend', end)
    page.removeEventListener('touchcancel', end)
    window.removeEventListener('scroll', onScroll)
  }
}
