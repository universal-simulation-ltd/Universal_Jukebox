// Bring a folder of `.lrc` files to the iPhone's Music-library songs (James,
// 2026-12-12: "yes" to an import for the timings that sit beside the songs on
// the Mac). The phone's Music library carries the songs but never the `.lrc`
// files next to them, so 457 of James's songs had their timings left behind
// (e.g. Somebody Loved Me: plain words in the song, timed in the `.lrc`).
//
// The person picks the folder once in Files (iCloud Drive, Proton Drive, a
// drive plugged in); every `.lrc` in it is matched to a song by its name and
// the folders it sits in, read, and kept as an `'import'` lyrics record. It
// wins over the song's own tags, as a `.lrc` beside a song does on a folder
// scan, but never over a file picked for one song in the app (`'upload'`).
// Nothing leaves the device.

import type { Track } from './types'

/** Lower case, accents and punctuation gone, spaces collapsed. */
export function normalName(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

/** The same, with any bracketed part gone: "Clementine (Remastered)" → "clementine". */
function bare(text: string): string {
  return normalName(text.replace(/\([^)]*\)|\[[^\]]*\]/g, ' '))
}

/**
 * The song names a `.lrc`'s file name could stand for. "02 - Somebody Loved
 * Me", "017. Coldplay - Fix You", "18. The Blessed Madonna - Happier (feat. X)":
 * the track number goes, and with an "Artist - Title" shape the part after the
 * dash is tried too.
 */
export function titlesFromName(stem: string): string[] {
  const noNumber = stem.replace(/^\s*\d{1,3}\s*[.\-_)]?\s*(-\s*)?/, '')
  const out = new Set<string>()
  const add = (s: string) => {
    const n = normalName(s)
    if (n) out.add(n)
    const b = bare(s)
    if (b) out.add(b)
  }
  add(noNumber)
  const dash = noNumber.indexOf(' - ')
  if (dash > 0) add(noNumber.slice(dash + 3))
  return [...out]
}

/**
 * Which track each `.lrc` belongs to, by path ("Artist/Album/02 - Title.lrc").
 * A title that fits one song is that song; several are narrowed by the artist
 * and then the album appearing in the path. Copies of the same song (same
 * title, artist and album, twice in the library) all get it. Still more than
 * one, or none, and the file is left out rather than guessed.
 */
export function matchLyricsFiles(paths: readonly string[], tracks: readonly Track[]): Map<string, string[]> {
  const byTitle = new Map<string, Track[]>()
  for (const track of tracks) {
    for (const key of new Set([normalName(track.title), bare(track.title)])) {
      if (!key) continue
      const list = byTitle.get(key)
      if (list) list.push(track)
      else byTitle.set(key, [track])
    }
  }
  const matched = new Map<string, string[]>()
  for (const path of paths) {
    const slash = path.lastIndexOf('/')
    const name = path.slice(slash + 1).replace(/\.lrc$/i, '')
    const where = ` ${normalName(path.replace(/\.lrc$/i, ''))} `
    const has = (text?: string) => {
      const n = text ? normalName(text) : ''
      return n !== '' && where.includes(` ${n} `)
    }
    let pick: Track[] | undefined
    for (const title of titlesFromName(name)) {
      const seen = new Set<string>()
      let found = (byTitle.get(title) ?? []).filter((t) => !seen.has(t.id) && seen.add(t.id))
      if (found.length > 1) {
        const byArtist = found.filter((t) => has(t.artist) || has(t.albumArtist))
        if (byArtist.length > 0) found = byArtist
      }
      if (found.length > 1) {
        const byAlbum = found.filter((t) => has(t.album) || has(t.album?.replace(/\([^)]*\)/g, '')))
        if (byAlbum.length > 0) found = byAlbum
      }
      const same = (t: Track) => `${bare(t.title)}|${normalName(t.artist ?? '')}|${bare(t.album ?? '')}`
      if (found.length > 0 && found.every((t) => same(t) === same(found[0]))) {
        pick = found
        break
      }
    }
    if (pick) matched.set(path, pick.map((t) => t.id))
  }
  return matched
}

// ── Picking the folder and keeping what matched ──────────────────────────────

/** What an import did, for the line Tune shows after it. */
export interface LyricsImportResult {
  /** `.lrc` files found in the folder. */
  files: number
  /** Songs that now have one. */
  added: number
  /** Of those, timed. */
  timed: number
}

/**
 * Ask for a folder, read every `.lrc` in it and keep the ones that match a
 * song. Null when the picker was backed out of. The folder's grant is given
 * back afterwards unless the library itself reads that folder.
 */
export async function importLyricsFolder(
  tracks: readonly Track[],
  rootPaths: readonly (string | null | undefined)[],
  onProgress?: (done: number, total: number) => void,
): Promise<LyricsImportResult | null> {
  const { pickNativeMusicFolder, walkNativeLibrary, releaseNativeMusicFolder, NativeFile } = await import('./nativeFile')
  const { getLyricRecord, putLyricRecord } = await import('./library')
  const { readLyricsFile } = await import('./folderLyrics')
  const { CACHE_VERSION } = await import('./lrclib')
  const { lyricsLookTimed } = await import('./tags')

  const picked = await pickNativeMusicFolder({ startInOwnFolder: false })
  if (!picked) return null
  try {
    const entries = (await walkNativeLibrary(undefined, picked.uri)).filter((e) => /\.lrc$/i.test(e.name))
    const matched = matchLyricsFiles(entries.map((e) => e.path), tracks)
    let added = 0
    let timed = 0
    let done = 0
    for (const entry of entries) {
      done++
      if (done % 25 === 0) onProgress?.(done, entries.length)
      const trackIds = matched.get(entry.path)
      if (!trackIds) continue
      let raw: string | null = null
      try {
        raw = await readLyricsFile(new NativeFile(entry))
      } catch {
        raw = null
      }
      if (raw === null) continue
      for (const trackId of trackIds) {
        try {
          const kept = await getLyricRecord(trackId)
          if (kept?.source === 'upload') continue
          if (kept?.raw !== raw || kept.source !== 'import') {
            await putLyricRecord({ id: trackId, raw, at: Date.now(), source: 'import', v: CACHE_VERSION })
          }
          added++
          if (lyricsLookTimed(raw)) timed++
        } catch {
          // Storage refused: that song keeps what it had.
        }
      }
    }
    onProgress?.(entries.length, entries.length)
    return { files: entries.length, added, timed }
  } finally {
    if (picked.uri && !rootPaths.includes(picked.uri)) void releaseNativeMusicFolder(picked.uri)
  }
}
