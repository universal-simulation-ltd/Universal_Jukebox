// podcast-sync.e2e.mjs — the podcast library follows the account
// (James, 2026-12-10: "sign in and sync" for the Podcasts tab;
// src/lib/podcasts/sync.ts and accountSync.ts).
//
//   npm run test:podcast-sync   (dev server up: npm run dev, or E2E_BASE_URL;
//                                PLAYWRIGHT_MODULE = any checkout's playwright/index.js)
//
// The phone screens in a browser (the store-capture flag), Supabase mocked at
// the network exactly as tune-sync.e2e.mjs does it: `user_app_prefs` is ONE
// table in this process, so two contexts signed in as the same person are two
// phones on one account. Feeds are answered here too, with a tiny RSS.
//
//   • signed out: Tune ▸ Podcasts offers Sign in (the SDK's dialog), and
//     nothing is sent;
//   • a phone with a library from before sign-in: opening it signed in puts
//     its follows, places and Up Next on the account, and no download;
//   • a second phone, signed in as the same person, opens with them;
//   • reopening both sends nothing more.

import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const BASE = process.env.E2E_BASE_URL ?? 'http://localhost:5204/'

const LIBRARY_KEY = 'jukebox:podcasts:v1'
const DOWNLOADS_KEY = 'jukebox:podcast-downloads:v1'
const ROWS = { follows: 'jukebox-podcasts:follows', places: 'jukebox-podcasts:places', upNext: 'jukebox-podcasts:up-next' }

const PLAYWRIGHT_CANDIDATES = [
  '../node_modules/playwright/index.js',
  '../../Universal_Exports/node_modules/playwright/index.js',
  '../../Universal_Video/node_modules/playwright/index.js',
  '../../../backoffice/universal-platform/node_modules/playwright/index.js',
]

async function loadPlaywright() {
  const candidates = [process.env.PLAYWRIGHT_MODULE, ...PLAYWRIGHT_CANDIDATES.map((rel) => join(HERE, rel))].filter(Boolean)
  for (const file of candidates) {
    let mod
    try {
      const m = await import(pathToFileURL(file).href)
      mod = m.default ?? m
    } catch { continue }
    try {
      const probe = await mod.chromium.launch()
      await probe.close()
      return mod
    } catch { /* next */ }
  }
  console.error('No usable Playwright found (set PLAYWRIGHT_MODULE).')
  process.exit(2)
}

const failures = []
function check(label, condition, detail) {
  if (condition) console.log(`  ✓ ${label}`)
  else {
    console.log(`  ✗ ${label}${detail ? ` — ${detail}` : ''}`)
    failures.push(label)
  }
}

// ── The mocked account (as tune-sync.e2e.mjs) ────────────────────────────────

