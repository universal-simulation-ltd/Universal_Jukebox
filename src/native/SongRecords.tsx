/**
 * The Songs tab as records (James, 2026-12-19: "on Jukebox I want to make the
 * songs default view look nicer. Disc after disc looks a bit too boring", then,
 * of the proposals, "I like J and K - try building both to test").
 *
 * - `RecordShelves` (K, "Records"): each song a 45 standing on a wooden shelf,
 *   its title and artist under the shelf, a shelf per letter that scrolls
 *   sideways.
 * - `RecordBins` (J, "Record bin"): a record shop's crate per run of letters,
 *   the records' tops showing over its front, a cream card before each letter.
 *   Swiping along, the record in the middle pops up on its own (its title
 *   shows under the crate; James, 2026-12-20: "as swiping pop the record up
 *   automatically instead of by tapping"). A tap on another record brings it
 *   to the middle; a tap on the popped one, or on its title, plays it. The
 *   view opens on the playing song's crate with that record up (the last one
 *   played when nothing is), and every other crate opens at its middle record
 *   (James, 2026-12-20: "Always start the view on the playing record (or last
 *   played if not playing), start each line in the middle of the bins").
 *   Each crate has a record shop's name on its front, Bargain Basement, Staff
 *   Picks and so on, in a new order each visit, the letters it holds under it
 *   (James, 2026-12-20: "Label all record bins as things like 'bargain
 *   basement' and things you might see in a record shop").
 *   The records are in brown paper sleeves, each with its title handwritten
 *   on a strip of tape and the album's art in the sleeve's hole, and only the
 *   crate in the middle of the screen has its record out of the sleeve
 *   (James, 2026-12-20, of the sleeve proposals L and M: "Try M, with only the
 *   currently focused shelf have a record popping out").
 *   Above the A–Z crates, some crates are what their name says (James,
 *   2026-12-20: "could we have certain ones like just in, which show your
 *   latest songs on that line?"): Just In your newest songs, Staff Picks your
 *   most played, Listening Booth what you played lately, Golden Oldies the
 *   oldest by year, Hidden Gems songs not played yet. Each plays its own
 *   songs, in its own order. Not while searching.
 *
 * Both play the whole list from the song tapped, as the list does, and a hold
 * (or ⋯ in the bin) opens the song's options. The playing song's record turns.
 * In Random order there are no letters: shelves and crates of a dozen.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import Record45 from '../components/Record45'
import Cover from '../components/Cover'
import TrackOptions from '../components/TrackOptions'
import { sortName } from '../lib/collate'
import { shownName } from '../lib/format'
import { haptic } from '../lib/haptics'
import type { Album, Track } from '../lib/types'
import { useT } from '../i18n'
import { readSession } from '../lib/session'
import { currentTrack, usePlayerStore } from '../stores/playerStore'
import { usePlayCounts, MOST_PLAYED_MIN, type PlayCount } from '../lib/playCounts'
import { IconMore } from './icons'

/** Songs drawn per shelf or crate at first; more as it is scrolled along. */
const STEP = 24
/** In Random order: songs per shelf or crate. */
/** How far a crate's sleeve stands up out of it (`.jx-bin-rec.up`): part of the crate as it is seen. */
const RECORD_UP = 76
/** Each sleeve leans a little, as in a real crate; the one that is up stands straight. */
const TILTS = ['-1.5deg', '1deg', '-0.5deg', '1.5deg', '-1deg', '0.5deg']

/** The screen between the top bar and the dock (the mini player and tabs). */
function openScreen(): { top: number; bottom: number } {
  const top = document.querySelector('.jx-top')?.getBoundingClientRect().bottom ?? 0
  const dock = document.querySelector('.jx-dock')?.getBoundingClientRect().top
  return { top, bottom: dock && dock > top ? dock : window.innerHeight }
}
/** Records either side of the one that is up drawn with their sleeve; the rest are plain discs. */
const DRAWN_EITHER_SIDE = 10
const RANDOM_RUN = 12
/** A crate takes letters until it holds at least this many songs… */
const BIN_MIN = 10
/** …and a shelf of records this many, so a small library isn't a page of half-empty shelves. */
const SHELF_MIN = 6
const HOLD_MS = 450

