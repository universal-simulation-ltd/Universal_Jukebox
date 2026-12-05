import { ShuffleGlyph } from './AlbumView'
import { AboutToggle } from './AboutTrack'
import AddToShelf from './AddToShelf'
import { ModeButton } from './ModeButton'
import OutputButton from './OutputButton'
import LevelButton from './LevelButton'
import KeepAwakeButton from './KeepAwakeButton'
import SleepButton from './SleepButton'
import { BedsideButton } from './Bedside'
import PlayerButton from './PlayerButton'
import LoveButton from './LoveButton'
import ModeGlyph from './ModeGlyph'
import { Fragment, useContext, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { FoldOpen } from './foldOpen'
import { revealExpanded } from '@unisim/sdk'
import { haptic } from '../lib/haptics'
import { currentTrack, usePlayerStore, type Repeat } from '../stores/playerStore'
import { MODE_LABELS, drawerLines, linesToBreaks, modesFor, sanitiseModeOrder, useSettingsStore, type ModeKey, type PlayerKind } from '../stores/settingsStore'
import { usePodcastStore } from '../stores/podcastStore'
import { formatSpeed, nextSpeed } from '../lib/podcasts/speed'
import { navigate } from '../lib/route'
import { PlayedGlyph, SpeedGlyph, UpNextGlyph } from './PodcastModeGlyphs'
import { openSettingsAt } from '../lib/settingsSection'
import { useT } from '../i18n'

// The row of round buttons under the records waiting to go on: shuffle and the
// two repeats (James, 2026-09-11: "repeat: add three buttons, centred, under
// the x more records for repeat and shuffle"), then this song onto a shelf and
// About this track (2026-09-13: "move (i) and (add to shelf) to the line of
// shuffle, repeat etc to make ui cleaner up top").
//
// ⚠️ TWO GROUPS IN ONE ROW, not one group of five. The first three are the PLAY
// ORDER, and a screen reader is told so; the other two are about the song on
// the deck. Five fit across a phone (`ModeButton` narrows there); on anything
// narrower the second pair wraps as a pair rather than splitting.
//
// Every button can be left out in Settings ▸ Buttons under the song (James,
// 2026-09-28: "I wouldn't want shuffle there but someone else might"); a group
// with nothing left in it is not drawn, so it leaves no gap.
//
// Repeat all and repeat one are either/or: tapping the one that is on turns
// repeat off. (The mini player no longer has a repeat button at all; shuffle is
// in its queue popup.)
//
// ♥ (James, 2026-11-02) is about the song, so it leads that second group.
//
// ⚠️ HOLD ANY BUTTON TO EDIT THE ROW (James, 2026-11-02: "If tap and hold any
// options in the reveal then show all the other available options and if you
// tap one it adds it to the dock"). The row's buttons each get a − to take
// them off, the ones not in it are shown under it with a +, and Done puts the
// row back. It writes the same `hiddenModes` as Tune ▸ Buttons under the song.
// The hold is caught here, around the row, so no button needs to know — which
// is why the Player button no longer opens its machine picker on a hold
// (holding the record still does).

/** How long a press is held before the row goes into editing. */
const HOLD_MS = 500
/** Movement that makes a press a scroll instead. */
const HOLD_SLOP = 10
/** In the editor, how long a button is held before it can be dragged. */
const DRAG_HOLD_MS = 350

/**
 * What the podcast player hands the shared drawer (2026-12-05): what Played
 * does (on to the next, with Undo), which lives there.
 */
export interface PodcastModes {
  played: boolean
  onPlayed(): void
}

export default function PlayModes({ kind = 'music', podcast }: { kind?: PlayerKind; podcast?: PodcastModes } = {}) {
  const t = useT()
  const queued = usePlayerStore((s) => s.queue.length)
  const track = usePlayerStore(currentTrack)
  const shuffle = usePlayerStore((s) => s.shuffle)
  const repeat = usePlayerStore((s) => s.repeat)
  const toggleShuffle = usePlayerStore((s) => s.toggleShuffle)
  const setRepeat = usePlayerStore((s) => s.setRepeat)
  const hidden = useSettingsStore((s) => s.hiddenModes)
  const order = useSettingsStore((s) => s.modeOrder)
  const breaks = useSettingsStore((s) => s.modeBreaks)
  const customiseSeen = useSettingsStore((s) => s.customiseSeen)
  const setSetting = useSettingsStore((s) => s.set)
  const [editing, setEditing] = useState(false)
  const hold = useRef<{ timer: number; x: number; y: number } | null>(null)
  /** A hold that turned into editing: the click its release makes is eaten. */
  const held = useRef(false)
  // Closing the drawer IS done (James, 2026-12-05: "If hidden drawer is
  // closed mid selection, take that as done and accept it"): every change is
  // saved as it is made, so there is nothing to confirm. The next time the
  // drawer opens it shows the buttons, not the editor. With no drawer (the
  // desktop) the editor keeps its Done.
  const fold = useContext(FoldOpen)
  useEffect(() => {
    if (fold === false) setEditing(false)
  }, [fold])
  // A tap anywhere outside it is done too (James, 2026-12-05: "if you tap
  // anywhere above the drawer (as if it was done button)"). A tap, not a
  // scroll; the tab bar and mini player keep their own taps; and the tap that
  // ends it is spent on that, so it doesn't also press what was under it.
  const editBox = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!editing || fold === null) return
    let down: { x: number; y: number } | null = null
    const outside = (target: EventTarget | null) =>
      target instanceof Element && !editBox.current?.contains(target) && !target.closest('.jx-tabs, .jx-dock')
    const onDown = (e: PointerEvent) => { down = outside(e.target) ? { x: e.clientX, y: e.clientY } : null }
    const onUp = (e: PointerEvent) => {
      const at = down
      down = null
      if (!at || Math.hypot(e.clientX - at.x, e.clientY - at.y) > HOLD_SLOP) return
      const swallow = (c: MouseEvent) => {
        c.preventDefault()
        c.stopPropagation()
      }
      document.addEventListener('click', swallow, { capture: true, once: true })
      window.setTimeout(() => document.removeEventListener('click', swallow, { capture: true }), 400)
      setEditing(false)
    }
    document.addEventListener('pointerdown', onDown, true)
    document.addEventListener('pointerup', onUp, true)
    return () => {
      document.removeEventListener('pointerdown', onDown, true)
      document.removeEventListener('pointerup', onUp, true)
    }
  }, [editing, fold])
  // Music: nothing queued, nothing to change the order of. A podcast's drawer always shows.
  if (kind === 'music' && queued === 0) return null
  if (editing) return <div ref={editBox}><EditRow kind={kind} onDone={fold === null ? () => setEditing(false) : undefined} /></div>
  const cancelHold = () => {
    if (hold.current) window.clearTimeout(hold.current.timer)
    hold.current = null
  }
  const holdHandlers = {
    onPointerDownCapture: (e: ReactPointerEvent) => {
      if (e.button > 0 || !(e.target as Element).closest('button')) return
      cancelHold()
      held.current = false
      const timer = window.setTimeout(() => {
        hold.current = null
        held.current = true
        haptic('thunk')
        setEditing(true)
      }, HOLD_MS)
      hold.current = { timer, x: e.clientX, y: e.clientY }
    },
    onPointerMoveCapture: (e: ReactPointerEvent) => {
      const at = hold.current
      if (at && Math.hypot(e.clientX - at.x, e.clientY - at.y) > HOLD_SLOP) cancelHold()
    },
    onPointerUpCapture: cancelHold,
    onPointerCancelCapture: cancelHold,
    onClickCapture: (e: React.MouseEvent) => {
      if (!held.current) return
      held.current = false
      e.preventDefault()
      e.stopPropagation()
    },
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
  }
  const pick = (mode: Exclude<Repeat, 'off'>) => setRepeat(repeat === mode ? 'off' : mode)
  const applies = new Set(modesFor(kind))
  const shows = (key: ModeKey) => applies.has(key) && !hidden.includes(key)
  // The row in the order chosen (`modeOrder`, dragged into place in the
  // editor, 2026-12-05). Each button as it always was; one that can't show
  // here (no route picker, no level control) draws nothing.
  const button: Partial<Record<ModeKey, React.ReactNode>> = {
    shuffle: <ModeButton label={MODE_LABELS.shuffle} on={shuffle} onClick={() => toggleShuffle()}><ShuffleGlyph /></ModeButton>,
    repeatAll: <ModeButton label={MODE_LABELS.repeatAll} on={repeat === 'all'} onClick={() => pick('all')}><RepeatGlyph /></ModeButton>,
    repeatOne: <ModeButton label={MODE_LABELS.repeatOne} on={repeat === 'one'} onClick={() => pick('one')}><RepeatOneGlyph /></ModeButton>,
    love: track ? <LoveButton track={track} /> : null,
    shelf: track ? <AddToShelf tracks={[track]} variant="mode" /> : null,
    about: track ? <AboutToggle /> : null,
    output: <OutputButton />,
    quiet: <LevelButton kind="quiet" />,
    loud: <LevelButton kind="loud" />,
    player: <PlayerButton />,
    keepAwake: <KeepAwakeButton />,
    sleep: <SleepButton />,
    bedside: <BedsideButton />,
    speed: podcast ? <SpeedButton /> : null,
    upNext: podcast ? <UpNextButton /> : null,
    played: podcast ? (
      <ModeButton
        label={MODE_LABELS.played}
        on={podcast.played}
        ariaLabel={t(podcast.played ? 'podcasts.mark_unplayed' : 'podcasts.mark_played')}
        onClick={podcast.onPlayed}
      >
        <PlayedGlyph />
      </ModeButton>
    ) : null,
  }
  // In the lines chosen (`modeBreaks`); a button that draws nothing here
  // leaves its line, and a line left empty goes.
  const lines = drawerLines(sanitiseModeOrder(order).filter(shows), breaks)
    .map((line) => line.filter((key) => button[key]))
    .filter((line) => line.length)
  const lineClass = 'flex flex-wrap justify-center gap-x-1 gap-y-3 sm:gap-x-5'

  return (
    <>
    <div
      {...holdHandlers}
      className="mt-5 flex flex-col gap-y-3 select-none [-webkit-touch-callout:none]"
    >
      {(lines.length ? lines : [[]]).map((line, i, all) => (
        <div key={`line-${i}`} className={lineClass}>
          {line.map((key) => <Fragment key={key}>{button[key]}</Fragment>)}
          {/* "Customise" (James, 2026-09-28): shows where the row is set up, then
              goes for good once used — "they now know where to go". It is not one
              of the row's own buttons, so it cannot be hidden from Settings. */}
          {i === all.length - 1 && !customiseSeen && (
            <ModeButton
              label={t('decks.customise')}
              ariaLabel={t('decks.customise_aria')}
              onClick={() => {
                setSetting('customiseSeen', true)
                openSettingsAt('buttons')
              }}
            >
              <SlidersGlyph />
            </ModeButton>
          )}
        </div>
      ))}
    </div>
    {/* The hold above is invisible until somebody tries it, so say so, quietly
        (James, 2026-11-11: "In the now playing quick actions have a discrete
        'Tap and hold to modify'"). Smaller and lighter than the buttons' own
        words, and outside the row, so a press on it is not a hold. Gone while
        editing: `EditRow` has its own line saying what to do. */}
    <p className="mt-3 text-center text-[10.5px] text-slate-500/80 sm:text-[11px] dark:text-slate-400/80">{t('decks.hold_to_edit')}</p>
    </>
  )
}

