// The Hits shelf's plays pass on iPhone and iPad, run by the app itself so it
// carries on in the background (James, 2026-12-19: "is there a way to get the
// hits lookup to continue in the background when app is minimised?"). The
// native half is `ios/App/App/HitsLookupPlugin.swift`; read its header.
//
// The page still decides everything: what to ask (`playsGroups`, `playsRows`)
// and what the answers mean (`playsRecords`), here, so the records are the
// ones the web and Android make. The plugin only sends the batches and keeps
// the two raw answers per batch in a file until `drain` / `ack` take them.
//
// Ratings and awards too, one song at a time (James, same day: "can you make
// that counting continue on minimise too"): the page builds each song's
// requests (`deepRequests`) and reads the answers (`deepRecord`), the app
// only asks. The one thing the app decides is which Wikipedia results to ask
// Wikidata about, since the page's `pickSong` runs only after: see `deep` in
// the plugin (a loose title match that can keep more, never fewer).
//
// Not used on Android (its page goes on while the music keeps the app alive)
// or in a browser.

import { registerPlugin, type PluginListenerHandle } from '@capacitor/core'
import { isNativeShell, nativePlatform } from './nativeFile'
import { deepRecord, deepRequests, playsGroups, playsRecords, playsRows, type HitRecord, type PlaysGroup } from './hits'
import type { Track } from './types'

/** One batch as handed over: what to send (`rows`) and what to read the answer back with. */
export interface NativeBatch {
  empty: string[]
  groups: PlaysGroup[]
  rows: Array<{ artist_credit_name: string; recording_name: string }>
  /** Songs in it, for the card's count. */
  count: number
}

/** The card's words, with `{done}` and `{total}` left for the plugin to fill. */
export interface NativeNotice {
  title: string
  progress: string
  paused: string
  /** The card's Stop button: stops the lookup and pauses it in the page (`drain`'s `stopped`). */
  stop: string
  done: number
  total: number
}

/** One song for ratings and awards, as handed over. */
export interface NativeDeep {
  kind: 'deep'
  id: string
  rating: string
  search: string | null
  /** For the app's loose pick of which results to ask Wikidata about. */
  song: string
  count: 1
}

/** A plays batch's answers. Files from before deep items existed have no `kind`. */
interface PlaysAnswer {
  kind?: 'plays'
  batch: NativeBatch
  lookups: unknown
  plays: unknown
  at: number
}

/** Ratings-and-awards answers, several songs to a file. `rating` null: MusicBrainz couldn't be had. */
interface DeepAnswers {
  kind: 'deep'
  answers: Array<{ id: string; rating: unknown; search: unknown; entities: unknown }>
}

type Answered = (PlaysAnswer | DeepAnswers) & { name: string }

/** What every event carries: `run`, the hand-over it belongs to (`startNative`). */
export interface NativeEvent {
  reason?: string
  run?: string
}

interface HitsPlugin {
  run(options: { batches: Array<NativeBatch | NativeDeep>; notice: NativeNotice; run: string }): Promise<void>
  stop(options: { discard: boolean }): Promise<void>
  drain(): Promise<{ results: Answered[]; going: boolean; queued: number; more?: boolean; stopped?: boolean }>
  ack(options: { names: string[] }): Promise<void>
  addListener(event: 'batch' | 'finished' | 'stopped', listener: (data: NativeEvent) => void): Promise<PluginListenerHandle>
}

let plugin: HitsPlugin | null = null
function native(): HitsPlugin {
  plugin ??= registerPlugin<HitsPlugin>('JukeboxHits')
  return plugin
}

/** The plays pass runs in the app here, not the page. */
export function nativeHits(): boolean {
  return isNativeShell() && nativePlatform() === 'ios'
}

