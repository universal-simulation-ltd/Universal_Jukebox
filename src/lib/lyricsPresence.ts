// Whether each song carries words (`Track.hasLyrics`), learnt in the background
// for the tracks a scan could not say about (James, 2026-10-20: "an icon on
// each album / track to show if there's lyrics available").
//
// A folder scan answers as it reads the tags (`scan.ts`). Left over: libraries
// scanned before that, and the iPhone's Music library, whose songs are read
// through iOS — there each one is asked of the library (`AppleMusicPlugin.lyrics`,
// item, then asset, then every metadata format). Nothing goes online.
//
// ⚠️ The same shape as `lengths.ts`, for the same reasons: one track at a time
// with a pause between, so playback is never crowded; written back per batch,
// and the store's `tracks` republished per batch, never per track — every
// publish re-sorts every list on screen. A track it cannot ask about yet (no
// file until a folder is allowed back) is left unknown and tried again the
// next time the files change.

import type { LyricsKind, Track } from './types'

/** A song's answer: timed or plain words, or false for none. */
export type LyricsAnswer = LyricsKind | false

/** The track with that answer on it (`hasLyrics` and `lyricsTimed`). */
export function withLyricsAnswer(track: Track, answer: LyricsAnswer): Track {
  const hasLyrics = answer !== false
  const lyricsTimed = hasLyrics ? answer === 'timed' : undefined
  return track.hasLyrics === hasLyrics && track.lyricsTimed === lyricsTimed ? track : { ...track, hasLyrics, lyricsTimed }
}

/**
 * Still to ask: never asked, or known to have words but not yet whether
 * they're timed (libraries learnt before the timed mark, 2026-12-12).
 */
export function needsLyricsAnswer(track: Track): boolean {
  return track.hasLyrics === undefined || (track.hasLyrics === true && track.lyricsTimed === undefined)
}

/**
 * Breathing room between songs. ⚠️ Was 20 ms, which asked iOS about some 16
 * songs a second for minutes after a library resync, and the player lagged
 * a swipe behind while it ran (James, 2026-12-12: "the time not changing when
 * I change tracks"). A few minutes longer for a big library is the price.
 */
const GAP_MS = 250
/**
 * How often answers found so far are shown and kept. Each publish re-sorts
 * every list on screen, so not often.
 */
const PUBLISH_MS = 15000
/** How long after a song change to wait before asking again. */
const QUIET_AFTER_CHANGE_MS = 6000

export interface PresenceHost {
  tracks(): Track[]
  /** Timed, plain or none, or null when it cannot be asked about now. */
  check(track: Track): Promise<LyricsAnswer | null>
  /** Show and keep these answers — one call per batch. */
  publish(found: Map<string, LyricsAnswer>): void
  /** Milliseconds since the player changed song; the pass waits while it's recent. */
  sinceSongChange?(): number
  /**
   * Many tracks at once, where that's cheap (the iPhone's Music library, one
   * native call). Answers what it can; the rest go one at a time through `check`.
   */
  checkMany?(tracks: Track[]): Promise<Map<string, LyricsAnswer>>
}

/** How many tracks one `checkMany` call takes. */
const BATCH = 150

let running = false
/** Asked and unanswerable this session — not asked again until a reload. */
const skipped = new Set<string>()

/** Learn it for every track that doesn't have it. Safe to call as often as anything changes. */
export async function learnLyricsPresence(host: PresenceHost): Promise<void> {
  if (running) return
  running = true
  const found = new Map<string, LyricsAnswer>()
  let lastPublish = Date.now()
  const flush = () => {
    if (found.size === 0) return
    host.publish(new Map(found))
    found.clear()
    lastPublish = Date.now()
  }
  try {
    if (host.checkMany) {
      for (;;) {
        const batch = host.tracks().filter((t) => needsLyricsAnswer(t) && !skipped.has(t.id) && !found.has(t.id)).slice(0, BATCH)
        if (batch.length === 0) break
        while (host.sinceSongChange && host.sinceSongChange() < QUIET_AFTER_CHANGE_MS) {
          await new Promise((r) => setTimeout(r, 500))
        }
        let answers = new Map<string, LyricsAnswer>()
        try {
          answers = await host.checkMany(batch)
        } catch {
          answers = new Map()
        }
        for (const [id, answer] of answers) found.set(id, answer)
        // Whatever the batch couldn't answer goes the slow way, below.
        for (const t of batch) if (!answers.has(t.id)) skipped.add(t.id)
        flush()
        if (answers.size === 0) break
        await new Promise((r) => setTimeout(r, GAP_MS))
      }
      for (const t of host.tracks()) if (needsLyricsAnswer(t) && !found.has(t.id)) skipped.delete(t.id)
      // ⚠️ Only the ones the batch path skipped this round are retried singly;
      // a batch that answered nothing (Mac, a folder library) falls through too.
    }
    for (;;) {
      const track = host.tracks().find((t) => needsLyricsAnswer(t) && !skipped.has(t.id) && !found.has(t.id))
      if (!track) break
      // Stand aside while a song change is going through.
      while (host.sinceSongChange && host.sinceSongChange() < QUIET_AFTER_CHANGE_MS) {
        await new Promise((r) => setTimeout(r, 500))
      }
      let answer: LyricsAnswer | null = null
      try {
        answer = await host.check(track)
      } catch {
        answer = null
      }
      if (answer === null) skipped.add(track.id)
      else found.set(track.id, answer)
      if (Date.now() - lastPublish >= PUBLISH_MS) flush()
      await new Promise((r) => setTimeout(r, GAP_MS))
    }
  } finally {
    flush()
    running = false
  }
}

/** Forget the unanswerable ones — a folder was allowed back, so they may answer now. */
export function retryLyricsPresence(): void {
  skipped.clear()
}