/**
 * The row being edited (James, 2026-12-05: "have a section that's unselected
 * and a section that's selected, so you can drag them into the position that
 * you want"): In the drawer, in its order, and Not shown. Drag a button within
 * the drawer to move it, from Not shown into the drawer at the place you want,
 * or out to Not shown to take it away; a gap shows where it will land. A tap
 * still takes away (−) or adds (+, at the end). The last button can't go: a
 * row of nothing has nothing to hold to bring them back.
 *
 * ⚠️ Pointer events with capture. A button is dragged only after a hold
 * (`DRAG_HOLD_MS`); before that the page scrolls as usual, and once held a
 * non-passive touchmove keeps it still. The ghost that follows the finger
 * takes no pointer, so the drop is found with `elementFromPoint`.
 */
type Zone = 'in' | 'out'
interface Drag { key: ModeKey; from: Zone; x: number; y: number; started: boolean; sx: number; sy: number }
/** `line` past the last is the "new line" strip under them. */
interface Drop { zone: Zone; line: number; index: number }

/** `onDone`: a Done button, only where no drawer closes to end it (the desktop). */
function EditRow({ kind, onDone }: { kind: PlayerKind; onDone?: () => void }) {
  const t = useT()
  const hidden = useSettingsStore((s) => s.hiddenModes)
  const order = useSettingsStore((s) => s.modeOrder)
  const breaks = useSettingsStore((s) => s.modeBreaks)
  const setSetting = useSettingsStore((s) => s.set)
  // Only what means something on this player; the rest keep their setting.
  const applies = new Set(modesFor(kind))
  const full = sanitiseModeOrder(order)
  const shown = full.filter((key) => applies.has(key) && !hidden.includes(key))
  const rest = full.filter((key) => applies.has(key) && hidden.includes(key))
  const lines = drawerLines(shown, breaks)
  const [drag, setDrag] = useState<Drag | null>(null)
  const [drop, setDrop] = useState<Drop | null>(null)

  // Opened by a hold: scroll so the whole editor shows, the drawer and Not
  // shown, above the tab bar (James, 2026-12-05). The SDK's least-movement
  // reveal: no move if it already shows, its top kept on screen if it is
  // taller than the screen.
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const el = root.current
      if (!el) return
      let covered = 0
      document.querySelectorAll<HTMLElement>('.jx-tabs, .jx-dock').forEach((bar) => {
        const r = bar.getBoundingClientRect()
        if (r.height > 0 && r.top < window.innerHeight) covered = Math.max(covered, window.innerHeight - r.top)
      })
      revealExpanded(el, null, { bottomOffset: covered + 12 })
    })
    return () => cancelAnimationFrame(frame)
  }, [])

  /** The drawer as `next` (lines; empty ones go), in order and in lines. */
  const write = (next: ModeKey[][], keptBreaks: readonly ModeKey[] = breaks) => {
    const flat = next.flat()
    setSetting('modeOrder', [...flat, ...full.filter((k) => !flat.includes(k))])
    setSetting('modeBreaks', linesToBreaks(next, keptBreaks))
  }
  /** Into line `line` at `index` (of that line without `key`); past the last line = a new line. */
  const placeIn = (key: ModeKey, line: number, index: number) => {
    const next = lines.map((l) => l.filter((k) => k !== key))
    if (line >= next.length) next.push([key])
    else next[line].splice(index, 0, key)
    write(next)
    if (hidden.includes(key)) setSetting('hiddenModes', hidden.filter((k) => k !== key))
  }
  const takeOut = (key: ModeKey) => {
    if (shown.length <= 1 || hidden.includes(key)) return
    write(lines.map((l) => l.filter((k) => k !== key)), breaks.filter((k) => k !== key))
    setSetting('hiddenModes', [...hidden, key])
  }

  /** Where a finger at (x, y) would drop the button being dragged. */
  const dropAt = (x: number, y: number, key: ModeKey): Drop | null => {
    const el = document.elementFromPoint(x, y)
    const zone = el?.closest<HTMLElement>('[data-zone]')
    if (!zone) return null
    if (zone.dataset.zone === 'out') return { zone: 'out', line: 0, index: 0 }
    // The line under the finger, else the nearest one up or down.
    const rows = [...zone.querySelectorAll<HTMLElement>('[data-line]')]
    if (!rows.length) return null
    let row = rows[0]
    let best = Infinity
    for (const r of rows) {
      const box = r.getBoundingClientRect()
      const d = y < box.top ? box.top - y : y > box.bottom ? y - box.bottom : 0
      if (d < best) {
        best = d
        row = r
      }
    }
    if (row.dataset.line === 'new') return { zone: 'in', line: lines.length, index: 0 }
    const line = Number(row.dataset.line)
    const tiles = [...row.querySelectorAll<HTMLElement>('[data-tile]')].filter((tile) => tile.dataset.tile !== key)
    let index = tiles.length
    for (let i = 0; i < tiles.length; i++) {
      const r = tiles[i].getBoundingClientRect()
      const sameRow = y >= r.top - 8 && y <= r.bottom + 8
      if ((sameRow && x < r.left + r.width / 2) || y < r.top - 8) {
        index = i
        break
      }
    }
    return { zone: 'in', line, index }
  }

  /** A tap: take it away from the drawer, or add it at the end of the last line. */
  const tap = (key: ModeKey, from: Zone) => {
    if (from === 'in') return takeOut(key)
    haptic('tap')
    const last = Math.max(0, lines.length - 1)
    placeIn(key, last, lines[last]?.length ?? 0)
  }
  // ⚠️ A HOLD, THEN A DRAG (James, 2026-12-05: "Make them have to long tap
  // and drag the icons to rearrange drawer otherwise it's too easy to do by
  // accident"). A press that moves before `DRAG_HOLD_MS` is the page
  // scrolling, never a drag (the tiles allow panning); one held still lifts
  // the button, with a haptic, and only then does it follow the finger. While
  // it does, a non-passive touchmove on the document stops the page scrolling
  // under it. A quick tap is still − / +.
  const press = useRef<{ key: ModeKey; from: Zone; sx: number; sy: number; x: number; y: number; timer: number; armed: boolean; moved: boolean } | null>(null)
  const armed = useRef(false)
  useEffect(() => {
    const hold = (e: TouchEvent) => { if (armed.current && e.cancelable) e.preventDefault() }
    document.addEventListener('touchmove', hold, { passive: false })
    return () => {
      document.removeEventListener('touchmove', hold)
      if (press.current) window.clearTimeout(press.current.timer)
    }
  }, [])
  const letGo = () => {
    if (press.current) window.clearTimeout(press.current.timer)
    press.current = null
    armed.current = false
    setDrag(null)
    setDrop(null)
  }
  const tileHandlers = (key: ModeKey, from: Zone) => ({
    onPointerDown: (e: ReactPointerEvent<HTMLButtonElement>) => {
      if (e.button > 0) return
      e.currentTarget.setPointerCapture(e.pointerId)
      if (press.current) window.clearTimeout(press.current.timer)
      const p = { key, from, sx: e.clientX, sy: e.clientY, x: e.clientX, y: e.clientY, timer: 0, armed: false, moved: false }
      p.timer = window.setTimeout(() => {
        if (press.current !== p) return
        p.armed = true
        armed.current = true
        haptic('thunk')
        setDrag({ key, from, x: p.x, y: p.y, sx: p.sx, sy: p.sy, started: true })
        setDrop(dropAt(p.x, p.y, key))
      }, DRAG_HOLD_MS)
      press.current = p
    },
    onPointerMove: (e: ReactPointerEvent<HTMLButtonElement>) => {
      const p = press.current
      if (!p || p.key !== key) return
      p.x = e.clientX
      p.y = e.clientY
      if (!p.armed) {
        // Moved before the hold: a scroll. No drag, and no tap on release.
        if (Math.hypot(e.clientX - p.sx, e.clientY - p.sy) > HOLD_SLOP) {
          window.clearTimeout(p.timer)
          p.moved = true
        }
        return
      }
      setDrag((d) => (d ? { ...d, x: e.clientX, y: e.clientY } : d))
      setDrop(dropAt(e.clientX, e.clientY, key))
    },
    onPointerUp: () => {
      const p = press.current
      if (!p || p.key !== key) return
      if (p.armed) {
        if (drop?.zone === 'in') placeIn(key, drop.line, drop.index)
        else if (drop?.zone === 'out' && from === 'in') takeOut(key)
      } else if (!p.moved) tap(key, from)
      letGo()
    },
    onPointerCancel: () => {
      if (press.current?.key === key) letGo()
    },
    onLostPointerCapture: () => {
      // The finger went somewhere it can't be followed: drop nothing.
      if (press.current?.key === key) letGo()
    },
  })

  const dragging = drag?.started ? drag.key : null
  const target = dragging && drop?.zone === 'in' ? drop : null
  // Where the dragged one would land: a gap before a tile, after the last of
  // its line, or (a line with no other tile, or the new line) a ring alone.
  let gapAt: { key: ModeKey; side: 'before' | 'after' } | null = null
  let ringIn: number | null = null
  if (target) {
    const others = (lines[target.line] ?? []).filter((k) => k !== dragging)
    if (!others.length) ringIn = target.line
    else gapAt = target.index < others.length ? { key: others[target.index], side: 'before' } : { key: others[others.length - 1], side: 'after' }
  }
  const ring = <span aria-hidden className="pointer-events-none h-11 w-16 rounded-full border-2 border-dashed border-[#E05504]/70 sm:w-20" />

  // ⚠️ While a drag is on, NO button moves in the page: the dragged one stays
  // where it was (out of the flow, invisible) and the gap is a margin on a
  // neighbour, not an element of its own (a ring is only ever added after the
  // tiles). Unmounting the dragged button, or React moving it among its
  // siblings, loses Safari's pointer capture and the ghost hangs where the
  // finger was (both seen in the iOS Simulator).
  const tile = (key: ModeKey, zone: Zone) => (
    <EditTile
      key={key}
      gap={zone === 'in' && gapAt?.key === key ? gapAt.side : undefined}
      lifted={key === dragging}
      mode={key}
      sign={zone === 'in' ? '−' : '+'}
      disabled={zone === 'in' && shown.length <= 1}
      ariaLabel={zone === 'in' ? t('decks.edit_remove', { button: MODE_LABELS[key] }) : t('decks.edit_add_one', { button: MODE_LABELS[key] })}
      dragHandlers={tileHandlers(key, zone)}
      onTap={() => tap(key, zone)}
    />
  )
  const lineClass = 'relative flex min-h-[64px] w-full flex-wrap items-start justify-center gap-x-1 gap-y-3 rounded-xl sm:gap-x-5'

  return (
    <div ref={root} className="mt-5 flex flex-col items-center select-none [-webkit-touch-callout:none]" role="group" aria-label={t('decks.edit_title')}>
      {/* No "how to" line (suite rule, 2026-12-05): dragging and − / + work the usual way. */}
      <p className="text-[11px] font-semibold tracking-wide text-slate-500 uppercase dark:text-slate-400">{t('decks.edit_in')}</p>
      {/* The drawer as it will look, line by line (James, 2026-12-05: "2 on
          the first line, 3 on the second line, for instance"). */}
      <div
        data-zone="in"
        className={`relative mt-2 flex w-full max-w-md flex-col gap-y-3 rounded-2xl border border-dashed p-2 ${
          target ? 'border-[#E05504]' : 'border-transparent'
        }`}
      >
        {lines.map((line, i) => (
          <div key={`line-${i}`} data-line={i} className={`${lineClass} ${target?.line === i ? 'bg-[#E05504]/5' : ''}`}>
            {line.map((key) => tile(key, 'in'))}
            {ringIn === i && ring}
          </div>
        ))}
        {/* While dragging: drop below the lines to start another. */}
        {dragging && (
          <div
            data-line="new"
            className={`${lineClass} items-center border border-dashed ${
              target && target.line >= lines.length ? 'border-[#E05504] bg-[#E05504]/5' : 'border-slate-300/70 dark:border-slate-700/70'
            }`}
          >
            {target && target.line >= lines.length ? ring : (
              <span className="self-center text-[12px] text-slate-500 dark:text-slate-400">{t('decks.edit_new_line')}</span>
            )}
          </div>
        )}
      </div>
      <p className="mt-4 text-[11px] font-semibold tracking-wide text-slate-500 uppercase dark:text-slate-400">{t('decks.edit_out')}</p>
      <div
        data-zone="out"
        className={`relative mt-2 flex min-h-[84px] w-full max-w-md flex-wrap justify-center gap-x-1 gap-y-3 rounded-2xl border border-dashed p-2 sm:gap-x-5 ${
          dragging && drop?.zone === 'out' ? 'border-slate-500' : 'border-slate-300/60 dark:border-slate-700/60'
        }`}
      >
        {rest.map((key) => tile(key, 'out'))}
        {rest.length === 0 && !dragging && <span className="self-center text-[12px] text-slate-500 dark:text-slate-400">{t('decks.edit_none_out')}</span>}
      </div>
      {/* Phones have no Done and no line about it (suite rule, 2026-12-05,
          `ai-instructions.md` §4): closing the drawer is done. */}
      {onDone && (
        <button
          type="button"
          onClick={onDone}
          className="mt-5 min-h-[44px] rounded-full bg-gradient-to-br from-[#FE8C01] to-[#E05504] px-6 text-[14px] font-semibold text-white shadow-sm"
        >
          {t('decks.edit_done')}
        </button>
      )}
      {/* The button under the finger, following it. */}
      {drag?.started && (
        <span
          aria-hidden
          className="pointer-events-none fixed z-[2000] flex h-12 w-12 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-slate-300 bg-white text-slate-700 shadow-xl dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200"
          style={{ left: drag.x, top: drag.y }}
        >
          <ModeGlyph mode={drag.key} />
        </span>
      )}
    </div>
  )
}

