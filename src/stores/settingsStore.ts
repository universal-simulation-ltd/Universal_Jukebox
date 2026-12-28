import type { ShowsOrder } from '../lib/podcasts/library'
import { DEFAULT_ERAS, sanitiseEras, type DeckEras } from '../lib/decks'
import { hiddenLast, normaliseHidden, normaliseOrder, PHONE_TABS } from '../lib/tabs'
import { barsPocketPlayer } from '../lib/nativeFile'
import { phoneScreens } from '../native/shell'
import { create } from 'zustand'
import { createSyncedSettings } from '@unisim/sdk'
import { perTab } from '../lib/perTab'
import { ORDER_KINDS, type OrderKind } from '../lib/order'
import { getT, type MessageKey } from '../i18n/runtime.ts'
import type { RequestKind } from '../lib/requests'
import { clampSpeed, SPEED_DEFAULT } from '../lib/podcasts/speed'

// Everything on the Settings page, in one store, persisted to localStorage.
//
// ⚠️ This is deliberately a SETTINGS store and not a pile of independent keys.
// `crackle` used to live in `playerStore` under its own key, and by the time
// there were four preferences that pattern would have meant four readers, four
// writers, four try/catch blocks and four chances to forget one. Adding a
// setting here should be: a field, a default, and a control on the page.
//
// ⚠️ SYNCED TO THE ACCOUNT since SDK 0.232 (James, 2026-10-30: "mobile app and
// web app settings in tune this app should be saved and synced to their
// account … Global rule"). The values live in the SDK's `createSyncedSettings`
// store (`syncedSettings` below), still under `unisim-jukebox-settings` in the
// same flat shape, and — signed in — on the account's `tune-app:jukebox` row:
// newest change wins, a device that never changed anything says nothing and
// takes the account's set, signed out it stays on this device. Jukebox has no
// Sign in of its own; an existing sign-in (the website's shared cookie) is
// what makes it sync. `useSettingsStore` is the zustand view the rest of the
// app has always used, and the phone screens read the same one.
//
// `DEVICE_ONLY` lists what stays on this device and why (the volume and level
// that suit this device's speakers, its screen, its notification permission,
// the lists' live view, the phone's list defaults, the first-run tips, the
// typed owner name, the platform-dependent opening tab). Everything else on
// Tune this app follows the account.
//
// Every read and write is wrapped, because storage genuinely throws: a private
// window, "block all cookies", a full disk. A player that will not start
// because it could not read a preference has its priorities backwards — the
// defaults below are all "behave the way the app did before this setting
// existed".

/**
 * How often the record-changing animation runs.
 *
 * - `always` — every time you press play, and every track change (the default).
 * - `album`  — only when the RECORD changes.
 * - `artist` — only when the ARTIST changes.
 * - `first`  — once per session, on the first play, and never again.
 * - `off`    — never.
 *
 * ⚠️ A FREQUENCY LADDER, most often to least, and the order matters: it is what
 * the Settings slider slides along (James asked for a slider rather than a set
 * of radios, 2026-09-09). Each rung includes the ones below it, because every
 * artist change is also an album change. `first` sits between `artist` and
 * `off` because once per visit is rarer than either.
 *
 * ⚠️ It governs TWO things that used to be one: the ceremony on an explicit
 * play (`lib/ceremony.ts`) and the change-over between two tracks in a running
 * queue (`lib/transition.ts`). `artist` was added for the second — "only when
 * the artist changes" is meaningless for a play the user just asked for by name.
 *
 * ⚠️ `always` is the default as of 2026-09-08 (James). Putting a record on is
 * what this app IS, so pressing play anywhere — the tracks list, a search
 * result, an album — takes you to the deck and cues the arm. The others remain
 * because somebody who finds it too much has to be able to say so, and
 * "Don't show this again" on the animation itself still writes `off`.
 */
export type CeremonyMode = 'always' | 'album' | 'artist' | 'first' | 'off'

/**
 * The ladder as an ARRAY, least often first, so a slider can index it.
 *
 * ⚠️ The single source of the order. The Settings slider reads it, and so does
 * anything else that has to put the modes in a line — a second hand-written
 * copy of this order is how a slider ends up going the wrong way after somebody
 * adds a mode.
 */
export const CEREMONY_LADDER: CeremonyMode[] = ['off', 'first', 'artist', 'album', 'always']

/** Which library tab the front door opens on. */
export type HomeTab = 'albums' | 'artists' | 'tracks' | 'jukebox' | 'mix' | 'podcasts' | 'audiobooks'

/**
 * The lyrics around the record: `arc` opens on the first line big, word by
 * word, then puts the rest on an arc; `lines` keeps every line like that first
 * one (James, 2026-09-11: "an option in settings to have the lyrics always like
 * the first line lyrics"); `orbit` writes the whole song round a ring that
 * turns anti-clockwise under the top of the record (James, 2026-09-15).
 */
export type LyricsAroundStyle = 'arc' | 'lines' | 'orbit'

const LYRICS_AROUND_STYLES: LyricsAroundStyle[] = ['arc', 'lines', 'orbit']

/** The three lists, each with its own order and layout (`perTab`). */
export type ListTab = Exclude<HomeTab, 'jukebox' | 'mix' | 'podcasts' | 'audiobooks'>

/**
 * What the thing turning on Now Playing is.
 *
 * - `vinyl`    — a record, a tonearm creeping inward (the default, and what the
 *                app was before this setting existed).
 * - `cd`       — a disc under a Discman-style laser sled, tracking outward.
 * - `cassette` — a Walkman-style shell, the tape spooling left to right.
 * - `reel`     — a reel-to-reel deck: two open spools, the tape threaded
 *                across the heads and the capstan between them.
 * - `jukebox`  — the cabinet the app is named after: a 45 lifted out of the
 *                rack by a gripper, laid on the platter, and played.
 *
 * ⚠️ This changes the PICTURE and the start-up sound, and nothing else. The
 * ceremony's beats, the progress it is driven by, and every rule in
 * `lib/ceremony.ts` are identical for all four — see `components/Deck.tsx`.
 * The temptation with a setting like this is to let each medium have its own
 * timing "because a CD is quicker"; don't. One timeline, four skins, or the
 * ceremony tests stop covering three quarters of the app.
 *
 * ⚠️ This is a MACHINE, always one of these four. What the user may have
 * chosen is a `DeckSetting`, which has one more value — see below.
 */
export type DeckStyle = 'vinyl' | 'cd' | 'cassette' | 'reel' | 'jukebox' | 'pocket' | 'headphones'

/**
 * What the user picked, which is not quite the same thing.
 *
 * `automatic` is the one value that is not a machine: it means "the machine of
 * the album's day", and `lib/decks.ts` resolves it against the album's YEAR
 * (James, 2026-09-10: "Instead of random, let's do automatic which gives each
 * album a device based on its year"). A stored `automatic` from before loads as
 * `automatic`.
 *
 * ⚠️ The two types are deliberately separate rather than one union with a
 * `automatic` member, and the split is what keeps the rest of the app honest.
 * `FACES`, `SHAPES` and `CUES` are all `Record<DeckStyle, …>`, so nothing that
 * has to DRAW or SOUND a deck can be handed `automatic` — it has to go through
 * `resolveDeck()` first, which is the only place the rotation exists. The
 * version of this that made `automatic` a `DeckStyle` compiled fine and rendered
 * nothing.
 */
export type DeckSetting = DeckStyle | 'automatic'

/**
 * Every value `deck` may hold, in the order the chooser lists them.
 *
 * ⚠️ The validator reads THIS rather than a hand-written chain of `===`. The
 * chain is what was here, and adding the jukebox to it meant remembering a
 * fourth clause in a file that has nothing else to do with decks — miss it and
 * the setting saves, then silently reverts to vinyl on the next load, which is
 * the hardest kind of bug to see because the app looks like it is working.
 *
 * ⚠️ `automatic` is LAST on purpose: it is the option that is not a machine, and
 * putting it at the end of the radio list keeps the four real ones together.
 */
export const DECK_SETTINGS: DeckSetting[] = ['vinyl', 'cd', 'cassette', 'reel', 'jukebox', 'pocket', 'headphones', 'automatic']

