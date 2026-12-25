#!/usr/bin/env node
// Regenerates the App Store and Google Play captures for Universal Jukebox.
//
//   npm run build:desktop                 # the bundle the iOS/Android shells load
//   node store-assets/generate.mjs        # every screen, every device
//   node store-assets/generate.mjs now    # only captures whose name starts "now"
//   DEVICE=iphone node store-assets/generate.mjs
//
// Needs Playwright's Chromium. It is not a dependency of this repo, so either
// `npm i --no-save playwright && npx playwright install chromium`, or point
// PLAYWRIGHT at an existing copy's index.mjs (the umbrella's
// backoffice/universal-platform/node_modules/playwright/index.mjs works).
//
// The screens are the real app: dist/ is served to the browser through
// Playwright's request routing (no local server, no port), at each store
// device's viewport and pixel ratio, and driven like a person would drive it.
// Anything that is not the app itself is refused; the Podcasts and Audiobooks
// captures get made-up answers instead (see "Podcasts and Audiobooks" below).
//
// ⚠️ EVERYTHING ON SCREEN IS THE EXAMPLE LIBRARY. Its "Example library"
// banner is hidden in the captures only (James, 2026-09-27), by `captureMode`
// below; the app itself always shows it. Podcasts and Audiobooks are the two
// exceptions: made-up shows, and classics out of copyright. Its five artists, ten
// records, sleeves, music and lyrics are all made up and made by the app
// (`src/lib/exampleLibrary.ts`), so no real artist, cover or lyric appears in a
// store image — the store-listing rule that every name and face is invented.
//
// Output (committed): raw/iphone (1320x2580), raw/ipad (2064x2664) and
// raw/android (1080x2172). The UNI·SIM store kit frames them:
//
//   node ../../Docs_UNI_SIM/store-kit/build.mjs store-assets
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..')
const dist = path.join(root, 'dist')
const { chromium } = await import(
  process.env.PLAYWRIGHT ? pathToFileURL(process.env.PLAYWRIGHT).href : 'playwright'
)

// Each device's screen less the status bar and home indicator the store kit
// draws (its layouts.mjs, CLASSES[…].insets): iPhone 17 Pro Max 956 pt less
// 62 + 34, iPad 13" 1376 pt less 24 + 20, an Android phone 780 dp less 32 + 24.
// LOCALE=de-DE (etc.) captures the app in that language — the app's own
// language set before it loads, as Tune this app ▸ Language would — into
// raw/<locale>/<class>/, which the store kit frames for that locale. en-GB is
// the shared raw/<class>/.
const LOCALE = process.env.LOCALE || 'en-GB'
const APP_LANGUAGE = { 'en-GB': 'en-gb', 'de-DE': 'de', 'fr-FR': 'fr', 'es-ES': 'es', 'it-IT': 'it', 'pt-BR': 'pt-BR', 'pt-PT': 'pt-PT', 'tr-TR': 'tr' }[LOCALE]
if (!APP_LANGUAGE) throw new Error(`LOCALE ${LOCALE}: not one of the app's languages`)
const rawDir = (dir) => (LOCALE === 'en-GB' ? dir : dir.replace(/^raw\//, `raw/${LOCALE}/`))

const DEVICES = [
  { key: 'iphone', dir: 'raw/iphone', width: 440, height: 860, dpr: 3 },
  { key: 'ipad', dir: 'raw/ipad', width: 1032, height: 1332, dpr: 2 },
  { key: 'android', dir: 'raw/android', width: 360, height: 724, dpr: 3 },
]
const ORIGIN = 'https://app.test'
const TYPES = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.json': 'application/json', '.woff2': 'font/woff2',
  '.wasm': 'application/wasm', '.webmanifest': 'application/manifest+json',
}

// ── Driving the app ────────────────────────────────────────────────────────
// ⚠️ THE PHONE SCREENS (2026-10-11). The store shows the iPhone / Android app,
// which has screens of its own (`src/native/`); the website's layout is not in
// any capture. `phoneScreens()` turns them on from a session flag set below,
// before the app loads. Everything is found by structure (the tab bar's
// position, the welcome screen's button), never by English words, so the same
// steps capture every language.

// ⚠️ TABS BY NAME, never by position: Podcasts and Audiobooks joined the bar
// before Tune in 1.1, and anybody can reorder it. The names are `data-tab`'s
// (NativeApp.tsx): artists, albums, tracks, jukebox (Shelves), mix, podcasts,
// audiobooks, settings (Tune).
const tabButton = (page, name) => page.locator(`.jx-tab[data-tab="${name}"]`)

async function exampleLibrary(page) {
  await page.locator('.jx-welcome .jx-btn.primary').click()
  await page.locator('.jx-tab').first().waitFor()
  await page.waitForTimeout(1500)
}
async function tab(page, name) {
  await tabButton(page, name).click()
  await page.waitForTimeout(700)
}
/** Play a song from the Songs list, which `settings` asks for in place of the Record bin (its title is the example library's, the same in every language). */
async function play(page, song) {
  await tab(page, 'tracks')
  await page.locator('.jx-song .jx-row', { hasText: song }).first().click()
}
const top = (page) => page.evaluate(() => window.scrollTo(0, 0))

/** Pull down from the top of a list, as a finger would, to open its drawer (`PullDrawer`). */
async function pullDown(page, ctx) {
  const cdp = await ctx.newCDPSession(page)
  const x = 180, from = 300
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: from }] })
  for (let y = from; y <= from + 240; y += 15) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] })
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await page.waitForTimeout(700)
}

