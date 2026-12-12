import { describe, expect, it } from 'vitest'
import { matchLyricsFiles, titlesFromName } from './importLyrics'
import type { Track } from './types'

function track(id: string, title: string, artist: string, album: string): Track {
  return { id, path: `Music library/1/${id}.mp3`, name: `${id}.mp3`, size: 1, mtime: 0, ext: 'mp3', title, artist, album, albumId: album }
}

describe('matching .lrc files to songs', () => {
  const tracks = [
    track('a', 'Somebody Loved Me', 'Reel Big Fish', 'Cheer Up!'),
    track('b', 'Clementine', 'Halsey', 'Manic'),
    track('c', 'clementine', 'Halsey', 'Essentials'),
    track('d', 'Clementine (Remastered)', 'Johnny Cash', 'The Best of Johnny Cash'),
    track('e', 'Fix You', 'Coldplay', 'X&Y'),
  ]

  it('reads the title out of the usual file names', () => {
    expect(titlesFromName('02 - Somebody Loved Me')).toContain('somebody loved me')
    expect(titlesFromName('017. Coldplay - Fix You')).toContain('fix you')
    expect(titlesFromName('19. Clementine  (Remastered)')).toContain('clementine')
  })

  it('matches by title, then narrows by artist and album in the path', () => {
    const got = matchLyricsFiles([
      'Reel Big Fish/Cheer Up! (2002)/02 - Somebody Loved Me.lrc',
      'Halsey/Manic (2020)/02 - Clementine.lrc',
      'Johnny Cash - The Best of Johnny Cash 2025/19. Clementine  (Remastered).lrc',
      'VA - 100 Most Relaxing Songs/017. Coldplay - Fix You.lrc',
    ], tracks)
    expect(Object.fromEntries(got)).toEqual({
      'Reel Big Fish/Cheer Up! (2002)/02 - Somebody Loved Me.lrc': ['a'],
      'Halsey/Manic (2020)/02 - Clementine.lrc': ['b'],
      'Johnny Cash - The Best of Johnny Cash 2025/19. Clementine  (Remastered).lrc': ['d'],
      'VA - 100 Most Relaxing Songs/017. Coldplay - Fix You.lrc': ['e'],
    })
  })

  it('gives it to every copy of the same song', () => {
    const twice = [...tracks, track('f', 'Fix You', 'Coldplay', 'X&Y')]
    expect(matchLyricsFiles(['Coldplay/X&Y/03 - Fix You.lrc'], twice).get('Coldplay/X&Y/03 - Fix You.lrc')).toEqual(['e', 'f'])
  })

  it('leaves out a file it cannot place for sure', () => {
    expect(matchLyricsFiles(['Somewhere/Clementine.lrc', 'Other/Unknown Song.lrc'], tracks).size).toBe(0)
  })
})