/** The machines to offer, in order: `DECK_SETTINGS` less the pocket player on iPhone/iPad (`barsPocketPlayer`). */
export function deckSettings(): DeckSetting[] {
  return barsPocketPlayer() ? DECK_SETTINGS.filter((d) => d !== 'pocket') : DECK_SETTINGS
}

/**
 * The deck THIS device draws for a stored choice: the choice itself, or —
 * where it can't be offered (the pocket player on iPhone/iPad) — the nearest
 * machine it has, the CD, which is also what `deckForYear` puts in the pocket
 * player's years there.
 *
 * ⚠️ DISPLAY ONLY. The stored value, and so the account's, stays what was
 * chosen (`readStored` keeps every `DECK_SETTINGS` value on every device): the
 * synced store sends its WHOLE set on any change, so an iPhone that read the
 * website's Pocket as something else would send that something else back the
 * next time anything at all was changed on it, and the website would lose its
 * choice. The zustand view (`deviceView`) is what applies this, so nothing
 * that draws or sounds a deck ever sees a machine this device can't show. A
 * deck picked on the iPhone is a real choice, and is sent like any other.
 */
export function deviceDeck(deck: DeckSetting): DeckSetting {
  return deck === 'pocket' && barsPocketPlayer() ? 'cd' : deck
}

/** The first-run tips — see `components/Tip.tsx`. */
// 'hold' and 'shelfPlay' are the hints in the shelves' captions ("tap to play,
// hold for options", "tap the record to play the shelf from here"): shown under
// every record until the thing they describe has been done once, then gone —
// a line repeated under every shelf for ever is noise by the second visit.
export type TipId = 'record' | 'cover' | 'hold' | 'shelfPlay' | 'foldUp' | 'pullDown' | 'podcastPull' | 'moreEpisodes'
export const TIP_IDS: TipId[] = ['record', 'cover', 'hold', 'shelfPlay', 'foldUp', 'pullDown', 'podcastPull', 'moreEpisodes']

/** How many albums across (James, 2026-09-11) — or the jukebox shelf. The
 *  phone's Songs tab adds two of its own: `records`, records standing on a
 *  shelf per letter, and `bin`, a record shop's crate with letter cards
 *  (James, 2026-12-19: "I like J and K - try building both to test"). The
 *  website shows either as its list. */
export type LibraryColumns = 1 | 2 | 3 | 4 | 5 | 'jukebox' | 'records' | 'bin'
/** The phone's Songs tab: the list, the two record views, the website's shelf. */
export const SONG_LAYOUT_CYCLE: LibraryColumns[] = [2, 'records', 'bin', 'jukebox']
const isLibraryColumns = (v: unknown): v is LibraryColumns =>
  ARTIST_COLUMN_CYCLE.includes(v as LibraryColumns) || SONG_LAYOUT_CYCLE.includes(v as LibraryColumns)
/** The order the "per row" button cycles through. */
export const COLUMN_CYCLE: LibraryColumns[] = [2, 3, 4, 'jukebox', 1]
/** Artists add 5 per row: their slanted tiles touch along the slant, so five
 *  across a phone are a little bigger than four with gaps were (James,
 *  2026-12-14: "test putting all of the artists touching on one line to see if
 *  we could fit a fifth one on mobile"; "Follow you rec"). */
export const ARTIST_COLUMN_CYCLE: LibraryColumns[] = [2, 3, 4, 5, 'jukebox', 1]
/** The phone's Albums add 5 per row too, covers only (James, 2026-12-17: "On
 *  albums tab add a 5 per row view that doesn't have the details beneath
 *  it"). Phone only: the website's pill keeps `COLUMN_CYCLE`. */
export const PHONE_ALBUM_COLUMN_CYCLE: LibraryColumns[] = [2, 3, 4, 5, 'jukebox', 1]

/** The longest name "Whose jukebox is this?" takes — the SDK's App name limit. */
export const OWNER_NAME_MAX = 40

