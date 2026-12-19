import { describe, expect, it, vi } from 'vitest'

// `hits.ts` keeps its answers through `library.ts`, which is IndexedDB.
vi.mock('./library', () => ({ putHitRecord: vi.fn(async () => {}) }))
vi.mock('@capacitor/core', () => ({ registerPlugin: vi.fn() }))

import { BusyError, CACHE_VERSION, lookUpDeep, lookUpPlays, type HitRecord } from './hits'
import { nativeBatches, nativeDeep, recordsFromAnswers } from './hitsNative'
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

// ── Ratings and awards ──────────────────────────────────────────────────────

const played = (id: string, mbid: string | null, listeners = 5000): HitRecord => ({
  id, mbid, listens: 90_000, listeners, rating: null, votes: null, awards: null, deep: false, at: 1, v: CACHE_VERSION,
})
const RATING = { rating: { value: 4.5, 'votes-count': 7 } }
const SEARCH = {
  query: {
    pages: [
      { title: 'Imagine (John Lennon album)', index: 2, extract: 'Imagine is the second studio album by John Lennon.', pageprops: { wikibase_item: 'Q-album' } },
      { title: 'Imagine (song)', index: 1, extract: 'Imagine is a song by English rock musician John Lennon.', pageprops: { wikibase_item: 'Q-song' } },
    ],
  },
}
const award = (id: string) => ({ rank: 'normal', mainsnak: { datavalue: { value: { id } } } })
const ENTITIES = { entities: { 'Q-song': { claims: { P166: [award('A1'), award('A2'), award('A1')] } } } }

/** A fetch that answers each service, and says what it was asked. */
function services(over: { rating?: number } = {}) {
  const asked: string[] = []
  vi.stubGlobal('fetch', async (url: string) => {
    asked.push(url)
    if (url.includes('musicbrainz')) return over.rating ? new Response('{}', { status: over.rating }) : new Response(JSON.stringify(RATING))
    if (url.includes('wikipedia')) return new Response(JSON.stringify(SEARCH))
    return new Response(JSON.stringify(ENTITIES))
  })
  return asked
}

describe("the iPhone's background ratings and awards", () => {
  const imagine = track('i', 'Imagine', 'John Lennon')

  it('hands over the very requests the page makes, and finishes a song with nothing to ask', async () => {
    const asked = services()
    try {
      await lookUpDeep(played('i', 'mb-i'), imagine)
      const { items, settled } = nativeDeep([{ record: played('i', 'mb-i'), track: imagine }, { record: played('n', null), track: track('n') }])
      expect(items).toEqual([{ kind: 'deep', id: 'i', rating: asked[0], search: asked[1], song: 'Imagine', count: 1 }])
      expect(settled).toEqual([{ ...played('n', null), deep: true }])
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it("reads the app's raw answers into exactly the record the page's own lookup makes", async () => {
    services()
    try {
      const page = await lookUpDeep(played('i', 'mb-i'), imagine)
      expect(page).toMatchObject({ rating: 4.5, votes: 7, awards: 2, deep: true })
      // The app asks Wikidata about every result that might be the song; the page picks.
      const app = recordsFromAnswers([{ kind: 'deep', answers: [{ id: 'i', rating: RATING, search: SEARCH, entities: { entities: { ...ENTITIES.entities, 'Q-album': { claims: { P166: [award('X')] } } } } }] }],
        () => ({ record: played('i', 'mb-i'), track: imagine }))
      expect(app).toEqual([page])
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('a rating that could not be had still keeps the awards, as the page does', async () => {
    services({ rating: 500 })
    try {
      const page = await lookUpDeep(played('i', 'mb-i'), imagine)
      const app = recordsFromAnswers([{ kind: 'deep', answers: [{ id: 'i', rating: null, search: SEARCH, entities: ENTITIES }] }], () => ({ record: played('i', 'mb-i'), track: imagine }))
      expect(app).toEqual([page])
      expect(page).toMatchObject({ rating: null, votes: null, awards: 2 })
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('MusicBrainz saying slow down is a wait, not a song kept with no rating', async () => {
    services({ rating: 503 })
    try {
      await expect(lookUpDeep(played('i', 'mb-i'), imagine)).rejects.toBeInstanceOf(BusyError)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('a song played too little for awards is asked for its rating only', async () => {
    const asked = services()
    try {
      const page = await lookUpDeep(played('i', 'mb-i', 3), imagine)
      expect(asked).toHaveLength(1)
      const [item] = nativeDeep([{ record: played('i', 'mb-i', 3), track: imagine }]).items
      expect(item.search).toBeNull()
      expect(recordsFromAnswers([{ kind: 'deep', answers: [{ id: 'i', rating: RATING, search: null, entities: null }] }], () => ({ record: played('i', 'mb-i', 3), track: imagine }))).toEqual([page])
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('reads an answer onto the record as it is now, and drops a song gone from the library', () => {
    const now = { ...played('i', 'mb-i'), listens: 123 }
    const out = recordsFromAnswers([{ kind: 'deep', answers: [
      { id: 'i', rating: RATING, search: SEARCH, entities: ENTITIES },
      { id: 'gone', rating: RATING, search: SEARCH, entities: ENTITIES },
    ] }], (id) => (id === 'i' ? { record: now, track: imagine } : null))
    expect(out).toHaveLength(1)
    expect(out[0]).toMatchObject({ id: 'i', listens: 123, awards: 2, deep: true })
  })
})
