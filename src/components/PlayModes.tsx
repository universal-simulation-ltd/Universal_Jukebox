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
import { Fragment, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { haptic } from '../lib/haptics'
import { currentTrack, usePlayerStore, type Repeat } from '../stores/playerStore'
import { MODE_LABELS, modesFor, sanitiseModeOrder, useSettingsStore, type ModeKey, type PlayerKind } from '../stores/settingsStore'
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
  const customiseSeen = useSettingsStore((s) => s.customiseSeen)
  const setSetting = useSettingsStore((s) => s.set)
  const [editing, setEditing] = useState(false)
  const hold = useRef<{ timer: number; x: number; y: number } | null>(null)
  /** A hold that turned into editing: the click its release makes is eaten. */
  const held = useRef(false)
  // Music: nothing queued, nothing to change the order of. A podcast's drawer always shows.
  if (kind === 'music' && queued === 0) return null
  if (editing) return <EditRow kind={kind} onDone={() => setEditing(false)} />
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
  const ordered = sanitiseModeOrder(order).filter(shows)

  return (
    <>
    <div
      {...holdHandlers}
      className="mt-5 flex flex-wrap justify-center gap-x-1 gap-y-3 select-none sm:gap-x-5 [-webkit-touch-callout:none]"
    >
      {ordered.map((key) => (button[key] ? <Fragment key={key}>{button[key]}</Fragment> : null))}
      {/* "Customise" (James, 2026-09-28): shows where the row is set up, then
          goes for good once used — "they now know where to go". It is not one
          of the row's own buttons, so it cannot be hidden from Settings. */}
      {!customiseSeen && (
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
 * ⚠️ Pointer events with capture, the tile's `touch-action: none` so the page
 * doesn't scroll under the finger; the ghost that follows it takes no pointer,
 * so the drop is found with `elementFromPoint`.
 */
type Zone = 'in' | 'out'
interface Drag { key: ModeKey; from: Zone; x: number; y: number; started: boolean; sx: number; sy: number }
interface Drop { zone: Zone; index: number }

function EditRow({ kind, onDone }: { kind: PlayerKind; onDone(): void }) {
  const t = useT()
  const hidden = useSettingsStore((s) => s.hiddenModes)
  const order = useSettingsStore((s) => s.modeOrder)
  const setSetting = useSettingsStore((s) => s.set)
  // Only what means something on this player; the rest keep their setting.
  const applies = new Set(modesFor(kind))
  const full = sanitiseModeOrder(order)
  const shown = full.filter((key) => applies.has(key) && !hidden.includes(key))
  const rest = full.filter((key) => applies.has(key) && hidden.includes(key))
  const [drag, setDrag] = useState<Drag | null>(null)
  const [drop, setDrop] = useState<Drop | null>(null)

  /** Into the drawer at `index` (of the drawer as it is without `key`). */
  const placeIn = (key: ModeKey, index: number) => {
    const without = shown.filter((k) => k !== key)
    const next = [...without.slice(0, index), key, ...without.slice(index)]
    setSetting('modeOrder', [...next, ...full.filter((k) => !next.includes(k))])
    if (hidden.includes(key)) setSetting('hiddenModes', hidden.filter((k) => k !== key))
  }
  const takeOut = (key: ModeKey) => {
    if (shown.length <= 1 || hidden.includes(key)) return
    setSetting('hiddenModes', [...hidden, key])
  }

  /** Where a finger at (x, y) would drop the button being dragged. */
  const dropAt = (x: number, y: number, key: ModeKey): Drop | null => {
    const el = document.elementFromPoint(x, y)
    const zone = el?.closest<HTMLElement>('[data-zone]')
    if (!zone) return null
    const z = zone.dataset.zone as Zone
    if (z === 'out') return { zone: 'out', index: 0 }
    const tiles = [...zone.querySelectorAll<HTMLElement>('[data-tile]')].filter((tile) => tile.dataset.tile !== key)
    let index = tiles.length
    for (let i = 0; i < tiles.length; i++) {
      const r = tiles[i].getBoundingClientRect()
      const sameLine = y >= r.top - 8 && y <= r.bottom + 8
      if ((sameLine && x < r.left + r.width / 2) || y < r.top - 8) {
        index = i
        break
      }
    }
    return { zone: 'in', index }
  }

  /** A tap: take it away from the drawer, or add it at the end. */
  const tap = (key: ModeKey, from: Zone) => {
    if (from === 'in') return takeOut(key)
    haptic('tap')
    placeIn(key, shown.length)
  }
  const tileHandlers = (key: ModeKey, from: Zone) => ({
    onPointerDown: (e: ReactPointerEvent<HTMLButtonElement>) => {
      if (e.button > 0) return
      e.currentTarget.setPointerCapture(e.pointerId)
      setDrag({ key, from, x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, started: false })
    },
    onPointerMove: (e: ReactPointerEvent<HTMLButtonElement>) => {
      if (!drag || drag.key !== key) return
      const started = drag.started || Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) > 8
      if (started && !drag.started) haptic('tap')
      setDrag({ ...drag, x: e.clientX, y: e.clientY, started })
      if (started) setDrop(dropAt(e.clientX, e.clientY, key))
    },
    onPointerUp: () => {
      if (!drag || drag.key !== key) return
      if (drag.started) {
        if (drop?.zone === 'in') placeIn(key, drop.index)
        else if (drop?.zone === 'out' && from === 'in') takeOut(key)
      } else tap(key, from)
      setDrag(null)
      setDrop(null)
    },
    onPointerCancel: () => {
      setDrag(null)
      setDrop(null)
    },
    onLostPointerCapture: () => {
      // The finger went somewhere it can't be followed: drop nothing.
      setDrag((d) => (d && d.key === key ? null : d))
      setDrop(null)
    },
  })

  const dragging = drag?.started ? drag.key : null
  const shownWithout = dragging ? shown.filter((k) => k !== dragging) : shown
  // Where the dragged one would land: a gap before that tile, or after the last.
  let gapAt: { key: ModeKey; side: 'before' | 'after' } | null = null
  if (dragging && drop?.zone === 'in' && shownWithout.length) {
    gapAt = drop.index < shownWithout.length
      ? { key: shownWithout[drop.index], side: 'before' }
      : { key: shownWithout[shownWithout.length - 1], side: 'after' }
  }

  // ⚠️ While a drag is on, NO button moves in the page: the dragged one stays
  // where it was (out of the flow, invisible) and the gap is a margin on a
  // neighbour, not an element of its own. Unmounting the dragged button, or
  // React moving it among its siblings, loses Safari's pointer capture and the
  // ghost hangs where the finger was (both seen in the iOS Simulator).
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

  return (
    <div className="mt-5 flex flex-col items-center select-none [-webkit-touch-callout:none]" role="group" aria-label={t('decks.edit_title')}>
      <p className="max-w-xs px-4 text-center text-[12.5px] text-slate-600 dark:text-slate-400">{t('decks.edit_drag_hint')}</p>
      <p className="mt-4 text-[11px] font-semibold tracking-wide text-slate-500 uppercase dark:text-slate-400">{t('decks.edit_in')}</p>
      <div
        data-zone="in"
        className={`relative mt-2 flex min-h-[84px] w-full max-w-md flex-wrap justify-center gap-x-1 gap-y-3 rounded-2xl border border-dashed p-2 sm:gap-x-5 ${
          dragging && drop?.zone === 'in' ? 'border-[#E05504]' : 'border-transparent'
        }`}
      >
        {shown.map((key) => tile(key, 'in'))}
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
      <button
        type="button"
        onClick={onDone}
        className="mt-5 min-h-[44px] rounded-full bg-gradient-to-br from-[#FE8C01] to-[#E05504] px-6 text-[14px] font-semibold text-white shadow-sm"
      >
        {t('decks.edit_done')}
      </button>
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
      style={lifted ? { touchAction: 'none', position: 'absolute', opacity: 0 } : { touchAction: 'none' }}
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