export interface Settings {
  ceremonyMode: CeremonyMode
  /**
   * The tab starred in the library nav.
   *
   * ⚠️ Only applies to HOME (`#/`) — an explicit `#/albums` is still albums, or
   * starring Tracks would make the Albums tab unreachable by its own button.
   */
  homeTab: HomeTab
  /**
   * The phone's tab bar, left to right (Tune always after them), and the
   * tabs taken off it (James, 2026-11-02: "drag to change order, ability to
   * hide a tab"). Hold a tab and drag it; drop it on the bin to hide it; or
   * Tune this app ▸ Your library ▸ Tabs, with an eye on each row. The hidden
   * tabs come last in `tabOrder`, in the order they were hidden, which is
   * `hiddenTabs`' order too. See `lib/tabs.ts`.
   */
  tabOrder: HomeTab[]
  hiddenTabs: HomeTab[]
  /**
   * Whose jukebox this is, for someone with no Universal ID here (James,
   * 2026-11-02: "If no account just ask whose jukebox is this"): typed in
   * Tune, it names the top bar "Bradley’s Jukebox". Empty = Universal
   * Jukebox. Signed in, the account's name and its App name choice win
   * (`lib/jukeboxTitle.ts`). Kept on this device and in backups.
   */
  ownerName: string
  /**
   * Which player the deck draws, and which start-up sound it makes — or
   * `automatic`, for a different one per track.
   *
   * ⚠️ Vinyl is the default and must stay it: an existing user's stored blob
   * has no `deck` key, and the field-by-field fallback below has to give them
   * back exactly the app they had.
   */
  deck: DeckSetting
  /** Where each machine's day starts, for `automatic` — see `DeckEras`. */
  deckEras: DeckEras
  /** The synthesised start-up sound: the needle landing, the disc spinning up,
   *  or the play key latching, whichever deck is showing. */
  needleDrop: boolean
  /**
   * How loud that thunk and crackle are, 0.25–2× the synth's own level.
   *
   * ⚠️ Separate from `volume` on purpose. It multiplies the app volume rather
   * than replacing it, so the effect can never be heard over music that has
   * been turned down — but it is allowed ABOVE 1, because the complaint that
   * produced this control was that the crackle was too quiet to notice, and a
   * slider that only attenuates would not have answered it.
   */
  needleDropLevel: number
  /**
   * Extra gain ABOVE the volume slider, 1–4×.
   *
   * ⚠️ The `<audio>` element's own `volume` is hard-capped at 1.0 by the HTML
   * spec, so anything above unity has to go through a Web Audio `GainNode` —
   * which means routing the element through an `AudioContext`. That is a real
   * cost (see `lib/audioGraph.ts`), so it happens ONLY when this is above 1.
   */
  volumeBoost: number
  /**
   * Quiet (below 0) or Loud (above 0), in dB. 0 = off.
   *
   * James, 2026-09-28: "want an option to make the sound quieter than the
   * current minimum. When listening in bed it seems loud", then "also add an
   * option for 'loud' with +10, 20, 30 db". One signed value, so Quiet and Loud
   * can never both be on. The element's own `volume` is inaudible on the iPhone
   * and iOS mutes below one notch of the system volume, so this is a Web Audio
   * `GainNode` — and on the iPhone that is the EXPERIMENT in `audioGraph.ts`
   * (`quietGraphAllowed`).
   */
  levelDb: number
  /** Buttons left out of the row under Now Playing (`PlayModes`). None by default. */
  hiddenModes: ModeKey[]
  /**
   * The order of the row's buttons, every key once (James, 2026-12-05: drag
   * them "into the position that you want"). The row shows the ones not in
   * `hiddenModes`, in this order; the default is `MODE_KEYS`'.
   */
  modeOrder: ModeKey[]
  /**
   * The buttons that start a new line in the drawer (James, 2026-12-05: "2 on
   * the first line, 3 on the second line, for instance. Don't force them to
   * fit a grid"). Read through `drawerLines`; none = one line that wraps.
   */
  modeBreaks: ModeKey[]
  /**
   * The row's "Customise" button has been used once, so it is gone for good
   * (James, 2026-09-28: "doesn't show again … they now know where to go").
   */
  customiseSeen: boolean
  /** Seconds of fade at the start of a track. 0 = straight in. */
  fadeInSec: number
  /** Seconds of fade before the end of a track. 0 = straight out. */
  fadeOutSec: number
  /**
   * Whether a track with no lyrics in its own tags may be looked up on
   * lrclib.net.
   *
   * ⚠️ FALSE BY DEFAULT AND THE ONLY SETTING THAT REACHES THE NETWORK. The app
   * says "nothing is uploaded" on its front page and means it; this is the one
   * qualification, and it is a qualification precisely because it is off until
   * somebody reads the sentence beside it and turns it on. Every rule that
   * follows from that is written down in `lib/lrclib.ts` — read that file
   * before changing this one.
   */
  lyricsOnline: boolean
  /** The words around the spinning record on Now Playing (`LyricsAround`). */
  lyricsAround: boolean
  /** How: an arc, every line big word by word, or the whole song turning around the record. */
  lyricsAroundStyle: LyricsAroundStyle
  /** "Full albums" on the Albums tab — see `isFullAlbum` in `lib/libraryView.ts`. */
  fullAlbumsOnly: boolean
  /** "Min. 3" on the Artists tab — see `albumsOfBigArtists` in `lib/libraryView.ts`. */
  artistsMin3: boolean
  /**
   * "Min. 3" in Genre mode — a genre with fewer songs than `GENRE_MIN` gets no
   * entry in the genre list (James, 2026-09-12; made a switch 2026-09-30).
   */
  genresMin3: boolean
  /**
   * The session's first play counts down from 4 rather than 2, 1, so its
   * Cancel and "Don't show this again" can be read (James, 2026-12-20). Off
   * once "Don't show this again" is tapped during that long count: "Back to
   * the 2, 1", every play after it the usual quick count.
   */
  longFirstCount: boolean
  /**
   * The first-run tips already tapped (`components/Tip.tsx`). A tip goes for
   * good once its target has been tapped; "Show the tips again" in the Actions
   * menu empties this.
   */
  tipsSeen: TipId[]
  /**
   * "Stable volume": loud songs turned down to meet the rest — `lib/loudness.ts`.
   * ON by default since 2026-09-16 (James: "Let's have stable sound by default"),
   * shown in Settings as "Original sound levels" unticked; existing devices are
   * moved to it once, `adoptStableVolume`.
   */
  stableVolume: boolean
  /**
   * A–Z, Random or Genre, per list — the one pill in the list options.
   *
   * ⚠️ Replaced the boolean `libraryRandom` on 2026-09-12, when Genre made it a
   * third choice rather than a switch. A stored `libraryRandom` is still read
   * once and honoured (`readStored`), because "random, please" is a choice
   * somebody made and losing it silently is the small betrayal this file keeps
   * warning about.
   */
  libraryOrder: Record<ListTab, OrderKind>
  /** Albums per row, or the jukebox shelf — see `COLUMN_CYCLE`. */
  libraryColumns: Record<ListTab, LibraryColumns>
  /**
   * What the phone app's lists open with (James, 2026-10-11: "long press any
   * option to set that as the default … open with that setting next launch").
   * Tapping a list option changes it for now; holding it makes it one of these
   * (`native/listDefaults.ts`). null until the phone app first opens, when it
   * adopts the settings above as its defaults. Reset to defaults clears it.
   */
  listDefaults: ListDefaults | null
  /** "Resume listening" above the library lists (`ResumeCard`). */
  resumeCard: boolean
  /** The Most played shelf at the top of Shelves (`lib/playCounts.ts`); removed from there, back from Tune. */
  mostPlayedShelf: boolean
  /** The Hits shelf at the very top of Shelves (`lib/hits.ts`); removed from there, back from Tune. */
  hitsShelf: boolean
  /**
   * The Requests shelf at the foot of Shelves: a reminder to yourself of music
   * to buy or add. Hidden unless turned on in Tune (James, 2026-12-18), except
   * for someone who already has requests saved, who keeps seeing them.
   */
  requestsShelf: boolean
  /**
   * Whether the Hits shelf may look the library's songs up on ListenBrainz,
   * MusicBrainz and Wikidata (James, 2026-10-28) — `lib/hits.ts`.
   *
   * ⚠️ The third setting that reaches the network, bound by the rules
   * `lyricsOnline` and `aboutOnline` are: false by default, read `=== true`,
   * turned on only beside a sentence saying what is sent.
   */
  hitsOnline: boolean
  /**
   * Hits asks for ratings (MusicBrainz) and awards (Wikidata) too, after the
   * plays (James, 2026-11-01): the slow pass, one song a second, so off until
   * the shelf's "Add ratings and awards" or its Tune switch. Only counts
   * while `hitsOnline` is on; read `=== true` for the same reason.
   */
  hitsDeep: boolean
  /**
   * A change of RECORD crossfades too — both play while one machine slides out
   * and the next slides in, counting 3, 2, 1 (James, 2026-09-11). Off, it is
   * the lift, the gap and the drop. See `planHandover`.
   */
  recordCrossfade: boolean
  /**
   * The crossfade's own numbers, Settings ▸ Fine-tune… beside "No crossfade
   * between records" (James, 2026-09-28: "these are the controls I want the
   * user to be able to customise"). Defaults are the values that were
   * constants in `playerStore.ts` until then; see `CROSSFADE_LIMITS`.
   */
  xfTrackSec: number
  xfRecordSec: number
  /** A skip's blend within a record; across records it is 1.25× this. */
  xfSkipSec: number
  /** Longest hold for a quiet opening. 0 = never hold. */
  xfIntroMax: number
  /** Longest stretch of silence at a song's end skipped. 0 = never skip. */
  xfOutroMax: number
  /** The shape of a blend at the end of a song. A skip keeps `lead-out`. */
  xfShape: CrossfadeShape
  /**
   * A notification each time a new song starts, one card replacing the last
   * (James, 2026-09-13) — `lib/trackNotify.ts`.
   *
   * ⚠️ Off by default, and read `=== true`: turning it on is what asks the
   * system for permission, and nobody should meet that prompt unasked. The
   * Settings switch only stores `true` once the answer was yes.
   */
  trackNotifications: boolean
  /**
   * Whether "About this track" may ask Wikipedia about the song and the artist
   * (James, 2026-09-13) — `lib/aboutTrack.ts`.
   *
   * ⚠️ The second setting that reaches the network, and bound by exactly the
   * rules `lyricsOnline` is: false by default, read `=== true`, turned on only
   * beside a sentence saying what is sent.
   */
  aboutOnline: boolean
  /**
   * "Keep awake" on Now Playing: the screen does not dim or lock while that
   * page is open, so the lyrics stay readable (James, 2026-09-16) —
   * `lib/keepAwake.ts`. Remembered, but only ever in force on Now Playing.
   */
  keepAwake: boolean
  /**
   * The line being sung in the artist's place on the lock screen (James,
   * 2026-09-16) — `lib/lockLyrics.ts`. Off by default, at his ask.
   */
  lockScreenLyrics: boolean
  /**
   * Hide the error banners — "couldn't play and was skipped", "could not be
   * opened", "some files were skipped" — and just carry on (James, 2026-09-16:
   * "Just skip them silently until they deselect the option").
   *
   * ⚠️ ON BY DEFAULT, at his ask, and read `!== false`. The errors are still
   * recorded while hidden; turning this off shows whatever is current.
   * ⚠️ NOT the folder-permission prompt: that is a button the app cannot work
   * without, not a report of something that went wrong.
   */
  hideErrors: boolean
  /**
   * No bars under the record on Now Playing (`components/Visualiser.tsx`, which
   * only shows from 560px wide). The backlog's parked "visualiser on/off"
   * (2026-10-13). Worded as the opt-out so the tick box starts unticked (the
   * suite's rule) with the visualiser still on.
   */
  hideVisualiser: boolean
  /**
   * What a new request starts as (Requests' double tap — `requestsStore`):
   * Artist until a double tap on another says otherwise. Kept here, rather
   * than under its own key, so it follows the account with the rest; the old
   * key (`jukebox:requestKind`) is read once.
   */
  requestKind: RequestKind
  /**
   * The Podcasts tab (phone app, James, 2026-12-05): the playback speed last
   * chosen on the podcast player (0.8× to 3×, `lib/podcasts/speed.ts`), and
   * whether new episodes of followed shows download by themselves. Off by
   * default (the suite's rule for switches). Reset to defaults puts both back
   * and never touches the shows followed or the downloads.
   */
  podcastSpeed: number
  podcastAutoDownload: boolean
  /**
   * Hide the Podcasts page's "Popular shows to try" row (James, 2026-12-05:
   * "Allow the user to remove the carousel"). Worded as hiding so the switch
   * starts off (the suite's rule); the row's own Hide button sets it, Tune
   * this app puts it back.
   */
  podcastHideSuggestions: boolean
  /**
   * How each show's episodes are listed on its page, by feed address (James,
   * 2026-12-06: "a few different ways to organize it … starting from episode
   * 1 at the top, random, unplayed"). A show not here is newest first.
   */
  podcastOrder: Record<string, PodcastOrder>
  /**
   * Leave out episodes under a third of the show's usual length (James,
   * 2026-12-06: "often I don't wanna see those moment ones … which only last
   * five or 10 minutes"). Worded as hiding, so it starts off (the suite's rule).
   */
  podcastHideShort: boolean
  /**
   * An audiobook stops at the end of each chapter, the next one ready, instead
   * of reading on (James, 2026-12-28: "audiobook have choice of play chapter
   * only or continuous"). Off, so a book reads on unless told not to.
   */
  bookChapterOnly: boolean
  /** How the Podcasts page lists the shows (pinned always first). */
  podcastShowsOrder: ShowsOrder
  /**
   * Words to be told about (James, 2026-12-06: "set an alert for that actor so
   * that if he appears in any podcasts, I get notified"): each one searched
   * across every podcast, and an episode published after `at` that hasn't been
   * seen brings a notification (`lib/podcasts/alerts.ts`). Synced, so an alert
   * set on one device is checked on the others.
   */
  podcastAlerts: PodcastAlert[]
}

