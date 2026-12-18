// Fetching a feed or a search: the ONLY network requests the Podcasts tab
// makes, to the feed's own host and to Apple's search. No cookies, no account,
// nothing about the person.
// The Audiobooks tab asks through here too, of the Internet Archive only
// (`lib/audiobooks/archive.ts`).
//
// ⚠️ IN THE PHONE APP, NATIVE HTTP. Feeds live on thousands of hosts and most
// send no CORS headers, so the WebView's `fetch` could not read them. Capacitor's
// own `CapacitorHttp` (built into @capacitor/core) makes the request natively,
// where CORS does not apply. In a browser (`npm run dev` with `?app`) plain
// `fetch` is all there is, and a feed that refuses it gets a clear message
// (`NetError('blocked')`) rather than a silent failure.

import { isNativeShell } from '../nativeFile'

export type NetErrorKind = 'offline' | 'blocked' | 'http' | 'empty'

export class NetError extends Error {
  constructor(public readonly kind: NetErrorKind, public readonly status?: number) {
    super(status ? `${kind} ${status}` : kind)
  }
}

const TIMEOUT_MS = 20_000

async function nativeGet(url: string, responseType: 'text' | 'json'): Promise<unknown> {
  const { CapacitorHttp } = await import('@capacitor/core')
  let res
  try {
    res = await CapacitorHttp.get({ url, responseType, connectTimeout: TIMEOUT_MS, readTimeout: TIMEOUT_MS, headers: { Accept: responseType === 'json' ? 'application/json' : 'application/rss+xml, application/xml, text/xml, */*' } })
  } catch {
    throw new NetError('offline')
  }
  if (res.status >= 400 || res.status === 0) throw new NetError('http', res.status)
  return res.data
}

async function webGet(url: string, responseType: 'text' | 'json'): Promise<unknown> {
  let res: Response
  const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null
  const timer = ctl ? setTimeout(() => ctl.abort(), TIMEOUT_MS) : null
  try {
    res = await fetch(url, { signal: ctl?.signal, credentials: 'omit', referrerPolicy: 'no-referrer' })
  } catch {
    // A browser says nothing more than "TypeError" for both; offline is the one it can tell.
    throw new NetError(typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'blocked')
  } finally {
    if (timer) clearTimeout(timer)
  }
  if (!res.ok) throw new NetError('http', res.status)
  return responseType === 'json' ? res.json() : res.text()
}

/** http:// addresses tried as https:// first: iOS refuses plain http for anything but media. */
function candidates(url: string): string[] {
  return /^http:\/\//i.test(url) ? [url.replace(/^http:/i, 'https:'), url] : [url]
}

async function get(url: string, responseType: 'text' | 'json'): Promise<unknown> {
  let last: unknown = null
  for (const candidate of candidates(url)) {
    try {
      return isNativeShell() ? await nativeGet(candidate, responseType) : await webGet(candidate, responseType)
    } catch (error) {
      last = error
    }
  }
  throw last instanceof NetError ? last : new NetError('offline')
}

/** A feed (or an OPML file) as text. */
export async function getText(url: string): Promise<string> {
  const data = await get(url, 'text')
  const text = typeof data === 'string' ? data : data == null ? '' : JSON.stringify(data)
  if (!text.trim()) throw new NetError('empty')
  return text
}

/** A JSON answer (Apple's search), parsed. */
export async function getJson(url: string): Promise<unknown> {
  const data = await get(url, 'json')
  if (typeof data === 'string') {
    try {
      return JSON.parse(data)
    } catch {
      throw new NetError('empty')
    }
  }
  return data
}
