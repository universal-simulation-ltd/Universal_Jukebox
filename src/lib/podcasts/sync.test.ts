import { describe, expect, it } from 'vitest'
import { emptyLibrary, follow, markPlayed, queueLast, savePosition, setCurrent, type EpisodeRef, type PodcastLibrary } from './library'
import {
  PLACES_MAX,
  ROWS,
  ROW_BUDGET,
  UP_NEXT_MAX,
  applyFollows,
  applyUpNext,
  bytes,
  decide,
  encodeFollows,
  encodePlaces,
  encodeUpNext,
  mergeFollows,
  mergePlaces,
  mergeUpNext,
  parseFollows,
  parsePlaces,
  parseUpNext,
  samePlaces,
} from './sync'
import { LEFT_KEY, STAMPS_KEY, createPodcastSync, type PodcastSync, type PrefsTable } from './accountSync'

const T0 = 1_765_000_000_000

const show = (n: number, at = T0) => ({ id: `s${n}`, feedUrl: `https://feeds.example.com/show-${n}.xml`, title: `Show ${n}`, artwork: `https://img.example.com/${n}.jpg`, followedAt: at })
const ref = (id: string, feed = 1): EpisodeRef => ({ id, feedUrl: show(feed).feedUrl, url: `https://cdn.example.com/${id}.mp3`, title: `Episode ${id}`, showTitle: `Show ${feed}`, durationSec: 3600, published: T0 })

function libWith(...shows: number[]): PodcastLibrary {
  return shows.reduce((lib, n) => follow(lib, show(n), T0 + n), emptyLibrary())
}

describe('decide (the suite rule, per set)', () => {
  it('newest wins, a device that never changed takes the account, a guest merges', () => {
    expect(decide(null, null, 'u')).toBe('none')
    expect(decide(null, { at: 5 }, 'u')).toBe('apply')
    expect(decide({ at: 9, uid: 'u' }, null, 'u')).toBe('push')
    expect(decide({ at: 9, uid: 'u' }, { at: 5 }, 'u')).toBe('push')
    expect(decide({ at: 3, uid: 'u' }, { at: 5 }, 'u')).toBe('apply')
    expect(decide({ at: 5, uid: 'u' }, { at: 5 }, 'u')).toBe('none')
    expect(decide({ at: 1, guest: true }, { at: 5 }, 'u')).toBe('merge')
    expect(decide({ at: 1, guest: true }, null, 'u')).toBe('push')
    // Another account's stamp on a shared phone says nothing to this one.
    expect(decide({ at: 9, uid: 'other' }, { at: 5 }, 'u')).toBe('apply')
    expect(decide({ at: 9, uid: 'other' }, null, 'u')).toBe('clear')
    // Changed signed out, but in the library another account left: still theirs.
    expect(decide({ at: 9, guest: true, uid: 'other' }, { at: 5 }, 'u')).toBe('apply')
    expect(decide({ at: 9, guest: true, uid: 'other' }, null, 'u')).toBe('clear')
    expect(decide({ at: 9, guest: true, uid: 'u' }, { at: 5 }, 'u')).toBe('merge')
  })
})