/** A saved episode search that notifies. */
export interface PodcastAlert {
  term: string
  /** When it was set, epoch ms: only episodes published since count. */
  at: number
  /** Apple's ids of the matches already known, newest kept. */
  seen: string[]
}

/** Matches remembered per alert. */
export const ALERT_SEEN_MAX = 400

export function sanitiseAlerts(raw: unknown): PodcastAlert[] {
  if (!Array.isArray(raw)) return []
  const out: PodcastAlert[] = []
  for (const a of raw as Record<string, unknown>[]) {
    const term = typeof a?.term === 'string' ? a.term.trim() : ''
    if (!term || out.some((b) => b.term.toLowerCase() === term.toLowerCase())) continue
    const at = typeof a.at === 'number' && Number.isFinite(a.at) ? a.at : Date.now()
    const seen = Array.isArray(a.seen) ? (a.seen as unknown[]).filter((x): x is string => typeof x === 'string').slice(-ALERT_SEEN_MAX) : []
    out.push({ term, at, seen })
  }
  return out.slice(0, 50)
}

/** A show page's episode order. */
export type PodcastOrder = 'newest' | 'oldest' | 'unplayed' | 'random'
const PODCAST_ORDERS: readonly PodcastOrder[] = ['newest', 'oldest', 'unplayed', 'random']

/** Only known orders, and never the default (a show not listed is newest first). */
export function sanitisePodcastOrder(raw: unknown): Record<string, PodcastOrder> {
  const out: Record<string, PodcastOrder> = {}
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out
  for (const [feed, order] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof feed === 'string' && feed && order !== 'newest' && PODCAST_ORDERS.includes(order as PodcastOrder)) out[feed] = order as PodcastOrder
  }
  return out
}

export const DEFAULTS: Settings = {
  ceremonyMode: 'always',
  // The library's standard look (James, 2026-09-27: "Default to opening on
  // tracks / Artist - A-Z, min 3, 3 per row / Albums - A-Z, full albums, 4 per
  // row / Tracks - A-Z, Jukebox") — adopted once on devices that were already
  // using the app, `LIBRARY_STANDARD_KEY` below. The phone app opens on the
  // Albums shelf instead (James, 2026-10-20: "I would like this to be the
  // first view after importing a library") — moved once on phones already
  // using it, `adoptAlbumsHome` in `native/NativeApp.tsx`.
  homeTab: phoneScreens() ? 'albums' : 'tracks',
  tabOrder: [...PHONE_TABS],
  hiddenTabs: [],
  ownerName: '',
  deck: 'vinyl',
  deckEras: DEFAULT_ERAS,
  needleDrop: true,
  needleDropLevel: 1,
  volumeBoost: 1,
  levelDb: 0,
  // The row under the song starts with Shuffle, Add to shelf, About, Player and
  // Bedside (and Customise until it's used); the rest wait behind Customise
  // (James, 2026-10-11).
  hiddenModes: ['repeatAll', 'repeatOne', 'output', 'quiet', 'loud', 'keepAwake', 'sleep'],
  // Empty = MODE_KEYS' order: always read through `sanitiseModeOrder`.
  modeOrder: [],
  modeBreaks: [],
  customiseSeen: false,
  fadeInSec: 0,
  fadeOutSec: 0,
  lyricsOnline: false,
  // On, turning round the record (James, 2026-10-12: "have the lyrics
  // rotating around the vinyl as the default setting").
  lyricsAround: true,
  lyricsAroundStyle: 'orbit',
  fullAlbumsOnly: true,
  artistsMin3: true,
  genresMin3: true,
  longFirstCount: true,
  tipsSeen: [],
  stableVolume: true,
  libraryOrder: { artists: 'az', albums: 'az', tracks: 'az' },
  // The shelf is the standard (James, 2026-09-11: "put jukebox shelf as
  // standard") — and everyone who had the old default is moved to it once,
  // `adoptShelf` below.
  // Albums on the jukebox shelf and Tracks as the list since 2026-09-29
  // (James: "Library album default to jukebox view … And in tracks default to
  // list") — moved once onto existing devices, see `read`. Tracks has only two
  // looks, and the list is any number (the toggle writes 2).
  // The phone's Songs open as the Record bin (James, 2026-12-20: "Make record
  // bin the default"); the website has no bin and shows it as its list.
  libraryColumns: { artists: 5, albums: 'jukebox', tracks: 'bin' },
  listDefaults: null,
  resumeCard: true,
  mostPlayedShelf: true,
  requestsShelf: false,
  hitsShelf: true,
  hitsOnline: false,
  hitsDeep: false,
  recordCrossfade: true,
  xfTrackSec: 1.8,
  xfRecordSec: 4.5,
  xfSkipSec: 1.2,
  xfIntroMax: 6,
  xfOutroMax: 8,
  xfShape: 'staggered',
  trackNotifications: false,
  aboutOnline: false,
  keepAwake: false,
  lockScreenLyrics: false,
  hideErrors: true,
  hideVisualiser: false,
  requestKind: 'artist',
  podcastSpeed: SPEED_DEFAULT,
  podcastAutoDownload: false,
  podcastHideSuggestions: false,
  podcastOrder: {},
  podcastHideShort: false,
  bookChapterOnly: false,
  podcastShowsOrder: 'followed',
  podcastAlerts: [],
}

/** The longest fade either control offers. Also the clamp used when reading. */
export const MAX_FADE_SEC = 8
/** The loudest boost offered. Past ~4x almost everything clips audibly. */
export const MAX_BOOST = 4
/** How far Quiet and Loud go: ±30 dB is about 3% / 32× of the signal. */
export const MAX_LEVEL_DB = 30
/** What the Quiet and Loud buttons under Now Playing step through, after Off. */
export const QUIET_STEPS_DB = [-10, -20, -30] as const
export const LOUD_STEPS_DB = [10, 20, 30] as const

/** The crossfade shapes offered for the end of a song (`lib/fadeCurve.ts`). */
export const CROSSFADE_SHAPES = ['staggered', 'equal-power', 'linear'] as const
export type CrossfadeShape = (typeof CROSSFADE_SHAPES)[number]

/**
 * Each crossfade setting's range, [min, max]. The maxima of `intro` and
 * `outro` are the old hard caps (`INTRO_HOLD_MAX`, `OUTRO_LEAD_MAX`), and
 * `playerStore` rearms from the largest total these allow.
 */
export const CROSSFADE_LIMITS = {
  track: [0.5, 8],
  record: [1, 10],
  skip: [0.3, 4],
  intro: [0, 6],
  outro: [0, 8],
} as const satisfies Record<string, readonly [number, number]>

