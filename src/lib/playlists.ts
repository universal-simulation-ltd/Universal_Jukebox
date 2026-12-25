// Playlists in and out: the M3U file every music player reads and writes
// (iTunes, VLC, foobar2000, Winamp, Plex). A shelf is a playlist here, so one
// comes in as a shelf and a shelf goes out as one.
//
// The file is a list of file names, each optionally with a line above it giving
// the length and "Artist - Title". It never holds the music. The names were
// written on another computer or by another player, so a song is looked for by
// the END of its path first (the album folder and the file name survive a move,
// "C:\\Users\\…" does not), and by its title and artist when that finds nothing.
//
// Pure: reading files and saving them is `playlistIo.ts`.

import { matchSongs, type SongRef } from './backup'
import { fold } from './format'
import type { JukeboxShelf } from './shelves'
import type { Track } from './types'

export interface PlaylistEntry {
  /** The line as written: a path or an address. */
  path: string
  /** The words of its #EXTINF line, usually "Artist - Title". */
  label?: string
}

export interface Playlist {
  /** From #PLAYLIST, or the file's own name. */
  name: string
  entries: PlaylistEntry[]
}

export function isPlaylistFile(name: string): boolean {
  return /\.m3u8?$/i.test(name)
}

/** An .m3u8 is UTF-8; an older .m3u is often Windows' own encoding. */
export function decodePlaylist(bytes: Uint8Array): string {
  const [a, b] = bytes
  if (a === 0xff && b === 0xfe) return new TextDecoder('utf-16le').decode(bytes)
  if (a === 0xfe && b === 0xff) return new TextDecoder('utf-16be').decode(bytes)
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return new TextDecoder('windows-1252').decode(bytes)
  }
}

/**
 * The playlist in this text, or null when it isn't one: no songs, a picked
 * file of some other kind, or a video stream's list, which shares the ending.
 */