/**
 * Settings the capture starts with, written before the app loads. Everything
 * not named keeps the app's own default. The first-run tips are marked seen:
 * a "Tap here" bubble belongs to somebody's first minute, not to a screenshot
 * (`TIP_IDS`, src/stores/settingsStore.ts).
 *
 * Songs is asked for as its list (2): since 1.1 it opens as the Record bin,
 * whose crates have no rows to find a song by. `longFirstCount` off: the first
 * play's longer countdown shows Cancel and Don't show again and holds the song
 * back. `podcastHideSuggestions`: Popular shows are real shows.
 */
function settings(extra = {}) {
  return {
    tipsSeen: ['record', 'cover', 'hold', 'shelfPlay', 'foldUp', 'pullDown', 'podcastPull', 'moreEpisodes'],
    lyricsAround: true,
    lyricsAroundStyle: 'orbit',
    homeTab: 'albums',
    libraryColumns: { artists: 5, albums: 'jukebox', tracks: 2 },
    longFirstCount: false,
    podcastHideSuggestions: true,
    ...extra,
  }
}

/**
 * The app's once-only moves to a new default (`adoptOnce`, settingsStore.ts and
 * NativeApp.tsx), marked as done: each would write its own default over
 * `settings` at the first launch (Songs back to the Record bin). And the
 * first-open tab chooser (TabChooser.tsx), marked as answered.
 */
const DONE_ONCE = [
  'jukebox:shelf-standard',
  'jukebox:stable-volume-standard',
  'jukebox:library-standard-2026-09-27',
  'jukebox:albums-shelf-tracks-list-2026-09-29',
  'jukebox:round-buttons-2026-10-11',
  'jukebox:lyrics-orbit-2026-10-12',
  'jukebox:phone-albums-home-2026-10-20',
  'jukebox:tabs-chosen',
]

/**
 * Runs in the page before the app: the phone screens on, and the banners above
 * a screen (the example library's notice, scan progress) out of the picture.
 * The app itself always shows them.
 */
function captureMode() {
  try { sessionStorage.setItem('jukebox:store-capture', '1') } catch { /* captures fail loudly below */ }
  // The settings written before load make the app think it was already
  // installed, so the "New features" sheet would open over every capture.
  // Bump this with the newest release in `src/native/whatsNew.tsx`.
  try { localStorage.setItem('unisim:whats-new-seen:jukebox', '1.1') } catch { /* as above */ }
  // ⚠️ Playwright's request routing never sees an AudioWorklet's module
  // fetch, so the Mix tab's engine fails to start ("Mixing needs a newer
  // system"). Fetch the module through the page (routed) and hand the
  // worklet a blob URL instead. Captures only; the app loads it normally.
  if (window.AudioWorklet) {
    const addModule = AudioWorklet.prototype.addModule
    AudioWorklet.prototype.addModule = async function (url, options) {
      const code = await (await fetch(url)).text()
      return addModule.call(this, URL.createObjectURL(new Blob([code], { type: 'text/javascript' })), options)
    }
  }
  // The same for the Mix tab's BPM worker (`lib/bpmDetect.ts`), whose first
  // answers would otherwise all be "BPM unknown". Its built file imports
  // nothing, so its text alone is the whole worker; fetched synchronously
  // because `new Worker` is.
  const RealWorker = window.Worker
  window.Worker = function (url, options) {
    const xhr = new XMLHttpRequest()
    xhr.open('GET', String(url), false)
    xhr.send()
    return new RealWorker(URL.createObjectURL(new Blob([xhr.responseText], { type: 'text/javascript' })), options)
  }
  // Init scripts run before <html> exists: add the rule once the page has a head.
  document.addEventListener('DOMContentLoaded', () => {
    const style = document.createElement('style')
    // …and the red dot on Tune that stands in for that notice on the phone.
    style.textContent = 'html.jx-phone .jx-main > :not(.jx-page):not(.jx-playing){display:none!important} .jx-alert-dot{display:none!important}'
    document.head.append(style)
  })
}