/** Every button the row under Now Playing can show, in its order. */
export const MODE_KEYS = [
  'shuffle', 'repeatAll', 'repeatOne', 'love', 'shelf', 'about', 'output', 'quiet', 'loud', 'player', 'keepAwake', 'sleep', 'bedside',
  // The podcast player's own (2026-12-05: one drawer for music and podcasts).
  'speed', 'upNext', 'played',
] as const
export type ModeKey = (typeof MODE_KEYS)[number]

/**
 * ONE drawer for both players (James, 2026-12-05: "Have the same shared hidden
 * drawer across music and podcast (hide if one is really not applicable)").
 * The same `hiddenModes`, the same hold to edit; each player leaves out the
 * buttons that do nothing for it:
 *   - music: speed, Up Next and played are the podcast's;
 *   - podcasts: shuffle and the repeats (an episode list has no play order to
 *     change), love / shelf / About (about a SONG) and Bedside (it shows the
 *     song on the deck). Quiet / Loud work on both (2026-12-06: the engine's
 *     podcast player takes the same output gain).
 */
export type PlayerKind = 'music' | 'podcast'
const NOT_FOR: Record<PlayerKind, readonly ModeKey[]> = {
  music: ['speed', 'upNext', 'played'],
  podcast: ['shuffle', 'repeatAll', 'repeatOne', 'love', 'shelf', 'about', 'bedside'],
}
/**
 * Buttons no drawer has any more, kept in `MODE_KEYS` only so a stored order
 * or hidden list that names them still reads. Speed moved to the podcast
 * player's own pill above the scrubber (James, 2026-12-06: "Remove playback
 * speed from hidden drawer it's now on now playing screen").
 */
export const RETIRED_MODES: readonly ModeKey[] = ['speed']
/** The drawer's buttons that mean something on this player. */
export function modesFor(kind: PlayerKind): ModeKey[] {
  return MODE_KEYS.filter((key) => !NOT_FOR[kind].includes(key) && !RETIRED_MODES.includes(key))
}
/** Only the podcast player has it. */
export function podcastOnlyMode(key: ModeKey): boolean {
  return NOT_FOR.music.includes(key)
}

const MODE_LABEL_KEYS: Record<ModeKey, MessageKey> = {
  shuffle: 'settings.mode_shuffle',
  repeatAll: 'settings.mode_repeat_all',
  repeatOne: 'settings.mode_repeat_one',
  love: 'settings.mode_love',
  shelf: 'settings.mode_shelf',
  about: 'settings.mode_about',
  output: 'settings.mode_output',
  quiet: 'settings.mode_quiet',
  loud: 'settings.mode_loud',
  player: 'settings.mode_player',
  keepAwake: 'settings.mode_keep_awake',
  sleep: 'settings.mode_sleep',
  bedside: 'settings.mode_bedside',
  speed: 'settings.mode_speed',
  upNext: 'podcasts.up_next',
  played: 'podcasts.swipe_played',
}

/**
 * Each button's word, as it reads under the button and in Settings.
 *
 * ⚠️ GETTERS, not strings: each read asks `getT()` then, so the word follows a
 * language change. A plain map would be frozen in the language active at
 * import (always English). The component showing it must still call `useT()`
 * to re-render on a switch.
 */
export const MODE_LABELS = Object.defineProperties(
  {},
  Object.fromEntries(
    MODE_KEYS.map((key) => [key, { enumerable: true, get: () => getT()(MODE_LABEL_KEYS[key]) }]),
  ),
) as Readonly<Record<ModeKey, string>>

/** A stored order: known keys once each, any missing added where `MODE_KEYS` has them. */
export function sanitiseModeOrder(value: unknown): ModeKey[] {
  const given = Array.isArray(value) ? value.filter((k, i, all): k is ModeKey => (MODE_KEYS as readonly string[]).includes(k) && all.indexOf(k) === i) : []
  const out = [...given]
  MODE_KEYS.forEach((key, i) => {
    if (out.includes(key)) return
    // After the key that comes before it in MODE_KEYS, or at the front.
    const before = MODE_KEYS.slice(0, i).reverse().find((k) => out.includes(k))
    out.splice(before ? out.indexOf(before) + 1 : 0, 0, key)
  })
  return out
}
/**
 * The drawer's buttons in their lines: `shown` (in order) cut before each one
 * in `breaks`. A break on a button that isn't shown here counts for nothing.
 */
export function drawerLines(shown: readonly ModeKey[], breaks: readonly ModeKey[]): ModeKey[][] {
  const lines: ModeKey[][] = []
  shown.forEach((key, i) => {
    if (i === 0 || breaks.includes(key)) lines.push([key])
    else lines[lines.length - 1].push(key)
  })
  return lines
}
/**
 * The breaks for `lines` (empty lines dropped), keeping those on buttons the
 * lines don't hold: the other player's own buttons keep their place.
 */
export function linesToBreaks(lines: readonly (readonly ModeKey[])[], breaks: readonly ModeKey[]): ModeKey[] {
  const held = new Set(lines.flat())
  const kept = breaks.filter((key) => !held.has(key))
  const starts = lines.filter((line) => line.length).slice(1).map((line) => line[0])
  return MODE_KEYS.filter((key) => kept.includes(key) || starts.includes(key))
}
function sanitiseModes(value: unknown): ModeKey[] {
  if (!Array.isArray(value)) return [...DEFAULTS.hiddenModes]
  return MODE_KEYS.filter((key) => value.includes(key))
}
/**
 * The needle-drop level's range, as a multiplier.
 *
 * The floor is deliberately NOT zero: silencing the effect is what the toggle
 * beside it is for, and a slider that can reach silence gives two controls that
 * both mean "off" — and then a toggle that says "on" over an effect nobody can
 * hear, which is indistinguishable from a broken app.
 *
 * ⚠️ The floor moved from 0.25 to 0.5 when the control became a ±5 scale
 * (below). A stored 0.25 clamps up to 0.5 on read, which is a change of about
 * six decibels to a sound that lasts under a second — and the alternative was a
 * slider whose bottom end was twice as far from centre as its top end.
 */
export const MIN_NEEDLE_LEVEL = 0.5
export const MAX_NEEDLE_LEVEL = 2

/**
 * The same control as a ±5 scale, which is how it is presented (James asked for
 * "0 as default with slider from -5 to +5 to boost or silent", 2026-09-09).
 *
 * ⚠️ The STORED value stays a multiplier and the scale is presentation only.
 * `lib/crackle.ts` is a synth that knows nothing about settings and multiplies
 * a gain by this number; teaching it about steps, or storing steps and
 * converting at four call sites, would put the same arithmetic in more places
 * than one. Steps are what the slider speaks; multipliers are what the audio
 * speaks; this is the one place they meet.
 *
 * Geometric, not linear: each step is a fifth of an octave, so -5 is half as
 * loud, +5 is twice, and 0 is exactly the level everyone already has. A linear
 * scale over the same range would put ten of its eleven stops above unity.
 */
export const NEEDLE_STEP_MIN = -5
export const NEEDLE_STEP_MAX = 5

/** A ±5 step as the multiplier the synth wants. */
export function stepToLevel(step: number): number {
  const clamped = Math.max(NEEDLE_STEP_MIN, Math.min(NEEDLE_STEP_MAX, step))
  return Math.max(MIN_NEEDLE_LEVEL, Math.min(MAX_NEEDLE_LEVEL, 2 ** (clamped / NEEDLE_STEP_MAX)))
}

/** A stored multiplier as the nearest ±5 step, for the slider to sit on. */
export function levelToStep(level: number): number {
  if (!Number.isFinite(level) || level <= 0) return 0
  const step = Math.round(NEEDLE_STEP_MAX * Math.log2(level))
  return Math.max(NEEDLE_STEP_MIN, Math.min(NEEDLE_STEP_MAX, step))
}