/** These songs, `size` to a batch, ready to hand over. Pure. */
export function nativeBatches(tracks: readonly Track[], size: number): NativeBatch[] {
  const out: NativeBatch[] = []
  for (let i = 0; i < tracks.length; i += size) {
    const chunk = tracks.slice(i, i + size)
    const { empty, groups } = playsGroups(chunk)
    out.push({ empty, groups, rows: playsRows(groups), count: chunk.length })
  }
  return out
}

/**
 * These songs for ratings and awards, one item each; with the records nothing
 * needs asking for (no MBID, artist or title), finished as the page's own
 * lookup finishes them. Pure.
 */
export function nativeDeep(due: ReadonlyArray<{ record: HitRecord; track: Track }>): { items: NativeDeep[]; settled: HitRecord[] } {
  const items: NativeDeep[] = []
  const settled: HitRecord[] = []
  for (const { record, track } of due) {
    const ask = deepRequests(record, track)
    if (ask) items.push({ kind: 'deep', id: record.id, rating: ask.rating, search: ask.search, song: ask.song, count: 1 })
    else settled.push({ ...record, deep: true })
  }
  return { items, settled }
}

/** Where a deep answer's song stands now: its record and track, or null if it has gone from the library. */
export type Lookup = (id: string) => { record: HitRecord; track: Track } | null

/**
 * The records in what came back. Pure. A deep answer is read onto the record
 * as it is NOW (`lookup`), so plays found since stay; a song gone meanwhile is
 * dropped.
 */
export function recordsFromAnswers(answers: ReadonlyArray<PlaysAnswer | DeepAnswers>, lookup: Lookup = () => null): HitRecord[] {
  return answers.flatMap((a) => {
    if (a.kind !== 'deep') return playsRecords(a.batch.empty, a.batch.groups, a.lookups, a.plays, a.at)
    return a.answers.flatMap((one) => {
      const now = lookup(one.id)
      return now ? [deepRecord(now.record, now.track, one.rating, one.search, one.entities)] : []
    })
  })
}

/**
 * ⚠️ `run` is echoed in every event of this hand-over. A run that ended while
 * the page slept delivers its `finished` when the page wakes, possibly after
 * the next run's listeners are on (plays ending in the background, then
 * ratings and awards starting): without the check that ended the new run.
 */
export const startNative = (batches: Array<NativeBatch | NativeDeep>, notice: NativeNotice, run: string) => native().run({ batches, notice, run })
export const stopNative = (discard: boolean) => native().stop({ discard }).catch(() => {})
export const listenNative = (event: 'batch' | 'finished' | 'stopped', listener: (data: NativeEvent) => void) => native().addListener(event, listener)

let draining: Promise<{ going: boolean; queued: number; stopped: boolean }> = Promise.resolve({ going: false, queued: 0, stopped: false })

/**
 * Take what the plugin has answered, hand the records to `keep` (which stores
 * and shows them), then let the plugin delete its copies. One at a time: a
 * second call waits for the first, so nothing is read twice. The plugin hands
 * a long run's answers over a few files at a time (`more`).
 */
export function drainNative(keep: (records: HitRecord[]) => Promise<void>, lookup: Lookup, ready: () => boolean): Promise<{ going: boolean; queued: number; stopped: boolean }> {
  draining = draining.catch(() => ({ going: false, queued: 0, stopped: false })).then(async () => {
    let stoppedOnCard = false
    for (;;) {
      const { results, going, queued, more, stopped } = await native().drain()
      // Said once, then forgotten by the app: the page pauses (`setPaused`).
      stoppedOnCard ||= stopped === true
      const done = { going, queued, stopped: stoppedOnCard }
      // ⚠️ Not before the library is in (at launch it starts empty): every
      // ratings answer would look like a song gone, be dropped, and its file
      // deleted. They wait on disk until it is.
      if (!ready()) return done
      if (results.length > 0) {
        await keep(recordsFromAnswers(results, lookup))
        await native().ack({ names: results.map((r) => r.name) })
      }
      if (!more || results.length === 0) return done
    }
  })
  return draining
}
