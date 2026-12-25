// Episodes kept on the phone for listening offline (`@capacitor/filesystem`).
//
// ⚠️ IN `LIBRARY_NO_CLOUD`, NOT THE APP'S DOCUMENTS. Documents is the folder the
// Files app shows (and the music library is read from: `UIFileSharingEnabled`),
// so a podcast saved there would turn up among someone's songs. The no-cloud
// Library folder is the app's own, out of sight and out of iCloud backups (an
// episode can always be fetched again).
//
// ⚠️ ANDROID HAS NO SUCH FOLDER: the plugin's Android half doesn't know the name
// and every download fails. There it is `DATA`, the app's own private files,
// made first (the Android download does not make folders), and left out of
// Google's backup by `res/xml/backup_rules.xml` and `data_extraction_rules.xml`:
// a backup over 25 MB is dropped whole, settings and all.
//
// Which episodes are downloaded is a list on this device only
// (`DOWNLOADS_KEY`): files on one phone mean nothing to another, so a later
// sign-in syncs the library document (`library.ts`), never this.

import { isNativeShell } from '../nativeFile'

export const DOWNLOADS_KEY = 'jukebox:podcast-downloads:v1'

export interface Download {
  /** Relative to the no-cloud Library folder: `podcasts/<id>.mp3`. */
  path: string
  bytes?: number
  /** Epoch ms. */
  at: number
}

export type Downloads = Record<string, Download>

/** Downloads work in the phone app only (a browser has nowhere to keep them). */
export function canDownload(): boolean {
  return isNativeShell()
}

export function readDownloads(): Downloads {
  try {
    const raw = JSON.parse(localStorage.getItem(DOWNLOADS_KEY) ?? '{}') as unknown
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
    const out: Downloads = {}
    for (const [id, d] of Object.entries(raw as Record<string, Partial<Download>>)) {
      if (d && typeof d.path === 'string' && d.path.startsWith('podcasts/')) out[id] = { path: d.path, bytes: typeof d.bytes === 'number' ? d.bytes : undefined, at: typeof d.at === 'number' ? d.at : 0 }
    }
    return out
  } catch {
    return {}
  }
}

export function writeDownloads(downloads: Downloads): void {
  try {
    localStorage.setItem(DOWNLOADS_KEY, JSON.stringify(downloads))
  } catch { /* storage full or off: the files are still there, and are found again by name */ }
}

/** The file's extension from the enclosure's address or type: `mp3`, `m4a`. */
export function extensionFor(url: string, type?: string): string {
  const fromUrl = /\.([a-z0-9]{2,4})(?:$|[?#])/i.exec(new URL(url, 'https://x').pathname)?.[1]?.toLowerCase()
  if (fromUrl && ['mp3', 'm4a', 'mp4', 'aac', 'ogg', 'opus', 'wav', 'flac', 'm4b'].includes(fromUrl)) return fromUrl
  if (type?.includes('mp4') || type?.includes('m4a') || type?.includes('aac')) return 'm4a'
  if (type?.includes('ogg') || type?.includes('opus')) return 'ogg'
  return 'mp3'
}

async function fs() {
  const [{ Filesystem, Directory }, { Capacitor }] = await Promise.all([import('@capacitor/filesystem'), import('@capacitor/core')])
  const android = Capacitor.getPlatform() === 'android'
  return { Filesystem, android, directory: android ? Directory.Data : Directory.LibraryNoCloud }
}

/**
 * Download one episode. `onProgress` gets 0..1 (or -1 while the size is
 * unknown). Resolves with where it went; rejects if it failed (and leaves no
 * half file behind).
 */
export async function downloadEpisode(id: string, url: string, type: string | undefined, onProgress: (fraction: number) => void): Promise<Download> {
  const { Filesystem, android, directory } = await fs()
  const path = `podcasts/${id}.${extensionFor(url, type)}`
  const listener = await Filesystem.addListener('progress', (p) => {
    if (p.url !== url && p.url !== url.replace(/^http:/i, 'https:')) return
    onProgress(p.contentLength > 0 ? Math.min(1, p.bytes / p.contentLength) : -1)
  })
  const attempt = (from: string) => Filesystem.downloadFile({ url: from, path, directory, progress: true, recursive: true })
  try {
    // Refused when it is there already, which is fine.
    if (android) await Filesystem.mkdir({ path: 'podcasts', directory, recursive: true }).catch(() => undefined)
    try {
      await attempt(/^http:\/\//i.test(url) ? url.replace(/^http:/i, 'https:') : url)
    } catch (error) {
      if (!/^http:\/\//i.test(url)) throw error
      await attempt(url)
    }
    const stat = await Filesystem.stat({ path, directory })
    if (!stat.size) throw new Error('empty download')
    return { path, bytes: stat.size, at: Date.now() }
  } catch (error) {
    await Filesystem.deleteFile({ path, directory }).catch(() => undefined)
    throw error
  } finally {
    await listener.remove()
  }
}

export async function deleteDownload(path: string): Promise<void> {
  const { Filesystem, directory } = await fs()
  await Filesystem.deleteFile({ path, directory }).catch(() => undefined)
}

/** The file's `file://` address, for the iPhone's player (which plays files directly). */
export async function fileUri(path: string): Promise<string | null> {
  try {
    const { Filesystem, directory } = await fs()
    const { uri } = await Filesystem.getUri({ path, directory })
    await Filesystem.stat({ path, directory })
    return uri
  } catch {
    return null
  }
}
