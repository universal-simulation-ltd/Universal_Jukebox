import { describe, expect, it } from 'vitest'
import { learnLyricsPresence, retryLyricsPresence, withLyricsAnswer, type LyricsAnswer } from './lyricsPresence'
import { trackLyrics } from './lyricRecords'
import { lyricsLookTimed } from './tags'
import type { Track } from './types'

function track(id: string, over: Partial<Track> = {}): Track {
  return { id, path: `${id}.mp3`, name: `${id}.mp3`, size: 1, mtime: 0, ext: 'mp3', title: id, albumId: 'x', ...over }
}

describe('learning which songs carry words', () => {
  it('asks only the unknown ones, keeps the answers, and leaves the unanswerable unknown', async () => {
    let tracks = [track('a'), track('b', { hasLyrics: false }), track('c'), track('d')]
    const asked: string[] = []
    const answers: Record<string, LyricsAnswer | null> = { a: 'plain', c: null, d: false }
    await learnLyricsPresence({
      tracks: () => tracks,
      check: async (t) => {
        asked.push(t.id)
        return answers[t.id] ?? null
      },
      publish: (found) => {
        tracks = tracks.map((t) => (found.has(t.id) ? withLyricsAnswer(t, found.get(t.id)!) : t))
      },
    })
    expect(asked).toEqual(['a', 'c', 'd'])
    expect(tracks.map((t) => t.hasLyrics)).toEqual([true, false, undefined, false])

    // Not asked again this session…
    asked.length = 0
    await learnLyricsPresence({ tracks: () => tracks, check: async (t) => (asked.push(t.id), 'plain'), publish: () => {} })
    expect(asked).toEqual([])
    // …until the files change.
    retryLyricsPresence()
    await learnLyricsPresence({ tracks: () => tracks, check: async (t) => (asked.push(t.id), 'plain'), publish: () => {} })
    expect(asked).toEqual(['c'])
  })

  it('treats a check that throws as unanswerable, not as "no words"', async () => {
    let tracks = [track('e')]
    await learnLyricsPresence({
      tracks: () => tracks,
      check: async () => { throw new Error('gone') },
      publish: (found) => { tracks = tracks.map((t) => (found.has(t.id) ? withLyricsAnswer(t, found.get(t.id)!) : t)) },
    })
    expect(tracks[0].hasLyrics).toBeUndefined()
  })
})

describe('timed or plain lyrics, for the two marks', () => {
  it('asks again a song known to have words but not whether they are timed', async () => {
    let tracks = [track('f', { hasLyrics: true }), track('g', { hasLyrics: true, lyricsTimed: false }), track('h', { hasLyrics: false })]
    const asked: string[] = []
    await learnLyricsPresence({
      tracks: () => tracks,
      check: async (t) => (asked.push(t.id), 'timed'),
      publish: (found) => { tracks = tracks.map((t) => (found.has(t.id) ? withLyricsAnswer(t, found.get(t.id)!) : t)) },
    })
    expect(asked).toEqual(['f'])
    expect(tracks[0]).toMatchObject({ hasLyrics: true, lyricsTimed: true })
  })

  it('tells a timed sheet from plain words and a stray timestamp', () => {
    expect(lyricsLookTimed('[ar:Someone]\n[00:01.00]Line one\n[00:04.50]line two')).toBe(true)
    expect(lyricsLookTimed('Line one\nline two')).toBe(false)
    expect(lyricsLookTimed('[00:00.00]\nLine one\nline two\nline three')).toBe(false)
    expect(lyricsLookTimed(undefined)).toBe(false)
  })

  it('picks the mark the way the player picks the sheet', () => {
    const kept = new Map([
      ['own', { timed: false, own: true }],
      ['web', { timed: true, own: false }],
    ])
    expect(trackLyrics(track('own', { hasLyrics: true, lyricsTimed: true }), kept)).toBe('plain')
    expect(trackLyrics(track('web', { hasLyrics: true, lyricsTimed: false }), kept)).toBe('plain')
    expect(trackLyrics(track('web'), kept)).toBe('timed')
    expect(trackLyrics(track('tags', { hasLyrics: true, lyricsTimed: true }), kept)).toBe('timed')
    expect(trackLyrics(track('tags', { hasLyrics: true }), kept)).toBe('plain')
    expect(trackLyrics(track('none', { hasLyrics: false }), kept)).toBeNull()
  })
})

describe('standing aside while the song changes', () => {
  it('waits until the change-over is past before asking', async () => {
    let tracks = [track('k')]
    let calls = 0
    const asked: number[] = []
    await learnLyricsPresence({
      tracks: () => tracks,
      check: async () => (asked.push(calls), 'plain'),
      publish: (found) => { tracks = tracks.map((t) => (found.has(t.id) ? withLyricsAnswer(t, found.get(t.id)!) : t)) },
      sinceSongChange: () => (calls++ === 0 ? 0 : 60_000),
    })
    expect(asked).toEqual([2])
    expect(tracks[0].hasLyrics).toBe(true)
  })
})

describe('asking many songs at once', () => {
  it('takes batches where it can and asks the rest one at a time', async () => {
    let tracks = [track('m1'), track('m2'), track('f1'), track('m3', { hasLyrics: true })]
    const single: string[] = []
    const batches: string[][] = []
    await learnLyricsPresence({
      tracks: () => tracks,
      check: async (t) => (single.push(t.id), false),
      checkMany: async (ts) => {
        batches.push(ts.map((t) => t.id))
        return new Map(ts.filter((t) => t.id.startsWith('m')).map((t) => [t.id, t.id === 'm2' ? 'plain' : 'timed'] as const))
      },
      publish: (found) => { tracks = tracks.map((t) => (found.has(t.id) ? withLyricsAnswer(t, found.get(t.id)!) : t)) },
    })
    expect(batches[0]).toEqual(['m1', 'm2', 'f1', 'm3'])
    expect(single).toEqual(['f1'])
    expect(tracks.map((t) => [t.hasLyrics, t.lyricsTimed])).toEqual([[true, true], [true, false], [false, undefined], [true, true]])
  })
})