/** The crates' shop names (`native.bin_name_*`). */
const BIN_NAMES = [
  'native.bin_name_1', 'native.bin_name_2', 'native.bin_name_3', 'native.bin_name_4',
  'native.bin_name_5', 'native.bin_name_6', 'native.bin_name_7', 'native.bin_name_8',
  'native.bin_name_9', 'native.bin_name_10', 'native.bin_name_11', 'native.bin_name_12',
  'native.bin_name_13', 'native.bin_name_14', 'native.bin_name_15', 'native.bin_name_16',
] as const
type BinName = (typeof BIN_NAMES)[number]

/** A number from a string and a seed: a stable random order. */
function mix(text: string, seed: number): number {
  let h = seed | 0
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 2654435761)
  return (h ^ (h >>> 16)) >>> 0
}

/** Songs in a crate that is what its name says (`themedBins`). */
const THEMED_SIZE = 12
/** Fewer than this and the crate is left out: three records is not a crate. */
const THEMED_MIN = 3
type ThemeSub = 'native.bin_sub_now' | 'native.bin_sub_new' | 'native.bin_sub_most' | 'native.bin_sub_lately' | 'native.bin_sub_oldest' | 'native.bin_sub_unplayed'

/**
 * The crates that are what their names say, from the whole list (not only the
 * songs drawn so far), in this order, each left out when it would hold fewer
 * than THEMED_MIN songs. Hidden Gems is a random pick, the same one for as
 * long as the view is open (`seed`), so a song counting as played does not
 * shuffle it under a thumb.
 */
function themedBins(all: Track[], counts: Record<string, PlayCount>, seed: number): Run[] {
  const out: Run[] = []
  const add = (key: string, name: BinName, sub: ThemeSub, tracks: Track[]) => {
    if (tracks.length >= THEMED_MIN) out.push({ key: `theme-${key}`, label: '', start: 0, tracks: tracks.slice(0, THEMED_SIZE), name, sub, own: true })
  }
  // Newest first, by when each song came into the library.
  add('new', 'native.bin_name_14', 'native.bin_sub_new', [...all].filter((x) => x.mtime > 0).sort((a, b) => b.mtime - a.mtime))
  add('most', 'native.bin_name_3', 'native.bin_sub_most', [...all].filter((x) => (counts[x.id]?.n ?? 0) >= MOST_PLAYED_MIN).sort((a, b) => counts[b.id].n - counts[a.id].n || counts[b.id].last - counts[a.id].last))
  add('lately', 'native.bin_name_16', 'native.bin_sub_lately', [...all].filter((x) => counts[x.id]).sort((a, b) => counts[b.id].last - counts[a.id].last))
  add('oldest', 'native.bin_name_7', 'native.bin_sub_oldest', [...all].filter((x) => (x.year ?? 0) > 0).sort((a, b) => (a.year ?? 0) - (b.year ?? 0)))
  const unplayed = all
    .filter((x) => !counts[x.id])
    .map((x) => ({ x, k: mix(x.id, seed) }))
    .sort((a, b) => a.k - b.k)
    .map((e) => e.x)
  add('unplayed', 'native.bin_name_6', 'native.bin_sub_unplayed', unplayed)
  return out
}