// ── Podcasts and Audiobooks (1.1) ──────────────────────────────────────────
// ⚠️ NOTHING HERE COMES FROM THE NETWORK. The shows and episodes are made up
// (no real show's name or picture belongs in a store image), served by
// `podcastNetwork` from an address that does not exist. The books are classics
// long out of copyright, but the covers are drawn here, not LibriVox's own, and
// `bookNetwork` answers in the Internet Archive's place. Any other address is
// still refused (`serve`).

/** Five made-up shows a language: [show, its newest episode]. */
const SHOWS = {
  'en-GB': [['The Tin Lighthouse', 'A letter in the lamp room'], ['Ninepence to Saturn', 'Why the rings are vanishing'], ['Marrow and Thyme', 'Soup for eleven people'], ['The Paper Bridge', 'How much can folded paper hold?'], ['Slow Allotment', 'What to sow in the rain']],
  'de-DE': [['Der Blechleuchtturm', 'Ein Brief im Lampenraum'], ['Neun Groschen zum Saturn', 'Warum die Ringe verschwinden'], ['Kürbis und Thymian', 'Suppe für elf Leute'], ['Die Papierbrücke', 'Wie viel trägt gefaltetes Papier?'], ['Langsam im Beet', 'Was man bei Regen sät']],
  'es-ES': [['El faro de hojalata', 'Una carta en la sala de la lámpara'], ['Nueve monedas a Saturno', 'Por qué desaparecen los anillos'], ['Calabaza y tomillo', 'Sopa para once'], ['El puente de papel', '¿Cuánto aguanta el papel doblado?'], ['Huerto sin prisa', 'Qué sembrar cuando llueve']],
  'fr-FR': [['Le phare en fer-blanc', 'Une lettre dans la lanterne'], ['Neuf sous pour Saturne', 'Pourquoi les anneaux disparaissent'], ['Courge et thym', 'Une soupe pour onze'], ['Le pont de papier', 'Que peut porter une feuille pliée ?'], ['Potager lent', 'Que semer sous la pluie']],
  'it-IT': [['Il faro di latta', 'Una lettera nella lanterna'], ['Nove soldi per Saturno', 'Perché gli anelli svaniscono'], ['Zucca e timo', 'Zuppa per undici'], ['Il ponte di carta', 'Quanto regge un foglio piegato?'], ['Orto lento', 'Cosa seminare quando piove']],
  'pt-BR': [['O farol de lata', 'Uma carta na sala da lâmpada'], ['Nove moedas até Saturno', 'Por que os anéis estão sumindo'], ['Abóbora e tomilho', 'Sopa para onze pessoas'], ['A ponte de papel', 'Quanto aguenta o papel dobrado?'], ['Horta sem pressa', 'O que semear na chuva']],
  'pt-PT': [['O farol de lata', 'Uma carta na sala da lanterna'], ['Nove tostões até Saturno', 'Porque estão a desaparecer os anéis'], ['Abóbora e tomilho', 'Sopa para onze pessoas'], ['A ponte de papel', 'Quanto aguenta o papel dobrado?'], ['Horta sem pressa', 'O que semear à chuva']],
  'tr-TR': [['Teneke Deniz Feneri', 'Fener odasındaki mektup'], ['Satürn’e Dokuz Kuruş', 'Halkalar neden kayboluyor?'], ['Kabak ve Kekik', 'On bir kişilik çorba'], ['Kâğıt Köprü', 'Katlanmış kâğıt ne kadar taşır?'], ['Yavaş Bostan', 'Yağmurda ne ekilir?']],
}[LOCALE]