const KEY = 'unisim-jukebox-settings'
/** Set once the shelf has been made the standard on this device — see `adoptShelf`. */
const SHELF_STANDARD_KEY = 'jukebox:shelf-standard'
/** Set once Stable volume has been made the standard on this device — the same move. */
const STABLE_STANDARD_KEY = 'jukebox:stable-volume-standard'
/** Set once the 2026-09-27 library defaults have been adopted on this device. */
const LIBRARY_STANDARD_KEY = 'jukebox:library-standard-2026-09-27'
/** Set once Albums (the shelf) and Tracks (the list) have been moved on this device (2026-09-29). */
const ALBUMS_TRACKS_KEY = 'jukebox:albums-shelf-tracks-list-2026-09-29'
/** The single-purpose key `playerStore` used before this store existed. */
const LEGACY_CRACKLE_KEY = 'unisim-jukebox-crackle'
const ROUND_BUTTONS_KEY = 'jukebox:round-buttons-2026-10-11'
const LYRICS_ORBIT_KEY = 'jukebox:lyrics-orbit-2026-10-12'

function clamp(n: unknown, lo: number, hi: number, fallback: number): number {
  const v = typeof n === 'number' ? n : Number(n)
  if (!Number.isFinite(v)) return fallback
  return Math.min(hi, Math.max(lo, v))
}

/**
 * Read the stored settings, falling back field by field.
 *
 * ⚠️ Field by field, not all-or-nothing. A settings blob written by an older
 * version is missing whatever was added since, and rejecting the whole object
 * because one field is absent would silently reset every preference the user
 * has ever set. Each field validates itself and falls back on its own.
 */
function read(): Settings {
  const settings = readStored()
  if (adoptShelf()) {
    settings.libraryColumns = { ...settings.libraryColumns, artists: 'jukebox', albums: 'jukebox' }
    persist(settings)
  }
  // ⚠️ The same trap as the shelf: `stableVolume: false` is in every blob ever
  // written, chosen or not, so only a one-off move gets the new default to
  // anyone who has used the app. Unticked afterwards, it stays off.
  if (adoptOnce(STABLE_STANDARD_KEY)) {
    settings.stableVolume = true
    persist(settings)
  }
  // The same once-only move for the library's new standard look: every blob
  // already holds the old defaults, chosen or not. Changed afterwards, it stays.
  if (adoptOnce(LIBRARY_STANDARD_KEY)) {
    settings.homeTab = DEFAULTS.homeTab
    settings.libraryOrder = { ...DEFAULTS.libraryOrder }
    settings.libraryColumns = { ...DEFAULTS.libraryColumns }
    settings.fullAlbumsOnly = DEFAULTS.fullAlbumsOnly
    settings.artistsMin3 = DEFAULTS.artistsMin3
    persist(settings)
  }
  // …and Albums onto the shelf and Tracks onto the list, the same once-only
  // way: the 2026-09-27 move above put every device on 4 across and the
  // tracks' shelf, chosen or not.
  if (adoptOnce(ALBUMS_TRACKS_KEY)) {
    settings.libraryColumns = { ...settings.libraryColumns, albums: 'jukebox', tracks: DEFAULTS.libraryColumns.tracks }
    persist(settings)
  }
  // …and the shorter row of round buttons (James, 2026-10-11), the same
  // once-only way: every blob holds the old "all shown". Customise comes back
  // once with it, so the buttons now hidden can be found.
  if (adoptOnce(ROUND_BUTTONS_KEY)) {
    settings.hiddenModes = [...DEFAULTS.hiddenModes]
    settings.customiseSeen = false
    persist(settings)
  }
  // …and the lyrics turning round the record (James, 2026-10-12), once: every
  // blob holds `lyricsAround: false`, chosen or not. Turned off afterwards
  // (Tune ▸ "No lyrics around the record"), it stays off.
  if (adoptOnce(LYRICS_ORBIT_KEY)) {
    settings.lyricsAround = true
    settings.lyricsAroundStyle = 'orbit'
    persist(settings)
  }
  return settings
}

/**
 * True the first time this runs on a device, and never again.
 *
 * ⚠️ Why a move and not just a new default: every `set` writes the WHOLE blob,
 * so anybody who has ever changed any setting has `libraryColumns: 2` stored,
 * chosen or not, and a new default would never reach them. Moved once, with
 * the button there to cycle away again; the marker means a later choice sticks.
 */
function adoptShelf(): boolean {
  return adoptOnce(SHELF_STANDARD_KEY)
}

/** True the first time `key` is asked about on this device — see `adoptShelf`. */
export function adoptOnce(key: string): boolean {
  try {
    if (localStorage.getItem(key) !== null) return false
    localStorage.setItem(key, '1')
    return true
  } catch {
    return false
  }
}