/** The names in a fresh order: no two crates share one until all sixteen are used. */
function shuffledNames(): BinName[] {
  const out = [...BIN_NAMES]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

/** The letter a song files under: its title without "The"/"A"/"An", accents off; '#' for anything else. */
function letterOf(title: string): string {
  const c = sortName(title).normalize('NFD').replace(/[\u0300-\u036f]/g, '').charAt(0).toUpperCase()
  return /[A-Z]/.test(c) ? c : '#'
}

interface Run {
  key: string
  /** "B", "A–C"; empty in Random order. */
  label: string
  /** Index of each song in the whole list (the queue). */
  start: number
  tracks: Track[]
  /** A crate that is what its name says: its name, the line under it, and it plays its own songs. */
  name?: BinName | 'native.bin_name_now'
  sub?: ThemeSub
  own?: true
  /** The Now Spinning crate: the song playing, then what is up next; it plays by moving the queue along. */
  now?: true
}

/** Consecutive runs of songs, by letter (or a dozen at a time when there are no letters). */
function runsOf(tracks: Track[], byLetter: boolean): { letter: string; start: number; tracks: Track[] }[] {
  const runs: { letter: string; start: number; tracks: Track[] }[] = []
  tracks.forEach((track, i) => {
    const letter = byLetter ? letterOf(track.title) : String(Math.floor(i / RANDOM_RUN))
    const last = runs[runs.length - 1]
    if (last && last.letter === letter) last.tracks.push(track)
    else runs.push({ letter, start: i, tracks: [track] })
  })
  return runs
}

/** Letters merged into groups of at least `min` songs: "B" alone when it is big, "C–F" when they are small. */
function groupsOf(tracks: Track[], byLetter: boolean, min: number): Run[] {
  const out: Run[] = []
  for (const r of runsOf(tracks, byLetter)) {
    const last = out[out.length - 1]
    if (byLetter && last && last.tracks.length < min) {
      last.tracks.push(...r.tracks)
      last.label = `${last.label.charAt(0)}–${r.letter}`
    } else out.push({ key: `${r.letter}-${r.start}`, label: byLetter ? r.letter : '', start: r.start, tracks: [...r.tracks] })
  }
  return out
}

function useOwnHold(onHold: (i: number) => void) {
  const hold = useRef<{ timer: number; fired: boolean } | null>(null)
  const cancel = () => {
    if (hold.current) window.clearTimeout(hold.current.timer)
  }
  const start = (i: number) => {
    cancel()
    const h = { timer: 0, fired: false }
    h.timer = window.setTimeout(() => {
      h.fired = true
      haptic('tap')
      onHold(i)
    }, HOLD_MS)
    hold.current = h
  }
  /** True when the click that follows a hold should be ignored. */
  const consumed = () => {
    if (hold.current?.fired) {
      hold.current = null
      return true
    }
    return false
  }
  const props = (i: number) => ({
    onPointerDown: (e: React.PointerEvent) => { if (e.pointerType !== 'mouse') start(i) },
    onPointerUp: cancel,
    onPointerLeave: cancel,
    onPointerCancel: cancel,
    onContextMenu: (e: React.MouseEvent) => { e.preventDefault(); onHold(i) },
  })
  return { props, consumed, cancel }
}

/** Draws more of a long run as its row is scrolled towards the end. */
/**
 * Is this element within a screen and a half of being on screen? Measured
 * before the first paint, so a crate that opens on screen is drawn at once,
 * then followed with an observer.
 */
function useNearScreen(el: RefObject<HTMLElement | null>): boolean {
  const [near, setNear] = useState(false)
  useLayoutEffect(() => {
    const node = el.current
    if (!node) return
    const r = node.getBoundingClientRect()
    const reach = window.innerHeight * 1.5
    setNear(r.bottom > -reach && r.top < window.innerHeight + reach)
    if (typeof IntersectionObserver === 'undefined') {
      setNear(true)
      return
    }
    const io = new IntersectionObserver(([entry]) => setNear(entry.isIntersecting), { rootMargin: '150% 0px' })
    io.observe(node)
    return () => io.disconnect()
  }, [el])
  return near
}

function useGrowingRow(total: number) {
  const [shown, setShown] = useState(Math.min(total, STEP))
  const onScroll = (e: React.UIEvent<HTMLElement>) => {
    const el = e.currentTarget
    if (shown < total && el.scrollLeft + el.clientWidth > el.scrollWidth - 600) setShown((n) => Math.min(total, n + STEP))
  }
  return { shown: Math.min(shown, total), onScroll }
}

// ── K: records on a shelf per letter ─────────────────────────────────────────

export function RecordShelves({ tracks, albums, onPlay, byLetter }: { tracks: Track[]; albums: Album[]; onPlay(index: number): void; byLetter: boolean }) {
  const t = useT()
  const albumOf = useMemo(() => new Map(albums.map((a) => [a.id, a])), [albums])
  const runs = useMemo(() => groupsOf(tracks, byLetter, SHELF_MIN), [tracks, byLetter])
  const [options, setOptions] = useState<number | null>(null)
  const hold = useOwnHold(setOptions)
  return (
    <div className="jx-recs">
      {options !== null && tracks[options] && (
        <TrackOptions track={tracks[options]} onPlay={() => onPlay(options)} onClose={() => setOptions(null)} />
      )}
      {runs.map((run) => (
        <section key={run.key} className="jx-recs-run">
          {run.label && (
            <h2 className="jx-recs-letter">
              {run.label} <small>{t.plural('common.tracks', run.tracks.length)}</small>
            </h2>
          )}
          <ShelfRow run={run} albumOf={albumOf} hold={hold} onPlay={onPlay} />
        </section>
      ))}
    </div>
  )
}

function ShelfRow({ run, albumOf, hold, onPlay }: { run: Run; albumOf: Map<string, Album>; hold: ReturnType<typeof useOwnHold>; onPlay(i: number): void }) {
  const playingId = usePlayerStore((s) => currentTrack(s)?.id)
  const isPlaying = usePlayerStore((s) => s.playing)
  const row = useGrowingRow(run.tracks.length)
  return (
    <div className="jx-recs-row" data-swipe-x="row" onScroll={row.onScroll}>
      {run.tracks.slice(0, row.shown).map((track, j) => {
        const i = run.start + j
        const on = track.id === playingId
        return (
          <button
            key={track.id}
            type="button"
            className={`jx-recs-item${on ? ' on' : ''}${on && isPlaying ? ' playing' : ''}`}
            aria-current={on ? 'true' : undefined}
            onClick={() => { if (!hold.consumed()) onPlay(i) }}
            {...hold.props(i)}
          >
            <span className="jx-recs-disc"><Record45 album={albumOf.get(track.albumId)} grooves={5} /></span>
            <span className="jx-recs-plank" aria-hidden />
            <b>{track.title}</b>
            <small>{shownName(track.artist ?? track.albumArtist)}</small>
          </button>
        )
      })}
    </div>
  )
}

// ── J: a record shop's crates ────────────────────────────────────────────────

export function RecordBins({ tracks, albums, onPlay, byLetter, themeFrom, onPlayList }: {
  tracks: Track[]
  albums: Album[]
  onPlay(index: number): void
  byLetter: boolean
  /** The whole list, for the crates that are what their names say; none when searching. */
  themeFrom?: Track[]
  /** Play a themed crate's own songs from one of them. */
  onPlayList?(list: Track[], index: number): void
}) {
  const albumOf = useMemo(() => new Map(albums.map((a) => [a.id, a])), [albums])
  const counts = usePlayCounts((s) => s.counts)
  // Letters go into a crate until it holds BIN_MIN songs: a big letter is a
  // crate of its own, the small ones share. The themed crates go first.
  const [seed] = useState(() => Math.floor(Math.random() * 2 ** 31))
  const themed = useMemo(() => (themeFrom && onPlayList ? themedBins(themeFrom, counts, seed) : []), [themeFrom, onPlayList, counts, seed])
  // ⚠️ NOW SPINNING, FIRST (James, 2026-12-20: "When coming back from now
  // playing (side swipe) be at the top of the list with the now playing one
  // on the first crate"): while a song is loaded, a crate above the rest holds
  // it, up, then what plays after it; and the view opens at the top.
  const queue = usePlayerStore((s) => s.queue)
  const order = usePlayerStore((s) => s.order)
  const cursor = usePlayerStore((s) => s.cursor)
  const nowBin = useMemo<Run | null>(() => {
    if (!themeFrom || !onPlayList || cursor < 0) return null
    const list = order.slice(cursor, cursor + THEMED_SIZE).map((i) => queue[i]).filter(Boolean)
    if (list.length === 0) return null
    return { key: `theme-now-${list[0].id}`, label: '', start: 0, tracks: list, name: 'native.bin_name_now', sub: 'native.bin_sub_now', own: true, now: true }
  }, [themeFrom, onPlayList, queue, order, cursor])
  const bins = useMemo(() => [...(nowBin ? [nowBin] : []), ...themed, ...groupsOf(tracks, byLetter, BIN_MIN)], [nowBin, themed, tracks, byLetter])
  const [options, setOptions] = useState<{ track: Track; play(): void } | null>(null)
  const playIn = (bin: Run, j: number) => {
    if (bin.now) {
      // The one playing goes on (or carries on if paused); a later one is a jump along the queue.
      const player = usePlayerStore.getState()
      if (j === 0) {
        if (!player.playing) player.resume()
      } else player.jumpTo(player.cursor + j)
    } else if (bin.own) onPlayList?.(bin.tracks, j)
    else onPlay(bin.start + j)
  }
  // The song the view opens on: the one playing (or paused), else the last
  // one played. The player can settle on its song a moment after the view
  // opens, so it is followed until the view is first touched; after that the
  // crates stay where they were swiped, whatever plays.
  const live = usePlayerStore((s) => currentTrack(s)?.id ?? null)
  const [leadId, setLeadId] = useState<string | null>(() => live ?? readSession()?.trackId ?? null)
  const touched = useRef(false)
  useEffect(() => {
    if (!touched.current && live) setLeadId(live)
  }, [live])
  const [shuffled] = useState(shuffledNames)
  // The themed crates' names are theirs alone.
  const names = useMemo(() => {
    const taken = new Set<string | undefined>(themed.map((b) => b.name))
    return shuffled.filter((n) => !taken.has(n))
  }, [shuffled, themed])
  const binsEl = useRef<HTMLDivElement>(null)
  // ⚠️ THE PAGE SPRINGS TO EACH CRATE (James, 2026-12-20: "Instead of a free
  // scroll, have a spring to each shelf on record bins"): the document snaps,
  // while the bins are on screen, so a flick comes to rest with a crate at the
  // top, under the bar, its record's room above it (`native.css`,
  // `html.jx-bin-snap`). The page's top and its "Show more" are snap points
  // too, or they could not be reached.
  useLayoutEffect(() => {
    const root = document.documentElement
    // The open screen, for the snap to centre in; again whenever the dock
    // changes (the mini player comes and goes).
    const measure = () => {
      const { top, bottom } = openScreen()
      root.style.setProperty('--jx-bar-h', `${Math.round(top)}px`)
      root.style.setProperty('--jx-dock-h', `${Math.round(window.innerHeight - bottom)}px`)
    }
    measure()
    root.classList.add('jx-bin-snap')
    const dock = document.querySelector('.jx-dock')
    const ro = dock && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null
    if (dock) ro?.observe(dock)
    return () => {
      ro?.disconnect()
      root.classList.remove('jx-bin-snap')
      root.style.removeProperty('--jx-bar-h')
      root.style.removeProperty('--jx-dock-h')
    }
  }, [])
  // Its crate in the MIDDLE of the screen, between the bar and the dock, its
  // record standing up out of it counted in (James, 2026-12-20: "Show the
  // currently focused bargain bin in the middle of the screen"), where the
  // page's snap puts every crate it comes to rest on.
  // Once per song: the list changing under a search is not a reason to jump,
  // but a crate that was not there yet (the library still loading) is.
  const placed = useRef<string | null>(null)
  const binsNow = useRef(bins)
  binsNow.current = bins
  useEffect(() => {
    if (!leadId || touched.current || placed.current === leadId) return
    if (bins[0]?.now) {
      // Its crate is the first: the top of the page, after the tab's own
      // scroll there, and again for Safari (below).
      placed.current = leadId
      const top = () => {
        if (!touched.current && placed.current === leadId) window.scrollTo(0, 0)
      }
      window.setTimeout(top, 120)
      window.setTimeout(top, 450)
      window.setTimeout(top, 1000)
      return
    }
    const at = bins.findIndex((b) => !b.own && b.tracks.some((x) => x.id === leadId))
    if (at < 0) return
    placed.current = leadId
    // After the tab's own scroll to the top, which runs over the next two
    // frames (`NativeApp`, `openTabAtTop`) and would undo this; and once more
    // a little later, for a phone still laying a big library out. ⚠️ Not
    // cleared when the crates change: this runs once per song, so a cleared
    // timer would never be set again. Gone with the view, `binsEl` is null.
    const go = () => {
      if (touched.current || placed.current !== leadId) return
      const now = binsNow.current.findIndex((b) => !b.own && b.tracks.some((x) => x.id === leadId))
      const crate = now >= 0 ? binsEl.current?.querySelectorAll(':scope > .jx-bin')[now] : null
      if (!crate || !binsEl.current) return
      const screen = openScreen()
      const box = crate.getBoundingClientRect()
      const y = Math.max(0, Math.round(window.scrollY + (box.top - RECORD_UP + box.bottom) / 2 - (screen.top + screen.bottom) / 2))
      // The last crates of a library cannot scroll that far: room is made
      // under them so they can.
      const short = y - (document.scrollingElement!.scrollHeight - window.innerHeight)
      if (short > 0) binsEl.current.style.paddingBottom = `${Math.ceil(short)}px`
      window.scrollTo(0, y)
    }
    // ⚠️ AND ONCE MORE AT A SECOND: Safari, unlike Chrome, does not hold the
    // page still when something above the crates (the Resume card, a banner)
    // changes height after the jump, so the crate would drift down.
    window.setTimeout(go, 120)
    window.setTimeout(go, 450)
    window.setTimeout(go, 1000)
  }, [leadId, bins])
  // ⚠️ ONLY THE CRATE IN THE MIDDLE OF THE SCREEN HAS ITS RECORD OUT (James,
  // 2026-12-20: "with only the currently focused shelf have a record popping
  // out"): the crate whose middle is nearest the open screen's, where the
  // page's snap rests one. Followed as the page scrolls, once a frame at most.
  const [focusAt, setFocusAt] = useState(-1)
  useEffect(() => {
    let frame = 0
    const measure = () => {
      const crates = binsEl.current?.querySelectorAll(':scope > .jx-bin')
      if (!crates || crates.length === 0) return
      const screen = openScreen()
      const mid = (screen.top + screen.bottom) / 2
      let best = -1
      let gap = Infinity
      crates.forEach((crate, n) => {
        const box = crate.getBoundingClientRect()
        const d = Math.abs((box.top - RECORD_UP + box.bottom) / 2 - mid)
        if (d < gap) {
          gap = d
          best = n
        }
      })
      setFocusAt(best)
    }
    const onScroll = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(measure)
    }
    measure()
    // Again once the opening jump to the playing song's crate has run.
    const later = window.setTimeout(measure, 1100)
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll)
    return () => {
      cancelAnimationFrame(frame)
      window.clearTimeout(later)
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onScroll)
    }
  }, [bins])
  const touch = () => {
    touched.current = true
  }
  return (
    <div ref={binsEl} className="jx-bins" onPointerDown={touch} onWheel={touch}>
      {options && <TrackOptions track={options.track} onPlay={options.play} onClose={() => setOptions(null)} />}
      {bins.map((bin, n) => (
        <Bin
          key={bin.key}
          bin={bin}
          name={bin.name ?? names[(n - themed.length - (nowBin ? 1 : 0)) % names.length]}
          albumOf={albumOf}
          onPlay={(j) => playIn(bin, j)}
          onOptions={(j) => setOptions({ track: bin.tracks[j], play: () => playIn(bin, j) })}
          byLetter={byLetter && !bin.own}
          // The song the view opens on is found in its A–Z crate, not in
          // Listening Booth or Just In, which hold it as often as not.
          leadId={bin.now ? bin.tracks[0].id : bin.own ? null : leadId}
          focused={n === focusAt}
        />
      ))}
    </div>
  )
}

