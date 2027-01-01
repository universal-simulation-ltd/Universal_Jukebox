import { trackGenres } from '../lib/genres'
import { useAlbumArt } from '../lib/madeSleeves'
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { Chip, buttonClass, revealExpanded } from '@unisim/sdk'
import { scrollToTopThen } from '../lib/scrollTop'
import { useLandscapeStage } from '../lib/stageLayout'
import { navBarBottom } from '../lib/scrollBelowBar'
import { useT } from '../i18n'
import { phoneScreens } from '../native/shell'
import { goHome, navigate } from '../lib/route'
import { useLibraryStore } from '../stores/libraryStore'
import { useSettingsStore } from '../stores/settingsStore'
import { currentTrack, usePlayerStore } from '../stores/playerStore'
import Deck, { CeremonyCount } from './Deck'
import DeckSwiper from './DeckSwiper'
import type { Album, Track } from '../lib/types'
import { useSwipeWords } from '../lib/swipeWords'
import { ARC_ACROSS } from './decks/slide'
import Lyrics from './Lyrics'
import AboutTrack from './AboutTrack'
import { useAboutStore } from '../stores/aboutStore'
import Queue from './Queue'
import ResumeCard from './ResumeCard'
import UpNextReel from './UpNextReel'
import PlayModes from './PlayModes'
import FoldUp from './FoldUp'
import LyricsAround from './LyricsAround'
import Visualiser from './Visualiser'
import StageTransport from './StageTransport'
import { useLyricsStore } from '../stores/lyricsStore'
import { requestLyricsReveal } from '../lib/lyricsReveal'
import { useKeepAwake } from '../lib/keepAwake'
import { rgba, useSleeveColour } from '../lib/sleeveColour'
import OneLineTitle from './OneLineTitle'

// The one screen in the suite that is genuinely pleasurable to leave open.
//
// Layout: the deck on the left, the words on the right. The words column is
// also where the ceremony's numerals appear — they take the space the track
// title occupies the rest of the time, so nothing moves that wasn't going to.
//
// ⚠️ Below 980px (tier T3) this stacks to one column: deck above, words below,
// centred. Below 430px (T6) the whole stage is hidden and the player bar
// becomes the app — see `App.tsx`, which owns that decision, because a stage
// that hides itself while the page still shows a heading reads as a bug.
//
// ⚠️ AND A THIRD: LYING DOWN. A landscape phone is below `lg` and so would
// stack, but has no height to stack in — the record ends up below the fold on
// the one screen whose job is to show it. There the columns come back, words
// LEFT and record RIGHT (the mirror of `lg`, asked for that way, and the right
// way round for two hands). `lib/stageLayout.ts` owns the rule and the
// reasoning.

