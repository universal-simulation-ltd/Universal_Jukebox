// OPML: the file every podcast app reads and writes for "the shows I follow"
// (Overcast, Apple Podcasts, Pocket Casts). Import brings someone's shows
// over; export takes them away again, and is what a later sign-in can sync.

import { descendants, parseXml } from './xml'

export interface OpmlShow {
  feedUrl: string
  title?: string
}

/** Every outline with a feed address, in order, each address once. */
export function parseOpml(text: string): OpmlShow[] {
  const root = parseXml(text)
  if (!root || root.name.toLowerCase() !== 'opml') return []
  const seen = new Set<string>()
  const out: OpmlShow[] = []
  for (const outline of descendants(root, 'outline')) {
    const feedUrl = (outline.attrs.xmlUrl ?? outline.attrs.xmlurl ?? outline.attrs.url ?? '').trim()
    if (!/^https?:\/\//i.test(feedUrl) || seen.has(feedUrl)) continue
    // `url` is also used for a plain web page in some files; only take it from a feed-typed outline.
    if (!outline.attrs.xmlUrl && !outline.attrs.xmlurl && (outline.attrs.type ?? '').toLowerCase() !== 'rss') continue
    seen.add(feedUrl)
    const title = (outline.attrs.title ?? outline.attrs.text ?? '').trim()
    out.push(title ? { feedUrl, title } : { feedUrl })
  }
  return out
}

function attr(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

/** An OPML 2.0 file of these shows. `now` for the date line (tests pass a fixed one). */
export function buildOpml(shows: readonly OpmlShow[], now: Date = new Date()): string {
  const lines = shows.map((s) => {
    const title = attr(s.title?.trim() || s.feedUrl)
    return `    <outline type="rss" text="${title}" title="${title}" xmlUrl="${attr(s.feedUrl)}"/>`
  })
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<opml version="2.0">',
    '  <head>',
    '    <title>Universal Jukebox podcasts</title>',
    `    <dateCreated>${now.toUTCString()}</dateCreated>`,
    '  </head>',
    '  <body>',
    ...lines,
    '  </body>',
    '</opml>',
    '',
  ].join('\n')
}