function Bin({ bin, name, albumOf, onPlay, onOptions, byLetter, leadId, focused }: {
  bin: Run
  /** The shop's name for it, on its front. */
  name: BinName | 'native.bin_name_now'
  albumOf: Map<string, Album>
  /** Play from this crate's song `j`. */
  onPlay(j: number): void
  /** The options for this crate's song `j`. */
  onOptions(j: number): void
  byLetter: boolean
  /** The song the view opens on, if it is in this crate. */
  leadId: string | null
  /** The crate in the middle of the screen: its record is out of its sleeve. */
  focused: boolean
}) {
  const t = useT()
  const playingId = usePlayerStore((s) => currentTrack(s)?.id)
  const isPlaying = usePlayerStore((s) => s.playing)
  const row = useGrowingRow(bin.tracks.length)
  const hold = useOwnHold(onOptions)
  // The record out of the crate: the one in the middle of it, or the song the
  // view opened on; then whichever is in the middle as it is swiped.
  const startAt = () => {
    const lead = leadId ? bin.tracks.findIndex((x) => x.id === leadId) : -1
    return lead >= 0 ? lead : Math.floor((bin.tracks.length - 1) / 2)
  }
  const [picked, setPicked] = useState<number>(startAt)
  const up = picked
  /** Bumped to put the picked record in the middle without a glide. */
  const [jump, setJump] = useState(0)
  const upNow = useRef(up)
  upNow.current = up
  const rowEl = useRef<HTMLDivElement>(null)
  /** While a tapped record glides to the middle, the ones it passes stay down. */
  const steering = useRef<number | null>(null)
  const frame = useRef(0)
  const offsetOf = (j: number) => {
    const el = rowEl.current
    const rec = el?.querySelector<HTMLElement>(`.jx-bin-rec[data-j="${j}"]`)
    if (!el || !rec) return 0
    const box = el.getBoundingClientRect()
    const r = rec.getBoundingClientRect()
    return r.left + r.width / 2 - (box.left + el.clientWidth / 2)
  }
  /** The record nearest the middle of the crate, popped up. */
  const popMiddle = () => {
    const el = rowEl.current
    if (!el || steering.current !== null) return
    const box = el.getBoundingClientRect()
    const mid = box.left + el.clientWidth / 2
    let best = -1
    let gap = Infinity
    el.querySelectorAll<HTMLElement>('.jx-bin-rec').forEach((rec) => {
      const r = rec.getBoundingClientRect()
      const d = Math.abs(r.left + r.width / 2 - mid)
      if (d < gap) {
        gap = d
        best = Number(rec.dataset.j)
      }
    })
    if (best >= 0 && best !== upNow.current) {
      haptic('tick')
      setPicked(best)
    }
  }
  const glideTo = (j: number) => {
    const el = rowEl.current
    if (!el) return
    steering.current = j
    setPicked(j)
    haptic('tap')
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    el.scrollBy({ left: offsetOf(j), behavior: still ? 'auto' : 'smooth' })
    window.setTimeout(() => { if (steering.current === j) steering.current = null }, 600)
  }
  // That record in the middle when the crate first shows, and again if the
  // song the view opens on turns up late (`RecordBins`).
  // ⚠️ DRAWN ONLY NEAR THE SCREEN (James, 2026-12-20: "Record bin takes long
  // time to load please improve"). Every crate drawing every record, each a
  // groove gradient, a shadow and a sleeve, overlapping, was hundreds of
  // records at once in a real library. A crate away from the screen is its
  // empty box (the same height, so nothing moves), and in one that is drawn
  // only the records near the one that is up get their picture; the rest are
  // plain discs until a swipe brings them near.
  const sectionEl = useRef<HTMLElement>(null)
  const near = useNearScreen(sectionEl)
  useEffect(() => {
    const el = rowEl.current
    if (el) el.scrollLeft += offsetOf(upNow.current)
    // On a jump, or the crate's records being drawn again: otherwise the crate
    // is where the person swiped it.
  }, [jump, near])
  const firstLead = useRef(true)
  useEffect(() => {
    if (firstLead.current) {
      firstLead.current = false
      return
    }
    const at = startAt()
    if (at !== upNow.current) {
      setPicked(at)
      setJump((n) => n + 1)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leadId])
  useEffect(() => () => cancelAnimationFrame(frame.current), [])
  const lifted = bin.tracks[up]
  const shown = Math.max(row.shown, up + 1)
  return (
    <section ref={sectionEl} className="jx-bin">
      <div className="jx-bin-box">
        {near && <div
          ref={rowEl}
          className="jx-bin-row"
          data-swipe-x="row"
          onScroll={(e) => {
            row.onScroll(e)
            cancelAnimationFrame(frame.current)
            frame.current = requestAnimationFrame(popMiddle)
          }}
        >
          {bin.tracks.slice(0, shown).map((track, j) => {
            const i = j
            const card = byLetter && (j === 0 || letterOf(bin.tracks[j - 1].title) !== letterOf(track.title))
            const isUp = j === up
            const on = track.id === playingId
            return (
              <span key={track.id} className="jx-bin-slot">
                {card && <span className="jx-bin-card" aria-hidden><span>{letterOf(track.title)}</span></span>}
                <button
                  type="button"
                  data-j={j}
                  className={`jx-bin-rec${isUp && focused ? ' up out' : ''}${on && isPlaying ? ' playing' : ''}`}
                  style={{ ['--tilt' as string]: TILTS[j % TILTS.length] }}
                  aria-label={isUp ? t('native.bin_play', { title: track.title }) : t('native.bin_lift', { title: track.title })}
                  aria-current={on ? 'true' : undefined}
                  onClick={() => {
                    if (hold.consumed()) return
                    if (isUp) onPlay(i)
                    else glideTo(j)
                  }}
                  {...hold.props(i)}
                >
                  {/* Only the crate in the middle of the screen lifts a sleeve
                      (2026-12-20: "On a line not in focus have no sleeves in
                      the air"); the others stand level. */}
                  {/* The record behind its sleeve, out of it only in the
                      crate in the middle of the screen (`.out`). Its
                      neighbours keep theirs in the sleeve too, so a swipe
                      rolls the old one back in and the new one out. */}
                  {Math.abs(j - up) <= 1 && (
                    <span className="jx-bag-rec" aria-hidden>
                      <Record45 album={albumOf.get(track.albumId)} grooves={5} />
                    </span>
                  )}
                  <span className="jx-bag" aria-hidden>
                    {/* The art only near the one that is up: plain brown paper further along. */}
                    {Math.abs(j - up) <= DRAWN_EITHER_SIDE && (
                      <span className="jx-bag-hole">
                        <Cover album={albumOf.get(track.albumId)} className="h-full w-full" rounded={false} />
                      </span>
                    )}
                    <span className="jx-bag-tape">
                      {track.title}
                      {isUp && <small>{shownName(track.artist ?? track.albumArtist)}</small>}
                    </span>
                  </span>
                </button>
              </span>
            )
          })}
        </div>}
        <div className="jx-bin-front" aria-hidden>
          <span>
            {t(name)}
            {bin.sub ? <small>{t(bin.sub)}</small> : bin.label && <small>{bin.label}</small>}
          </span>
        </div>
      </div>
      {lifted && (
        <div className="jx-bin-says">
          <button type="button" className={`jx-bin-title${lifted.id === playingId ? ' on' : ''}`} onClick={() => onPlay(up)}>
            <b>{lifted.title}</b>
            <small>{[shownName(lifted.artist ?? lifted.albumArtist), shownName(lifted.album)].filter(Boolean).join(' · ')}</small>
          </button>
          <button type="button" className="jx-more" onClick={() => onOptions(up)} aria-label={t('native.options_for', { title: lifted.title })}>
            <IconMore />
          </button>
        </div>
      )}
    </section>
  )
}
