// Podcast pictures kept on the phone (James, 2026-12-05: "The images
// sometimes disappear from going from a podcast to the list to now playing. I
// wonder if they need to be cached").
//
// Each show's (and episode's) picture is fetched once, made small (600 px, a
// fewer than 150 KB, where a feed's own is often 3000 px and several MB) and kept
// in IndexedDB. From then on it is drawn from an object URL, read into memory
// at launch, so it is there on the FIRST render of every screen: no network,
// no decoding a huge file mid-transition, nothing to fail on a bad signal.
//
// ⚠️ SYNCHRONOUS ONCE KNOWN. `artSrc` answers from memory at once: a picture
// that arrived a few frames late was a new element in the middle of a view
// transition, and Safari ends the transition (`lib/morph.ts`). Lists draw the
// pictures first, so they are cached before the player or show page opens.
//
// A cache and nothing more: lost at any time (it is fetched again), and not in
// the library document. The fetch goes to the picture's own host, natively in
// the phone app (most hosts send no CORS headers), and carries nothing about
// the person.

import { useEffect, useState } from 'react'
import { isNativeShell } from '../nativeFile'

// `-2`: the first copies were 600 px (2026-12-05).
const DB = 'jukebox-podcast-art-2'
const STORE = 'art'
/**
 * The longest side kept: the show page's sleeve is ~280 pt wide, 840 px on a
 * 3× screen (600 looked soft there).
 */
const SIDE = 900
/** Pictures kept; the oldest go first. */
const MAX = 600
/** Downloads at once. */
const PARALLEL = 4

interface Saved { url: string; blob: Blob; at: number }

/** Source address (https) → object URL of its small copy. */
const memory = new Map<string, string>()
const working = new Map<string, Promise<string | null>>()
/** Failed this launch: not tried again until then (the page uses the address itself). */
const failed = new Set<string>()
const listeners = new Set<() => void>()
const queue: (() => void)[] = []
let running = 0

/** iOS refuses plain http for pictures. */
export function https(url: string | null | undefined): string | null {
  const u = url?.trim()
  return u ? u.replace(/^http:\/\//i, 'https://') : null
}

let opening: Promise<IDBDatabase | null> | null = null
function open(): Promise<IDBDatabase | null> {
  if (opening) return opening
  opening = new Promise((resolve) => {
    try {
      if (typeof indexedDB === 'undefined') return resolve(null)
      const req = indexedDB.open(DB, 1)
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: 'url' })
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

let loading: Promise<void> | null = null
/** Reads every kept picture into memory. Once, early (`NativeApp`). */
export function initArtCache(): Promise<void> {
  if (loading) return loading
  loading = open().then(
    (db) =>
      new Promise<void>((resolve) => {
        if (!db || typeof URL === 'undefined' || !URL.createObjectURL) return resolve()
        try {
          const req = db.transaction(STORE, 'readonly').objectStore(STORE).getAll()
          req.onsuccess = () => {
            for (const row of (req.result ?? []) as Saved[]) {
              if (row?.url && row.blob && !memory.has(row.url)) memory.set(row.url, URL.createObjectURL(row.blob))
            }
            listeners.forEach((fn) => fn())
            resolve()
          }
          req.onerror = () => resolve()
        } catch {
          resolve()
        }
      }),
  )
  return loading
}

function save(row: Saved): void {
  void open().then((db) => {
    if (!db) return
    try {
      const store = db.transaction(STORE, 'readwrite').objectStore(STORE)
      store.put(row)
      const count = store.count()
      count.onsuccess = () => {
        const extra = count.result - MAX
        if (extra <= 0) return
        // The oldest go.
        const all = store.getAll()
        all.onsuccess = () => {
          ;(all.result as Saved[])
            .sort((a, b) => a.at - b.at)
            .slice(0, extra)
            .forEach((old) => store.delete(old.url))
        }
      }
    } catch {
      // A cache: nothing to do.
    }
  })
}

async function download(url: string): Promise<Blob | null> {
  if (isNativeShell()) {
    const { CapacitorHttp } = await import('@capacitor/core')
    const res = await CapacitorHttp.get({ url, responseType: 'blob', connectTimeout: 20_000, readTimeout: 20_000 })
    if (res.status >= 400 || res.status === 0 || typeof res.data !== 'string') return null
    const bytes = Uint8Array.from(atob(res.data), (c) => c.charCodeAt(0))
    return new Blob([bytes])
  }
  const res = await fetch(url, { mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer' })
  return res.ok ? res.blob() : null
}

/** The picture made small, as a JPEG; null if it isn't a picture. */
async function shrink(blob: Blob): Promise<Blob | null> {
  const src = URL.createObjectURL(blob)
  try {
    const img = new Image()
    img.decoding = 'async'
    img.src = src
    await img.decode()
    const w = img.naturalWidth
    const h = img.naturalHeight
    if (!w || !h) return null
    const scale = Math.min(1, SIDE / Math.max(w, h))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(w * scale))
    canvas.height = Math.max(1, Math.round(h * scale))
    const ctx = canvas.getContext('2d')
    if (!ctx) return null
    // A transparent picture on white, not on JPEG's black.
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
    return await new Promise<Blob | null>((resolve) => canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.85))
  } catch {
    return null
  } finally {
    URL.revokeObjectURL(src)
  }
}

function slot<T>(run: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const go = () => {
      running++
      run().then(resolve, reject).finally(() => {
        running--
        queue.shift()?.()
      })
    }
    if (running < PARALLEL) go()
    else queue.push(go)
  })
}

/** Fetches, shrinks and keeps `url`'s picture; its object URL, or null. */
export function cacheArt(raw: string | null | undefined): Promise<string | null> {
  const url = https(raw)
  if (!url || url.startsWith('blob:') || url.startsWith('data:')) return Promise.resolve(null)
  const known = memory.get(url)
  if (known) return Promise.resolve(known)
  if (failed.has(url)) return Promise.resolve(null)
  let job = working.get(url)
  if (job) return job
  job = (loading ?? initArtCache())
    .then(() => {
      const after = memory.get(url)
      if (after) return after
      return slot(async () => {
        const blob = await download(url).catch(() => null)
        const small = blob ? await shrink(blob) : null
        if (!small) {
          failed.add(url)
          return null
        }
        const object = URL.createObjectURL(small)
        memory.set(url, object)
        save({ url, blob: small, at: Date.now() })
        listeners.forEach((fn) => fn())
        return object
      })
    })
    .catch(() => null)
    .finally(() => working.delete(url))
  working.set(url, job)
  return job
}

/** The kept copy if there is one, else the address itself (https). */
export function artSrc(raw: string | null | undefined): string | null {
  const url = https(raw)
  return url ? memory.get(url) ?? url : null
}

/**
 * `artSrc`, kept current: the kept copy as soon as there is one, and the
 * picture is fetched for keeping the first time it is asked for.
 */
export function useArt(raw: string | null | undefined): string | null {
  const url = https(raw)
  const [, bump] = useState(0)
  useEffect(() => {
    if (!url || memory.has(url)) return
    let live = true
    const on = () => {
      if (live && memory.has(url)) bump((n) => n + 1)
    }
    listeners.add(on)
    void cacheArt(url)
    return () => {
      live = false
      listeners.delete(on)
    }
  }, [url])
  return url ? memory.get(url) ?? url : null
}