describe('follows', () => {
  it('round-trips, keeps what this device knows of a show, and an unfollow travels', () => {
    let lib = libWith(1, 2, 3)
    lib = { ...lib, shows: lib.shows.map((s) => (s.feedUrl === show(2).feedUrl ? { ...s, pinned: true, seenUpTo: T0 + 60_000 } : s)) }
    const row = parseFollows(JSON.parse(JSON.stringify(encodeFollows(lib, 7))))!
    expect(row.at).toBe(7)
    expect(row.shows.map((t) => t[0])).toEqual(lib.shows.map((s) => s.feedUrl))

    // Another device that follows show 1 only, with its picture.
    const there = applyFollows(libWith(1), row, T0)
    expect(there.shows.map((s) => s.title)).toEqual(['Show 3', 'Show 2', 'Show 1'])
    expect(there.shows.find((s) => s.feedUrl === show(1).feedUrl)?.artwork).toBe(show(1).artwork)
    const two = there.shows.find((s) => s.feedUrl === show(2).feedUrl)!
    expect(two.pinned).toBe(true)
    expect(two.seenUpTo).toBe(T0 + 60_000)
    expect(two.id).toMatch(/^s/)

    // Unfollowed on the first device: gone from the second when applied.
    const fewer = { ...lib, shows: lib.shows.filter((s) => s.feedUrl !== show(3).feedUrl) }
    expect(applyFollows(there, encodeFollows(fewer, 8)!, T0).shows).toHaveLength(2)
  })

  it('a guest merge keeps both sides, this device first', () => {
    const merged = mergeFollows(libWith(4, 5), encodeFollows(libWith(1, 5), 3)!, T0)
    expect(merged.shows.map((s) => s.feedUrl)).toEqual([show(5).feedUrl, show(4).feedUrl, show(1).feedUrl])
  })

  it('fits the row: titles go first, and a list that cannot fit is not sent', () => {
    const many = Array.from({ length: 70 }, (_, i) => i).reduce((lib, n) => follow(lib, { ...show(n), title: `A show with a long and wordy title number ${n}`.padEnd(80, '.') }, T0), emptyLibrary())
    const row = encodeFollows(many, 1)!
    expect(row).not.toBeNull()
    expect(bytes(row)).toBeLessThanOrEqual(ROW_BUDGET)
    expect(row.shows).toHaveLength(70)
    expect(row.shows[0]).toHaveLength(5)
    expect(row.shows.some((t) => t.length === 4)).toBe(true)
    const tooMany = Array.from({ length: 200 }, (_, i) => i).reduce((lib, n) => follow(lib, show(n), T0), emptyLibrary())
    expect(encodeFollows(tooMany, 1)).toBeNull()
  })
})

describe('places', () => {
  it('merge episode by episode: the newer change wins, and unplayed beats an older played', () => {
    let a = emptyLibrary()
    a = savePosition(a, 'e1', 600, 3600, T0 + 10_000)
    a = markPlayed(a, ['e2'], true, T0 + 10_000, 3600)
    let b = emptyLibrary()
    b = savePosition(b, 'e1', 900, 3600, T0 + 20_000)
    b = markPlayed(b, ['e2'], false, T0 + 20_000)
    b = markPlayed(b, ['e2'], true, T0 + 5_000, 3600)
    b = markPlayed(b, ['e2'], false, T0 + 20_000)
    b = savePosition(b, 'e3', 60, 3600, T0 + 1_000)

    const merged = mergePlaces(a.progress, parsePlaces(JSON.parse(JSON.stringify(encodePlaces(b.progress, 1))))!)
    expect(merged.e1.sec).toBe(900)
    expect(merged.e2.played).toBeUndefined()
    expect(merged.e2.sec).toBe(0)
    expect(merged.e3.sec).toBe(60)

    // Nothing newer there: the same object back, nothing to adopt.
    const row = encodePlaces(merged, 2)
    expect(mergePlaces(merged, row)).toBe(merged)
    expect(samePlaces(row, encodePlaces(merged, 3))).toBe(true)
    expect(samePlaces(null, encodePlaces({}, 3))).toBe(true)
  })

  it('sends only the most recent, within the row', () => {
    let lib = emptyLibrary()
    for (let i = 0; i < PLACES_MAX + 50; i++) lib = savePosition(lib, `e${String(i).padStart(14, '0')}`, 120 + i, 3600, T0 + i * 1000)
    const row = encodePlaces(lib.progress, 1)
    expect(Object.keys(row.p)).toHaveLength(PLACES_MAX)
    expect(row.p[`e${String(PLACES_MAX + 49).padStart(14, '0')}`]).toBeDefined()
    expect(row.p[`e${String(0).padStart(14, '0')}`]).toBeUndefined()
    expect(bytes(row)).toBeLessThanOrEqual(ROW_BUDGET)
  })
})