function readStored(given?: Record<string, unknown>): Settings {
  // `liveActivity`: a key no longer in `Settings`, read once more — see `lockScreenLyrics`.
  let stored: Partial<Record<keyof Settings | 'liveActivity', unknown>> = {}
  if (given) {
    stored = given as typeof stored
  } else {
    try {
      const raw = localStorage.getItem(KEY)
      if (raw) {
        const parsed: unknown = JSON.parse(raw)
        if (parsed && typeof parsed === 'object') stored = parsed as typeof stored
      }
    } catch { /* storage disabled, or somebody else's JSON under our key */ }
  }

  const mode = stored.ceremonyMode
  const tab = stored.homeTab
  const deck = stored.deck
  return {
    ceremonyMode: CEREMONY_LADDER.includes(mode as CeremonyMode)
      ? (mode as CeremonyMode)
      : DEFAULTS.ceremonyMode,
    homeTab: tab === 'albums' || tab === 'artists' || tab === 'tracks' || tab === 'jukebox' || tab === 'mix' || tab === 'podcasts' || tab === 'audiobooks' ? tab : DEFAULTS.homeTab,
    // The hidden tabs after the shown ones, in the order they were hidden
    // (Tune ▸ Tabs' eye, 2026-11-20): an order saved with them in their slots
    // reads the same on the bar, and its Hidden group comes out right.
    tabOrder: hiddenLast(normaliseOrder((stored as { tabOrder?: unknown }).tabOrder), normaliseHidden((stored as { hiddenTabs?: unknown }).hiddenTabs)),
    hiddenTabs: normaliseHidden((stored as { hiddenTabs?: unknown }).hiddenTabs),
    ownerName: typeof (stored as { ownerName?: unknown }).ownerName === 'string' ? ((stored as { ownerName: string }).ownerName).slice(0, OWNER_NAME_MAX) : '',
    // `automatic` was retired for `automatic` on 2026-09-10; somebody who had
    // chosen "a different machine each time" gets the closest thing to it.
    // ⚠️ `DECK_SETTINGS`, not `deckSettings()`: every machine is kept, the
    // pocket player on an iPhone too, which shows it as `deviceDeck` says —
    // see there for why the stored value must never be rewritten.
    deck: deck === 'random' ? 'automatic' : DECK_SETTINGS.includes(deck as DeckSetting) ? (deck as DeckSetting) : DEFAULTS.deck,
    deckEras: sanitiseEras((stored as { deckEras?: unknown }).deckEras),
    needleDrop: typeof stored.needleDrop === 'boolean' ? stored.needleDrop : legacyNeedleDrop(),
    needleDropLevel: clamp(stored.needleDropLevel, MIN_NEEDLE_LEVEL, MAX_NEEDLE_LEVEL, DEFAULTS.needleDropLevel),
    volumeBoost: clamp(stored.volumeBoost, 1, MAX_BOOST, DEFAULTS.volumeBoost),
    // `quietDb` was this setting's name for its first hours (2026-09-28).
    levelDb: clamp(
      stored.levelDb ?? (stored as { quietDb?: unknown }).quietDb,
      -MAX_LEVEL_DB, MAX_LEVEL_DB, DEFAULTS.levelDb,
    ),
    hiddenModes: sanitiseModes(stored.hiddenModes),
    // Nothing stored stays the default (empty = MODE_KEYS' order).
    modeOrder: ((o: unknown) => (Array.isArray(o) && o.length ? sanitiseModeOrder(o) : []))((stored as { modeOrder?: unknown }).modeOrder),
    modeBreaks: Array.isArray((stored as { modeBreaks?: unknown }).modeBreaks)
      ? MODE_KEYS.filter((key) => ((stored as { modeBreaks: unknown[] }).modeBreaks).includes(key))
      : [],
    customiseSeen: stored.customiseSeen === true,
    fadeInSec: clamp(stored.fadeInSec, 0, MAX_FADE_SEC, DEFAULTS.fadeInSec),
    fadeOutSec: clamp(stored.fadeOutSec, 0, MAX_FADE_SEC, DEFAULTS.fadeOutSec),
    // ⚠️ `=== true`, not a truthy read. A stored value of anything other than
    // an explicit `true` — a string, a 1, a blob written by some future
    // version — has to mean off, because "off unless someone chose otherwise"
    // is the entire guarantee this setting makes.
    lyricsOnline: stored.lyricsOnline === true,
    lyricsAround: stored.lyricsAround !== false,
    // ⚠️ A named list, not a cast. Anything else stored — a value from a
    // version that had a style this one does not — falls back to `arc` rather
    // than reaching `LyricsAround` as a style nothing there can draw.
    lyricsAroundStyle: LYRICS_AROUND_STYLES.includes(stored.lyricsAroundStyle as LyricsAroundStyle)
      ? (stored.lyricsAroundStyle as LyricsAroundStyle)
      : 'arc',
    fullAlbumsOnly: typeof stored.fullAlbumsOnly === 'boolean' ? stored.fullAlbumsOnly : DEFAULTS.fullAlbumsOnly,
    artistsMin3: typeof stored.artistsMin3 === 'boolean' ? stored.artistsMin3 : DEFAULTS.artistsMin3,
    genresMin3: typeof stored.genresMin3 === 'boolean' ? stored.genresMin3 : DEFAULTS.genresMin3,
    longFirstCount: typeof stored.longFirstCount === 'boolean' ? stored.longFirstCount : DEFAULTS.longFirstCount,
    tipsSeen: Array.isArray(stored.tipsSeen)
      ? (stored.tipsSeen as unknown[]).filter((id): id is TipId => TIP_IDS.includes(id as TipId))
      : [],
    stableVolume: stored.stableVolume !== false,
    // Per list since 2026-09-11; a value from before, when the lists shared
    // one, is where each of them starts (`perTab`). `libraryRandom`, the
    // boolean this replaced, is honoured where no `libraryOrder` was ever
    // written — see the note on the field.
    libraryOrder: perTab(
      stored.libraryOrder ?? legacyOrder((stored as { libraryRandom?: unknown }).libraryRandom),
      (v): v is OrderKind => ORDER_KINDS.includes(v as OrderKind),
      DEFAULTS.libraryOrder,
    ),
    libraryColumns: perTab(
      stored.libraryColumns,
      isLibraryColumns,
      DEFAULTS.libraryColumns,
    ),
    listDefaults: readListDefaults(stored.listDefaults),
    resumeCard: stored.resumeCard !== false,
    mostPlayedShelf: stored.mostPlayedShelf !== false,
    requestsShelf: typeof stored.requestsShelf === 'boolean' ? stored.requestsShelf : hasSavedRequests(),
    hitsShelf: stored.hitsShelf !== false,
    // `=== true`, for the reason `lyricsOnline` gives above.
    hitsOnline: stored.hitsOnline === true,
    hitsDeep: stored.hitsDeep === true,
    recordCrossfade: stored.recordCrossfade !== false,
    xfTrackSec: clamp(stored.xfTrackSec, ...CROSSFADE_LIMITS.track, DEFAULTS.xfTrackSec),
    xfRecordSec: clamp(stored.xfRecordSec, ...CROSSFADE_LIMITS.record, DEFAULTS.xfRecordSec),
    xfSkipSec: clamp(stored.xfSkipSec, ...CROSSFADE_LIMITS.skip, DEFAULTS.xfSkipSec),
    xfIntroMax: clamp(stored.xfIntroMax, ...CROSSFADE_LIMITS.intro, DEFAULTS.xfIntroMax),
    xfOutroMax: clamp(stored.xfOutroMax, ...CROSSFADE_LIMITS.outro, DEFAULTS.xfOutroMax),
    xfShape: CROSSFADE_SHAPES.includes(stored.xfShape as CrossfadeShape) ? (stored.xfShape as CrossfadeShape) : DEFAULTS.xfShape,
    trackNotifications: stored.trackNotifications === true,
    keepAwake: stored.keepAwake === true,
    // ⚠️ …OR THE LIVE ACTIVITY WAS ON. It is gone (James, 2026-10-03: iOS
    // freezes its words on a locked phone, so the card above it is the only
    // place they can follow), and whoever had it on wanted the words on the
    // lock screen. A once-only move: the old key is never written again.
    lockScreenLyrics: stored.lockScreenLyrics === true || stored.liveActivity === true,
    hideErrors: stored.hideErrors !== false,
    hideVisualiser: stored.hideVisualiser === true,
    // `=== true`, for the reason `lyricsOnline` gives above.
    aboutOnline: stored.aboutOnline === true,
    requestKind: isRequestKind(stored.requestKind) ? stored.requestKind : legacyRequestKind(),
    podcastSpeed: clampSpeed((stored as { podcastSpeed?: unknown }).podcastSpeed ?? DEFAULTS.podcastSpeed),
    podcastAutoDownload: (stored as { podcastAutoDownload?: unknown }).podcastAutoDownload === true,
    podcastHideSuggestions: (stored as { podcastHideSuggestions?: unknown }).podcastHideSuggestions === true,
    podcastOrder: sanitisePodcastOrder((stored as { podcastOrder?: unknown }).podcastOrder),
    podcastHideShort: (stored as { podcastHideShort?: unknown }).podcastHideShort === true,
    bookChapterOnly: (stored as { bookChapterOnly?: unknown }).bookChapterOnly === true,
    podcastShowsOrder: ((o) => (o === 'latest' || o === 'name' ? o : 'followed'))((stored as { podcastShowsOrder?: unknown }).podcastShowsOrder),
    podcastAlerts: sanitiseAlerts((stored as { podcastAlerts?: unknown }).podcastAlerts),
  }
}

function isRequestKind(v: unknown): v is RequestKind {
  return v === 'track' || v === 'album' || v === 'artist'
}

/** Requests' double tap lived under its own key until it joined this store (2026-11-20); read once. */
const LEGACY_REQUEST_KIND_KEY = 'jukebox:requestKind'
function legacyRequestKind(): RequestKind {
  try {
    const kind = localStorage.getItem(LEGACY_REQUEST_KIND_KEY)
    if (isRequestKind(kind)) return kind
  } catch { /* ignore */ }
  return DEFAULTS.requestKind
}

/**
 * The old `libraryRandom` boolean as an order kind — per list, or one value for
 * all of them, exactly as `perTab` reads any other shape.
 *
 * Returns `undefined` for anything else, so an absent key falls to the default
 * rather than to "A–Z" by accident.
 */
function legacyOrder(stored: unknown): unknown {
  const kind = (v: unknown) => (v === true ? 'random' : v === false ? 'az' : undefined)
  if (typeof stored === 'boolean') return kind(stored)
  if (stored && typeof stored === 'object' && !Array.isArray(stored)) {
    return Object.fromEntries(Object.entries(stored as Record<string, unknown>).map(([tab, v]) => [tab, kind(v)]))
  }
  return undefined
}

/**
 * Honour the choice made under the old single-purpose key.
 *
 * Someone who turned the needle drop off in the first version of the app did so
 * on purpose, and having it come back on because the preference moved house
 * would be exactly the kind of small betrayal nobody reports and everybody
 * notices. Read once, on the first load after the upgrade; the value is then
 * written into the new blob by the first `set` and this never matters again.
 */
function legacyNeedleDrop(): boolean {
  try {
    const raw = localStorage.getItem(LEGACY_CRACKLE_KEY)
    if (raw !== null) return raw === '1'
  } catch { /* ignore */ }
  return DEFAULTS.needleDrop
}

interface SettingsState extends Settings {
  set<K extends keyof Settings>(key: K, value: Settings[K]): void
  /** Several at once, in ONE write (the tab order and the hidden tabs, which two writes could clobber). */
  patch(values: Partial<Settings>): void
  reset(): void
  /**
   * Settings from a backup (`lib/backup.ts`), read field by field exactly as
   * the stored blob is — so a backup from an older or newer version keeps
   * every field this one understands and falls back on the rest.
   */
  restore(blob: Record<string, unknown>): void
}