function EditTile({ mode, sign, disabled = false, ariaLabel, dragHandlers, onTap, lifted = false, gap }: {
  mode: ModeKey
  /** The dragged button would land beside this one: room and a dashed ring there. */
  gap?: 'before' | 'after'
  /** Being dragged: kept mounted (it holds the pointer) but out of the flow and unseen. */
  lifted?: boolean
  sign: '−' | '+'
  disabled?: boolean
  ariaLabel: string
  /** Pointer handlers: a tap is − / +, a drag moves it (`EditRow`). */
  dragHandlers: Record<string, (e: ReactPointerEvent<HTMLButtonElement>) => void>
  /** − / + from the keyboard or a screen reader. */
  onTap(): void
}) {
  const adding = sign === '+'
  return (
    <button
      type="button"
      {...dragHandlers}
      // Keyboard and screen readers: Enter / Space is the tap (− or +).
      onKeyDown={(e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return
        e.preventDefault()
        onTap()
      }}
      aria-disabled={disabled || undefined}
      aria-label={ariaLabel}
      data-mode={mode}
      data-tile={mode}
      // A drag here is the button's, never the drawer's swipe-down-to-close
      // or the swipe back (both leave `data-swipe-x` touches alone): a drag
      // down to Not shown closed the drawer mid-drag.
      data-swipe-x="drag"
      // Panning allowed: a press that moves at once scrolls the page; the
      // hold, then the drag, stops it (`EditRow`).
      style={lifted ? { touchAction: 'manipulation', position: 'absolute', opacity: 0 } : { touchAction: 'manipulation' }}
      className={`group relative flex w-16 flex-col items-center gap-1.5 focus:outline-none aria-disabled:opacity-60 sm:w-20 ${
        gap === 'before' ? 'ml-[68px] sm:ml-[100px]' : gap === 'after' ? 'mr-[68px] sm:mr-[100px]' : ''
      }`}
    >
      {gap && (
        <span
          aria-hidden
          className={`pointer-events-none absolute top-0 h-11 w-16 rounded-full border-2 border-dashed border-[#E05504]/70 sm:w-20 ${
            gap === 'before' ? 'right-full mr-1 sm:mr-5' : 'left-full ml-1 sm:ml-5'
          }`}
        />
      )}
      <span
        className={`relative flex h-11 w-11 items-center justify-center rounded-full border text-slate-600 dark:text-slate-300 ${
          adding ? 'border-dashed border-slate-400 dark:border-slate-600' : 'border-slate-300 dark:border-slate-700'
        } group-focus-visible:outline group-focus-visible:outline-2 group-focus-visible:outline-offset-2 group-focus-visible:outline-[#E05504]`}
      >
        <ModeGlyph mode={mode} />
        {!disabled && (
          <span
            aria-hidden
            className={`absolute -top-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full text-[14px] leading-none font-bold text-white shadow ${
              adding ? 'bg-[#E05504]' : 'bg-slate-600 dark:bg-slate-500'
            }`}
          >
            {sign}
          </span>
        )}
      </span>
      <span className="text-center text-[11px] leading-tight font-medium text-slate-500 sm:text-[11.5px] dark:text-slate-400">
        {MODE_LABELS[mode]}
      </span>
    </button>
  )
}

