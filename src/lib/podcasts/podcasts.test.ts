import { describe, expect, it } from 'vitest'
import { FeedError, episodeId, parseDate, parseDuration, parseFeed, plainText, showId } from './rss'
import { buildOpml, parseOpml } from './opml'
import { appleLookupUrl, appleSearchUrl, appleTopUrls, countryOf, looksLikeFeedUrl, normaliseFeedUrl, parseAppleSearch, parseAppleTop, pickSuggestions } from './search'
import { SPEEDS, clampSpeed, formatSpeed, nextSpeed } from './speed'
import {
  LIBRARY_VERSION,
  emptyLibrary,
  carryProgress,
  follow,
  isMembersFeed,
  sameShow,
  withoutTwins,
  fractionPlayed,
  isPlayed,
  isUnplayed,
  markPlayed,
  moveInQueue,
  newCount,
  nextInQueue,
  queueLast,
  queueNext,
  readLibrary,
  resumeAt,
  savePosition,
  setCurrent,
  setPinned,
  shownOrder,
  unfollow,
  unplayedCount,
  unqueue,
  type EpisodeRef,
} from './library'
import { decodeEntities, parseXml } from './xml'
import { chapterAt, chaptersFromNotes, linkTimes, parseClock, parseJsonChapters } from './chapters'
import { levelOf, routeFromHash } from '../route'

const FEED = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE rss>
<rss version="2.0" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd" xmlns:content="http://purl.org/rss/1.0/modules/content/">
  <channel>
    <title>The Example &amp; Friends Show</title>
    <link>https://example.com/show</link>
    <itunes:author>Sam Host</itunes:author>
    <itunes:image href="https://example.com/art.jpg"/>
    <description><![CDATA[<p>A show about <b>examples</b>.</p>]]></description>
    <item>
      <title>Episode 1: The Start</title>
      <guid isPermaLink="false">ep-1</guid>
      <pubDate>Mon, 02 Jun 2025 09:00:00 +0000</pubDate>
      <enclosure url="https://cdn.example.com/1.mp3" length="12345678" type="audio/mpeg"/>
      <itunes:duration>1:02:03</itunes:duration>
      <description>&lt;p&gt;First line&lt;br/&gt;second line&lt;/p&gt;&lt;script&gt;alert(1)&lt;/script&gt;&lt;ul&gt;&lt;li&gt;one&lt;/li&gt;&lt;/ul&gt;</description>
    </item>
    <item>
      <title>Episode 2</title>
      <guid>ep-2</guid>
      <pubDate>Tue, 03 Jun 2025 09:00:00 GMT</pubDate>
      <enclosure url="/2.m4a" type="audio/x-m4a"/>
      <itunes:duration>3600</itunes:duration>
      <itunes:image href="https://example.com/ep2.jpg"/>
      <content:encoded><![CDATA[<p>Notes &amp; links: it&rsquo;s here.</p>]]></content:encoded>
    </item>
    <item>
      <title>A blog post, no audio</title>
      <guid>post</guid>
    </item>
    <item>
      <title>Duplicate of 2</title>
      <guid>ep-2</guid>
      <enclosure url="https://cdn.example.com/2b.mp3" type="audio/mpeg"/>
    </item>
  </channel>
