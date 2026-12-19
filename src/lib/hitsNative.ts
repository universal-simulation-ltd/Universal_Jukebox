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
// Not used on Android (its page goes on while the music keeps the app alive)
// or in a browser. Ratings and awards stay in the page.

import { registerPlugin, type PluginListenerHandle } from '@capacitor/core'
import { isNativeShell, nativePlatform } from './nativeFile'
import { playsGroups, playsRecords, playsRows, type HitRecord, type PlaysGroup } from './hits'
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
  done: number
  total: number
}

interface Answered {
  name: string
  batch: NativeBatch
  lookups: unknown
  plays: unknown
  at: number
}

interface HitsPlugin {
  run(options: { batches: NativeBatch[]; notice: NativeNotice }): Promise<void>
  stop(options: { discard: boolean }): Promise<void>
  drain(): Promise<{ results: Answered[]; going: boolean; queued: number }>
  ack(options: { names: string[] }): Promise<void>
  addListener(event: 'batch' | 'finished' | 'stopped', listener: (data: { reason?: string }) => void): Promise<PluginListenerHandle>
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

/** The records in what came back. Pure. */
export function recordsFromAnswers(answers: readonly Pick<Answered, 'batch' | 'lookups' | 'plays' | 'at'>[]): HitRecord[] {
  return answers.flatMap((a) => playsRecords(a.batch.empty, a.batch.groups, a.lookups, a.plays, a.at))
}

export const startNative = (batches: NativeBatch[], notice: NativeNotice) => native().run({ batches, notice })
export const stopNative = (discard: boolean) => native().stop({ discard }).catch(() => {})
export const listenNative = (event: 'batch' | 'finished' | 'stopped', listener: (data: { reason?: string }) => void) => native().addListener(event, listener)

let draining: Promise<{ going: boolean; queued: number }> = Promise.resolve({ going: false, queued: 0 })

/**
 * Take what the plugin has answered, hand the records to `keep` (which stores
 * and shows them), then let the plugin delete its copies. One at a time: a
 * second call waits for the first, so nothing is read twice.
 */
export function drainNative(keep: (records: HitRecord[]) => Promise<void>): Promise<{ going: boolean; queued: number }> {
  draining = draining.catch(() => ({ going: false, queued: 0 })).then(async () => {
    const { results, going, queued } = await native().drain()
    if (results.length > 0) {
      await keep(recordsFromAnswers(results))
      await native().ack({ names: results.map((r) => r.name) })
    }
    return { going, queued }
  })
  return draining
}