const table = {}
const upserts = []

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
function sessionFor(uid) {
  const exp = Math.floor(Date.now() / 1000) + 365 * 24 * 3600
  const user = {
    id: uid, aud: 'authenticated', role: 'authenticated', email: `${uid}@example.invalid`,
    app_metadata: { provider: 'email', providers: ['email'] }, user_metadata: {},
    created_at: '2026-01-01T00:00:00Z', is_anonymous: false,
  }
  const access_token = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: uid, exp, role: 'authenticated', aal: 'aal1', email: user.email, session_id: `s-${uid}` })}.sig`
  return { access_token, refresh_token: `r-${uid}`, token_type: 'bearer', expires_in: 365 * 24 * 3600, expires_at: exp, user }
}
function uidOf(request) {
  const token = (request.headers().authorization ?? '').replace(/^Bearer\s+/i, '')
  try { return JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()).sub ?? null } catch { return null }
}

async function answer(route) {
  const req = route.request()
  const url = new URL(req.url())
  const path = url.pathname
  const uid = uidOf(req)
  if (path.startsWith('/auth/v1/user')) {
    return uid ? route.fulfill({ json: sessionFor(uid).user }) : route.fulfill({ status: 401, json: { message: 'no session' } })
  }
  if (path.startsWith('/auth/v1/')) return route.fulfill({ json: {} })
  if (path === '/rest/v1/user_app_prefs') {
    if (req.method() === 'POST') {
      const body = JSON.parse(req.postData() ?? '[]')
      for (const row of [].concat(body)) {
        upserts.push(row)
        table[row.user_id] = { ...(table[row.user_id] ?? {}), [row.app]: row.data }
      }
      return route.fulfill({ status: 201, body: '' })
    }
    const mine = uid ? (table[uid] ?? {}) : {}
    const eq = url.searchParams.get('app')
    let rows = Object.entries(mine).map(([app, data]) => ({ app, data, user_id: uid }))
    if (eq?.startsWith('eq.')) rows = rows.filter((r) => r.app === eq.slice(3))
    else if (eq?.startsWith('in.(')) {
      const list = eq.slice(4, -1).split(',').map((s) => s.replace(/^"|"$/g, ''))
      rows = rows.filter((r) => list.includes(r.app))
    }
    if ((req.headers().accept ?? '').includes('vnd.pgrst.object')) {
      return rows[0]
        ? route.fulfill({ json: rows[0] })
        : route.fulfill({ status: 406, json: { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned' } })
    }
    return route.fulfill({ json: rows })
  }
  if (path.startsWith('/rest/v1/rpc/')) return route.fulfill({ json: null })
  if (path.startsWith('/rest/v1/')) {
    if ((req.headers().accept ?? '').includes('vnd.pgrst.object')) return route.fulfill({ status: 406, json: { code: 'PGRST116' } })
    return route.fulfill({ json: [] })
  }
  return route.fulfill({ json: {} })
}

// ── A library from before sign-in ────────────────────────────────────────────

const FEED = (n) => `https://feeds.example.com/show-${n}.xml`
const NOW = Date.now()
const episode = (n) => ({ id: `e-show${n}-1`, feedUrl: FEED(n), url: `https://cdn.example.com/show-${n}-1.mp3`, title: `Show ${n}, episode 1`, showTitle: `Show ${n}`, durationSec: 3600, published: NOW - 86_400_000 })
const LIBRARY = {
  version: 1,
  shows: [
    { id: 's1', feedUrl: FEED(1), title: 'Show 1', followedAt: NOW - 3_600_000, pinned: true },
    { id: 's2', feedUrl: FEED(2), title: 'Show 2', followedAt: NOW - 7_200_000 },
  ],
  progress: { 'e-show1-1': { sec: 754, durationSec: 3600, at: NOW - 60_000 } },
  queue: [episode(2)],
  current: episode(1),
  updatedAt: NOW - 60_000,
}
const DOWNLOADS = { 'e-show1-1': { path: 'podcasts/e-show1-1.mp3', bytes: 1234, at: NOW } }

const rss = (url) => {
  const n = url.match(/show-(\d+)/)?.[1] ?? '0'
  return `<?xml version="1.0"?><rss version="2.0" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd"><channel><title>Show ${n}</title><itunes:author>Example</itunes:author><item><title>Show ${n}, episode 1</title><guid>g1</guid><pubDate>${new Date(NOW - 86_400_000).toUTCString()}</pubDate><enclosure url="https://cdn.example.com/show-${n}-1.mp3" type="audio/mpeg" length="1"/><itunes:duration>3600</itunes:duration></item></channel></rss>`
}

const playwright = await loadPlaywright()
const browser = await playwright.chromium.launch()
const errors = []

async function phone({ uid = null, seed = {} } = {}) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } })
  await context.addInitScript(() => {
    if (location.protocol === 'about:') return
    sessionStorage.setItem('jukebox:store-capture', '1')
  })
  await context.route(/\/(auth|rest|functions|storage)\/v1\//, answer)
  await context.route(/\/realtime\/v1\//, (r) => r.abort())
  await context.route(/feeds\.example\.com/, (r) => r.fulfill({ contentType: 'application/rss+xml', body: rss(r.request().url()), headers: { 'Access-Control-Allow-Origin': '*' } }))
  await context.route(/(cdn|img)\.example\.com/, (r) => r.abort())
  const session = uid ? sessionFor(uid) : null
  await context.addInitScript(([session, seed]) => {
    if (location.protocol === 'about:') return
    if (sessionStorage.getItem('podcast-sync:seeded')) return
    sessionStorage.setItem('podcast-sync:seeded', '1')
    if (session) localStorage.setItem('universal-suite-auth', JSON.stringify(session))
    // A phone with a library from before has the New features sheet waiting: seen.
    localStorage.setItem('unisim:whats-new-seen:jukebox', '9.9')
    // …and a fresh one would ask which tabs go on the bar: asked.
    localStorage.setItem('jukebox:tabs-chosen', '1')
    // …and the suite's welcome card sits over the page: seen.
    localStorage.setItem('unisim:welcome:2', 'done')
    for (const [k, v] of Object.entries(seed)) localStorage.setItem(k, v)
  }, [session, seed])
  const page = await context.newPage()
  page.on('pageerror', (e) => errors.push(String(e)))
  return {
    page,
    close: () => context.close(),
    open: async () => {
      await page.goto('about:blank')
      await page.goto(`${BASE}#/settings`, { waitUntil: 'domcontentloaded' })
      await page.waitForTimeout(1500)
      const example = page.getByText('Try it with the example library')
      if ((await example.count()) > 0) {
        await example.first().click()
        await page.waitForTimeout(1500)
        await page.evaluate(() => { location.hash = '#/settings' })
        await page.waitForTimeout(1000)
      }
      // The sync reads the account once the session is known, and writes 1.5 s after.
      await page.waitForTimeout(2500)
    },
    podcastsFold: async () => {
      const fold = page.locator('details').filter({ has: page.locator('summary').filter({ has: page.getByText('Podcasts', { exact: true }) }) }).first()
      if (!(await fold.evaluate((d) => d.open))) await fold.locator('summary').click()
      await page.waitForTimeout(300)
      return fold
    },
    library: () => page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? 'null'), LIBRARY_KEY),
  }
}
const ups = (uid) => upserts.filter((u) => Object.values(ROWS).includes(u.app) && (!uid || u.user_id === uid))