export default function NowPlaying() {
  const t = useT()
  const lyricsAround = useSettingsStore((s) => s.lyricsAround)
  const hideVisualiser = useSettingsStore((s) => s.hideVisualiser)
  const phone = phoneScreens()
  // "Keep awake" (in the folded row, `PlayModes`) holds the screen on for as
  // long as this page is open — and only this page. See `lib/keepAwake.ts`.
  useKeepAwake(useSettingsStore((s) => s.keepAwake))
  /** Wide and short — the words beside the record rather than above it. */
  const landscape = useLandscapeStage()
  /** The stage row, and how much height is left for it — see `useDeckRoom`. */
  const stage = useRef<HTMLDivElement>(null)
  /** The words column lying down, whose width the record has to leave free. */
  const words = useRef<HTMLDivElement>(null)
  /** The size the record was last drawn at, for `useDeckRoom` to measure against. */
  const drawn = useRef(0)
  const { room, height: stageHeight } = useDeckRoom(stage, words, drawn, landscape, lyricsAround)
  const deckSize = clampDeck(landscape, room)
  drawn.current = deckSize
  const track = usePlayerStore(currentTrack)
  // Every visit to Now Playing starts with the lyrics closed (James, 2026-09-10):
  // leaving closes them. They stay open across songs while you stay — see
  // `shownFor` for why.
  // "About this track" follows the same rule.
  useEffect(
    () => () => {
      useLyricsStore.getState().hideLyrics()
      useAboutStore.getState().setOpen(false)
    },
    [],
  )
  const ceremony = usePlayerStore((s) => s.ceremony)
  const blendCount = usePlayerStore((s) => s.blendCount)
  const skipCeremony = usePlayerStore((s) => s.skipCeremony)
  const cancelCeremony = usePlayerStore((s) => s.cancelCeremony)
  const shortenCeremony = usePlayerStore((s) => s.shortenCeremony)
  const ceremonyLong = usePlayerStore((s) => s.ceremonyLong)
  const setSetting = useSettingsStore((s) => s.set)
  const queue = usePlayerStore((s) => s.queue)
  const cursor = usePlayerStore((s) => s.cursor)
  const albums = useLibraryStore((s) => s.albums)
  const deckPhase = usePlayerStore((s) => s.deckPhase)
  /** "Up next", opened from the "+N" record — see `Queue`. */
  const [queueOpen, setQueueOpen] = useState(false)
  /** The row of round buttons, pulled up on a phone — see `FoldUp`. For this visit only. */
  const [optionsShown, setOptionsShown] = useState(false)
  // Its "i" is open, so the row it lives in must be showing.
  const aboutOpen = useAboutStore((s) => s.open)
  const openQueue = () => {
    setQueueOpen(true)
    requestAnimationFrame(() => {
      const list = document.getElementById('jb-up-next')
      if (list) revealExpanded(list, null)
    })
  }

  const album = track ? albums.find((a) => a.id === track.albumId) : undefined
  const onTheDeck = useLeavingAlbum(album, deckPhase === 'leaving')
  // The phone's song details, midway between the navbar and the record — see
  // `useMidway`. Keyed on what can move either edge of the gap.
  const phoneHeading = useRef<HTMLDivElement>(null)
  // ⚠️ Not while lying down: `useMidway` centres the words in the gap ABOVE
  // the record, and lying down there is no such gap — the words are beside it.
  const nudge = useMidway(phoneHeading, `${track?.id}|${onTheDeck?.id}|${lyricsAround}|${ceremony}|${landscape}`)

  if (!track) {
    return (
      <div className="py-20 text-center">
        {/* Seldom seen: opening the app, or coming back to it, on this page
            with nothing on goes to the library instead (`lib/emptyStage.ts`).
            What is left is the queue emptied while this page is on screen, so
            the way back to where you were is still offered. */}
        <div className="mx-auto mb-8 max-w-md text-left">
          <ResumeCard />
        </div>
        <p className="text-sm text-slate-500 dark:text-slate-400">{t('player.nothing_playing')}</p>
        <button
          type="button"
          onClick={() => goHome()}
          className="mt-3 text-sm font-medium text-orange-700 underline-offset-2 hover:underline dark:text-orange-400"
        >
          {t('player.pick_an_album')}
        </button>
      </div>
    )
  }

  // The title, artist and album — or the countdown in their place. Drawn ABOVE
  // the deck on a phone and beside it from `lg` (James, 2026-09-11: "put the
  // discs below the artist, track name to make it easier to reach for swipe"):
  // the records are what a thumb swipes, so they go where a thumb is.
  /** Centred while stacked; hard left in both column layouts. */
  const startAligned = landscape ? 'items-start' : 'items-center lg:items-start'

  // ⚠️ The way out, offered AT THE MOMENT the thing happens. Burying "turn
  // this off" in Settings only helps the person who already knows the page
  // exists; the person who finds the animation irritating is looking at it
  // right now. It also stops the animation immediately rather than only from
  // next time.
  //
  // Cancel: tapped by mistake, so nothing starts (James, 2026-12-18: "During
  // the countdown for something to go on, have a button to cancel it"). Any
  // other tap still skips to the music.
  //
  // `inPlace`: on a phone it stands where the play button and the seeker are,
  // in the thumb's reach, while they wait unseen underneath keeping their room
  // so nothing on the page moves (James, 2026-12-20: "Could the cancel during
  // countdown be at the bottom without breaking the page e.g. replace the play
  // and seeker section with the countdown and cancel").
  const ceremonyWayOut = (inPlace: boolean) => (
    <div className={inPlace ? 'flex flex-col items-center gap-2' : `mt-3 flex flex-col gap-3 ${landscape ? 'items-start' : 'items-center lg:items-start'}`}>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation()
          cancelCeremony()
        }}
        className={inPlace ? `${buttonClass()} min-w-[9rem] justify-center` : 'u-chip'}
      >
        {t('common.cancel')}
      </button>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation()
          // On the session's long first count it means THAT count: back
          // to the usual 2, 1, now and on every play after (James,
          // 2026-12-20). On the 2, 1 it turns the countdown off.
          if (ceremonyLong) {
            shortenCeremony()
            return
          }
          setSetting('ceremonyMode', 'off')
          skipCeremony()
        }}
        className="text-[12px] text-slate-600 underline-offset-2 hover:text-orange-700 hover:underline dark:text-slate-400 dark:hover:text-orange-400"
      >
        {t('player.dont_show_again')}
      </button>
    </div>
  )

  const heading = (
    <>
        {/* ⚠️ The numerals REPLACE the title for two seconds; they do not sit on
            top of anything. This is the corrected design — see Deck.tsx. */}
        {ceremony ? (
          <div className={`flex flex-col justify-center ${landscape ? 'min-h-0' : 'min-h-[8rem]'} ${startAligned}`}>
            <CeremonyCount />
            {/* Which song, so there is something to cancel or swipe past: two
                songs of one album share a sleeve (James, 2026-12-26).
                ⚠️ ONE LINE, THE HEIGHT "Cueing up…" WAS (13px at 1.5), cut
                short with "…": a line more here would move the record. */}
            <p className="mt-1 max-w-full truncate text-[15px] leading-[19.5px] font-medium text-slate-700 dark:text-slate-200">
              <span className="sr-only">{t('player.cueing_up')} </span>
              {track.title}
            </p>
            {/* The way out, here only where there is no transport under the
                record (the desktop's column): on a phone it takes the
                transport's place instead (`ceremonyWayOut` below). */}
            {!landscape && <div className="hidden lg:block">{ceremonyWayOut(false)}</div>}
          </div>
        ) : blendCount !== null ? (
          // A record crossfade's silent 3, 2, 1 (James, 2026-09-11), in the
          // start's place — without its "don't show this again", which belongs
          // to the start. Crossfading has its own switch in Settings.
          <div className={`flex flex-col justify-center ${landscape ? 'min-h-0' : 'min-h-[8rem]'} ${startAligned}`}>
            <CeremonyCount />
            <p className="mt-1 text-[13px] text-slate-600 dark:text-slate-400">{t('player.changing_records')}</p>
          </div>
        ) : (
          <SongWords track={track} landscape={landscape} />
        )}
    </>
  )

  return (
    <>
    {/* Lying down it moves into the words column, small — see below. */}
    {!landscape && <BackToLibrary />}
    <div
      ref={stage}
      className={
        landscape
          ? // ⚠️ THE NOTCH. The page is drawn under it (`viewport-fit=cover`),
            // and lying down it is on one side or the other; nothing else on
            // the page pads for it, and the words ran into it.
            // Centred as a pair, the words capped at a readable width: spread
            // edge to edge, the middle of the screen was empty.
            'flex flex-row items-center justify-center gap-10 pr-[env(safe-area-inset-right)] pl-[env(safe-area-inset-left)]'
          : // gap-4 below `lg`: the transport under the record has to fit on a
            // short phone too (`StageTransport`).
            'flex flex-col items-center gap-4 lg:flex-row lg:items-center lg:gap-14'
      }
      style={landscape && stageHeight ? { height: stageHeight } : undefined}
    >
      {/* The cover, stretched across the whole page as the ground (James,
          2026-09-09: "noticeable but not distracting"). Behind everything, and
          only when there IS a cover. */}
      <SleeveWash album={album} />
      {album && <BlurredGround album={album} />}

      {/* The stacked layout's words, above the record. Lying down they move
          into the column beside it instead — the same `heading`, one copy of
          the markup, rendered in one place or the other. */}
      <div
        ref={phoneHeading}
        className={landscape ? 'hidden' : 'relative w-full text-center lg:hidden'}
        style={!landscape && nudge ? { transform: `translateY(${nudge}px)` } : undefined}
      >
        <SwipeWords landscape={landscape}>{heading}</SwipeWords>
      </div>

      {/* The records either side peek in, and the deck swipes — see DeckSwiper. */}
      <DeckSwiper
        size={deckSize}
        showing={onTheDeck?.id}
        beside={landscape}
        // Off the screen's own edge — the record's disc stands proud of the
        // sleeve, and hard against the glass it reads as clipped.
        inset={landscape ? 12 : 0}
        // Room above the record for the lyrics' arc, when they are on.
        roomAbove={lyricsAround ? LYRICS_ABOVE : 0}
      >
        {/* ⚠️ `onTheDeck`, not `album`. While the old record is being lifted
            off, the record on the deck is still the OLD one — see below. */}
        <Deck
          album={onTheDeck}
          size={deckSize}
          ceremonial
          // The machine the album page's cover grows out of (`lib/morph.ts`).
          morph
          // The phone app: a tap plays or pauses, and a hold opens Up Next,
          // which takes the place of the row of records under it (James,
          // 2026-10-12, and 2026-12-12 for the tap and the hold).
          tapPlays={phone}
          onHold={phone ? () => navigate({ view: 'queue' }) : undefined}
          openTip={phone ? t('app.tip_record_queue') : undefined}
          // The words around the record (Settings › Lyrics), drawn under its tonearm.
          underArm={lyricsAround ? <LyricsAround size={deckSize} /> : undefined}
        />
      </DeckSwiper>

      <div
        ref={words}
        className={`relative ${
          // ⚠️ `order-first`, not `flex-row-reverse` on the row: the deck's
          // neighbours peek in from both sides (`DeckSwiper`), and reversing
          // the row reverses those too — the record that is coming next would
          // arrive from the left.
          //
          // ⚠️ A WIDTH OF ITS OWN lying down, never what the record leaves
          // over (James, 2026-11-15, a landscape screenshot: the title, the
          // way back and the times wrapped to a column three words wide, with
          // the sleeve over them). It used to be `flex-1`, so a record drawn
          // too big squeezed it to nothing; now it keeps its share and the
          // record is sized from what is left (`useDeckRoom`).
          landscape
            ? 'order-first w-[clamp(15rem,42%,24rem)] flex-none text-left'
            : // Full width standing up, so the transport in it is too (2026-12-05).
              'w-full min-w-0 flex-1 text-center lg:w-auto lg:text-left'
        }`}
      >
        {landscape && <BackToLibrary compact />}
        <div className={landscape ? 'block' : 'hidden lg:block'}>
          <SwipeWords landscape={landscape}>{heading}</SwipeWords>
        </div>

        {/* Spec chips — the honest technical facts about the file that is
            playing. Hidden below 980px (T3), and lying down, where the column
            is as tall as the record beside it is allowed to be. */}
        <div className={`mt-5 flex-wrap justify-center gap-2 lg:justify-start ${landscape ? 'hidden' : 'hidden md:flex'}`}>
          <SpecChip>{track.ext.toUpperCase()}</SpecChip>
          <SpecChip>{t('player.spec_size_mb', { size: new Intl.NumberFormat(t.locale, { minimumFractionDigits: 1, maximumFractionDigits: 1, useGrouping: false }).format(track.size / 1024 / 1024) })}</SpecChip>
          {track.trackNo && <SpecChip>{t('player.spec_track', { number: t.num(track.trackNo) })}</SpecChip>}
          {/* ⚠️ Through `trackGenres`, not raw. A great many MP3s carry the
              genre as ID3v1's NUMBER — `(17)`, or `17` — and iTunes M4As carry
              it in the binary `gnre` atom, which `tags.ts` stores as that same
              number. Printed raw, the chip on those files says "17". One chip
              per genre, for a file tagged with more than one. */}
          {trackGenres(track).map((name) => (
            <SpecChip key={name}>{name}</SpecChip>
          ))}
        </div>

        {/* The big transport under the record (phone, portrait) — see
            `StageTransport`; from `lg` the bar at the bottom does it and the
            count stays a line of text. */}
        {/* Lying down, the same transport in the words column — the player bar
            steps aside there too now (`PlayerBar`). */}
        {landscape && (
          <div className="mt-3">
            <InPlaceOf ceremony={ceremony} wayOut={ceremonyWayOut(true)}>
              <StageTransport compact after={<span className="ml-1 flex min-w-0"><LyricsToggle /></span>} />
            </InPlaceOf>
          </div>
        )}
        {!landscape && (
          <>
            {/* Full width, so the scrubber is as long as the podcast player's
                (James, 2026-12-05: both players "should follow same format"). */}
            <div className="mt-2 w-full lg:hidden">
              <InPlaceOf ceremony={ceremony} wayOut={ceremonyWayOut(true)}>
                <StageTransport />
              </InPlaceOf>
            </div>
            {/* Desktop only, and over the album art — slate-400 here all but
                vanished on a grey cover (James, 2026-10-08). */}
            <p className="mt-4 hidden text-[12px] text-slate-600 lg:block dark:text-slate-400">
              {cursor >= 0 ? t.plural('player.queued_position', queue.length, { position: t.num(cursor + 1) }) : ''}
            </p>
          </>
        )}

        {!landscape && (
          <div className="mt-4 flex flex-wrap justify-center gap-2 lg:justify-start">
            <LyricsToggle />
          </div>
        )}

        {/* Hidden below 560px (T5) — the first thing to go from the words
            column, because it is the only part of it that is decoration. Gone
            lying down for the same reason: every row here is height the record
            beside it could have had. Tune this app ▸ Appearance can turn it
            off. */}
        {!landscape && !hideVisualiser && (
          <div className="mt-5 hidden sm:block">
            <Visualiser />
          </div>
        )}
      </div>
    </div>
    {/* The words, directly under the deck and above everything about what
        comes NEXT — because they are about the track that is on. */}
    <Lyrics />
    {/* The records waiting their turn, as pictures. Between the stage and the
        list on purpose: it belongs to the deck (it is the same medium, in the
        order it will go on) and it introduces the queue underneath, which is
        the version with names and a way to remove a row. */}
    {/* Not in the phone app (James, 2026-10-12: "Remove the 'waiting to go
        on'"): swipe the record, or hold it for the queue's own page. */}
    {!phone && <UpNextReel onMore={openQueue} />}
    {/* Shuffle, the repeats, where the sound comes out, Add to shelf and the
        "i" — see `PlayModes`. On a phone the page stops at the records above,
        and a further swipe up brings this row into view (James, 2026-09-13),
        and scrolling back up folds it away again (2026-09-15) — see `FoldUp`. */}
    <FoldUp
      open={optionsShown || aboutOpen}
      held={aboutOpen}
      onOpen={() => setOptionsShown(true)}
      // ⚠️ Not while the "i" is open. `open` already survives it (it is an OR),
      // so without this the fold would simply be DEFERRED — scroll through
      // About, close it, and the row underneath would vanish at the same
      // moment for no reason the person could connect to anything.
      onClose={() => { if (!aboutOpen) setOptionsShown(false) }}
    >
      <PlayModes />
    </FoldUp>
    {/* What the "i" in that row opens (James, 2026-09-13: "move (i) and (add
        to shelf) to the line of shuffle, repeat etc to make ui cleaner up top"). */}
    <AboutTrack />
    {queueOpen && <Queue onHide={() => setQueueOpen(false)} />}
    </>
  )
}

