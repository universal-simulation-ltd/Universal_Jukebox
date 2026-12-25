import { describe, expect, it } from 'vitest'
import { buildM3u, decodePlaylist, isPlaylistFile, matchPlaylist, parseM3u, playlistFileName, shelfForPlaylist } from './playlists'
import type { Track } from './types'

function track(path: string, over: Partial<Track> = {}): Track {
  const name = path.slice(path.lastIndexOf('/') + 1)
  return { id: path, path, name, size: 1, mtime: 0, ext: name.split('.').pop()!, title: name.replace(/\.[^.]*$/, ''), albumId: 'a', ...over }
}

const TRACKS = [
  track('Music/The Tone Arms/Side One/01 Needle.mp3', { title: 'Needle', artist: 'The Tone Arms', durationSec: 181.6 }),
  track('Music/The Tone Arms/Side Two/01 Needle.mp3', { title: 'Needle (live)', artist: 'The Tone Arms' }),
  track('Music/Кино/Кровь/03.flac', { title: 'Группа крови', artist: 'Кино' }),
  track('Music/Loose/Hum.ogg', { title: 'Hum', artist: 'Quiet-Loud' }),
]
const paths = (found: (Track | null)[]) => found.map((t) => t?.path ?? null)
const match = (text: string) => paths(matchPlaylist(parseM3u(text, 'x.m3u')!.entries, TRACKS))

describe('reading a playlist', () => {
  it('takes the name from the file, or from the file’s own name', () => {
    expect(parseM3u('\ufeff#EXTM3U\r\n#PLAYLIST:Road trip\r\na.mp3\r\n', 'x.m3u8')!.name).toBe('Road trip')
    expect(parseM3u('a.mp3\nb.flac', 'Sunday.M3U')).toEqual({ name: 'Sunday', entries: [{ path: 'a.mp3' }, { path: 'b.flac' }] })
  })
  it('keeps each song’s own words, and no other’s', () => {
    expect(parseM3u('#EXTM3U\n#EXTINF:12,A - B\none.mp3\ntwo.mp3', 'x.m3u')!.entries).toEqual([{ path: 'one.mp3', label: 'A - B' }, { path: 'two.mp3' }])
  })
  it('refuses what isn’t one', () => {
    expect(parseM3u('#EXTM3U\n#EXT-X-VERSION:3\nseg1.ts', 'x.m3u8')).toBeNull()
    expect(parseM3u('#EXTM3U\n', 'x.m3u')).toBeNull()
    expect(parseM3u('Dear James,\nthank you for the letter', 'x.m3u')).toBeNull()
    expect(isPlaylistFile('A.M3U8')).toBe(true)
    expect(isPlaylistFile('a.mp3')).toBe(false)
  })
  it('reads an old Windows file and a UTF-16 one', () => {
    expect(decodePlaylist(new Uint8Array([0x42, 0x6a, 0xf6, 0x72, 0x6b]))).toBe('Björk')
    expect(decodePlaylist(new TextEncoder().encode('Björk'))).toBe('Björk')
    expect(decodePlaylist(new Uint8Array([0xff, 0xfe, 0x41, 0]))).toBe('\ufeffA'.slice(1))
  })
})

describe('finding the songs', () => {
  it('goes by the end of the path, whatever the start or the slashes', () => {
    expect(match('C:\\Users\\Kim\\Music\\The Tone Arms\\Side Two\\01 Needle.mp3')).toEqual([TRACKS[1].path])
    expect(match('../side one/01 NEEDLE.mp3')).toEqual([TRACKS[0].path])
    expect(match('file:///home/kim/%D0%9A%D1%80%D0%BE%D0%B2%D1%8C/03.flac')).toEqual([TRACKS[2].path])
  })
  it('goes by title and artist when the file is called something else', () => {
    expect(match('#EXTM3U\n#EXTINF:200,Кино - Группа крови\nD:/rips/abc.mp3')).toEqual([TRACKS[2].path])
    expect(match('#EXTM3U\n#EXTINF:-1,Quiet-Loud - Hum\nhttps://example.com/stream/9')).toEqual([TRACKS[3].path])
  })
  it('does not guess', () => {
    // The same file name in two folders, and nothing to choose by.
    expect(match('01 Needle.mp3')).toEqual([null])
    // A number is not a name, even when only one file has it.
    expect(match('Somebody else/03.flac')).toEqual([null])
    // The one file of that name is a different song.
    expect(match('#EXTM3U\n#EXTINF:200,Another Band - Buzz\nElsewhere/Hum.ogg')).toEqual([null])
    // Nor is a song of the same title by somebody else.
    expect(match('#EXTM3U\n#EXTINF:200,Another Band - Hum\nx.mp3')).toEqual([null])
    // "CD1/03.mp3" is the third song of any record in two discs.
    expect(match('#EXTM3U\n#EXTINF:200,Another Band - Buzz\nКровь/03.flac')).toEqual([null])
    expect(match('https://example.com/Hum.ogg')).toEqual([null])
    expect(match('Hum.ogg')).toEqual([TRACKS[3].path])
  })
})

describe('writing one', () => {
  const prefix = (t: Track) => t.path.split('/')[0]
  it('writes paths from the music folder, and reads back as the same songs', () => {
    const text = buildM3u('Road\ntrip', TRACKS, prefix)
    expect(text.split('\n').slice(0, 4)).toEqual(['#EXTM3U', '#PLAYLIST:Road trip', '#EXTINF:182,The Tone Arms - Needle', 'The Tone Arms/Side One/01 Needle.mp3'])
    const back = parseM3u(text, 'x.m3u8')!
    expect(back.name).toBe('Road trip')
    expect(matchPlaylist(back.entries, TRACKS).map((t) => t?.id)).toEqual(TRACKS.map((t) => t.id))
  })
  it('keeps each folder’s name when the songs come from two', () => {
    const text = buildM3u('Both', [TRACKS[3], track('Old/Hiss.mp3')], prefix)
    expect(text).toContain('\nMusic/Loose/Hum.ogg\n')
    expect(text).toContain('\nOld/Hiss.mp3\n')
  })
  it('names a song that has no file by its words, and never writes a comment', () => {
    const songs = [track('Library/9/123.m4a', { title: 'A/B', artist: 'Kim', album: 'One' }), track('Music/#1 hit.mp3')]
    const text = buildM3u('x', songs, prefix, (t) => !t.path.startsWith('Library'))
    expect(text).toContain('\nKim/One/A_B.m4a\n')
    expect(text).toContain('\n./#1 hit.mp3\n')
    expect(matchPlaylist(parseM3u(text, 'x.m3u')!.entries, songs).map((t) => t?.id)).toEqual(songs.map((t) => t.id))
  })
  it('makes a file name any disk takes', () => {
    expect(playlistFileName('AC/DC: best?')).toBe('AC DC best.m3u8')
    expect(playlistFileName(' … ')).toBe('….m3u8')
    expect(playlistFileName('???')).toBe('Playlist.m3u8')
  })
})

it('the same playlist again goes on its own shelf; another of that name does not', () => {
  const shelves = [{ id: 's1', name: 'Favourites', trackIds: ['a'] }, { id: 's2', trackIds: ['b'] }]
  expect(shelfForPlaylist(shelves, 'favourites', ['a', 'c'])?.id).toBe('s1')
  expect(shelfForPlaylist(shelves, 'Favourites', ['z'])).toBeUndefined()
  expect(shelfForPlaylist(shelves, '', ['b'])).toBeUndefined()
})
