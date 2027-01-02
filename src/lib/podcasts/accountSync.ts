// The podcast library following the account: the network and the timing.
// What goes up and how it meets this device is `sync.ts` (pure, and where the
// design is written down); this runs it.
//
//   • A change here is stamped at once (signed in: for that account; signed
//     out: a guest's), and signed in it goes up a moment later: the follows
//     and Up Next after 1.5 s, the places at most every 30 s while an episode
//     plays (they change every 5 s) and at once when the app goes away.
//   • When an account arrives, and again when the app comes back (at most
//     every 30 s), the three rows are read in one request and each set meets
//     this device by the suite's rules (`decide`, `mergePlaces`).
//   • Fire-and-forget and silent, like the suite's synced settings: offline,
//     a refusal or a row too big cost the sync and nothing else. A failed
//     write leaves this device's stamp newer than the row, so the next read
//     sends it again.
//
// `createPodcastSync` takes everything it touches as arguments, so the tests
// can run two devices against one pretend account
// (`podcasts/accountSync.test.ts`). The app's one instance is at the end.

import { useEffect } from 'react'
import { create } from 'zustand'
import { useUniversal } from '@unisim/sdk'
import type { PodcastLibrary } from './library'
import {
  ROWS,
  applyFollows,
  applyUpNext,
  decide,
  encodeFollows,
  encodePlaces,
  encodeUpNext,
  followsKey,
  mergeFollows,
  mergePlaces,
  mergeUpNext,
  parseFollows,
  parsePlaces,
  parseUpNext,
  placesFrom,
  readStamp,
  samePlaces,
  upNextKey,
  type Stamp,
  type SyncSet,
} from './sync'

/** Where this device keeps its stamps. */
export const STAMPS_KEY = 'jukebox:podcasts-sync'
/** What an account left on this phone when another one arrived, kept until it comes back. */
export const LEFT_KEY = (uid: string): string => `jukebox:podcasts-left:${uid}`
const FOLLOWS_DELAY_MS = 1500
const PLACES_EVERY_MS = 30_000
const RESUME_THROTTLE_MS = 30_000

/** The few calls of the Supabase client used, so a test can stand in for it. */
export interface PrefsTable {
  read(apps: string[]): Promise<{ app: string; data: unknown }[] | null>
  write(uid: string, rows: { app: string; data: unknown }[]): Promise<boolean>
}

export interface SyncStatus {
  /** The follows are too many to fit the account's row: they stay on this device. */
  tooManyShows: boolean
}

export interface PodcastSyncDeps {
  getLib(): PodcastLibrary
  /** Put the account's version here: NOT a change of this device's (no stamp, nothing sent). */
  adopt(fn: (lib: PodcastLibrary) => PodcastLibrary): void
  /** Whether this device's player has an episode loaded (it keeps it: `applyUpNext`). */
  playerLoaded(): boolean
  subscribe(listener: (lib: PodcastLibrary, before: PodcastLibrary) => void): () => void
  storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
  onStatus?(status: SyncStatus): void
  now?(): number
}

interface Stored {
  follows?: Stamp
  upNext?: Stamp
  /** The account the places were last merged with. */
  uid?: string
}

/** One account's podcasts, set aside: only the sets that were its own. */
interface Left extends Partial<Pick<PodcastLibrary, 'shows' | 'current' | 'queue' | 'progress'>> {
  follows?: Stamp
  upNext?: Stamp
}

export interface PodcastSync {
  /** The account, or null signed out; `table` is how to reach it. */
  setUser(uid: string | null, table: PrefsTable | null): Promise<void>
  /** Read the account and meet it (an account arriving, the app coming back). */
  pull(): Promise<void>
  /** Send what is waiting now (the app going away). */
  flush(): Promise<void>
  dispose(): void
}

