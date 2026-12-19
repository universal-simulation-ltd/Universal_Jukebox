import { describe, expect, it, vi } from 'vitest'

// `hits.ts` keeps its answers through `library.ts`, which is IndexedDB.
vi.mock('./library', () => ({ putHitRecord: vi.fn(async () => {}) }))
vi.mock('@capacitor/core', () => ({ registerPlugin: vi.fn() }))

import { lookUpPlays } from './hits'
import { nativeBatches, recordsFromAnswers } from './hitsNative'
import type { Track } from './types'

const track = (id: string, title = id, artist = 'x') => ({ id, title, artist, albumId: 'a' }) as unknown as Track

const tracks = [
  track('t1', 'Bohemian Rhapsody', 'Queen'),
  track('t2', 'Hello', 'Adele'),
  track('t3', 'Bohemian  Rhapsody ', 'QUEEN'),
  track('t4', 'Qwxzv', 'Nobody'),
  { id: 't5', title: 'No artist' } as unknown as Track,
]
const LOOKUPS = [{ index: 1, recording_mbid: 'mb-hello' }, { index: 0, recording_mbid: 'mb-bo' }]
const PLAYS = [{ recording_mbid: 'mb-bo', total_listen_count: 2_000_000, total_user_count: 200_000 }, { recording_mbid: 'mb-hello', total_listen_count: 50, total_user_count: 5 }]

describe("the iPhone's background plays lookup", () => {
  it('hands over batches of the given size, each with the rows ListenBrainz is sent and its song count', () => {
    const batches = nativeBatches(tracks, 3)
    expect(batches.map((b) => b.count)).toEqual([3, 2])
    expect(batches[0].rows).toEqual([
      { artist_credit_name: 'Queen', recording_name: 'Bohemian Rhapsody' },
      { artist_credit_name: 'Adele', recording_name: 'Hello' },
    ])
    expect(batches[0].groups[0].ids).toEqual(['t1', 't3'])
    expect(batches[1].empty).toEqual(['t5'])
  })

  it("reads the app's raw answers into exactly the records the page's own lookup makes", async () => {
    vi.stubGlobal('fetch', async (url: string) => new Response(JSON.stringify(url.includes('acr-lookup') ? LOOKUPS : PLAYS), { status: 200 }))
    try {
      const page = await lookUpPlays(tracks)
      const [batch] = nativeBatches(tracks, 50)
      const at = page[0].at
      const app = recordsFromAnswers([{ batch, lookups: LOOKUPS, plays: PLAYS, at }])
      const byId = (list: typeof page) => new Map(list.map((r) => [r.id, r]))
      expect(byId(app)).toEqual(byId(page))
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('a batch nothing matched still answers every song, as "nothing known"', () => {
    const [batch] = nativeBatches(tracks.slice(0, 2), 50)
    const out = recordsFromAnswers([{ batch, lookups: [], plays: [], at: 1 }])
    expect(out.map((r) => [r.id, r.mbid])).toEqual([['t1', null], ['t2', null]])
  })
})