</rss>`

const FEED_URL = 'https://feeds.example.com/show.xml'

describe('the XML reader', () => {
  it('reads elements, attributes, CDATA and entities', () => {
    const root = parseXml('<a x="1 &amp; 2"><b>t&lt;x&gt; &#8217;s &#x41;</b><c/><![CDATA[<raw>]]></a>')!
    expect(root.name).toBe('a')
    expect(root.attrs.x).toBe('1 & 2')
    expect(root.children[0]).toEqual({ name: 'b', attrs: {}, children: ['t<x> ’s A'] })
    expect(root.children[2]).toBe('<raw>')
  })

  it('shrugs at broken markup instead of throwing', () => {
    expect(parseXml('')).toBeNull()
    expect(parseXml('<a><b>unclosed</a>')?.name).toBe('a')
    expect(decodeEntities('&bogus; &#xZZ;')).toBe('&bogus; &#xZZ;')
  })
})

describe('reading a podcast feed', () => {
  const { show, episodes } = parseFeed(FEED, FEED_URL)

  it('reads the show', () => {
    expect(show).toMatchObject({
      id: showId(FEED_URL),
      feedUrl: FEED_URL,
      title: 'The Example & Friends Show',
      author: 'Sam Host',
      artwork: 'https://example.com/art.jpg',
      description: 'A show about examples.',
    })
  })

  it('keeps only episodes with audio, once each, newest first', () => {
    expect(episodes.map((e) => e.guid)).toEqual(['ep-2', 'ep-1'])
  })

  it('reads an episode: enclosure, length, duration, date, id', () => {
    const one = episodes[1]
    expect(one).toMatchObject({
      id: episodeId(FEED_URL, 'ep-1'),
      title: 'Episode 1: The Start',
      url: 'https://cdn.example.com/1.mp3',
      type: 'audio/mpeg',
      bytes: 12345678,
      durationSec: 3723,
      published: Date.UTC(2025, 5, 2, 9),
    })
    // A relative enclosure is made absolute against the feed.
    expect(episodes[0].url).toBe('https://feeds.example.com/2.m4a')
    expect(episodes[0].artwork).toBe('https://example.com/ep2.jpg')
  })

  it('turns show notes into plain text, never markup', () => {
    expect(episodes[1].notes).toBe('First line\nsecond line\n• one')
    expect(episodes[0].notes).toBe('Notes & links: it’s here.')
  })

  it('refuses something that is not a feed', () => {
    expect(() => parseFeed('<html><body>hi</body></html>', FEED_URL)).toThrow(FeedError)
    expect(() => parseFeed('not xml at all', FEED_URL)).toThrow(FeedError)
  })

  it('reads the shapes durations and dates come in', () => {
    expect(parseDuration('45:30')).toBe(2730)
    expect(parseDuration('1:00:00')).toBe(3600)
    expect(parseDuration('125.6')).toBe(126)
    expect(parseDuration('')).toBeUndefined()
    expect(parseDuration('about an hour')).toBeUndefined()
    expect(parseDate('Wed, 04 Jun 2025 10:00:00 BST')).toBe(Date.UTC(2025, 5, 4, 10))
    expect(parseDate('2025-06-04T10:00:00Z')).toBe(Date.UTC(2025, 5, 4, 10))
    expect(parseDate('nonsense')).toBeUndefined()
  })

  it('cuts very long notes', () => {
    expect(plainText('x'.repeat(50), 10)).toBe('xxxxxxxxx…')
  })

  it('gives stable ids', () => {
    expect(episodeId(FEED_URL, 'ep-1')).toBe(episodeId(` ${FEED_URL} `, 'ep-1'))
    expect(episodeId(FEED_URL, 'ep-1')).not.toBe(episodeId(FEED_URL, 'ep-2'))
    expect(showId(FEED_URL)).toMatch(/^s[0-9a-z]+$/)
  })
})

describe('OPML', () => {
  it('reads the shows from an Overcast-style export, nested or not', () => {
    const text = `<?xml version="1.0"?><opml version="1.0"><head><title>Overcast</title></head><body>
      <outline text="feeds">
        <outline type="rss" text="Show A" title="Show A" xmlUrl="https://a.example/feed" htmlUrl="https://a.example"/>
        <outline type="rss" text="Show B &amp; Co" xmlUrl="https://b.example/rss"/>
        <outline type="rss" text="Again" xmlUrl="https://a.example/feed"/>
        <outline type="link" text="A page" url="https://not-a-feed.example"/>
      </outline></body></opml>`
    expect(parseOpml(text)).toEqual([
      { feedUrl: 'https://a.example/feed', title: 'Show A' },
      { feedUrl: 'https://b.example/rss', title: 'Show B & Co' },
    ])
    expect(parseOpml('<rss/>')).toEqual([])
  })

  it('writes a file that reads back the same', () => {
    const shows = [{ feedUrl: 'https://a.example/feed?x=1&y=2', title: 'Quotes "and" <brackets>' }, { feedUrl: 'https://b.example/rss' }]
    const text = buildOpml(shows, new Date(Date.UTC(2026, 0, 1)))
    expect(text).toContain('<dateCreated>Thu, 01 Jan 2026 00:00:00 GMT</dateCreated>')
    expect(parseOpml(text)).toEqual([shows[0], { feedUrl: 'https://b.example/rss', title: 'https://b.example/rss' }])
  })
})

describe('finding shows', () => {
  it('builds the Apple search address', () => {
    const url = new URL(appleSearchUrl(' the daily ', 'gb'))
    expect(url.origin + url.pathname).toBe('https://itunes.apple.com/search')
    expect(url.searchParams.get('media')).toBe('podcast')
    expect(url.searchParams.get('entity')).toBe('podcast')
    expect(url.searchParams.get('term')).toBe('the daily')
    expect(url.searchParams.get('country')).toBe('GB')
    expect(new URL(appleSearchUrl('x')).searchParams.has('country')).toBe(false)
    expect(countryOf('en-GB')).toBe('GB')
    expect(countryOf('pt_BR')).toBe('BR')
    expect(countryOf('fr')).toBeUndefined()
  })

  it('reads Apple’s answer, keeping shows with a feed', () => {
    const found = parseAppleSearch({
      resultCount: 3,
      results: [
        { collectionId: 1, collectionName: 'One', artistName: 'Host', feedUrl: 'https://one.example/feed', artworkUrl600: 'https://img/600.jpg', primaryGenreName: 'News' },
        { collectionId: 2, collectionName: 'No feed' },
        { collectionId: 3, collectionName: 'Same feed', feedUrl: 'https://one.example/feed' },
      ],
    })
    expect(found).toEqual([{ collectionId: 1, title: 'One', author: 'Host', feedUrl: 'https://one.example/feed', artwork: 'https://img/600.jpg', genre: 'News' }])
    expect(parseAppleSearch('{"results":[]}')).toEqual([])
    expect(parseAppleSearch('not json')).toEqual([])
  })

  it('tells a pasted feed address from search words', () => {
    expect(looksLikeFeedUrl('https://feeds.example.com/x.xml')).toBe(true)
    expect(looksLikeFeedUrl('feeds.example.com/x')).toBe(true)
    expect(looksLikeFeedUrl('the rest is history')).toBe(false)
    expect(normaliseFeedUrl('feed://x.example/rss')).toBe('https://x.example/rss')
    expect(normaliseFeedUrl('x.example/rss')).toBe('https://x.example/rss')
  })
})

describe('playback speed', () => {
  it('stays between 0.8× and 3×, 1× when unknown', () => {
    expect(clampSpeed(undefined)).toBe(1)
    expect(clampSpeed('2')).toBe(2)
    expect(clampSpeed(0.2)).toBe(0.8)
    expect(clampSpeed(9)).toBe(3)
    expect(clampSpeed(1.234)).toBe(1.23)
    expect(SPEEDS[0]).toBe(0.8)
    expect(SPEEDS[SPEEDS.length - 1]).toBe(3)
  })

  it('steps up and wraps round', () => {
    expect(nextSpeed(1)).toBe(1.1)
    expect(nextSpeed(1.15)).toBe(1.2)
    expect(nextSpeed(3)).toBe(0.8)
  })

  it('is written in the language’s number style', () => {
    expect(formatSpeed(1.5, 'en-GB')).toBe('1.5×')
    expect(formatSpeed(1.5, 'de')).toBe('1,5×')
  })
})

const ref = (id: string, extra: Partial<EpisodeRef> = {}): EpisodeRef => ({ id, feedUrl: FEED_URL, showTitle: 'Show', title: `Episode ${id}`, url: `https://cdn/${id}.mp3`, ...extra })

