import { describe, expect, it } from 'vitest'
import { morphWay } from './morph'

describe('morphWay — Now Playing ↔ the playing album', () => {
  const playing = { view: 'playing' as const }
  const album = (albumId: string) => ({ view: 'album' as const, albumId })

  it('opens from Now Playing into the album that is playing', () => {
    expect(morphWay(playing, album('a'), 'a')).toBe('open')
  })
  it('closes from that album back to Now Playing', () => {
    expect(morphWay(album('a'), playing, 'a')).toBe('close')
  })
  it('never morphs into or out of another album', () => {
    expect(morphWay(playing, album('b'), 'a')).toBeNull()
    expect(morphWay(album('b'), playing, 'a')).toBeNull()
  })
  it('never morphs with nothing playing, or between other screens', () => {
    expect(morphWay(playing, album('a'), undefined)).toBeNull()
    expect(morphWay({ view: 'albums' }, album('a'), 'a')).toBeNull()
    expect(morphWay(playing, { view: 'queue' }, 'a')).toBeNull()
  })
})

describe('morphWay — the podcast player ↔ the playing show', () => {
  const player = { view: 'podcasts', pod: 'playing' } as const
  const show = (showId: string) => ({ view: 'podcasts', pod: 'show', showId }) as const
  it('travels between the player and the show it is playing, both ways', () => {
    expect(morphWay(show('s1'), player, undefined, 's1')).toBe('close')
    expect(morphWay(player, show('s1'), undefined, 's1')).toBe('open')
  })
  it('not for another show, nor with nothing playing', () => {
    expect(morphWay(show('s2'), player, undefined, 's1')).toBeNull()
    expect(morphWay(player, show('s1'), undefined, undefined)).toBeNull()
    expect(morphWay({ view: 'podcasts', pod: 'upnext' }, player, undefined, 's1')).toBeNull()
  })
})
