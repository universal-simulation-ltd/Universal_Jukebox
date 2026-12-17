import { beforeEach, describe, expect, it } from 'vitest'
import { exampleTrackPaths } from './exampleLibrary'
import { readyExampleDecks, useMixStore } from './mixer'
import type { Track } from './types'
import { useLibraryStore } from '../stores/libraryStore'

// The Mix tab's example records (2026-12-17): on the decks the first time Mix
// opens on the example, and gone from them when the example goes, so a made-up
// song can't be played or recorded into somebody's real library.

const example: Track[] = exampleTrackPaths().map(({ path }, i) => ({
  id: `ex${i}`, path, name: 'x.wav', size: 1, mtime: 1, ext: 'wav', albumId: path.slice(0, path.lastIndexOf('/')),
  title: path.slice(path.lastIndexOf('/') + 4, -'.wav'.length),
}))
const own: Track = { id: 'own', path: 'Music/a.mp3', name: 'a.mp3', size: 1, mtime: 1, ext: 'mp3', title: 'Mine', albumId: 'mine' }

const empty = { track: null, waiting: [], status: 'empty' as const, duration: 0, playing: false, speed: 1, bpm: { state: 'idle' as const }, sync: null }
const titles = () => useMixStore.getState().decks.map((d) => [d.track?.title ?? null, ...d.waiting.map((t) => t.title)])

beforeEach(() => {
  useMixStore.setState({ decks: [{ ...empty }, { ...empty }] })
})

describe('the example records on the decks', () => {
  it('go on both decks, one waiting behind each, then leave with the example', () => {
    useLibraryStore.setState({ status: 'ready', tracks: example })
    readyExampleDecks(example)
    expect(titles()).toEqual([['Counterweight', 'Anti-skate'], ['Locked Groove', 'Crackle']])

    useLibraryStore.setState({ status: 'ready', tracks: [own] })
    expect(titles()).toEqual([[null], [null]])
  })

  it('leave your own record where it is', () => {
    useLibraryStore.setState({ status: 'ready', tracks: [...example, own] })
    useMixStore.setState({ decks: [{ ...empty, track: own, status: 'ready' }, { ...empty, track: example[0], waiting: [own] }] })
    useLibraryStore.setState({ status: 'ready', tracks: [own] })
    expect(titles()).toEqual([['Mine'], ['Mine']])
  })
})