/**
 * What stays on this device and never goes to the account, and why. Each one
 * is saved locally, never stamped, and kept when the account's set arrives;
 * Reset to defaults still clears it.
 */
export const DEVICE_ONLY = [
  // The phone opens on Albums and the website on Tracks (`DEFAULTS.homeTab`):
  // one device's untouched default must not move the other's front door.
  'homeTab',
  // Typed for a device with no Universal ID here; signed in, the account's
  // own name wins anyway, so it has nothing to say to the account.
  'ownerName',
  // Loudness that suits THIS device's speakers or headphones (and Quiet is
  // the iPhone's audio-graph experiment): a bedside phone is not a laptop.
  'volumeBoost',
  'levelDb',
  // This device's screen, kept on while Now Playing is open.
  'keepAwake',
  // Needs this device's own notification permission: only stored true once
  // this device said yes.
  'trackNotifications',
  // The lists' live view (the phone puts it back to its defaults at every
  // launch) and the phone's own list defaults, adopted from this device's
  // lists the first time it opens — never a choice made for the account.
  'libraryOrder',
  'libraryColumns',
  'fullAlbumsOnly',
  'artistsMin3',
  'genresMin3',
  'listDefaults',
  // First-run hints about this device's own gestures and buttons.
  'tipsSeen',
  'customiseSeen',
  'longFirstCount',
  // Downloads fill THIS phone's storage (and may use its mobile data).
  'podcastAutoDownload',
] as const satisfies readonly (keyof Settings)[]

function defaultsCopy(): Settings {
  return JSON.parse(JSON.stringify(DEFAULTS)) as Settings
}

/** Anything (the stored blob, the account's values, a backup) → a complete set, field by field. */
export function normaliseSettings(raw: unknown): Settings {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return defaultsCopy()
  return readStored(raw as Record<string, unknown>)
}

// The once-only moves and the old keys (`read()`), applied to the stored blob
// BEFORE the synced store reads it: they are this device catching up, not a
// change anybody made, so they are never stamped and never sent.
persist(read())

/** The synced store behind `useSettingsStore` — see the header. */
export const syncedSettings = createSyncedSettings<Settings>('jukebox', DEFAULTS, (raw) => normaliseSettings(raw), {
  storageKey: KEY,
  deviceOnly: DEVICE_ONLY,
})

/**
 * The settings as THIS device uses them: the synced set, with any value it
 * can't represent shown as its nearest one (today only the deck — see
 * `deviceDeck`). Never written back: the synced store keeps the raw value.
 *
 * ⚠️ Every other synced choice is offered from the same list on every
 * platform, so there is nothing else to map. A future one offered on only
 * some platforms belongs here, and its reader in `readStored` must keep every
 * value any platform can store.
 */
export function deviceView(state: Settings): Settings {
  const deck = deviceDeck(state.deck)
  return deck === state.deck ? state : { ...state, deck }
}

export const useSettingsStore = create<SettingsState>(() => ({
  ...deviceView(syncedSettings.getState()),

  set(key, value) {
    syncedSettings.set({ [key]: value } as Partial<Settings>)
  },

  patch(values) {
    syncedSettings.set(values)
  },

  reset() {
    syncedSettings.reset()
  },

  restore(blob) {
    syncedSettings.set(normaliseSettings(blob))
  },
}))

// Every change — this device's, another tab's, the account's — reaches the
// zustand view at once, so `useSettingsStore.subscribe((next, prev) => …)`
// keeps working exactly as before.
syncedSettings.subscribe(() => useSettingsStore.setState({ ...deviceView(syncedSettings.getState()) }))

function persist(state: Settings) {
  try { localStorage.setItem(KEY, JSON.stringify(settingsBlob(state))) } catch { /* ignore */ }
}

/** Exactly the fields that are stored — what `persist` writes and a backup carries. */
/** The list options the phone app opens with — see `Settings.listDefaults`. */
export interface ListDefaults {
  libraryOrder: Record<ListTab, OrderKind>
  libraryColumns: Record<ListTab, LibraryColumns>
  fullAlbumsOnly: boolean
  artistsMin3: boolean
  genresMin3: boolean
}

/** A stored `listDefaults`, checked field by field; null if there is none. */
function readListDefaults(stored: unknown): ListDefaults | null {
  if (!stored || typeof stored !== 'object') return null
  const d = stored as Partial<Record<keyof ListDefaults, unknown>>
  return {
    libraryOrder: perTab(d.libraryOrder, (v): v is OrderKind => ORDER_KINDS.includes(v as OrderKind), DEFAULTS.libraryOrder),
    libraryColumns: perTab(d.libraryColumns, isLibraryColumns, DEFAULTS.libraryColumns),
    fullAlbumsOnly: typeof d.fullAlbumsOnly === 'boolean' ? d.fullAlbumsOnly : DEFAULTS.fullAlbumsOnly,
    artistsMin3: typeof d.artistsMin3 === 'boolean' ? d.artistsMin3 : DEFAULTS.artistsMin3,
    genresMin3: typeof d.genresMin3 === 'boolean' ? d.genresMin3 : DEFAULTS.genresMin3,
  }
}

export function settingsBlob(state: Settings): Settings {
  return {
    ceremonyMode: state.ceremonyMode,
    homeTab: state.homeTab,
    tabOrder: state.tabOrder,
    hiddenTabs: state.hiddenTabs,
    ownerName: state.ownerName,
    deck: state.deck,
    deckEras: state.deckEras,
    needleDrop: state.needleDrop,
    needleDropLevel: state.needleDropLevel,
    volumeBoost: state.volumeBoost,
    levelDb: state.levelDb,
    hiddenModes: state.hiddenModes,
    modeOrder: state.modeOrder,
    modeBreaks: state.modeBreaks,
    customiseSeen: state.customiseSeen,
    fadeInSec: state.fadeInSec,
    fadeOutSec: state.fadeOutSec,
    lyricsOnline: state.lyricsOnline,
    lyricsAround: state.lyricsAround,
    lyricsAroundStyle: state.lyricsAroundStyle,
    fullAlbumsOnly: state.fullAlbumsOnly,
    artistsMin3: state.artistsMin3,
    genresMin3: state.genresMin3,
    longFirstCount: state.longFirstCount,
    tipsSeen: state.tipsSeen,
    stableVolume: state.stableVolume,
    libraryOrder: state.libraryOrder,
    libraryColumns: state.libraryColumns,
    listDefaults: state.listDefaults,
    resumeCard: state.resumeCard,
    mostPlayedShelf: state.mostPlayedShelf,
    requestsShelf: state.requestsShelf,
    hitsShelf: state.hitsShelf,
    hitsOnline: state.hitsOnline,
    hitsDeep: state.hitsDeep,
    recordCrossfade: state.recordCrossfade,
    xfTrackSec: state.xfTrackSec,
    xfRecordSec: state.xfRecordSec,
    xfSkipSec: state.xfSkipSec,
    xfIntroMax: state.xfIntroMax,
    xfOutroMax: state.xfOutroMax,
    xfShape: state.xfShape,
    trackNotifications: state.trackNotifications,
    aboutOnline: state.aboutOnline,
    keepAwake: state.keepAwake,
    lockScreenLyrics: state.lockScreenLyrics,
    hideErrors: state.hideErrors,
    hideVisualiser: state.hideVisualiser,
    requestKind: state.requestKind,
    podcastSpeed: state.podcastSpeed,
    podcastAutoDownload: state.podcastAutoDownload,
    podcastHideSuggestions: state.podcastHideSuggestions,
    podcastOrder: state.podcastOrder,
    podcastHideShort: state.podcastHideShort,
    bookChapterOnly: state.bookChapterOnly,
    podcastShowsOrder: state.podcastShowsOrder,
    podcastAlerts: state.podcastAlerts,
  }
}

/** The current settings, for non-React callers (the stores and the audio layer). */
export function settings(): Settings {
  return useSettingsStore.getState()
}

/** Whether requests were saved before the Requests shelf could be hidden (`requestsStore`'s key). */
function hasSavedRequests(): boolean {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem('jukebox:requests') ?? '[]')
    return Array.isArray(raw) && raw.length > 0
  } catch {
    return false
  }
}