/**
 * The way into the lyrics panel.
 *
 * ⚠️ It says "Lyrics" whether or not this track has any, and that is
 * deliberate: knowing would mean reading every file on the deck before the
 * button could be drawn, which is a range read per track change for a button
 * most people never press. Pressing it and being told there are none is one
 * click; a button that appears and disappears between tracks is a control
 * nobody can learn.
 */
/**
 * A song's title, artist and album, as the heading draws them. `still` is for
 * a song the row is only passing through on a swipe (`SwipeWords`): its album
 * is words, not a link, since it is not the song playing.
 */
function SongWords({ track, landscape, still = false }: { track: Track; landscape: boolean; still?: boolean }) {
  const t = useT()
  const album = 'mt-1 text-[14px] text-slate-600 dark:text-slate-400 lg:dark:text-slate-300'
  return (
    <div className={`flex flex-col justify-center ${landscape ? 'min-h-0 items-start' : 'min-h-[8rem] items-center lg:items-start'}`}>
      {/* One line, "…" past it, the whole title on a tap (`OneLineTitle`). */}
      <OneLineTitle
        text={track.title}
        className={`w-full font-semibold text-slate-900 dark:text-slate-100 ${landscape ? 'text-left text-xl' : 'text-center text-2xl sm:text-3xl lg:text-left'}`}
      />
      <p data-w="artist" className={`${landscape ? 'mt-1 truncate' : 'mt-2'} text-[15px] text-slate-600 lg:text-slate-700 dark:text-slate-300 lg:dark:text-slate-200`}>
        {track.artist ?? track.albumArtist ?? t('common.unknown_artist')}
      </p>
      {track.album && (still ? (
        <p data-w="album" className={album}>
          {track.album}
          {track.year ? ` · ${track.year}` : ''}
        </p>
      ) : (
        <button
          type="button"
          data-w="album"
          onClick={() => navigate({ view: 'album', albumId: track.albumId })}
          className={`${album} underline-offset-2 hover:text-orange-700 hover:underline dark:hover:text-orange-400`}
        >
          {track.album}
          {track.year ? ` · ${track.year}` : ''}
        </button>
      ))}
    </div>
  )
}