describe('the podcast library document', () => {
  it('reads anything as a whole, versioned library', () => {
    expect(readLibrary(undefined)).toEqual(emptyLibrary())
    expect(readLibrary('not json')).toEqual(emptyLibrary())
    expect(readLibrary([1, 2])).toEqual(emptyLibrary())
    const lib = readLibrary({
      version: 99,
      shows: [{ id: 's1', feedUrl: 'https://a/feed', title: 'A', followedAt: 5 }, { id: 's1', feedUrl: 'https://a/feed' }, { nonsense: true }],
      progress: { e1: { sec: 12.5, durationSec: 100, at: 3 }, e2: 'broken' },
      queue: [ref('q1'), { id: 'bad' }, ref('q1'), ref('now')],
      current: ref('now'),
      updatedAt: 7,
      extra: 'ignored',
    })
    expect(lib.version).toBe(LIBRARY_VERSION)
    expect(lib.shows).toEqual([{ id: 's1', feedUrl: 'https://a/feed', title: 'A', followedAt: 5 }])
    expect(lib.progress).toEqual({ e1: { sec: 12.5, durationSec: 100, at: 3 } })
    // Each episode once, and never the one on now.
    expect(lib.queue.map((q) => q.id)).toEqual(['q1'])
    expect(lib.current?.id).toBe('now')
    // What it writes reads back the same.
    expect(readLibrary(JSON.stringify(lib))).toEqual(lib)
  })

  it('follows (newest at the top, once) and unfollows', () => {
    let lib = follow(emptyLibrary(), { id: 'a', feedUrl: 'https://a', title: 'A' }, 10)
    lib = follow(lib, { id: 'b', feedUrl: 'https://b', title: 'B' }, 20)
    lib = follow(lib, { id: 'a', feedUrl: 'https://a', title: 'A renamed' }, 30)
    expect(lib.shows.map((s) => [s.title, s.followedAt])).toEqual([['B', 20], ['A renamed', 10]])
    expect(lib.updatedAt).toBe(30)
    expect(unfollow(lib, ['https://b'], 40).shows.map((s) => s.id)).toEqual(['a'])
  })

  it('remembers where you are, and marks played near the end', () => {
    let lib = savePosition(emptyLibrary(), 'e', 600, 3600, 1)
    expect(lib.progress.e).toEqual({ sec: 600, durationSec: 3600, at: 1 })
    // A tiny move is not a write.
    expect(savePosition(lib, 'e', 600.4, 3600, 2)).toBe(lib)
    expect(resumeAt(lib.progress.e)).toBe(597)
    expect(fractionPlayed(lib.progress.e)).toBeCloseTo(600 / 3600)
    lib = savePosition(lib, 'e', 3590, 3600, 3)
    expect(isPlayed(lib, 'e')).toBe(true)
    expect(resumeAt(lib.progress.e)).toBe(0)
    expect(fractionPlayed(lib.progress.e)).toBe(1)
    lib = markPlayed(lib, ['e'], false, 4)
    // Unplayed is a change of its own (it has to beat an older "played" from
    // another device): back to the start, not forgotten.
    expect(lib.progress.e).toEqual({ sec: 0, durationSec: 3600, at: 4 })
    expect(isPlayed(lib, 'e')).toBe(false)
    expect(resumeAt(lib.progress.e)).toBe(0)
    expect(fractionPlayed(lib.progress.e)).toBe(0)
    expect(resumeAt(undefined)).toBe(0)
  })

  it('keeps Up Next: next, last, move, remove, and the one on now never in it', () => {
    let lib = setCurrent(emptyLibrary(), ref('now'), 1)
    lib = queueLast(lib, ref('a'), 2)
    lib = queueLast(lib, ref('b'), 3)
    lib = queueNext(lib, ref('c'), 4)
    expect(lib.queue.map((q) => q.id)).toEqual(['c', 'a', 'b'])
    expect(queueNext(lib, ref('now'), 5)).toBe(lib)
    lib = queueNext(lib, ref('b'), 6)
    expect(lib.queue.map((q) => q.id)).toEqual(['b', 'c', 'a'])
    lib = moveInQueue(lib, 'b', 2, 7)
    expect(lib.queue.map((q) => q.id)).toEqual(['c', 'a', 'b'])
    lib = unqueue(lib, ['a'], 8)
    expect(lib.queue.map((q) => q.id)).toEqual(['c', 'b'])
    // Playing a queued one takes it out of the queue.
    lib = setCurrent(lib, ref('b'), 9)
    expect(lib.current?.id).toBe('b')
    expect(lib.queue.map((q) => q.id)).toEqual(['c'])
    // Marking played takes it out too, and the next skips played ones.
    lib = queueLast(lib, ref('d'), 10)
    lib = markPlayed(lib, ['c'], true, 11)
    expect(nextInQueue(lib)?.id).toBe('d')
  })

  it('counts new and unplayed episodes', () => {
    let lib = follow(emptyLibrary(), { id: 's', feedUrl: FEED_URL, title: 'S', seenUpTo: 100 }, 50)
    const show = lib.shows[0]
    const eps = [{ id: 'x', published: 300 }, { id: 'y', published: 200 }, { id: 'z', published: 50 }]
    expect(newCount(lib, show, eps)).toBe(2)
    lib = markPlayed(lib, ['x'], true, 60)
    expect(newCount(lib, show, eps)).toBe(1)
    // Followed at 50: z (published 50) is the back catalogue, y is new.
    expect(unplayedCount(lib, show, eps)).toBe(1)
    expect(unplayedCount(lib, undefined, eps)).toBe(2)
  })

  it('counts only episodes since following as unplayed, unless started or queued', () => {
    let lib = follow(emptyLibrary(), { id: 's', feedUrl: FEED_URL, title: 'S' }, 1000)
    const show = lib.shows[0]
    const old = { id: 'old', published: 500 }
    const older = { id: 'older', published: 400 }
    const fresh = { id: 'fresh', published: 2000 }
    expect([old, older, fresh].map((e) => isUnplayed(lib, show, e))).toEqual([false, false, true])
    lib = savePosition(lib, 'old', 120, 3600, 1100)
    expect(isUnplayed(lib, show, old)).toBe(true)
    lib = queueLast(lib, { id: 'older', feedUrl: FEED_URL, showTitle: 'S', title: 'Older', url: 'https://x.test/o.mp3', published: 400 }, 1200)
    expect(isUnplayed(lib, show, older)).toBe(true)
    lib = markPlayed(lib, ['fresh'], true, 1300)
    expect(isUnplayed(lib, show, fresh)).toBe(false)
  })
})