/**
 * Classics out of copyright, in the language the tab opens with (LibriVox has
 * no Turkish books, so Turkish opens on English): [title, author, chapters].
 * The first two are on the shelf.
 */
const ENGLISH_BOOKS = [['The Adventures of Sherlock Holmes', 'Arthur Conan Doyle', 12], ['Pride and Prejudice', 'Jane Austen', 61], ['Treasure Island', 'Robert Louis Stevenson'], ['Frankenstein', 'Mary Shelley'], ['The Time Machine', 'H. G. Wells'], ['Alice’s Adventures in Wonderland', 'Lewis Carroll'], ['Great Expectations', 'Charles Dickens']]
const BOOKS = {
  'en-GB': ENGLISH_BOOKS,
  'de-DE': [['Heidis Lehr- und Wanderjahre', 'Johanna Spyri', 14], ['Die Verwandlung', 'Franz Kafka', 3], ['Faust', 'Johann Wolfgang von Goethe'], ['Kinder- und Hausmärchen', 'Brüder Grimm'], ['Also sprach Zarathustra', 'Friedrich Nietzsche'], ['Der Sandmann', 'E. T. A. Hoffmann'], ['Der Schimmelreiter', 'Theodor Storm']],
  'es-ES': [['Don Quijote de la Mancha', 'Miguel de Cervantes', 52], ['Marianela', 'Benito Pérez Galdós', 22], ['La Celestina', 'Fernando de Rojas'], ['Leyendas', 'Gustavo Adolfo Bécquer'], ['Novelas ejemplares', 'Miguel de Cervantes'], ['La Regenta', 'Leopoldo Alas'], ['Cuentos de la selva', 'Horacio Quiroga']],
  'fr-FR': [['Candide', 'Voltaire', 30], ['Le Comte de Monte-Cristo', 'Alexandre Dumas', 117], ['Les Misérables', 'Victor Hugo'], ['Vingt mille lieues sous les mers', 'Jules Verne'], ['Madame Bovary', 'Gustave Flaubert'], ['Germinal', 'Émile Zola'], ['Fables', 'Jean de La Fontaine']],
  'it-IT': [['Le avventure di Pinocchio', 'Carlo Collodi', 36], ['I promessi sposi', 'Alessandro Manzoni', 38], ['La Divina Commedia', 'Dante Alighieri'], ['Il fu Mattia Pascal', 'Luigi Pirandello'], ['Cuore', 'Edmondo De Amicis'], ['I Malavoglia', 'Giovanni Verga'], ['Decameron', 'Giovanni Boccaccio']],
  'pt-BR': [['Dom Casmurro', 'Machado de Assis', 148], ['Memórias Póstumas de Brás Cubas', 'Machado de Assis', 160], ['O Cortiço', 'Aluísio Azevedo'], ['Iracema', 'José de Alencar'], ['O Alienista', 'Machado de Assis'], ['Os Lusíadas', 'Luís de Camões'], ['A Cidade e as Serras', 'Eça de Queirós']],
  'pt-PT': [['Os Lusíadas', 'Luís de Camões', 10], ['A Cidade e as Serras', 'Eça de Queirós', 16], ['Amor de Perdição', 'Camilo Castelo Branco'], ['Os Maias', 'Eça de Queirós'], ['Dom Casmurro', 'Machado de Assis'], ['Iracema', 'José de Alencar'], ['O Alienista', 'Machado de Assis']],
  'tr-TR': ENGLISH_BOOKS,
}[LOCALE]

const PALETTE = [['#0f3d4c', '#f2b84b'], ['#2b1d52', '#ff9466'], ['#1f4d36', '#f4e3b2'], ['#8c2f1b', '#ffd9a0'], ['#22406b', '#9fd8c8'], ['#5a2347', '#f3b7c4'], ['#3b3a36', '#e0a458']]
const xml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const svg = (body) => `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="900" viewBox="0 0 900 900">${body}</svg>`