/**
 * The heading, moving with a swipe of the record (James, 2026-10-30: "have
 * the title and track info swipe out too so you can see what is queued
 * properly"). The song playing keeps its own heading at the row's middle; each
 * song the swipe brings in is drawn a whole width of the words further along —
 * the words' own row, at the records' place in theirs (`lib/swipeWords.ts`) —
 * and fades as it leaves the middle, as the records do. At rest it is just the
 * heading.
 *
 * ⚠️ `overflow-x: clip`, not `hidden`: it trims the words travelling off to
 * the side without making a scroll box, and leaves a long title free to run
 * past the bottom of the box.
 */
function SwipeWords({ landscape, children }: { landscape: boolean; children: React.ReactNode }) {
  const row = useSwipeWords((s) => s.row)
  const track = usePlayerStore(currentTrack)
  const counting = usePlayerStore((s) => s.ceremony)
  // The way the row last went — kept through a spring back to the middle, so
  // the lines that stay put don't snap to moving as it settles.
  const way = useRef(0)
  if (row && row.drag !== 0) way.current = Math.sign(row.drag)
  if (!row) return <>{children}</>
  const place = (slot: number): React.CSSProperties => {
    const at = slot + row.drag
    return {
      transform: `translateX(${at * 100}%)`,
      opacity: Math.max(0, 1 - Math.abs(at)),
      transition: row.animate ? `transform ${row.ms}ms ${ARC_ACROSS}, opacity ${row.ms}ms ease-out` : 'none',
    }
  }
  // ⚠️ WHAT DOESN'T CHANGE STAYS PUT (James, 2026-11-02: "Equally don't move
  // the artist / album name if they remain the same", after a song from the
  // same album started coming bare, under the same sleeve). A line the songs
  // coming in share with the one playing is left where it is and only the
  // rest travel: the title alone, between two songs of one album. Decided by
  // every song on the side the row is going, so a long swipe that reaches
  // another album moves everything, as before.
  const coming = [...row.songs].filter(([slot]) => Math.sign(slot) === -way.current).map(([, song]) => song)
  const artistOf = (song: Track) => song.artist ?? song.albumArtist ?? ''
  const keep = {
    artist: !!track && coming.length > 0 && coming.every((song) => artistOf(song) === artistOf(track)),
    album: !!track && coming.length > 0 && coming.every((song) => song.albumId === track.albumId && song.year === track.year),
  }
  // During the countdown the numerals stand where the artist and album would:
  // there is no line to keep, and they would stay put under the title coming in.
  if (counting || (!keep.artist && !keep.album)) {
    return (
      <div className="relative" style={{ overflowX: 'clip' }}>
        <div style={place(0)}>{children}</div>
        {/* Within two places of the middle, so one gliding out on a release
            stays drawn until it has gone, rather than vanishing as it starts. */}
        {[...row.songs]
          .filter(([slot]) => Math.abs(slot + row.drag) < 2)
          .map(([slot, song]) => (
            <div key={slot} className="pointer-events-none absolute inset-0" style={place(slot)} aria-hidden>
              <SongWords track={song} landscape={landscape} still />
            </div>
          ))}
      </div>
    )
  }
  // Two copies of the heading: one still, without the lines that move; one
  // moving, with only them — and each song coming in likewise only them.
  const still = `jb-hide-title${keep.artist ? '' : ' jb-hide-artist'}${keep.album ? '' : ' jb-hide-album'}`
  const moving = `${keep.artist ? 'jb-hide-artist' : ''}${keep.album ? ' jb-hide-album' : ''}`
  return (
    <div className="relative" style={{ overflowX: 'clip' }}>
      <div className={still}>{children}</div>
      <div className={`pointer-events-none absolute inset-0 ${moving}`} style={place(0)} aria-hidden>
        {children}
      </div>
      {[...row.songs]
        .filter(([slot]) => Math.abs(slot + row.drag) < 2)
        .map(([slot, song]) => (
          <div key={slot} className={`pointer-events-none absolute inset-0 ${moving}`} style={place(slot)} aria-hidden>
            <SongWords track={song} landscape={landscape} still />
          </div>
        ))}
    </div>
  )
}