describe('the Podcasts tab’s pages', () => {
  it('reads and ranks its addresses', () => {
    expect(routeFromHash('#/podcasts')).toEqual({ view: 'podcasts' })
    expect(routeFromHash('#/podcasts/find')).toEqual({ view: 'podcasts', pod: 'find' })
    expect(routeFromHash('#/podcasts/show/s1a%2Fb')).toEqual({ view: 'podcasts', pod: 'show', showId: 's1a/b' })
    expect(routeFromHash('#/podcasts/nonsense')).toEqual({ view: 'podcasts' })
    expect(levelOf('#/podcasts')).toBe(0)
    expect(levelOf('#/podcasts/show/x')).toBe(1)
    expect(levelOf('#/podcasts/upnext')).toBeGreaterThan(levelOf('#/podcasts/show/x'))
    expect(levelOf('#/podcasts/playing')).toBe(2)
  })
})

describe('chapters', () => {
  it('reads clock times', () => {
    expect(parseClock('1:02:03')).toBe(3723)
    expect(parseClock('02:03')).toBe(123)
    expect(parseClock('2:03.5')).toBe(123.5)
    expect(parseClock('90.5')).toBe(90.5)
    expect(parseClock('1:75')).toBeNull()
    expect(parseClock('soon')).toBeNull()
  })

  it('links the times written in show notes, not times of day or past the end', () => {
    const pieces = linkTimes('00:00 Intro\n(12:34) The dodo\nLive at 10:30pm, and 1:02:03 later', 3600)
    const times = pieces.filter((p) => typeof p !== 'string')
    expect(times).toEqual([{ sec: 0, text: '00:00' }, { sec: 754, text: '12:34' }])
    expect(pieces.map((p) => (typeof p === 'string' ? p : p.text)).join('')).toBe('00:00 Intro\n(12:34) The dodo\nLive at 10:30pm, and 1:02:03 later')
  })

  it('reads Podlove chapters from the feed and a chapters file address', () => {
    const xml = `<rss xmlns:psc="http://podlove.org/simple-chapters" xmlns:podcast="https://podcastindex.org/namespace/1.0"><channel><title>S</title>
      <item><title>E</title><guid>g</guid><enclosure url="https://x.test/e.mp3" type="audio/mpeg"/>
        <psc:chapters version="1.2"><psc:chapter start="00:10:00.000" title="Two"/><psc:chapter start="0" title="One"/></psc:chapters>
        <podcast:chapters url="/c.json" type="application/json+chapters"/></item></channel></rss>`
    const ep = parseFeed(xml, 'https://x.test/feed').episodes[0]
    expect(ep.chapters).toEqual([{ start: 0, title: 'One' }, { start: 600, title: 'Two' }])
    expect(ep.chaptersUrl).toBe('https://x.test/c.json')
  })

  it('reads a Podcasting 2.0 chapters file, skipping picture-only chapters', () => {
    const list = parseJsonChapters({ version: '1.2.0', chapters: [{ startTime: 95, title: 'B' }, { startTime: 0, title: 'A' }, { startTime: 120, title: 'pic', toc: false }, { title: 'no time' }] })
    expect(list).toEqual([{ start: 0, title: 'A' }, { start: 95, title: 'B' }])
    expect(parseJsonChapters(null)).toEqual([])
    expect(chapterAt(list, 50)).toBe(0)
    expect(chapterAt(list, 95)).toBe(1)
    expect(chapterAt([{ start: 5, title: 'x' }], 1)).toBe(-1)
  })
})

