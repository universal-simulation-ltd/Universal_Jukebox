// A podcast feed (RSS 2.0 with Apple's `itunes:` tags) read into a show and
// its episodes. Pure: text in, data out, nothing fetched (the Podcasts tab,
// `stores/podcastStore.ts`, does the fetching).
//
// Show notes are kept as PLAIN TEXT (`plainText`): a feed's HTML is a
// stranger's markup, and the app never puts it in the page as HTML.

import { parsePsc, type Chapter } from './chapters'
import { child, childrenNamed, parseXml, textOf, type XmlElement } from './xml'

export interface FeedShow {
  /** `showId(feedUrl)`: stable for as long as the feed's address is. */
  id: string
  feedUrl: string
  title: string
  author?: string
  description?: string
  artwork?: string
  link?: string
}

export interface FeedEpisode {
  /** `episodeId(feedUrl, guid or enclosure URL)`. */
  id: string
  feedUrl: string
  guid: string
  title: string
  /** The audio: the enclosure's URL. */
  url: string
  type?: string
  bytes?: number
  durationSec?: number
  /** Epoch ms. */
  published?: number
  /** Show notes, as plain text (at most `NOTES_MAX` characters). */
  notes?: string
  /** The episode's own picture, when it has one; otherwise the show's. */
  artwork?: string
  link?: string
  /** Chapters written into the feed (Podlove Simple Chapters). */
  chapters?: Chapter[]
  /** A Podcasting 2.0 chapters file, fetched when the player opens (`chapters.ts`). */
  chaptersUrl?: string
}

export interface ParsedFeed {
  show: FeedShow
  episodes: FeedEpisode[]
}

/** Kept per show: the newest this many. A twenty-year back catalogue is not needed on a phone. */
export const EPISODES_MAX = 300
/**
 * Show notes longer than this are cut (with an ellipsis). 4000 until
 * 2026-12-19, which cut real notes short (James: "show notes get cut when too
 * long"); 20000 keeps nearly every show's whole and is still small beside the
 * feed cache's 300 episodes.
 */
export const NOTES_MAX = 20000

export class FeedError extends Error {
  constructor(public readonly kind: 'not-a-feed' | 'no-episodes') {
    super(kind)
  }
}

/** FNV-1a, 32 bits, from a chosen start. */
function fnv(text: string, seed: number): number {
  let h = seed >>> 0
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h >>> 0
}

/** A short id for any text: two FNV-1a passes, base 36. Stable across versions; never change it. */
export function shortHash(text: string): string {
  return fnv(text, 0x811c9dc5).toString(36) + fnv(text, 0x050c5d1f).toString(36)
}

export function showId(feedUrl: string): string {
  return `s${shortHash(feedUrl.trim())}`
}

export function episodeId(feedUrl: string, key: string): string {
  return `e${shortHash(`${feedUrl.trim()}\n${key.trim()}`)}`
}

/** `1:02:03`, `62:03`, `3723`, `3723.5` → seconds. Anything else → undefined. */
export function parseDuration(raw: string | undefined): number | undefined {
  const text = (raw ?? '').trim()
  if (!text) return undefined
  if (/^\d+(\.\d+)?$/.test(text)) {
    const sec = Number(text)
    return sec > 0 ? Math.round(sec) : undefined
  }
  const parts = text.split(':')
  if (parts.length < 2 || parts.length > 3 || parts.some((p) => !/^\d+(\.\d+)?$/.test(p.trim()))) return undefined
  const sec = parts.reduce((total, p) => total * 60 + Number(p), 0)
  return sec > 0 ? Math.round(sec) : undefined
}

/** An RFC 822 date (`Tue, 03 Jun 2025 09:00:00 +0000`) or ISO date → epoch ms. */
export function parseDate(raw: string | undefined): number | undefined {
  const text = (raw ?? '').trim()
  if (!text) return undefined
  let ms = Date.parse(text)
  if (Number.isNaN(ms)) {
    // Some feeds write a zone name `Date` does not know (`BST`, `CEST`): drop it.
    ms = Date.parse(text.replace(/\s+[A-Z]{2,5}$/, ' +0000'))
  }
  return Number.isNaN(ms) ? undefined : ms
}

/**
 * HTML show notes as plain text: paragraphs and line breaks kept as new lines,
 * every tag dropped, entities decoded, runs of space folded. Script and style
 * blocks go entirely.
 */