function LyricsToggle() {
  const track = usePlayerStore(currentTrack)
  const shownFor = useLyricsStore((s) => s.shownFor)
  const showFor = useLyricsStore((s) => s.showFor)
  const hideLyrics = useLyricsStore((s) => s.hideLyrics)
  const show = !!track && shownFor !== null
  /** Gliding up before closing — a second tap mid-glide is the same tap. */
  const closing = useRef(false)
  const t = useT()
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation()
        if (!track) return
        if (show) {
          // Back up to the record (James, 2026-09-11: "When clicking hide
          // lyrics scroll back up to top for animation") — and THEN close, the
          // reverse of opening (2026-10-12): see `scrollToTopThen`.
          if (closing.current) return
          closing.current = true
          scrollToTopThen(() => {
            closing.current = false
            hideLyrics()
          })
          return
        }
        // Opening them scrolls down to them — see `lib/lyricsReveal.ts`.
        requestLyricsReveal()
        showFor(track.id)
      }}
      id="jb-lyrics-toggle"
      aria-pressed={show}
      className="inline-flex min-w-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-slate-200 px-3 py-1.5 text-[12.5px] font-medium text-slate-600 hover:border-orange-300 hover:text-orange-700 lg:border-slate-300 lg:bg-white/70 lg:text-slate-700 dark:border-slate-700 dark:text-slate-300 dark:hover:border-orange-700 dark:hover:text-orange-400 lg:dark:bg-slate-900/60"
    >
      <svg viewBox="0 0 20 20" className="h-3.5 w-3.5 shrink-0" fill="currentColor" aria-hidden>
        <path d="M4 3h9a1 1 0 0 1 1 1v11.5a.5.5 0 0 1-.79.4L9 13.6l-4.21 2.3A.5.5 0 0 1 4 15.5V4a1 1 0 0 1 1-1Zm2 3a.75.75 0 0 0 0 1.5h5a.75.75 0 0 0 0-1.5H6Zm0 3a.75.75 0 0 0 0 1.5h3a.75.75 0 0 0 0-1.5H6Z" />
      </svg>
      {/* The narrowest phones lying down (667px) have room for the icon and
          no more; the words, cut to "Sh…", told nobody anything. */}
      <span className="truncate max-[720px]:landscape:sr-only">{show ? t('player.hide_lyrics') : t('player.show_lyrics')}</span>
    </button>
  )
}