/** A show's picture: a plain drawing, no words (a lighthouse, a ringed planet, a leaf, a bridge, rows of a bed). */
function showCover(i) {
  const [ground, ink] = PALETTE[i % PALETTE.length]
  const drawing = [
    `<path d="M380 760 L410 330 H490 L520 760 Z"/><rect x="395" y="230" width="110" height="80" rx="10"/><path d="M385 220 L450 150 L515 220 Z"/><path d="M520 250 L830 150 V390 Z M380 250 L70 150 V390 Z" opacity=".35"/>`,
    `<circle cx="450" cy="450" r="180"/><ellipse cx="450" cy="450" rx="350" ry="90" fill="none" stroke="${ink}" stroke-width="30" transform="rotate(-20 450 450)"/>`,
    `<path d="M450 150 C720 300 720 600 450 760 C180 600 180 300 450 150 Z"/><path d="M450 230 V760" stroke="${ground}" stroke-width="22"/>`,
    `<path d="M80 620 Q450 180 820 620" fill="none" stroke="${ink}" stroke-width="40"/><rect x="60" y="610" width="780" height="40"/><path d="M260 480 V620 M450 400 V620 M640 480 V620" stroke="${ink}" stroke-width="26"/>`,
    `<g fill="none" stroke="${ink}" stroke-width="44" stroke-linecap="round"><path d="M140 700 Q450 620 760 700 M140 560 Q450 480 760 560 M140 420 Q450 340 760 420"/></g><circle cx="650" cy="220" r="85"/>`,
  ][i % 5]
  return svg(`<rect width="900" height="900" fill="${ground}"/><g fill="${ink}">${drawing}</g>`)
}

/** A book's cover, drawn here: its title and author on cloth. */
function bookCover(i) {
  const [title, author] = BOOKS[i]
  const [ground, ink] = PALETTE[i % PALETTE.length]
  const lines = title.split(' ').reduce((all, word) => {
    const last = all[all.length - 1]
    if (last && `${last} ${word}`.length <= 13) all[all.length - 1] = `${last} ${word}`
    else all.push(word)
    return all
  }, [])
  const size = Math.min(120, Math.floor(1150 / Math.max(...lines.map((l) => l.length))))
  const top = 400 - ((lines.length - 1) * size * 1.15) / 2
  return svg(`<rect width="900" height="900" fill="${ground}"/><rect x="45" y="45" width="810" height="810" fill="none" stroke="${ink}" stroke-width="8"/>
    <g fill="${ink}" font-family="Georgia, serif" text-anchor="middle">${lines.map((l, n) => `<text x="450" y="${Math.round(top + n * size * 1.15)}" font-size="${size}" font-weight="700">${xml(l)}</text>`).join('')}
    <text x="450" y="770" font-size="50">${xml(author)}</text></g>`)
}

const FEEDS = 'https://feeds.capture.test'
const DAY = 86_400_000
/** Newest first: a day, two, four, six and nine days old when the capture is taken. */
const AGE = [1, 2, 4, 6, 9]
const feedXml = ([show, episode], i) => `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd"><channel><title>${xml(show)}</title><itunes:image href="${FEEDS}/${i}.svg"/>
<item><title>${xml(episode)}</title><guid>${i}-1</guid><pubDate>${new Date(Date.now() - AGE[i] * DAY).toUTCString()}</pubDate><itunes:duration>${1500 + i * 420}</itunes:duration><enclosure url="${FEEDS}/${i}-1.mp3" type="audio/mpeg" length="1000"/></item></channel></rss>`

const SVG_TYPE = 'image/svg+xml'
function podcastNetwork(url) {
  if (url.origin !== FEEDS) return null
  const [, n, kind] = /^\/(\d)\.(xml|svg)$/.exec(url.pathname) ?? []
  if (!SHOWS[n]) return null
  return kind === 'xml' ? { body: feedXml(SHOWS[n], Number(n)), contentType: 'application/rss+xml' } : { body: showCover(Number(n)), contentType: SVG_TYPE }
}
function bookNetwork(url) {
  if (url.origin !== 'https://archive.org') return null
  if (url.pathname === '/advancedsearch.php') {
    const docs = BOOKS.slice(2).map(([title, creator], i) => ({ identifier: `capture_${i + 2}`, title, creator }))
    return { body: JSON.stringify({ response: { docs } }), contentType: 'application/json' }
  }
  const [, n] = /^\/services\/img\/capture_(\d)$/.exec(url.pathname) ?? []
  return BOOKS[n] ? { body: bookCover(Number(n)), contentType: SVG_TYPE } : null
}