const stroke = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round' } as const

function SlidersGlyph() {
  return (
    <svg viewBox="0 0 20 20" className="h-[18px] w-[18px]" {...stroke} aria-hidden>
      <path d="M3.5 6h6M13.5 6h3M3.5 14h3M10.5 14h6" />
      <circle cx="11.5" cy="6" r="2" />
      <circle cx="8.5" cy="14" r="2" />
    </svg>
  )
}

export function RepeatGlyph() {
  return (
    <svg viewBox="0 0 20 20" className="h-[18px] w-[18px]" {...stroke} aria-hidden>
      <path d="M4 8V7a3 3 0 0 1 3-3h9M16 12v1a3 3 0 0 1-3 3H4" />
      <path d="m13 1.5 3 2.5-3 2.5M7 13.5 4 16l3 2.5" />
    </svg>
  )
}

export function RepeatOneGlyph() {
  return (
    <svg viewBox="0 0 20 20" className="h-[18px] w-[18px]" {...stroke} aria-hidden>
      <path d="M4 8V7a3 3 0 0 1 3-3h9M16 12v1a3 3 0 0 1-3 3H4" />
      <path d="m13 1.5 3 2.5-3 2.5M7 13.5 4 16l3 2.5M10 8.2l1.2-.7V12.5" />
    </svg>
  )
}

/**
 * The podcast's speed: a tap for the next. ⚠️ No hold of its own: a hold on
 * any drawer button edits the row (as the Player button gave up its picker);
 * the speed chooser is the speed shown between the times on the player.
 */
function SpeedButton() {
  const t = useT()
  const speed = useSettingsStore((s) => s.podcastSpeed)
  const setSpeed = usePodcastStore((s) => s.setSpeed)
  return (
    <ModeButton
      label={formatSpeed(speed, t.locale)}
      on={speed !== 1}
      ariaLabel={t('podcasts.speed_aria', { speed: formatSpeed(speed, t.locale) })}
      onClick={() => setSpeed(nextSpeed(speed))}
    >
      <SpeedGlyph />
    </ModeButton>
  )
}

/** The podcast's Up Next. */
function UpNextButton() {
  const t = useT()
  const queued = usePodcastStore((s) => s.lib.queue.length)
  return (
    <ModeButton label={MODE_LABELS.upNext} ariaLabel={t.plural('podcasts.up_next_aria', queued)} onClick={() => navigate({ view: 'podcasts', pod: 'upnext' })}>
      <UpNextGlyph />
    </ModeButton>
  )
}
