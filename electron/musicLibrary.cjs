// The Mac's Music app library, for the page — the desktop half of
// `src/lib/appleMusic.ts`, which on the iPhone talks to `AppleMusicPlugin.swift`.
//
// James, 2026-12-10: "do the music app support, I will then switch from folder
// library to music library so it always matches what is on my iPhone".
//
// Three parts:
//
//   1. The helper (`music-library/JukeboxMusicLibrary.swift`), started once and
//      kept: iTunesLibrary is native-only, so it reads the Music app's list.
//   2. `jukebox:music-library` IPC: the same calls the iPhone plugin answers
//      (`status`, `requestAccess`, `songs`, `artwork`, `prepare`, `lyrics`), so
//      the library store and the player need no Mac-only path.
//   3. The `jukebox-music:` scheme, which serves a song's bytes to the page.
//      ⚠️ The page reads a file in RANGES (`NativeFile.slice` in
//      `lib/nativeFile.ts`, and the <audio> element's seeking), so every reply
//      honours `Range` with a real 206. A whole-file answer would read every
//      song in full just to scan its tags.
//
// ⚠️ THE PAGE NEVER NAMES A PATH. It asks for `jukebox-music://song/<id>.<ext>`
// and this file looks the id up in what the helper last listed. A path from
// the page would make this a way to read any file on the Mac.
//
// No copy is made, unlike the iPhone: the Music app's files are ordinary files
// here, so the song plays from where it is.

const { app, ipcMain, protocol } = require('electron')
const { spawn } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const { Readable } = require('node:stream')
const { parseRange } = require('./byteRange.cjs')

const SCHEME = 'jukebox-music'

const TYPES = {
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  m4b: 'audio/mp4',
  aac: 'audio/aac',
  mp4: 'audio/mp4',
  flac: 'audio/flac',
  wav: 'audio/wav',
  aif: 'audio/aiff',
  aiff: 'audio/aiff',
  ogg: 'audio/ogg',
  opus: 'audio/ogg',
  lrc: 'text/plain; charset=utf-8',
}

/** Formats an <audio> element in Electron plays. ALAC shares .m4a with AAC, so it is told apart by `kind`. */
const PLAYABLE = new Set(['mp3', 'm4a', 'm4b', 'aac', 'mp4', 'flac', 'wav', 'aif', 'aiff', 'ogg', 'opus'])

/** Must run before `app` is ready. */
function registerMusicScheme() {
  if (process.platform !== 'darwin') return
  protocol.registerSchemesAsPrivileged([
    { scheme: SCHEME, privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true, corsEnabled: true } },
  ])
}

// ── The helper ───────────────────────────────────────────────────────────────

let helper = null
let nextId = 1
const pending = new Map()

function helperPath() {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'JukeboxMusicLibrary')
    : path.join(__dirname, 'music-library', 'build', 'JukeboxMusicLibrary')
}

function startHelper() {
  if (helper) return helper
  const child = spawn(helperPath(), [], { stdio: ['pipe', 'pipe', 'inherit'] })
  let buffer = ''
  child.stdout.setEncoding('utf8')
  child.stdout.on('data', (chunk) => {
    buffer += chunk
    let newline
    while ((newline = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, newline)
      buffer = buffer.slice(newline + 1)
      let message
      try {
        message = JSON.parse(line)
      } catch {
        continue
      }
      const waiting = pending.get(message.id)
      if (!waiting) continue
      pending.delete(message.id)
      if (message.ok) waiting.resolve(message.result)
      else waiting.reject(Object.assign(new Error(message.error || 'Music library error'), { denied: !!message.denied }))
    }
  })
  const fail = (err) => {
    if (helper === child) helper = null
    for (const waiting of pending.values()) waiting.reject(err)
    pending.clear()
  }
  child.on('error', fail)
  child.on('exit', () => fail(new Error('The Music library helper stopped.')))
  helper = child
  return child
}

function ask(op, args = {}) {
  const child = startHelper()
  const id = nextId++
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject })
    child.stdin.write(JSON.stringify({ id, op, ...args }) + '\n')
  })
}

app.on('will-quit', () => helper?.kill())

// ── What the Music app holds, as last read ───────────────────────────────────

/** Song id → { path, size, ext, lrc }; filled by `readSongs`. */
let index = new Map()
/** Music-app album id → a song id on it that has a picture. */
let artFor = new Map()
let reading = null

function extOf(file) {
  return path.extname(file).slice(1).toLowerCase()
}

/** A `.lrc` saved beside the song with its own name, as LRCGET writes them. */
function lrcBeside(file) {
  const candidate = file.slice(0, file.length - path.extname(file).length) + '.lrc'
  try {
    const stat = fs.statSync(candidate)
    return stat.isFile() && stat.size > 0 ? { path: candidate, size: stat.size } : null
  } catch {
    return null
  }
}

/**
 * The Music app's songs, sorted into those that play here and the counts of
 * those that do not. The same answer shape as `AppleMusicPlugin.songs`, plus
 * `missing` and `lossless`, which only a Mac has.
 */
