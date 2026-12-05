// The feeds as last fetched: each show's episodes, kept in IndexedDB so the
// Podcasts tab opens at once (and offline) and refreshes behind. A cache and
// nothing more: it can be lost at any time and is fetched again, which is why
// it is not in the library document (`library.ts`).

import type { FeedEpisode, FeedShow } from './rss'

export interface CachedFeed {
  feedUrl: string
  show: FeedShow
  episodes: FeedEpisode[]
  /** Epoch ms of the last good fetch. */
  fetchedAt: number
}

const DB = 'jukebox-podcasts'
const STORE = 'feeds'

let opening: Promise<IDBDatabase | null> | null = null
/** No IndexedDB (or it refused): the cache lives for this launch only. */
const memory = new Map<string, CachedFeed>()

function open(): Promise<IDBDatabase | null> {
  if (opening) return opening
  opening = new Promise((resolve) => {
    try {
      if (typeof indexedDB === 'undefined') return resolve(null)
      const req = indexedDB.open(DB, 1)
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: 'feedUrl' })
      }
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => resolve(null)
      req.onblocked = () => resolve(null)
    } catch {
      resolve(null)
    }
  })
  return opening
}

function run<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  return open().then(
    (db) =>
      new Promise((resolve) => {
        if (!db) return resolve(undefined)
        try {
          const tx = db.transaction(STORE, mode)
          const req = fn(tx.objectStore(STORE))
          tx.oncomplete = () => resolve(req ? req.result : undefined)
          tx.onerror = () => resolve(undefined)
          tx.onabort = () => resolve(undefined)
        } catch {
          resolve(undefined)
        }
      }),
  )
}

export async function loadFeeds(): Promise<CachedFeed[]> {
  const all = await run<CachedFeed[]>('readonly', (s) => s.getAll() as IDBRequest<CachedFeed[]>)
  if (!all) return [...memory.values()]
  return all.filter((f) => f && typeof f.feedUrl === 'string' && Array.isArray(f.episodes))
}

export async function saveFeed(feed: CachedFeed): Promise<void> {
  memory.set(feed.feedUrl, feed)
  await run('readwrite', (s) => s.put(feed))
}

export async function deleteFeeds(feedUrls: readonly string[]): Promise<void> {
  for (const url of feedUrls) memory.delete(url)
  await run('readwrite', (s) => {
    for (const url of feedUrls) s.delete(url)
  })
}
