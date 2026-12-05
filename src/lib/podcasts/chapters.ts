// chapters.ts: an episode's chapters, so a time can be jumped to (James,
// 2026-12-05: "Can the chapters have a linked icon to jump to that time in the
// episode"). Three places they come from, best first:
//
//   - Podcasting 2.0 `<podcast:chapters url="…" type="application/json+chapters">`:
//     a JSON file of its own, fetched when the player opens (`parseJsonChapters`).
//   - Podlove Simple Chapters, `<psc:chapters><psc:chapter start="…" title="…"/>`,
//     inside the feed (`parsePsc`).
//   - Times written in the show notes ("00:00 Intro", "(12:34)"): each is made a
//     link in place (`linkTimes`), whether or not the feed has chapters.
//
// Pure: no store, no network. Tests: `podcasts.test.ts`.

import { childrenNamed, type XmlElement } from './xml'

export interface Chapter {
  /** Seconds from the start. */
  start: number
  title: string
}

/** The most chapters kept for one episode. */
const CHAPTERS_MAX = 200

/**
 * "1:02:03", "02:03", "2:03.5", or plain seconds ("123.5") as seconds; null if
 * it is none of them. Minutes and seconds past 59 are refused (not a time).
 */
export function parseClock(text: string): number | null {
  const s = text.trim()
  if (/^\d+(\.\d+)?$/.test(s)) return Number(s)
  const m = /^(?:(\d{1,3}):)?(\d{1,2}):(\d{2}(?:\.\d+)?)$/.exec(s)
  if (!m) return null
  const h = m[1] ? Number(m[1]) : 0
  const min = Number(m[2])
  const sec = Number(m[3])
  if (min > 59 || sec >= 60) return null
  return h * 3600 + min * 60 + sec
}

function tidy(list: Chapter[]): Chapter[] {
  const seen = new Set<number>()
  return list
    .filter((c) => Number.isFinite(c.start) && c.start >= 0 && c.title.trim())
    .map((c) => ({ start: Math.round(c.start * 10) / 10, title: c.title.trim().replace(/\s+/g, ' ') }))
    .sort((a, b) => a.start - b.start)
    .filter((c) => (seen.has(c.start) ? false : (seen.add(c.start), true)))
    .slice(0, CHAPTERS_MAX)
}

/** Podlove Simple Chapters inside an `<item>`. */
export function parsePsc(item: XmlElement): Chapter[] | undefined {
  const box = childrenNamed(item, 'psc:chapters')[0]
  if (!box) return undefined
  const list: Chapter[] = []
  for (const c of childrenNamed(box, 'psc:chapter')) {
    const start = parseClock(c.attrs.start ?? '')
    if (start !== null) list.push({ start, title: c.attrs.title ?? '' })
  }
  const out = tidy(list)
  return out.length ? out : undefined
}

/** A Podcasting 2.0 chapters file (`{ chapters: [{ startTime, title, toc? }] }`). */
export function parseJsonChapters(data: unknown): Chapter[] {
  const raw = (data as { chapters?: unknown })?.chapters
  if (!Array.isArray(raw)) return []
  const list: Chapter[] = []
  for (const c of raw) {
    if (!c || typeof c !== 'object') continue
    const { startTime, title, toc } = c as { startTime?: unknown; title?: unknown; toc?: unknown }
    // `toc: false` marks a chapter that only changes the picture, not a place to jump to.
    if (toc === false) continue
    const start = typeof startTime === 'number' ? startTime : typeof startTime === 'string' ? parseClock(startTime) : null
    if (start !== null && typeof title === 'string') list.push({ start, title })
  }
  return tidy(list)
}

/** The chapter playing at `sec`: the last one started, or -1 before the first. */
export function chapterAt(chapters: readonly Chapter[], sec: number): number {
  let at = -1
  for (let i = 0; i < chapters.length; i++) if (chapters[i].start <= sec + 0.25) at = i
  return at
}

export type NotesPiece = string | { sec: number; text: string }

/**
 * Show notes with each written time picked out, to be drawn as a link. A time
 * past the episode's end (when it is known) is left as words: "at 10:30 on
 * Tuesday" in a one-hour episode is not a place in it.
 */
export function linkTimes(notes: string, durationSec?: number): NotesPiece[] {
  const out: NotesPiece[] = []
  const re = /(?<![\d:.])(\d{1,2}:)?\d{1,2}:\d{2}(?![\d:]|\s?[ap]\.?m\b)/gi
  let last = 0
  for (const m of notes.matchAll(re)) {
    const sec = parseClock(m[0])
    if (sec === null || (durationSec && durationSec > 0 && sec > durationSec + 1)) continue
    if (m.index! > last) out.push(notes.slice(last, m.index))
    out.push({ sec, text: m[0] })
    last = m.index! + m[0].length
  }
  if (last < notes.length) out.push(notes.slice(last))
  return out
}

/**
 * Chapters a show wrote into its notes, one per line: "00:12:34 The dodo",
 * "(12:34) – The dodo", "The dodo (12:34)". Only when there are at least three,
 * so a lone "at 12:34" in a paragraph does not make a list of one.
 */
export function chaptersFromNotes(notes: string | undefined, durationSec?: number): Chapter[] {
  if (!notes) return []
  const time = String.raw`(?:\d{1,2}:)?\d{1,2}:\d{2}`
  const lead = new RegExp(String.raw`^[\s\-•*–—]*[([]?(${time})[)\]]?\s*[-–—:|.]*\s*(.+)$`)
  const tail = new RegExp(String.raw`^(.+?)\s*[-–—:|]*\s*[([]?(${time})[)\]]?\s*$`)
  const list: Chapter[] = []
  for (const line of notes.split('\n')) {
    let m = lead.exec(line)
    let at: string | undefined, title: string | undefined
    if (m) [at, title] = [m[1], m[2]]
    else if ((m = tail.exec(line))) [title, at] = [m[1], m[2]]
    if (!at || !title) continue
    const start = parseClock(at)
    if (start === null || (durationSec && durationSec > 0 && start > durationSec + 1)) continue
    list.push({ start, title: title.replace(/^[\s\-–—:|.]+/, '') })
  }
  const out = tidy(list)
  return out.length >= 3 ? out : []
}