/** The podcast library (`LIBRARY_KEY`, lib/podcasts/library.ts): the made-up shows followed, the two newest episodes not seen yet. */
const podcastLibrary = (progress = {}) => ({
  version: 1,
  shows: SHOWS.map(([title], i) => ({ id: `capture-${i}`, feedUrl: `${FEEDS}/${i}.xml`, title, artwork: `${FEEDS}/${i}.svg`, followedAt: Date.now() - (60 - i) * DAY, seenUpTo: Date.now() - 3 * DAY })),
  progress,
  queue: [],
  current: null,
  updatedAt: Date.now(),
})

/** The Audiobooks shelf (`SHELF_KEY`, stores/audiobookStore.ts): the first two books, three chapters into the first. */
const chapterId = (book, n) => `ab:capture_${book}/${n}.mp3`
const bookShelf = () => BOOKS.slice(0, 2).map(([title, author, count], b) => ({
  id: `capture_${b}`,
  title,
  author,
  addedAt: Date.now() - b * DAY,
  chapters: Array.from({ length: count }, (_, i) => ({ id: chapterId(b, i + 1), n: i + 1, title: String(i + 1), url: `https://archive.org/download/capture_${b}/${i + 1}.mp3` })),
}))
const chaptersHeard = () => Object.fromEntries([1, 2, 3].filter((n) => n < BOOKS[0][2]).map((n) => [chapterId(0, n), { sec: 0, played: true, at: Date.now() }]))

/** Every picture on the page drawn. */
const picturesDrawn = (page) => page.waitForFunction(() => [...document.querySelectorAll('.jx-pod-art img')].every((img) => img.complete && img.naturalWidth > 0), null, { timeout: 15000 })