describe('chapters written in the notes', () => {
  it('makes a list from lines that start or end with a time, not a time mid-sentence', () => {
    const notes = 'Guest bio here.\n00:00:00 Dr. Larry Cahill\n(00:02:28) – Sponsors\n00:08:29: Memory & Sex\nWhy it matters (14:18)\nAt 10:30 we spoke'
    expect(chaptersFromNotes(notes, 7000)).toEqual([
      { start: 0, title: 'Dr. Larry Cahill' },
      { start: 148, title: 'Sponsors' },
      { start: 509, title: 'Memory & Sex' },
      { start: 858, title: 'Why it matters' },
    ])
  })
  it('needs three', () => {
    expect(chaptersFromNotes('00:00 Intro\n05:00 End')).toEqual([])
    expect(chaptersFromNotes(undefined)).toEqual([])
  })
})

describe('suggestions from Apple’s chart', () => {
  const chart = { feed: { results: [
    { id: '1', name: 'The Rest Is History', artistName: 'Goalhanger', artworkUrl100: 'https://is1.mzstatic.com/a/100x100bb.jpg' },
    { id: '2', name: 'Huberman Lab', artistName: 'Scicomm Media' },
    { id: 'x', name: 'Broken' },
    { id: '3', name: '' },
    { id: '4', name: 'Desert Island Discs' },
  ] } }
  it('reads the chart, with bigger artwork', () => {
    const shows = parseAppleTop(chart)
    expect(shows.map((s) => s.id)).toEqual([1, 2, 4])
    expect(shows[0].artwork).toBe('https://is1.mzstatic.com/a/400x400bb.jpg')
    expect(parseAppleTop('nope')).toEqual([])
    expect(appleTopUrls('GB')).toEqual(['https://itunes.apple.com/gb/rss/toppodcasts/limit=50/json', 'https://rss.marketingtools.apple.com/api/v2/gb/podcasts/top/50/podcasts.json'])
    expect(appleLookupUrl(2, 'gb')).toBe('https://itunes.apple.com/lookup?id=2&entity=podcast&country=GB')
  })
  it('reads the older chart feed too', () => {
    const old = { feed: { entry: [
      { 'im:name': { label: 'The News Agents' }, 'im:artist': { label: 'Global' }, 'im:image': [{ label: 'https://is1-ssl.mzstatic.com/a.jpg/55x55bb.png' }, { label: 'https://is1-ssl.mzstatic.com/a.jpg/170x170bb.png' }], id: { label: 'https://podcasts.apple.com/x', attributes: { 'im:id': '1640878689' } } },
      { 'im:name': { label: 'No id' }, id: { label: 'x' } },
    ] } }
    expect(parseAppleTop(old)).toEqual([{ id: 1640878689, title: 'The News Agents', author: 'Global', artwork: 'https://is1-ssl.mzstatic.com/a.jpg/400x400bb.png' }])
  })
  it('picks at random, leaving out shows already followed', () => {
    const shows = parseAppleTop(chart)
    const picked = pickSuggestions(shows, new Set(['the rest is history']), 5, () => 0)
    expect(picked.map((s) => s.title).sort()).toEqual(['Desert Island Discs', 'Huberman Lab'])
  })
})