export function createPodcastSync(deps: PodcastSyncDeps): PodcastSync {
  const now = deps.now ?? Date.now
  let uid: string | null = null
  let table: PrefsTable | null = null
  let quiet = 0
  const lib0 = deps.getLib()
  let keys = { follows: followsKey(lib0), upNext: upNextKey(lib0) }
  let progressRef = lib0.progress
  const dirty = new Set<SyncSet>()
  let timer: ReturnType<typeof setTimeout> | null = null
  let lastPlacesPush = 0
  let pulling: Promise<void> | null = null
  let tooMany = false

  const read = (): Stored => {
    try {
      const raw = JSON.parse(deps.storage.getItem(STAMPS_KEY) ?? 'null') as Record<string, unknown> | null
      if (!raw || typeof raw !== 'object') return {}
      const out: Stored = {}
      const f = readStamp(raw.follows)
      const u = readStamp(raw.upNext)
      if (f) out.follows = f
      if (u) out.upNext = u
      if (typeof raw.uid === 'string' && raw.uid) out.uid = raw.uid
      return out
    } catch {
      return {}
    }
  }
  const write = (s: Stored): void => {
    try {
      deps.storage.setItem(STAMPS_KEY, JSON.stringify(s))
    } catch { /* storage off: the stamps hold for this launch only */ }
  }

  const status = (next: boolean): void => {
    if (next === tooMany) return
    tooMany = next
    deps.onStatus?.({ tooManyShows: next })
  }

  // A library made before any of this existed was made signed out: a guest's,
  // so a first sign-in merges it with the account's rather than losing it.
  {
    const s = read()
    let changed = false
    const at = lib0.updatedAt || now()
    if (!s.follows && lib0.shows.length) { s.follows = { at, guest: true }; changed = true }
    if (!s.upNext && (lib0.current || lib0.queue.length)) { s.upNext = { at, guest: true }; changed = true }
    if (changed) write(s)
  }

  const adopt = (fn: (lib: PodcastLibrary) => PodcastLibrary): void => {
    quiet++
    try {
      deps.adopt(fn)
    } finally {
      quiet--
    }
  }

  const schedule = (): void => {
    if (!uid || !dirty.size) return
    const placesOnly = dirty.size === 1 && dirty.has('places')
    const delay = placesOnly ? Math.max(FOLLOWS_DELAY_MS, PLACES_EVERY_MS - (now() - lastPlacesPush)) : FOLLOWS_DELAY_MS
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => {
      timer = null
      void send([...dirty])
    }, delay)
  }

  /** What is here was left by another account: it never goes up to this one. */
  const notMine = (owner: string | undefined): boolean => !!uid && !!owner && owner !== uid

  const send = async (sets: SyncSet[]): Promise<void> => {
    if (!uid || !table || !sets.length) return
    const lib = deps.getLib()
    const at = now()
    const s = read()
    const rows: { app: string; data: unknown }[] = []
    for (const set of sets) {
      dirty.delete(set)
      if (notMine(set === 'places' ? s.uid : s[set]?.uid)) continue
      if (set === 'follows') {
        const stampAt = s.follows && !s.follows.guest ? s.follows.at : at
        const row = encodeFollows(lib, stampAt)
        status(!row)
        if (!row) continue
        rows.push({ app: ROWS.follows, data: row })
        s.follows = { at: stampAt, uid }
      } else if (set === 'upNext') {
        const stampAt = s.upNext && !s.upNext.guest ? s.upNext.at : at
        rows.push({ app: ROWS.upNext, data: encodeUpNext(lib, stampAt) })
        s.upNext = { at: stampAt, uid }
      } else {
        rows.push({ app: ROWS.places, data: encodePlaces(lib.progress, at) })
        lastPlacesPush = at
      }
    }
    write(s)
    if (rows.length) await table.write(uid, rows).catch(() => false)
  }

  const unsubscribe = deps.subscribe((lib, before) => {
    if (lib === before) return
    const followsNow = followsKey(lib)
    const upNextNow = upNextKey(lib)
    const changedFollows = followsNow !== keys.follows
    const changedUpNext = upNextNow !== keys.upNext
    const changedPlaces = lib.progress !== progressRef
    keys = { follows: followsNow, upNext: upNextNow }
    progressRef = lib.progress
    if (quiet > 0 || !(changedFollows || changedUpNext || changedPlaces)) return
    const s = read()
    // Signed out, or before this account's own has been read, a change is made
    // to whatever the last account left here: it is still that account's.
    for (const set of [changedFollows && 'follows', changedUpNext && 'upNext'] as const) {
      if (!set) continue
      const was = s[set]
      if (notMine(was?.uid)) s[set] = { ...was, at: now() }
      else if (uid) s[set] = { at: now(), uid }
      else s[set] = { at: now(), guest: true, ...(was?.uid ? { uid: was.uid } : {}) }
      dirty.add(set)
    }
    if (changedPlaces) dirty.add('places')
    write(s)
    schedule()
  })

  /**
   * Another account's podcasts are here: set them aside before this account's
   * take their place, since some may not be online (no signal, a change made
   * signed out, a list too long to send, your own audiobooks). False = no room,
   * so nothing may be replaced.
   */
  const setAside = (s: Stored, me: string): boolean => {
    const owner = [s.uid, s.follows?.uid, s.upNext?.uid].find((u) => u && u !== me)
    if (!owner) return true
    const { shows, current, queue, progress } = deps.getLib()
    const left: Left = {
      ...(s.follows?.uid === owner ? { follows: s.follows, shows } : {}),
      ...(s.upNext?.uid === owner ? { upNext: s.upNext, current, queue } : {}),
      ...(s.uid === owner ? { progress } : {}),
    }
    try {
      deps.storage.setItem(LEFT_KEY(owner), JSON.stringify(left))
      return true
    } catch {
      return false
    }
  }

  /** Put back what this account left here, before it meets what is online. */
  const putBack = (s: Stored, me: string): void => {
    let left: Left | null = null
    try {
      left = JSON.parse(deps.storage.getItem(LEFT_KEY(me)) ?? 'null') as Left | null
    } catch { /* unreadable: what is online stands */ }
    if (!left) return
    const { shows, current = null, queue, progress } = left
    adopt((lib) => ({
      ...lib,
      ...(shows ? { shows } : {}),
      ...(queue ? { current: deps.playerLoaded() ? lib.current : current, queue } : {}),
      ...(progress ? { progress } : {}),
    }))
    if (shows && left.follows) s.follows = left.follows
    if (queue && left.upNext) s.upNext = left.upNext
    if (progress) s.uid = me
  }

  const pullOnce = async (): Promise<void> => {
    const me = uid
    if (!me || !table) return
    const got = await table.read(Object.values(ROWS)).catch(() => null)
    if (!got || uid !== me) return
    const byApp = new Map(got.map((r) => [r.app, r.data]))
    const follows = parseFollows(byApp.get(ROWS.follows))
    const upNext = parseUpNext(byApp.get(ROWS.upNext))
    const places = parsePlaces(byApp.get(ROWS.places))
    const s = read()
    const at = now()
    const out = new Set<SyncSet>()
    if (!setAside(s, me)) return
    putBack(s, me)

    switch (decide(s.follows ?? null, follows, me)) {
      case 'apply':
        adopt((lib) => applyFollows(lib, follows!, at))
        s.follows = { at: follows!.at, uid: me }
        break
      case 'merge':
        adopt((lib) => mergeFollows(lib, follows!, at))
        s.follows = { at, uid: me }
        out.add('follows')
        break
      case 'push':
        if (s.follows?.guest) s.follows = { at, uid: me }
        out.add('follows')
        break
      case 'clear':
        adopt((lib) => applyFollows(lib, { v: 1, at, shows: [] }, at))
        s.follows = { at, uid: me }
        break
    }

    switch (decide(s.upNext ?? null, upNext, me)) {
      case 'apply':
        adopt((lib) => applyUpNext(lib, upNext!, at, deps.playerLoaded()))
        s.upNext = { at: upNext!.at, uid: me }
        break
      case 'merge':
        adopt((lib) => mergeUpNext(lib, upNext!, at))
        s.upNext = { at, uid: me }
        out.add('upNext')
        break
      case 'push':
        if (s.upNext?.guest) s.upNext = { at, uid: me }
        out.add('upNext')
        break
      case 'clear':
        adopt((lib) => applyUpNext(lib, { v: 1, at, current: null, queue: [] }, at, deps.playerLoaded()))
        s.upNext = { at, uid: me }
        break
    }

    // Places: always merged, episode by episode. Another account's places on
    // this phone are not this one's: the account's replace them, and nothing
    // of theirs goes up.
    const switched = !!s.uid && s.uid !== me
    if (places || switched) adopt((lib) => {
      const progress = switched ? (places ? placesFrom(places) : {}) : mergePlaces(lib.progress, places!)
      return progress === lib.progress ? lib : { ...lib, progress, updatedAt: at }
    })
    if (!switched && !samePlaces(places, encodePlaces(deps.getLib().progress, at))) out.add('places')
    s.uid = me
    write(s)
    deps.storage.removeItem(LEFT_KEY(me))
    if (out.size) await send([...out])
  }

  const pull = (): Promise<void> => {
    if (pulling) return pulling
    pulling = pullOnce().finally(() => {
      pulling = null
    })
    return pulling
  }

  return {
    async setUser(next, nextTable) {
      table = nextTable
      if (next === uid) return
      uid = next
      if (timer) {
        clearTimeout(timer)
        timer = null
      }
      if (!next) {
        status(false)
        return
      }
      // A read still under way was for the account before: this one needs its own.
      if (pulling) await pulling
      if (uid === next) await pull()
    },
    pull,
    async flush() {
      if (timer) {
        clearTimeout(timer)
        timer = null
      }
      if (uid && dirty.size) await send([...dirty])
    },
    dispose() {
      if (timer) clearTimeout(timer)
      unsubscribe()
    },
  }
}