const CAPTURES = {
  // 01: the record on the turntable, the words going round it.
  'now-vinyl': {
    settings: settings({ deck: 'vinyl' }),
    async run(page) {
      await play(page, 'Forty-five')
      await page.waitForTimeout(14000)
      await top(page)
    },
  },
  // 04: the other machines, one page of four (James, 2026-11-02: "focus on
  // the vinyl, just one page to show the other players available"). Every
  // other screen is the record; these are the alternatives, a different
  // record on each.
  'now-cd': {
    settings: settings({ deck: 'cd' }),
    async run(page) {
      await play(page, 'Wax and Wane')
      await page.waitForTimeout(15000)
      await top(page)
    },
  },
  'now-cassette': {
    settings: settings({ deck: 'cassette' }),
    async run(page) {
      await play(page, 'Crackle')
      await page.waitForTimeout(15000)
      await top(page)
    },
  },
  'now-reel': {
    settings: settings({ deck: 'reel' }),
    async run(page) {
      await play(page, 'Bass Trap')
      await page.waitForTimeout(15000)
      await top(page)
    },
  },
  'now-jukebox': {
    settings: settings({ deck: 'jukebox' }),
    async run(page) {
      await play(page, 'Acetate')
      await page.waitForTimeout(15000)
      await top(page)
    },
  },
  // 03: the words going round a turning record, and a close-up of them for
  // the lens (James, 2026-10-11: "use a vinyl and zoom in to see the
  // lyrics"). The close-up is cut from the same screen at full resolution:
  // the record's frame (the orbit's parent), with room for the words round it.
  'lyrics-vinyl': {
    settings: settings({ deck: 'vinyl', lyricsAroundStyle: 'orbit' }),
    async run(page, ctx, save) {
      await play(page, 'The Long Way Round')
      await page.waitForTimeout(16000)
      await top(page)
      await page.waitForTimeout(400)
      const box = await page.evaluate(() => {
        const frame = document.querySelector('[data-lyrics-around="orbit"]')?.parentElement
        if (!frame) return null
        const r = frame.getBoundingClientRect()
        const side = Math.min(r.width * 1.4, window.innerWidth)
        const x = Math.max(0, Math.min(window.innerWidth - side, r.left + r.width / 2 - side / 2))
        const y = Math.max(0, r.top + r.height / 2 - side / 2)
        return { x, y, width: side, height: side }
      })
      if (!box) throw new Error('no lyrics round the record to zoom in on')
      await save('lyrics-zoom', await page.screenshot({ clip: box }))
    },
  },
  // 02: one record's page — Play, Shuffle, the songs with their preview and
  // ⋯ — under "Each album, its own sleeve" (James, 2026-10-11).
  album: {
    settings: settings(),
    async run(page) {
      // The record in the Albums carousel, found by its title (the example
      // library's names are the same in every language; the button's label
      // is "Open <title>" in each). Not by position: the carousel is shuffled,
      // and the artist page's albums became a Discography carousel
      // (2026-11-02). Not through the search either, which leaves result
      // counts on the tabs. A tap on a record off to the side brings it to
      // the middle; the next one opens it.
      await tab(page, 'albums')
      const record = page.locator('button[aria-label*="Second Pressing"]').first()
      // ⚠️ Exactly one tap once it is in the middle: the carousel stays
      // "visible" under the album page, and a tap too many plays the record.
      // The shelf says which record is in the middle (`aria-current`, Shelf.tsx).
      // Brought into view first: since 1.1 the page springs to rest on a shelf.
      await record.scrollIntoViewIfNeeded()
      await page.waitForTimeout(900)
      for (let i = 0; i < 4; i++) {
        const centred = (await record.getAttribute('aria-current')) === 'true'
        await record.click()
        await page.waitForTimeout(900)
        if (centred) break
      }
      await top(page)
    },
  },
  // 02: the Mix tab — two records turning, each deck's BPM, B synced to A and
  // the crossfader a little towards B (James, 2026-12-04: "do it now", after
  // the review notes led with Mix and no screenshot showed it). Since
  // 2026-12-17 the example library opens Mix with its records already on the
  // decks (`readyExampleDecks`: Counterweight on A, Locked Groove on B, one
  // waiting behind each), so the shot uses those rather than choosing any.
  mix: {
    settings: settings(),
    async run(page) {
      await tabButton(page, 'mix').click()
      await page.locator('.jx-mix').waitFor()
      // Both tempos known, then both decks playing.
      // Told by both Sync buttons coming on: "working it out" has a label too.
      await page.waitForFunction(() => document.querySelectorAll('.jx-mix-tempo button:not([disabled])').length === 2, null, { timeout: 60000 })
      for (const button of await page.locator('.jx-mix-play').all()) await button.click()
      await page.locator('.jx-mix-tempo button').nth(1).click()
      await page.locator('.jx-mix-fader input').evaluate((el) => {
        const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
        set.call(el, '0.3')
        el.dispatchEvent(new Event('input', { bubbles: true }))
      })
      await page.waitForTimeout(2500)
      await top(page)
    },
  },
  // 05: Bedside — the record, the time and the song, dim on black (James,
  // 2026-10-11: "add a final screen about the bedside mode"). Its button is
  // in Now Playing's folded row; found by `data-mode`, clicked through the DOM
  // because the fold hides it. The clock is held at 9:41, the time the store
  // kit's status bar shows.
  bedside: {
    settings: settings({ deck: 'vinyl' }),
    async run(page) {
      await play(page, 'Forty-five')
      await page.waitForTimeout(9000)
      await page.clock.setFixedTime(new Date(2026, 9, 11, 9, 41))
      await page.evaluate(() => {
        const button = document.querySelector('[data-mode="bedside"]')
        if (!button) throw new Error('no Bedside button on Now Playing')
        button.click()
      })
      await page.waitForTimeout(2500)
    },
  },
  // 07: the Podcasts tab: the newest episodes on the shelf, the shows below.
  podcasts: {
    settings: settings(),
    storage: () => ({ 'jukebox:podcasts:v1': podcastLibrary() }),
    network: podcastNetwork,
    async run(page) {
      await tab(page, 'podcasts')
      await page.locator('.jx-pod-latest [data-shelf-item]').nth(SHOWS.length - 1).waitFor({ state: 'attached' })
      await picturesDrawn(page)
      await page.waitForTimeout(1500)
      await top(page)
      await page.waitForTimeout(400)
    },
  },
  // 08: the Audiobooks tab: two books on the shelf, then the catalogue, which
  // folds behind Explore once there is a shelf.
  audiobooks: {
    settings: settings(),
    storage: () => ({ 'jukebox:audiobooks': bookShelf(), 'jukebox:podcasts:v1': { ...podcastLibrary(chaptersHeard()), shows: [] } }),
    network: bookNetwork,
    async run(page) {
      await tab(page, 'audiobooks')
      await page.locator('.jx-actions .jx-btn[aria-expanded="false"]').click()
      await page.locator('.jx-list .jx-row', { hasText: BOOKS[2][0] }).waitFor()
      await top(page)
      await page.waitForTimeout(1500)
    },
  },
}