export function parseM3u(text: string, fileName: string): Playlist | null {
  if (text.includes('\0') || /^\s*#EXT-X-/m.test(text)) return null
  const lines = text.replace(/^\ufeff/, '').split(/\r\n|\r|\n/).map((l) => l.trim())
  const marked = lines.some((l) => /^#EXTM3U/i.test(l))
  let name = ''
  let label: string | undefined
  const entries: PlaylistEntry[] = []
  for (const line of lines) {
    if (!line) continue
    if (line.startsWith('#')) {
      const info = /^#EXTINF:[^,]*,(.*)$/i.exec(line)
      if (info) label = info[1].trim() || undefined
      const title = /^#PLAYLIST:(.*)$/i.exec(line)
      if (title) name = title[1].trim()
      continue
    }
    entries.push(label ? { path: line, label } : { path: line })
    label = undefined
  }
  // A plain list has no heading to go by, so its lines must look like files.
  if (entries.length === 0 || (!marked && !entries.every((e) => /\.[a-z0-9]{2,5}$/i.test(e.path)))) return null
  return { name: name || fileName.replace(/^.*[\\/]/, '').replace(/\.m3u8?$/i, '').trim(), entries }
}

/** A path as compared: folders and file name, last first. */
function reversedParts(path: string): string[] {
  let text = path
  // Only an address is percent-encoded; "100%25.mp3" on a disk is a real name.
  if (/^file:/i.test(text)) {
    text = text.replace(/^file:\/*/i, '')
    try {
      text = decodeURIComponent(text)
    } catch { /* a stray % sign: as it is */ }
  }
  return text.normalize('NFC').toLowerCase().split(/[\\/]+/).filter((p) => p && p !== '.' && p !== '..').reverse()
}

/** "01.mp3", "Track 07.flac": a file name that says nothing about the song. */
function saysNothing(fileName: string): boolean {
  return !/\p{L}{2}/u.test(fileName.replace(/\.[^.]*$/, '').replace(/track|titel|piste|pista|traccia|faixa|audio/gi, ''))
}

/** Each entry as a song in this library, in order, or null where there is none. */
export function matchPlaylist(entries: readonly PlaylistEntry[], tracks: readonly Track[]): (Track | null)[] {
  const byFile = new Map<string, { track: Track; parts: string[] }[]>()
  for (const track of tracks) {
    const parts = reversedParts(track.path)
    const list = byFile.get(parts[0])
    if (list) list.push({ track, parts })
    else byFile.set(parts[0], [{ track, parts }])
  }
  // "Artist - Title", with either half allowed to hold a dash of its own.
  const readings = entries.map(({ label }) => {
    if (!label) return []
    const bits = label.split(/\s+[-–—]\s+/)
    const refs: SongRef[] = bits.slice(1).map((_, i) => ({ a: bits.slice(0, i + 1).join(' - '), t: bits.slice(i + 1).join(' - ') }))
    return [...refs, { t: label }]
  })
  // `matchSongs` settles for the title alone where only one song has it, which
  // suits a backup of this library. Here the list may name a song you haven't
  // got, so "Hello" by somebody else is not it.
  const refs = readings.flat()
  const flat = matchSongs(refs, tracks).map((t, i) => (t && byThem(t, refs[i].a) ? t : null))
  let at = 0
  return entries.map(({ path, label }, i) => {
    const named = flat.slice(at, (at += readings[i].length)).find((t) => t !== null) ?? null
    // An address of a radio station or a web file is never a file here.
    if (/^(?!file:)[a-z][a-z0-9+.-]+:\/\//i.test(path)) return named
    const parts = reversedParts(path)
    const files = byFile.get(parts[0]) ?? []
    let best: Track[] = []
    let depth = 0
    for (const file of files) {
      let n = 0
      while (n < parts.length && n < file.parts.length && parts[n] === file.parts[n]) n++
      if (n > depth) {
        depth = n
        best = []
      }
      if (n === depth) best.push(file.track)
    }
    if (named && (best.length !== 1 || depth === 1)) return named
    if (best.length !== 1) return null
    // Three parts agreeing (artist, album, file) is that file, whatever its tags say.
    if (depth > 2) return best[0]
    // Fewer, against what the list says the song is. "CD1/03.mp3" could be anyone's.
    if (label && fold(label).includes(fold(best[0].title))) return best[0]
    if (saysNothing(parts[0] ?? '') && (depth === 1 || label)) return named
    return depth > 1 || !label ? best[0] : null
  })
}

/** Whether this song is by the artist the list names, or the list names none. */
function byThem(track: Track, artist: string | undefined): boolean {
  if (!artist) return true
  const wanted = fold(artist)
  return [track.artist, track.albumArtist].some((a) => {
    const has = fold(a ?? '')
    return !!has && (has.includes(wanted) || wanted.includes(has))
  })
}

const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim()

/**
 * A shelf as an M3U file (UTF-8). Paths are written from the music folder, so
 * the file works in another player once it is kept in that folder; with songs
 * from several folders, from the place those folders are in.
 */
export function buildM3u(name: string, songs: readonly Track[], prefixOfTrack: (track: Track) => string, isFile: (track: Track) => boolean = () => true): string {
  const one = new Set(songs.filter(isFile).map(prefixOfTrack)).size === 1
  const lines = songs.map((s) => {
    const artist = s.artist || s.albumArtist
    const prefix = prefixOfTrack(s)
    // A song from the phone's Music library has no file of its own to name.
    const path = !isFile(s)
      ? `${[artist, s.album, s.title].filter(Boolean).map((p) => p!.replace(/[\\/:]/g, '_')).join('/')}.${s.ext}`
      : one && prefix && s.path.startsWith(`${prefix}/`) ? s.path.slice(prefix.length + 1) : s.path
    // A name starting with # would be read as a comment.
    const safe = path.startsWith('#') ? `./${path}` : path
    return `#EXTINF:${s.durationSec ? Math.round(s.durationSec) : -1},${oneLine(artist ? `${artist} - ${s.title}` : s.title)}\n${safe}`
  })
  return ['#EXTM3U', `#PLAYLIST:${oneLine(name)}`, ...lines, ''].join('\n')
}

/** "Road trip.m3u8", with nothing in it a disk refuses. */
export function playlistFileName(name: string): string {
  // eslint-disable-next-line no-control-regex
  const clean = name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().replace(/^\.+|\.+$/g, '').slice(0, 80).trim()
  return `${clean || 'Playlist'}.m3u8`
}

/**
 * The shelf a playlist goes on: the one of that name when it already holds one
 * of its songs, so importing the same file again after adding more music fills
 * the gaps. Any other is a new shelf, so two different "Favourites" stay two.
 */
export function shelfForPlaylist(shelves: readonly JukeboxShelf[], name: string, trackIds: readonly string[]): JukeboxShelf | undefined {
  return shelves.find((s) => fold(s.name ?? '') === fold(name) && !!s.name && s.trackIds.some((id) => trackIds.includes(id)))
}