describe('episode artwork', () => {
  it('never takes an MP3 in media:content for the picture', () => {
    const xml = `<rss xmlns:media="http://search.yahoo.com/mrss/" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd"><channel><title>S</title><itunes:image href="https://x.test/show.jpg"/>
      <item><title>A</title><guid>a</guid><enclosure url="https://x.test/a.mp3" type="audio/mpeg"/><media:content url="https://x.test/a.mp3" type="audio/mpeg" medium="audio"/></item>
      <item><title>B</title><guid>b</guid><enclosure url="https://x.test/b.mp3" type="audio/mpeg"/><media:content url="https://x.test/b.mp3" medium="audio"/><media:content url="https://x.test/b.jpg" medium="image"/></item>
    </channel></rss>`
    const eps = parseFeed(xml, 'https://x.test/feed').episodes
    expect(eps.find((e) => e.title === 'A')?.artwork).toBeUndefined()
    expect(eps.find((e) => e.title === 'B')?.artwork).toBe('https://x.test/b.jpg')
  })
})

describe('pinned shows', () => {
  it('pins to the top and unpins, and keeps it through a read', () => {
    let lib = follow(emptyLibrary(), { id: 'a', feedUrl: 'https://a.test/f', title: 'A' }, 1)
    lib = follow(lib, { id: 'b', feedUrl: 'https://b.test/f', title: 'B' }, 2)
    expect(shownOrder(lib.shows).map((s) => s.id)).toEqual(['b', 'a'])
    lib = setPinned(lib, 'https://a.test/f', true, 3)
    expect(shownOrder(lib.shows).map((s) => s.id)).toEqual(['a', 'b'])
    expect(readLibrary(JSON.stringify(lib)).shows.find((s) => s.id === 'a')?.pinned).toBe(true)
    lib = setPinned(lib, 'https://a.test/f', false, 4)
    expect(lib.shows.find((s) => s.id === 'a')?.pinned).toBeUndefined()
  })
})