function pngInfo(buf) {
  return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20), colourType: buf[25] }
}

async function serve(ctx, network) {
  await ctx.route('**/*', async (route) => {
    const url = new URL(route.request().url())
    if (url.origin !== ORIGIN) {
      // A capture's own made-up answers, with the CORS header a real browser wants.
      const made = network?.(url)
      return made ? route.fulfill({ ...made, headers: { 'access-control-allow-origin': '*' } }) : route.abort()
    }
    let p = decodeURIComponent(url.pathname)
    if (p.endsWith('/')) p += 'index.html'
    try {
      const file = path.join(dist, p)
      await route.fulfill({ body: await readFile(file), contentType: TYPES[path.extname(file)] ?? 'application/octet-stream' })
    } catch {
      await route.fulfill({ status: 404, body: '' })
    }
  })
}

const only = process.argv.slice(2)
const devices = DEVICES.filter((d) => !process.env.DEVICE || process.env.DEVICE.split(',').includes(d.key))
const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] })
let bad = 0
for (const dev of devices) {
  await mkdir(path.join(here, rawDir(dev.dir)), { recursive: true })
  for (const [name, capture] of Object.entries(CAPTURES)) {
    if (only.length && !only.some((p) => name.startsWith(p))) continue
    const ctx = await browser.newContext({
      viewport: { width: dev.width, height: dev.height }, deviceScaleFactor: dev.dpr,
      isMobile: true, hasTouch: true, colorScheme: 'light', locale: LOCALE,
    })
    await serve(ctx, capture.network)
    await ctx.addInitScript(({ blob, done, storage }) => {
      localStorage.setItem('unisim-jukebox-settings', JSON.stringify(blob))
      for (const key of done) localStorage.setItem(key, '1')
      for (const [key, value] of Object.entries(storage)) localStorage.setItem(key, JSON.stringify(value))
    }, { blob: capture.settings, done: DONE_ONCE, storage: capture.storage?.() ?? {} })
    await ctx.addInitScript(captureMode)
    await ctx.addInitScript((lang) => {
      try { localStorage.setItem('universal:language:jukebox', lang) } catch { /* captured in English, and the check below says so */ }
    }, APP_LANGUAGE)
    const page = await ctx.newPage()
    const errors = []
    page.on('pageerror', (e) => errors.push(String(e)))
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
    if (process.env.CAPTURE_DEBUG) { page.on('console', (m) => console.log('  console', m.type(), m.text().slice(0, 300))); page.on('worker', (w) => console.log('  worker', w.url().slice(0, 80))) }
    await page.goto(`${ORIGIN}/index.html`)
    await page.waitForTimeout(1200)
    try {
      await exampleLibrary(page)
      await capture.run(page, ctx, async (extra, buf) => {
        await writeFile(path.join(here, rawDir(dev.dir), `${extra}.png`), buf)
        console.log(`OK  ${rawDir(dev.dir)}/${extra}.png (close-up)`)
      })
    } catch (err) {
      console.error(`FAIL ${rawDir(dev.dir)}/${name}: ${err.message.split('\n')[0]}`)
      bad++
    }
    const out = path.join(here, rawDir(dev.dir), `${name}.png`)
    const buf = await page.screenshot()
    await writeFile(out, buf)
    const { w, h, colourType } = pngInfo(buf)
    const ok = w === dev.width * dev.dpr && h === dev.height * dev.dpr && colourType === 2
    if (!ok) bad++
    console.log(`${ok ? 'OK ' : 'BAD'} ${rawDir(dev.dir)}/${name}.png ${w}x${h}${colourType === 2 ? '' : ' has alpha'}${errors.length ? ` (page errors: ${errors.length}: ${errors[0].slice(0, 120)})` : ''}`)
    await ctx.close()
  }
}
await browser.close()
if (bad) {
  console.error(`${bad} problem(s) — check the output above`)
  process.exit(1)
}