/**
 * How far to lower the phone's song details so they sit MIDWAY between the
 * navbar and the record (James, 2026-09-13: "make the track details midway
 * between the header and the record instead of at the top").
 *
 * ⚠️ MEASURED, NOT A FIXED MARGIN. The space under the details is not this
 * page's to know: it is the stage's gap, the swiper's padding, the room kept
 * for the lyrics' arc, and whatever the machine on the deck draws above its
 * record — all of which change with the machine and the settings.
 *
 * ⚠️ A TRANSFORM, NOT A MARGIN. A margin would push the record down by exactly
 * as much, and the gap under the details would never close.
 *
 * ⚠️ OFFSETS, NOT RECTS, for the details and the deck: the record arrives on an
 * animated transform, and a rect read mid-arrival would be wrong until the
 * next measure. The navbar is read only at the top of the page, where a sticky
 * bar is where the page begins.
 */
function useMidway(box: RefObject<HTMLDivElement | null>, key: string): number {
  const [nudge, setNudge] = useState(0)
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const deck = () => el.parentElement?.querySelector<HTMLElement>('[role="button"]') ?? null
    const measure = () => {
      // Hidden (the details beside the record, from `lg`), or scrolled: leave it.
      const frame = deck()
      if (el.offsetParent === null || !frame || window.scrollY > 1) return
      const top = pageTop(el)
      const above = top - navBarBottom()
      const below = pageTop(frame) - (top + el.offsetHeight)
      setNudge(Math.max(0, Math.round((below - above) / 2)))
    }
    measure()
    const watch = new ResizeObserver(measure)
    watch.observe(el)
    const frame = deck()
    if (frame) watch.observe(frame)
    window.addEventListener('resize', measure)
    window.addEventListener('scroll', measure, { passive: true })
    return () => {
      watch.disconnect()
      window.removeEventListener('resize', measure)
      window.removeEventListener('scroll', measure)
    }
  }, [box, key])
  return nudge
}

/** An element's distance from the top of the page, transforms ignored. */
function pageTop(node: HTMLElement): number {
  let y = 0
  for (let n: HTMLElement | null = node; n; n = n.offsetParent as HTMLElement | null) y += n.offsetTop
  return y
}

/**
 * The album the DECK is showing, which is not always the album playing.
 *
 * ⚠️ The cursor moves the instant a change-over starts — it has to, because the
 * title, the queue and the media session are all about the track that is
 * arriving. But the RECORD is not: for the 420ms of the lift, the thing being
 * lifted off the deck is the record that was on it. Without this the sequence
 * ran "swap the artwork, fade the new record out, fade the same record back
 * in", which is a flicker rather than a record change — and it was doing
 * exactly that until it was watched frame by frame.
 *
 * A ref updated during render, which is the sanctioned shape for "the previous
 * value of a prop": it is idempotent, so a double render under Strict Mode
 * produces the same answer.
 */
function useLeavingAlbum(album: Album | undefined, leaving: boolean): Album | undefined {
  const previous = useRef<Album | undefined>(undefined)
  if (!leaving) previous.current = album
  return leaving ? previous.current : album
}

/**
 * The way back to the library, from the deck.
 *
 * ⚠️ Rendered ABOVE the stage and OUTSIDE the ceremony branch, so it is there
 * during the countdown as well as after it. That is the whole point of it: the
 * previous version of this screen had no way home at all, so leaving meant the
 * browser back button or waiting out the animation to find a link — and being
 * held in a 2.3-second animation with no visible exit is exactly the feeling
 * the ceremony is supposed to be the opposite of.
 *
 * ⚠️ NOT ON A PHONE. There the way home is "Jukebox Library" in the Actions
 * menu (James, 2026-10-06: "I don't like the back button … put 'Jukebox Home'
 * in the actions dropdown", then "Jukebox Library"), beside the edge swipe.
 * The links were shown on phones for an hour that day and taken off again.
 *
 * ⚠️ It deliberately does NOT `stopPropagation`. `App.tsx` skips the ceremony
 * on any click, and letting this one through is correct: leaving the deck while
 * the arm is still in the air should start the music, not walk away from a
 * record suspended mid-cue.
 */
function BackToLibrary({ compact = false }: { compact?: boolean }) {
  const t = useT()
  return (
    <button
      type="button"
      onClick={goHome}
      className={`${compact ? 'mb-1.5 inline-flex text-[12px]' : 'mb-4 hidden text-[13px] sm:inline-flex'} items-center gap-1.5 text-slate-600 hover:text-orange-700 dark:text-slate-400 dark:hover:text-orange-400`}
    >
      <svg viewBox="0 0 20 20" className="h-4 w-4" fill="currentColor" aria-hidden>
        <path d="M12.7 4.3a1 1 0 0 1 0 1.4L8.42 10l4.3 4.3a1 1 0 1 1-1.42 1.4l-5-5a1 1 0 0 1 0-1.4l5-5a1 1 0 0 1 1.4 0Z" />
      </svg>
      {t('player.back_to_library')}
    </button>
  )
}

