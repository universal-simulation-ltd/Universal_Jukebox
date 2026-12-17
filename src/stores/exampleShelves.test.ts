import { beforeEach, describe, expect, it, vi } from 'vitest'
import { exampleTrackPaths } from '../lib/exampleLibrary'
import type { Album, Track } from '../lib/types'
import { useLibraryStore } from './libraryStore'
import { LOVED_SHELF, useShelvesStore } from './shelvesStore'

// The example library arrives with songs already loved (2026-12-17), seeded
// after the starter shelf. The trap this guards: `seedStarterShelf` reads any
// shelf already there as "you have shelves" and stops for good, so a Loved
// shelf put down first would leave your own music with no starter shelf.

let saved: Map<string, string>
beforeEach(() => {
  saved = new Map()
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => saved.get(k) ?? null,
    setItem: (k: string, v: string) => { saved.set(k, v) },
    removeItem: (k: string) => { saved.delete(k) },
  })
  useLibraryStore.setState({ status: 'empty', tracks: [], albums: [], roots: [] })
  useShelvesStore.setState({ shelves: [] })
})

/** The example library as the shelves read it: example paths, real titles. */
function example(): { tracks: Track[]; albums: Album[] } {
  const tracks = exampleTrackPaths().map(({ path }, i): Track => {
    const albumId = path.slice(0, path.lastIndexOf('/'))
    return {
      id: `ex${i}`, path, name: 'x.wav', size: 1, mtime: 1, ext: 'wav', albumId,
      title: path.slice(path.lastIndexOf('/') + 4, -'.wav'.length), artist: albumId.split('/')[1],
    }
  })
  const albums = [...new Set(tracks.map((t) => t.albumId))].map((id): Album => ({ id, title: id, artist: 'x', trackCount: 1, cover: null }))
  return { tracks, albums }
}

const own: Track[] = ['a', 'b', 'c'].map((n) => ({
  id: `own-${n}`, path: `Music/${n}.mp3`, name: `${n}.mp3`, size: 1, mtime: 1, ext: 'mp3', title: n, artist: `Artist ${n}`, albumId: `album-${n}`,
}))
const ownAlbums: Album[] = own.map((t) => ({ id: t.albumId, title: t.albumId, artist: t.artist!, trackCount: 1, cover: null }))

describe('the example library\'s shelves', () => {
  it('opens with a starter shelf and then Loved', () => {
    useLibraryStore.setState({ status: 'ready', ...example() })
    const shelves = useShelvesStore.getState().shelves
    expect(shelves).toHaveLength(2)
    expect(shelves[1].id).toBe(LOVED_SHELF)
    expect(shelves[1].trackIds).toHaveLength(4)
  })

  it('does not bring Loved back at the next launch once you have emptied it', () => {
    useLibraryStore.setState({ status: 'ready', ...example() })
    useShelvesStore.getState().removeShelves([LOVED_SHELF])
    useLibraryStore.setState({ status: 'loading' })
    useLibraryStore.setState({ status: 'ready', ...example() })
    expect(useShelvesStore.getState().shelves.some((s) => s.id === LOVED_SHELF)).toBe(false)
  })

  it('leaves your own music a starter shelf of its own, and no Loved', () => {
    useLibraryStore.setState({ status: 'ready', ...example() })
    useLibraryStore.setState({ status: 'ready', tracks: own, albums: ownAlbums })
    const shelves = useShelvesStore.getState().shelves
    expect(shelves).toHaveLength(1)
    expect(shelves[0].id).not.toBe(LOVED_SHELF)
    expect(shelves[0].trackIds.every((id) => id.startsWith('own-'))).toBe(true)
  })
})