describe('short episodes', () => {
  it('are under a third of the median length', async () => {
    const { shortUnder, withoutShort } = await import('./library')
    const eps = [{ durationSec: 3600 }, { durationSec: 3000 }, { durationSec: 300 }, { durationSec: 3300 }, {}]
    expect(shortUnder(eps)).toBeCloseTo(3150 / 3)
    expect(withoutShort(eps)).toEqual([{ durationSec: 3600 }, { durationSec: 3000 }, { durationSec: 3300 }, {}])
    expect(shortUnder([{ durationSec: 60 }, { durationSec: 3600 }])).toBeNull()
  })
})

describe('shows order', () => {
  it('sorts by name or newest episode, pinned first', async () => {
    const { shownOrder } = await import('./library')
    const shows = [
      { id: 'b', feedUrl: 'b', title: 'The Zed Show', followedAt: 1 },
      { id: 'a', feedUrl: 'a', title: 'Alpha', followedAt: 2 },
      { id: 'c', feedUrl: 'c', title: 'Mid', followedAt: 3, pinned: true },
    ]
    const latest: Record<string, number> = { a: 10, b: 30 }
    expect(shownOrder(shows).map((s) => s.id)).toEqual(['c', 'b', 'a'])
    expect(shownOrder(shows, 'name').map((s) => s.id)).toEqual(['c', 'a', 'b'])
    expect(shownOrder(shows, 'latest', (s) => latest[s.id]).map((s) => s.id)).toEqual(['c', 'b', 'a'])
  })
})

describe('episode search', () => {
  it('reads Apple episodes newest first, with the feed id', async () => {
    const { parseAppleEpisodes, refOfFound, appleEpisodeSearchUrl } = await import('./episodeSearch')
    const { episodeId } = await import('./rss')
    const data = { results: [
      { trackId: 1, trackName: 'Old', collectionName: 'Show', feedUrl: 'https://f/a', episodeUrl: 'https://a/1.mp3', episodeGuid: 'g1', releaseDate: '2025-01-01T00:00:00Z', trackTimeMillis: 60000 },
      { trackId: 2, trackName: 'New', collectionName: 'Show', feedUrl: 'https://f/a', episodeUrl: 'https://a/2.mp3', releaseDate: '2026-01-01T00:00:00Z' },
      { trackId: 2, trackName: 'Dup', feedUrl: 'https://f/a', episodeUrl: 'https://a/2.mp3' },
      { trackId: 3, trackName: 'No audio', feedUrl: 'https://f/a' },
    ] }
    const eps = parseAppleEpisodes(data)
    expect(eps.map((e) => e.title)).toEqual(['New', 'Old'])
    expect(eps[1].durationSec).toBe(60)
    expect(refOfFound(eps[1]).id).toBe(episodeId('https://f/a', 'g1'))
    expect(refOfFound(eps[0]).id).toBe(episodeId('https://f/a', 'https://a/2.mp3'))
    expect(appleEpisodeSearchUrl('joe w', 'gb')).toContain('entity=podcastEpisode')
    expect(parseAppleEpisodes('nope')).toEqual([])
  })
})