/**
 * How big the record is.
 *
 * Sized against the VIEWPORT rather than a breakpoint, because this is the one
 * element the whole screen is built around: on a short laptop window the
 * limiting dimension is the height, not the width, and a deck sized only by
 * width scrolls the transport off the bottom.
 */
function clampDeck(landscape = false, room: number | null = null): number {
  if (typeof window === 'undefined') return 320
  // ⚠️ LYING DOWN, THE HEIGHT IS ALL THERE IS, AND MOST OF IT IS ALREADY SPOKEN
  // FOR. A 390px-tall screen carries the navbar, the way back, the player bar
  // and the progress line before the stage gets a pixel — about 175 of them —
  // and the record is drawn a little larger than the size given here (the disc
  // stands proud of the sleeve). 0.38 of the height is what is genuinely left;
  // measured at 844×390, a fifth of the screen was the deck and the words were
  // squeezed to three wrapped lines beside it before this came down.
  //
  // ⚠️ And the FLOOR goes with it. 180 is right when the record is the whole
  // screen; lying down it is taller than the room there is, and a floor that
  // cannot be met is how the record ended up under the player bar.
  const byWidth = window.innerWidth * (landscape ? 0.4 : 0.62)
  // ⚠️ MEASURED, not a share of the screen, whenever the stage can measure
  // itself. Lying down, what is left for the record is whatever the navbar,
  // the way back, any banner and the player bar have not already taken, and
  // that is not a fixed fraction of anything — the example library's notice
  // alone is 70px of it. Guessed at 0.38 of the screen, the record sat under
  // the player bar on a 390px-tall phone.
  // Standing up below `lg`, the record shares the height with the title above
  // and the transport below (`StageTransport`) — about 440px of the screen is
  // theirs, and on a short phone the record gives way rather than pushing the
  // play button under the fold.
  const standing = window.innerWidth < 1024 ? window.innerHeight - 440 : Infinity
  const byHeight = landscape ? (room ?? window.innerHeight * 0.38) : Math.min(window.innerHeight * 0.46, standing)
  const floor = landscape ? 110 : 180
  return Math.round(Math.max(floor, Math.min(420, byWidth, byHeight)))
}

/**
 * The stage lying down: how tall it is, and how big that lets the record be.
 *
 * ⚠️ THE STAGE IS EXACTLY ONE SCREEN TALL, FROM WHERE IT STARTS TO THE BOTTOM
 * OF THE GLASS (James, 2026-09-29, a landscape screenshot with the record run
 * under the player bar: "needs redesigning to be user friendly"). The record
 * used to be sized from the gap between the stage's top and the player bar's,
 * which went wrong both ways — under a banner it was a thumbnail, and on the
 * phone it came out bigger than the screen. Now the bar steps aside
 * (`PlayerBar`), the stage's height is set in CSS — `100dvh` less its own top
 * and the home indicator's inset — and the record is sized from that height,
 * which nothing the record does can change. Whatever comes after the stage
 * (the words, the records waiting, the buttons) is a scroll away, below it.
 *
 * ⚠️ No feedback loop: the height depends only on the stage's top, which is
 * set by what is ABOVE it; the record changes only what is inside.
 */
// Measured: the record draws about 1.15× the size it is given (the disc
// stands proud of the sleeve). 1.3 left a quarter of the height unused.
const OVERHANG = 1.15
/** What the lyrics around the record need, top and bottom together. */
const LYRICS_RING = 56
/** The same ring's room above the record, and to its left beside the words (`DeckSwiper`). */
const LYRICS_ABOVE = 28

function useDeckRoom(
  stage: RefObject<HTMLDivElement | null>,
  words: RefObject<HTMLDivElement | null>,
  drawn: RefObject<number>,
  landscape: boolean,
  lyricsAround: boolean,
): { room: number | null; height: string | null } {
  const [top, setTop] = useState<number | null>(null)
  const [room, setRoom] = useState<number | null>(null)
  // ⚠️ AFTER EVERY RENDER, deliberately: what sits above the stage — the
  // example library's notice, a scan banner — comes and goes on its own
  // schedule and moves the stage's top without anything here being told. The
  // 2px thresholds stop a sub-pixel measurement ping-ponging.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    if (!landscape) {
      if (room !== null) setRoom(null)
      if (top !== null) setTop(null)
      return
    }
    const measure = () => {
      const el = stage.current
      if (!el) return
      // Where the stage starts on the PAGE, so a scroll does not resize it.
      const nextTop = Math.round(el.getBoundingClientRect().top + window.scrollY)
      setTop((current) => (current === null || Math.abs(current - nextTop) > 2 ? nextTop : current))
      const tall = el.clientHeight
      if (!tall) return
      const byHeight = (tall - 12 - (lyricsAround ? LYRICS_RING : 0)) / OVERHANG
      const next = Math.round(Math.max(110, Math.min(byHeight, widthRoom(el) ?? Infinity)))
      setRoom((current) => (current === null || Math.abs(current - next) > 2 ? next : current))
    }
    /**
     * ⚠️ AND WIDE ENOUGH TO LEAVE THE WORDS THEIR COLUMN — measured, not a
     * share of `innerWidth`. The record's row is wider than the record: on the
     * record player the sleeve sits half off it to the left, a margin of half
     * the size (plus the lyrics' room), and the inset keeps the disc off the
     * glass. All of it grows with the size, so the row's width now, over the
     * size it was drawn at, says what size fits in the width there is.
     */
    const widthRoom = (el: HTMLDivElement): number | null => {
      const row = el.querySelector<HTMLElement>(':scope > [data-deck-row]')
      const size = drawn.current
      if (!row || !words.current || !size) return null
      const stageStyle = getComputedStyle(el)
      const inner = el.clientWidth - parseFloat(stageStyle.paddingLeft) - parseFloat(stageStyle.paddingRight)
      const free = inner - words.current.offsetWidth - (parseFloat(stageStyle.columnGap) || 0)
      const margin = parseFloat(getComputedStyle(row).marginLeft) || 0
      // What does not grow with the record: the inset, and the lyrics' room
      // in the margin when there is a margin.
      const fixed = (parseFloat(row.style.paddingRight) || 0) + (margin > 0 && lyricsAround ? LYRICS_ABOVE : 0)
      const perPx = (row.offsetWidth + margin - fixed) / size
      return perPx > 0 ? (free - fixed) / perPx : null
    }
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  })
  const height = landscape && top !== null ? `calc(100dvh - ${top}px - env(safe-area-inset-bottom))` : null
  return { room, height }
}