export function plainText(html: string, max = NOTES_MAX): string {
  let text = html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6]|blockquote|tr)>/gi, '\n')
    .replace(/<li[^>]*>/gi, '• ')
    .replace(/<[^>]+>/g, '')
  // The HTML was escaped once in the XML (and decoded by the reader); decode
  // what the HTML itself escaped.
  text = text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, d: string) => safeChar(Number(d)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h: string) => safeChar(parseInt(h, 16)))
    .replace(/&rsquo;/gi, '’')
    .replace(/&lsquo;/gi, '‘')
    .replace(/&rdquo;/gi, '”')
    .replace(/&ldquo;/gi, '“')
    .replace(/&hellip;/gi, '…')
  text = text
    .split('\n')
    .map((line) => line.replace(/[ \t\u00a0]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text
}

function safeChar(code: number): string {
  try {
    return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ''
  } catch {
    return ''
  }
}

function imageOf(el: XmlElement): string | undefined {
  const itunes = child(el, 'itunes:image')?.attrs.href
  if (itunes) return itunes.trim()
  const rssImage = child(el, 'image')
  const url = rssImage ? textOf(child(rssImage, 'url')) || rssImage.attrs.href : ''
  if (url) return url.trim()
  const thumb = child(el, 'media:thumbnail')?.attrs.url
  if (thumb?.trim()) return thumb.trim()
  // ⚠️ Only a media:content that IS a picture. Many feeds (the BBC's) list the
  // episode's MP3 there, and taken as artwork it drew a broken image on the
  // record (2026-12-05, The Archers).
  const picture = childrenNamed(el, 'media:content').find((m) => {
    const type = (m.attrs.type ?? '').toLowerCase()
    return (m.attrs.medium ?? '').toLowerCase() === 'image' || type.startsWith('image/')
  })
  return picture?.attrs.url?.trim() || undefined
}

function absolute(url: string, base: string): string {
  try {
    return new URL(url, base).toString()
  } catch {
    return url
  }
}

/**
 * A feed's text as a show and its episodes, newest first. Episodes with no
 * audio (no enclosure, or one that is not sound) are left out.
 * Throws `FeedError('not-a-feed')` for anything that is not RSS.
 */
export function parseFeed(xml: string, feedUrl: string): ParsedFeed {
  const root = parseXml(xml)
  if (!root || root.name.toLowerCase() !== 'rss') throw new FeedError('not-a-feed')
  const channel = child(root, 'channel')
  if (!channel) throw new FeedError('not-a-feed')

  const showArt = imageOf(channel)
  const show: FeedShow = {
    id: showId(feedUrl),
    feedUrl,
    title: textOf(child(channel, 'title')) || feedUrl,
    author: textOf(child(channel, 'itunes:author', 'author', 'managingEditor')) || undefined,
    description: plainText(textOf(child(channel, 'itunes:summary', 'description')), 1200) || undefined,
    artwork: showArt ? absolute(showArt, feedUrl) : undefined,
    link: textOf(child(channel, 'link')) || undefined,
  }

  const seen = new Set<string>()
  const episodes: FeedEpisode[] = []
  for (const item of childrenNamed(channel, 'item')) {
    const enclosure = child(item, 'enclosure')
    const rawUrl = enclosure?.attrs.url?.trim()
    if (!rawUrl) continue
    const type = enclosure?.attrs.type?.trim().toLowerCase() || undefined
    if (type && !type.startsWith('audio/') && type !== 'application/octet-stream' && !type.includes('mpeg') && !type.startsWith('video/')) continue
    const url = absolute(rawUrl, feedUrl)
    const guid = textOf(child(item, 'guid')) || url
    const id = episodeId(feedUrl, guid)
    if (seen.has(id)) continue
    seen.add(id)
    const bytes = Number(enclosure?.attrs.length)
    const notesHtml = textOf(child(item, 'content:encoded')) || textOf(child(item, 'description')) || textOf(child(item, 'itunes:summary'))
    const art = imageOf(item)
    episodes.push({
      id,
      feedUrl,
      guid,
      title: textOf(child(item, 'title', 'itunes:title')) || url.split('/').pop() || url,
      url,
      type,
      bytes: Number.isFinite(bytes) && bytes > 0 ? bytes : undefined,
      durationSec: parseDuration(textOf(child(item, 'itunes:duration'))),
      published: parseDate(textOf(child(item, 'pubDate', 'dc:date'))),
      notes: notesHtml ? plainText(notesHtml) || undefined : undefined,
      artwork: art ? absolute(art, feedUrl) : undefined,
      link: textOf(child(item, 'link')) || undefined,
      chapters: parsePsc(item),
      chaptersUrl: chaptersFile(item, feedUrl),
    })
  }
  episodes.sort((a, b) => (b.published ?? 0) - (a.published ?? 0))
  return { show, episodes: episodes.slice(0, EPISODES_MAX) }
}

/** `<podcast:chapters url type="application/json+chapters">`, as an https address. */
function chaptersFile(item: XmlElement, feedUrl: string): string | undefined {
  const el = child(item, 'podcast:chapters')
  const url = el?.attrs.url?.trim()
  if (!url) return undefined
  const type = el?.attrs.type?.toLowerCase() ?? ''
  if (type && !type.includes('json')) return undefined
  try {
    return absolute(url, feedUrl)
  } catch {
    return undefined
  }
}