try {
  console.log('\nsigned out: Tune offers a sign-in, and nothing is sent')
  {
    const a = await phone({ seed: { [LIBRARY_KEY]: JSON.stringify(LIBRARY) } })
    await a.open()
    const fold = await a.podcastsFold()
    check('Tune ▸ Podcasts says what signing in does', (await fold.getByText('On all your devices').count()) > 0)
    const signIn = fold.getByRole('button', { name: 'Sign in', exact: true })
    check('…with a Sign in button', (await signIn.count()) === 1)
    await signIn.click()
    await a.page.waitForTimeout(800)
    const email = a.page.locator('input[type="email"]')
    check('…which opens the suite’s sign-in', (await email.count()) > 0)
    check('nothing went to an account', ups().length === 0, JSON.stringify(ups()))
    await a.close()
  }

  console.log('\nsigned in: two phones on one account')
  {
    const a = await phone({ uid: 'u1', seed: { [LIBRARY_KEY]: JSON.stringify(LIBRARY), [DOWNLOADS_KEY]: JSON.stringify(DOWNLOADS) } })
    await a.open()
    const rows = table.u1 ?? {}
    check('A (a library from before) puts it on the account: three rows', Object.values(ROWS).every((r) => rows[r]), Object.keys(rows).join(','))
    const follows = rows[ROWS.follows]
    check('…the follows, in order, with the pin', follows?.shows?.map((s) => s[0]).join() === [FEED(1), FEED(2)].join() && follows.shows[0][3] === 1, JSON.stringify(follows))
    check('…where it got to', rows[ROWS.places]?.p?.['e-show1-1']?.[0] === 754, JSON.stringify(rows[ROWS.places]))
    check('…the episode on and Up Next', rows[ROWS.upNext]?.current?.[0] === 'e-show1-1' && rows[ROWS.upNext]?.queue?.[0]?.[0] === 'e-show2-1', JSON.stringify(rows[ROWS.upNext]))
    const sent = JSON.stringify(ups('u1'))
    check('…and nothing about a download', !/podcasts\/e-show1-1\.mp3|download/i.test(sent))
    const fold = await a.podcastsFold()
    check('Tune ▸ Podcasts says it follows the account, with no Sign in', (await fold.getByText(/follow your Universal ID/).count()) > 0 && (await fold.getByRole('button', { name: 'Sign in', exact: true }).count()) === 0)
    check('the account card offers Delete account', (await a.page.getByRole('button', { name: 'Delete account' }).count()) > 0)

    const b = await phone({ uid: 'u1' })
    await b.open()
    const lib = await b.library()
    check('B opens with A’s shows, in order, pinned', lib?.shows?.map((s) => s.feedUrl).join() === [FEED(1), FEED(2)].join() && lib.shows[0].pinned === true, JSON.stringify(lib?.shows))
    check('…where A got to', lib?.progress?.['e-show1-1']?.sec === 754, JSON.stringify(lib?.progress))
    check('…and the episode on and Up Next', lib?.current?.id === 'e-show1-1' && lib?.queue?.[0]?.id === 'e-show2-1', JSON.stringify({ current: lib?.current?.id, queue: lib?.queue?.map((q) => q.id) }))
    check('…and no download of A’s', (await b.page.evaluate((k) => localStorage.getItem(k), DOWNLOADS_KEY)) === null)

    const before = ups('u1').length
    await a.open()
    await b.open()
    check('reopening both sends nothing more', ups('u1').length === before, `${before} → ${ups('u1').length}`)
    await a.close()
    await b.close()
  }

  check('no page errors', errors.length === 0, errors[0])
} finally {
  await browser.close()
}

console.log(failures.length ? `\n${failures.length} failed` : '\nall passed')
process.exit(failures.length ? 1 : 0)