describe('up next', () => {
  it('round-trips, fills pictures from the show, and keeps the episode loaded here', () => {
    let lib = setCurrent(libWith(1), ref('now'), T0)
    lib = queueLast(lib, ref('a'), T0)
    lib = queueLast(lib, ref('b'), T0)
    const row = parseUpNext(JSON.parse(JSON.stringify(encodeUpNext(lib, 4))))!
    const there = applyUpNext(libWith(1), row, T0, false)
    expect(there.current?.id).toBe('now')
    expect(there.queue.map((q) => q.id)).toEqual(['a', 'b'])
    expect(there.queue[0].artwork).toBe(show(1).artwork)

    const playingHere = setCurrent(libWith(1), ref('mine'), T0)
    const kept = applyUpNext(playingHere, row, T0, true)
    expect(kept.current?.id).toBe('mine')
    expect(kept.queue.map((q) => q.id)).toEqual(['a', 'b'])
  })

  it('caps the list, and a guest merge adds the account\'s after this device\'s', () => {
    let lib = libWith(1)
    for (let i = 0; i < UP_NEXT_MAX + 5; i++) lib = queueLast(lib, ref(`q${i}`), T0)
    const row = encodeUpNext(lib, 1)
    expect(row.queue.length).toBeLessThanOrEqual(UP_NEXT_MAX)
    expect(bytes(row)).toBeLessThanOrEqual(ROW_BUDGET)

    const mine = queueLast(libWith(1), ref('x'), T0)
    const theirs = queueLast(setCurrent(libWith(1), ref('y'), T0), ref('x'), T0)
    const merged = mergeUpNext(mine, encodeUpNext(theirs, 2), T0)
    expect(merged.current?.id).toBe('y')
    expect(merged.queue.map((q) => q.id)).toEqual(['x'])
  })
})

// ── Two devices, one account ─────────────────────────────────────────────────

class FakeAccount implements PrefsTable {
  rows = new Map<string, unknown>()
  writes = 0
  async read(apps: string[]) {
    return apps.filter((a) => this.rows.has(a)).map((app) => ({ app, data: JSON.parse(JSON.stringify(this.rows.get(app))) }))
  }
  async write(_uid: string, rows: { app: string; data: unknown }[]) {
    this.writes++
    for (const r of rows) {
      if (bytes(r.data) > 8000) return false
      this.rows.set(r.app, JSON.parse(JSON.stringify(r.data)))
    }
    return true
  }
}

interface Device {
  lib: PodcastLibrary
  sync: PodcastSync
  change(fn: (lib: PodcastLibrary) => PodcastLibrary): void
  storage: Map<string, string>
}

