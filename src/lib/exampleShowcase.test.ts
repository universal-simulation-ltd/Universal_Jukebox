import { describe, expect, it } from 'vitest'
import { exampleBpm, exampleDecks, exampleLovedIds, exampleTrackPaths, examplePlays } from './exampleLibrary'
import { syncPlan } from './mixSync'
import type { Track } from './types'

// What the example library shows off on a first launch (James, 2026-12-17):
// records already on the Mix decks, and songs already on the Loved shelf.
//
// ⚠️ The titles behind both are plain strings in `exampleLibrary.ts`. Rename a
// song there and the decks quietly open empty again — `exampleDecks` returns
// null rather than half a mix — so these tests are what notices.

/** The example library's tracks as far as these helpers read them: path and title. */
function exampleTracks(): Track[] {
  return exampleTrackPaths().map(({ path }, i) => ({
    id: `t${i}`, path, name: path.slice(path.lastIndexOf('/') + 1), size: 1, mtime: 1, ext: 'wav',
    title: path.slice(path.lastIndexOf('/') + 4, -'.wav'.length), albumId: path.slice(0, path.lastIndexOf('/')),
  }))
}

describe('the example decks', () => {
  it('finds two records for each deck', () => {
    const decks = exampleDecks(exampleTracks())
    expect(decks).not.toBeNull()
    expect(decks![0]).toHaveLength(2)
    expect(decks![1]).toHaveLength(2)
  })

  it('puts two records on top that Sync can match, from either deck', () => {
    const [[a], [b]] = exampleDecks(exampleTracks())!
    const bpmA = exampleBpm(a)!
    const bpmB = exampleBpm(b)!
    expect(bpmA).not.toBe(bpmB)
    expect(syncPlan(bpmA, bpmB)).not.toBeNull()
    expect(syncPlan(bpmB, bpmA)).not.toBeNull()
  })

  it('offers nothing for a library that is not the example', () => {
    const own = exampleTracks().map((t) => ({ ...t, path: `Music/${t.name}` }))
    expect(exampleDecks(own)).toBeNull()
  })
})

describe('the example Loved shelf', () => {
  it('finds every loved song', () => {
    expect(exampleLovedIds(exampleTracks())).toHaveLength(4)
  })

  it('is a different set of songs from the Most played top three', () => {
    const tracks = exampleTracks()
    const plays = examplePlays(tracks)
    const top = Object.entries(plays).sort(([, x], [, y]) => y.n - x.n).slice(0, 3).map(([id]) => id)
    expect(exampleLovedIds(tracks).filter((id) => top.includes(id))).toEqual([])
  })
})