/**
 * The album cover as the page's ground.
 *
 * ⚠️ SOFTENED, NOT DISSOLVED. This was `blur-3xl` at 13%, which is a wash of
 * the record's colours and not the record — you could not tell one album from
 * another, which is most of the point of putting it there. The blur is now
 * light enough to recognise the sleeve and heavy enough that no edge in it
 * competes with a line of text.
 *
 * ⚠️ The mask is the part that makes it safe rather than the opacity. Text sits
 * in the middle band of this page, so the middle band is where the picture is
 * faded out; the image is strongest at the top and bottom edges, where there is
 * nothing to read. Raising the opacity without the mask is what turns a
 * background into a legibility problem.
 *
 * Dark mode: 12%, half what it was (James, 2026-12-13: "make the main bg e.g.
 * now playing darker"), with `SleeveWash` turned down to match.
 */
function BlurredGround({ album }: { album: Album }) {
  // Its own artwork, or the made sleeve of an album with none (`madeSleeves.ts`).
  const url = useAlbumArt(album)
  if (!url) return null
  const fade = 'linear-gradient(to bottom, black 0%, rgba(0,0,0,.35) 38%, rgba(0,0,0,.35) 62%, black 100%)'
  // ⚠️ FROM `lg` THE BOTTOM STAYS FADED TOO. On a phone the bottom of the
  // screen is the record; on desktop the whole stage fits one screen, so the
  // records waiting to go on sit on that bottom edge — where the picture was
  // strongest, and their names all but vanished (James, 2026-10-08: "looks
  // amazing on mobile but the text is hard to read on desktop").
  const fadeDesktop = 'linear-gradient(to bottom, black 0%, rgba(0,0,0,.35) 38%, rgba(0,0,0,.2) 70%, rgba(0,0,0,.2) 100%)'
  return (
    <div className="pointer-events-none fixed inset-0 -z-10 overflow-hidden" aria-hidden>
      <img
        src={url}
        alt=""
        className="h-full w-full scale-110 object-cover opacity-[0.17] blur-[14px] [-webkit-mask-image:var(--jb-fade)] [mask-image:var(--jb-fade)] lg:[-webkit-mask-image:var(--jb-fade-lg)] lg:[mask-image:var(--jb-fade-lg)] dark:opacity-[0.12]"
        style={{ '--jb-fade': fade, '--jb-fade-lg': fadeDesktop } as React.CSSProperties}
      />
    </div>
  )
}

/**
 * The sleeve's own colour, washed over the page behind the record — so every
 * album turns the room its colour, not only the ones whose cover is bright
 * enough to show through `BlurredGround` (James, 2026-09-28, from the UX
 * review: "make it more visual").
 *
 * ⚠️ UNDER the blurred cover and strongest where the RECORD is, fading out
 * towards the words below — the same legibility rule as `BlurredGround`'s
 * mask. It eases from one album's colour to the next rather than cutting.
 */
function SleeveWash({ album }: { album: Album | undefined }) {
  const colour = useSleeveColour(album)
  if (!colour) return null
  const glow = (a: number) =>
    `radial-gradient(130% 75% at 50% 42%, ${rgba(colour, a)} 0%, ${rgba(colour, a * 0.45)} 45%, transparent 80%)`
  return (
    // Dark mode keeps the colour but at 40%, so the room stays dark (James,
    // 2026-12-13: "if dark mode on then make the main bg e.g. now playing darker").
    <div className="pointer-events-none fixed inset-0 -z-20 dark:opacity-40" style={{ background: glow(0.4) }} aria-hidden />
  )
}

/** A spec chip: the suite's Orbit chip at the small size. */
function SpecChip({ children }: { children: React.ReactNode }) {
  return <Chip size="sm">{children}</Chip>
}

/**
 * The countdown's Cancel in the transport's place (James, 2026-12-20). The
 * transport stays drawn, unseen and out of reach, so it keeps its height and
 * nothing above or below it moves when the count starts or ends.
 */
function InPlaceOf({ ceremony, wayOut, children }: { ceremony: boolean; wayOut: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="relative">
      <div className={ceremony ? 'invisible' : undefined} aria-hidden={ceremony || undefined} {...(ceremony ? { inert: '' } : {})}>
        {children}
      </div>
      {ceremony && <div className="absolute inset-0 flex items-center justify-center">{wayOut}</div>}
    </div>
  )
}