async function readSongs() {
  const { songs } = await ask('songs')
  const next = new Map()
  const nextArt = new Map()
  const out = []
  let cloudOnly = 0
  let protectedCount = 0
  let missing = 0
  let lossless = 0
  for (const song of songs) {
    if (song.protected) {
      protectedCount++
      continue
    }
    if (!song.path) {
      cloudOnly++
      continue
    }
    let stat
    try {
      stat = fs.statSync(song.path)
    } catch {
      stat = null
    }
    // Listed by the Music app, but the file has gone (moved, or in the Bin,
    // which the app is not allowed to read anyway).
    if (!stat || !stat.isFile()) {
      missing++
      continue
    }
    const ext = extOf(song.path)
    // ⚠️ Apple Lossless: an .m4a like AAC, which Chromium cannot decode. Left
    // out and counted, rather than a record that fails the moment it plays.
    if (/lossless/i.test(song.kind || '') || !PLAYABLE.has(ext)) {
      lossless++
      continue
    }
    const lrc = lrcBeside(song.path)
    next.set(song.id, { path: song.path, size: stat.size, ext, lrc })
    if (song.art && !nextArt.has(song.albumId)) nextArt.set(song.albumId, song.id)
    out.push({
      id: song.id,
      albumId: song.albumId,
      title: song.title,
      duration: song.duration,
      ext,
      added: song.added,
      artist: song.artist,
      albumArtist: song.albumArtist,
      album: song.album,
      genre: song.genre,
      trackNo: song.trackNo,
      discNo: song.discNo,
      year: song.year,
      size: stat.size,
      lrcSize: lrc ? lrc.size : undefined,
    })
  }
  index = next
  artFor = nextArt
  return { songs: out, total: songs.length, cloudOnly, protected: protectedCount, missing, lossless }
}

/** After a relaunch the page plays from the library it kept, before anything asked for `songs`. */
async function ensureIndex() {
  if (index.size > 0) return
  if (!reading) reading = readSongs().finally(() => (reading = null))
  await reading
}

// ── The page's calls ─────────────────────────────────────────────────────────

async function access() {
  try {
    await ensureIndex()
    return { status: 'authorized' }
  } catch (err) {
    if (err && err.denied) return { status: 'denied' }
    throw err
  }
}

const calls = {
  status: access,
  requestAccess: access,
  songs: () => readSongs(),
  async artwork({ albumId, size }) {
    await ensureIndex()
    const songId = artFor.get(String(albumId))
    if (!songId) return {}
    return ask('artwork', { songId, size: Number(size) || 600 })
  },
  async prepare({ id }) {
    await ensureIndex()
    const song = index.get(String(id))
    if (!song) throw new Error('That song is no longer in the Music library.')
    return { uri: `${SCHEME}://song/${id}.${song.ext}`, size: song.size }
  },
  async lyrics({ id }) {
    await ensureIndex()
    const song = index.get(String(id))
    if (!song || !song.lrc) return {}
    try {
      return { text: fs.readFileSync(song.lrc.path, 'utf8').replace(/^﻿/, ''), from: 'lrc' }
    } catch {
      return {}
    }
  },
}

// ── Serving the bytes ────────────────────────────────────────────────────────

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Range',
  'Access-Control-Expose-Headers': 'Content-Range, Content-Length, Accept-Ranges',
}

async function serve(request) {
  const url = new URL(request.url)
  const kind = url.hostname
  const name = decodeURIComponent(url.pathname.replace(/^\//, ''))
  const id = name.replace(/\.[^.]*$/, '')
  await ensureIndex().catch(() => {})
  const song = index.get(id)
  const file = !song ? null : kind === 'song' ? song.path : kind === 'lrc' && song.lrc ? song.lrc.path : null
  if (!file) return new Response(null, { status: 404, headers: CORS })

  let size
  try {
    size = fs.statSync(file).size
  } catch {
    return new Response(null, { status: 404, headers: CORS })
  }
  const type = TYPES[extOf(file)] || 'application/octet-stream'
  const range = parseRange(request.headers.get('Range'), size)
  if (range === 'unsatisfiable') {
    return new Response(null, { status: 416, headers: { ...CORS, 'Content-Range': `bytes */${size}` } })
  }
  const { start, end } = range || { start: 0, end: size - 1 }
  const body = size === 0 ? null : Readable.toWeb(fs.createReadStream(file, { start, end }))
  return new Response(body, {
    status: range ? 206 : 200,
    headers: {
      ...CORS,
      'Content-Type': type,
      'Content-Length': String(size === 0 ? 0 : end - start + 1),
      'Accept-Ranges': 'bytes',
      ...(range ? { 'Content-Range': `bytes ${start}-${end}/${size}` } : {}),
    },
  })
}

/** Once `app` is ready. */
function installMusicLibrary() {
  if (process.platform !== 'darwin') return
  protocol.handle(SCHEME, serve)
  ipcMain.handle('jukebox:music-library', async (_event, op, args) => {
    const call = calls[op]
    if (!call) throw new Error(`Unknown Music library call: ${op}`)
    return call(args || {})
  })
}

module.exports = { registerMusicScheme, installMusicLibrary }