function device(start: PodcastLibrary, clock: { now: number }, stamps?: Map<string, string>): Device {
  const listeners = new Set<(lib: PodcastLibrary, before: PodcastLibrary) => void>()
  const storage = stamps ?? new Map<string, string>()
  const d = {} as Device
  d.lib = start
  d.storage = storage
  const set = (lib: PodcastLibrary) => {
    const before = d.lib
    if (lib === before) return
    d.lib = lib
    for (const l of listeners) l(lib, before)
  }
  d.change = (fn) => set(fn(d.lib))
  d.sync = createPodcastSync({
    getLib: () => d.lib,
    adopt: (fn) => set(fn(d.lib)),
    playerLoaded: () => false,
    subscribe: (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    storage: { getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => void storage.set(k, v), removeItem: (k) => void storage.delete(k) },
    now: () => clock.now,
  })
  return d
}

describe('the sync, two devices against one account', () => {
  it('a library made before sign-in is merged into the account, and the other device takes it', async () => {
    const clock = { now: T0 }
    const account = new FakeAccount()
    // The iPad, signed in first, with one show of its own.
    const ipad = device(libWith(9), clock)
    await ipad.sync.setUser('u', account)
    expect(account.rows.has(ROWS.follows)).toBe(true)

    // The iPhone had shows before this existed (a guest's library).
    let phoneLib = libWith(1, 2)
    phoneLib = savePosition(phoneLib, 'e1', 300, 3600, T0 + 5_000)
    const phone = device(phoneLib, clock)
    clock.now += 60_000
    await phone.sync.setUser('u', account)
    expect(phone.lib.shows.map((s) => s.feedUrl)).toEqual([show(2).feedUrl, show(1).feedUrl, show(9).feedUrl])

    clock.now += 60_000
    await ipad.sync.pull()
    expect(ipad.lib.shows).toHaveLength(3)
    expect(ipad.lib.progress.e1.sec).toBe(300)
  })

  it('a change goes up, the other device takes it on its next read, and nothing echoes back', async () => {
    const clock = { now: T0 }
    const account = new FakeAccount()
    const phone = device(emptyLibrary(), clock)
    const ipad = device(emptyLibrary(), clock)
    await phone.sync.setUser('u', account)
    await ipad.sync.setUser('u', account)

    clock.now += 1_000
    phone.change((lib) => follow(lib, show(3), clock.now))
    phone.change((lib) => setCurrent(lib, ref('ep', 3), clock.now))
    await phone.sync.flush()
    const writes = account.writes

    clock.now += 1_000
    await ipad.sync.pull()
    expect(ipad.lib.shows.map((s) => s.feedUrl)).toEqual([show(3).feedUrl])
    expect(ipad.lib.current?.id).toBe('ep')
    // Taking the account's set is not a change of the iPad's.
    await ipad.sync.flush()
    expect(account.writes).toBe(writes)

    // The iPad listens on; the phone picks up where it got to.
    clock.now += 1_000
    ipad.change((lib) => savePosition(lib, 'ep', 1234, 3600, clock.now))
    await ipad.sync.flush()
    clock.now += 1_000
    await phone.sync.pull()
    expect(phone.lib.progress.ep.sec).toBe(1234)

    // An unfollow on the phone travels.
    clock.now += 1_000
    phone.change((lib) => ({ ...lib, shows: [], updatedAt: clock.now }))
    await phone.sync.flush()
    clock.now += 1_000
    await ipad.sync.pull()
    expect(ipad.lib.shows).toEqual([])
  })

  it('signed out, changes stay here and are merged in on the next sign-in', async () => {
    const clock = { now: T0 }
    const account = new FakeAccount()
    const phone = device(libWith(1), clock)
    await phone.sync.setUser('u', account)
    await phone.sync.setUser(null, null)
    const writes = account.writes
    clock.now += 1_000
    phone.change((lib) => follow(lib, show(2), clock.now))
    await phone.sync.flush()
    expect(account.writes).toBe(writes)
    expect(JSON.parse(phone.storage.get(STAMPS_KEY)!).follows.guest).toBe(true)

    // Meanwhile another device added a show to the account.
    const ipad = device(emptyLibrary(), clock)
    await ipad.sync.setUser('u', account)
    clock.now += 1_000
    ipad.change((lib) => follow(lib, show(7), clock.now))
    await ipad.sync.flush()

    clock.now += 1_000
    await phone.sync.setUser('u', account)
    expect(phone.lib.shows.map((s) => s.feedUrl).sort()).toEqual([show(1).feedUrl, show(2).feedUrl, show(7).feedUrl].sort())
    expect(parseFollows(account.rows.get(ROWS.follows))!.shows).toHaveLength(3)
  })
})

describe('two accounts on one phone: neither gets the other’s podcasts', () => {
  /** Personal has used this phone, and everything is saved online. */
  async function usedByPersonal() {
    const clock = { now: T0 }
    const personal = new FakeAccount()
    const work = new FakeAccount()
    const phone = device(emptyLibrary(), clock)
    await phone.sync.setUser('personal', personal)
    clock.now += 1_000
    phone.change((lib) => savePosition(queueLast(follow(lib, show(1), clock.now), ref('mine'), clock.now), 'mine', 300, 3600, clock.now))
    await phone.sync.flush()
    clock.now += 1_000
    return { clock, personal, work, phone }
  }
  const nothingOfPersonal = (work: FakeAccount) => {
    const all = JSON.stringify([...work.rows.values()])
    expect(all).not.toContain('show-1')
    expect(all).not.toContain('mine')
  }

  it('an account with nothing saved starts empty, and stays so after a change and a second read', async () => {
    const { clock, personal, work, phone } = await usedByPersonal()
    await phone.sync.setUser('work', work)
    expect(phone.lib.shows).toEqual([])
    expect(phone.lib.queue).toEqual([])
    expect(phone.lib.progress).toEqual({})

    clock.now += 1_000
    phone.change((lib) => follow(lib, show(2), clock.now))
    await phone.sync.flush()
    await phone.sync.pull()
    nothingOfPersonal(work)
    expect(parseFollows(work.rows.get(ROWS.follows))!.shows.map((t) => t[0])).toEqual([show(2).feedUrl])

    // Back: Personal's own, as it was.
    clock.now += 1_000
    await phone.sync.setUser('personal', personal)
    expect(phone.lib.shows.map((s) => s.feedUrl)).toEqual([show(1).feedUrl])
    expect(phone.lib.queue.map((q) => q.id)).toEqual(['mine'])
    expect(phone.lib.progress.mine.sec).toBe(300)
  })

  it('a change made signed out does not turn it into a guest’s library', async () => {
    const { clock, work, phone } = await usedByPersonal()
    await phone.sync.setUser(null, null)
    phone.change((lib) => queueLast(follow(lib, show(3), clock.now), ref('later'), clock.now))
    clock.now += 1_000
    await phone.sync.setUser('work', work)
    expect(phone.lib.shows).toEqual([])
    await phone.sync.pull()
    nothingOfPersonal(work)
  })

  it('a change before the new account has been read (no signal) goes to neither', async () => {
    const { clock, work, phone } = await usedByPersonal()
    const offline: PrefsTable = { read: async () => null, write: (uid, rows) => work.write(uid, rows) }
    await phone.sync.setUser('work', offline)
    phone.change((lib) => savePosition(queueLast(follow(lib, show(3), clock.now), ref('later'), clock.now), 'mine', 900, 3600, clock.now))
    await phone.sync.flush()
    expect(work.rows.size).toBe(0)
  })

  it('what was never saved online comes back with its own account', async () => {
    const { clock, personal, work, phone } = await usedByPersonal()
    // No signal: a show followed and a place, neither of which went up.
    const offline: PrefsTable = { read: async () => null, write: async () => false }
    await phone.sync.setUser(null, null)
    await phone.sync.setUser('personal', offline)
    phone.change((lib) => savePosition(follow(lib, show(4), clock.now), 'lb:own-book', 120, 600, clock.now))
    await phone.sync.flush()
    clock.now += 1_000
    await phone.sync.setUser('work', work)
    expect(phone.lib.shows).toEqual([])
    clock.now += 1_000
    phone.change((lib) => follow(lib, show(2), clock.now))
    await phone.sync.flush()
    nothingOfPersonal(work)

    clock.now += 1_000
    await phone.sync.setUser('personal', personal)
    expect(phone.lib.shows.map((s) => s.feedUrl).sort()).toEqual([show(1).feedUrl, show(4).feedUrl])
    expect(phone.lib.progress['lb:own-book'].sec).toBe(120)
    expect(phone.storage.has(LEFT_KEY('personal'))).toBe(false)
    expect(parseFollows(personal.rows.get(ROWS.follows))!.shows).toHaveLength(2)
    expect(JSON.stringify([...personal.rows.values()])).not.toContain('show-2')
  })

  it('a change made signed out waits for the account it was made in', async () => {
    const { clock, personal, work, phone } = await usedByPersonal()
    await phone.sync.setUser(null, null)
    phone.change((lib) => follow(lib, show(3), clock.now))
    clock.now += 1_000
    await phone.sync.setUser('work', work)
    clock.now += 1_000
    await phone.sync.setUser('personal', personal)
    expect(phone.lib.shows.map((s) => s.feedUrl).sort()).toEqual([show(1).feedUrl, show(3).feedUrl])
  })

  it('a list too long to be online is set aside whole, and with no room nothing is replaced', async () => {
    const clock = { now: T0 }
    const personal = new FakeAccount()
    const work = new FakeAccount()
    const phone = device(emptyLibrary(), clock)
    await phone.sync.setUser('personal', personal)
    phone.change((lib) => Array.from({ length: 200 }, (_, i) => i).reduce((l, n) => follow(l, show(n), T0), lib))
    await phone.sync.flush()

    const set = phone.storage.set.bind(phone.storage)
    phone.storage.set = (k, v) => {
      if (k === LEFT_KEY('personal')) throw new Error('full')
      return set(k, v)
    }
    await phone.sync.setUser('work', work)
    expect(phone.lib.shows).toHaveLength(200)
    expect(work.rows.size).toBe(0)

    phone.storage.set = set
    await phone.sync.pull()
    expect(phone.lib.shows).toEqual([])
    await phone.sync.setUser('personal', personal)
    expect(phone.lib.shows).toHaveLength(200)
  })
})

describe('audiobooks from your own files stay on the phone (2026-12-18)', () => {
  it('sends neither their places nor one playing', () => {
    const mine: EpisodeRef = { id: 'lb:track-1', feedUrl: 'audiobook:local:album', showTitle: 'My book', title: 'Chapter 1', url: '' }
    const public1: EpisodeRef = { id: 'ab:book/ch1.mp3', feedUrl: 'audiobook:book', showTitle: 'A classic', title: 'Chapter 1', url: 'https://archive.org/x.mp3' }
    let lib = savePosition(emptyLibrary(), mine.id, 30, 600, T0)
    lib = savePosition(lib, public1.id, 40, 600, T0)
    lib = setCurrent(lib, mine, T0)
    expect(Object.keys(encodePlaces(lib.progress, T0).p)).toEqual([public1.id])
    expect(encodeUpNext(lib, T0).current).toBeNull()
    expect(encodeUpNext(setCurrent(lib, public1, T0), T0).current?.[0]).toBe(public1.id)
  })
})