describe('one show from two feeds', () => {
  const free = 'https://feeds.megaphone.fm/GLT9190936013'
  const members = 'https://therestispolitics.supportingcast.fm/content/eyJ0IjoicCIsImMiOiIyMDQyIiwidSI6IjEzNzY5MjIifQabcdefghijklmnop.rss'
  const show = (feedUrl: string, extra = {}) => ({ id: feedUrl, feedUrl, title: 'The Rest Is Politics', author: 'Goalhanger', ...extra })

  it('tells a members\' feed by its host or a long token in the address', () => {
    expect(isMembersFeed(members)).toBe(true)
    expect(isMembersFeed('https://www.patreon.com/rss/someone?auth=abc')).toBe(true)
    expect(isMembersFeed('https://example.com/feed.rss?token=abc')).toBe(true)
    expect(isMembersFeed(free)).toBe(false)
    expect(isMembersFeed('https://feeds.simplecast.com/54nAGcIl')).toBe(false)
    expect(isMembersFeed('not a url')).toBe(false)
  })

  it('counts the same title and publisher as one show, case and spacing aside', () => {
    expect(sameShow({ title: 'The Rest Is Politics', author: 'Goalhanger' }, { title: 'the rest is politics ', author: 'GOALHANGER' })).toBe(true)
    expect(sameShow({ title: 'The Rest Is Politics', author: 'Goalhanger' }, { title: 'The Rest Is Politics: Leading', author: 'Goalhanger' })).toBe(false)
    expect(sameShow({ title: 'News', author: 'A' }, { title: 'News', author: 'B' })).toBe(false)
  })

  it('a free feed of a show already followed changes nothing', () => {
    const lib = follow(emptyLibrary(), show(members), 1)
    expect(follow(lib, show(free), 2)).toBe(lib)
  })

  it('a members\' feed takes the free one\'s place, keeping when it was followed and its pin', () => {
    const lib = follow(emptyLibrary(), show(free, { pinned: true }), 1)
    const next = follow(lib, show(members), 5)
    expect(next.shows).toHaveLength(1)
    expect(next.shows[0]).toMatchObject({ feedUrl: members, followedAt: 1, pinned: true })
  })

  it('tidies a library that already has both, keeping the members\' feed in the first one\'s place', () => {
    const lib = { ...emptyLibrary(), shows: [{ ...show(free), followedAt: 1 }, { ...show('https://other.example/feed', { title: 'Other' }), followedAt: 2 }, { ...show(members), followedAt: 3 }] }
    const { lib: once, merged } = withoutTwins(lib, 9)
    expect(once.shows.map((s) => s.feedUrl)).toEqual([members, 'https://other.example/feed'])
    expect(once.shows[0].followedAt).toBe(1)
    expect(merged).toEqual([{ from: free, to: members }])
    expect(withoutTwins(once, 10).lib).toBe(once)
  })

  it('carries where someone got to across by episode title, leaving progress already there', () => {
    const lib = { ...emptyLibrary(), progress: { a1: { sec: 0, played: true, at: 1 }, a2: { sec: 30, at: 1 }, b2: { sec: 99, at: 2 } } }
    const out = carryProgress(lib, [{ id: 'a1', title: 'Ep 1' }, { id: 'a2', title: 'Ep 2' }], [{ id: 'b1', title: 'ep 1' }, { id: 'b2', title: 'Ep 2' }], 5)
    expect(out.progress.b1).toEqual({ sec: 0, played: true, at: 1 })
    expect(out.progress.b2).toEqual({ sec: 99, at: 2 })
  })
})