// ── The app's one instance ───────────────────────────────────────────────────

/** For Tune ▸ Podcasts: what the sync wants said. */
export const usePodcastSyncStatus = create<SyncStatus>(() => ({ tooManyShows: false }))

let instance: PodcastSync | null = null

async function podcastSync(): Promise<PodcastSync> {
  if (instance) return instance
  const { usePodcastStore } = await import('../../stores/podcastStore')
  instance ??= createPodcastSync({
    getLib: () => usePodcastStore.getState().lib,
    adopt: (fn) => usePodcastStore.getState().adopt(fn),
    playerLoaded: () => !!usePodcastStore.getState().player.id,
    subscribe: (listener) => usePodcastStore.subscribe((now, before) => listener(now.lib, before.lib)),
    storage: window.localStorage,
    onStatus: (s) => usePodcastSyncStatus.setState(s),
  })
  return instance
}

type Client = ReturnType<typeof useUniversal>['supabase']

function prefsTable(supabase: Client): PrefsTable {
  return {
    async read(apps) {
      const { data, error } = await supabase.from('user_app_prefs').select('app,data').in('app', apps)
      return error ? null : ((data ?? []) as { app: string; data: unknown }[])
    },
    async write(uid, rows) {
      const { error } = await supabase
        .from('user_app_prefs')
        .upsert(rows.map((r) => ({ user_id: uid, app: r.app, data: r.data })), { onConflict: 'user_id,app' })
      return !error
    },
  }
}

/**
 * Keep the podcast library and the account in step. Mounted once, by the
 * phone screens (the Podcasts tab is the phone app's).
 */
export function usePodcastAccountSync(): void {
  const { supabase, session, config } = useUniversal()
  const user = session?.user as { id: string; is_anonymous?: boolean } | undefined
  const uid = !config.noAccounts && user && !user.is_anonymous ? user.id : null

  useEffect(() => {
    let live = true
    void podcastSync().then((sync) => {
      if (live) void sync.setUser(uid, uid ? prefsTable(supabase) : null)
    })
    return () => {
      live = false
    }
  }, [supabase, uid])

  useEffect(() => {
    let last = Date.now()
    const onVisibility = () => {
      if (!instance) return
      if (document.visibilityState === 'hidden') {
        void instance.flush()
        return
      }
      if (Date.now() - last < RESUME_THROTTLE_MS) return
      last = Date.now()
      void instance.pull()
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => document.removeEventListener('visibilitychange', onVisibility)
  }, [])
}
