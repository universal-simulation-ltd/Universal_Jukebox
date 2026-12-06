// Alerts: a word or a name, searched across every podcast, and a notification
// when a new episode mentions it (James, 2026-12-06: "set an alert for that
// actor so that if he appears in any podcasts, I get notified" — checked by
// the phone, no server).
//
// The checking is the iPhone's own (`ios/App/App/PodcastAlerts.swift`): the
// same check whether the app asked for it on opening or iOS woke the app in
// the background (BGAppRefreshTask, whose timing iOS decides — a few times a
// day). This side keeps the list (the synced `podcastAlerts` setting), hands
// it to the phone, and takes back what the phone has seen since.
//
// iPhone only for now: Android has no podcast engine yet, and a browser can't
// check while closed.

import { create } from 'zustand'
import { registerPlugin } from '@capacitor/core'
import { pluginRegistered } from '../nativePlugins'
import { getT } from '../../i18n/runtime'
import { countryOf } from './search'
import { ALERT_SEEN_MAX, sanitiseAlerts, useSettingsStore, type PodcastAlert } from '../../stores/settingsStore'

const PLUGIN = 'JukeboxAlerts'
/** Checked on opening at most this often. */
const OPEN_CHECK_MS = 30 * 60_000
const LAST_CHECK = 'jukebox:alerts-checked'

interface AlertsPlugin {
  set(options: { alerts: PodcastAlert[]; words: { one: string; many: string }; country?: string }): Promise<void>
  get(): Promise<{ alerts: PodcastAlert[] }>
  check(): Promise<{ found: { term: string; count: number }[] }>
  /** The alert whose notification opened the app, once. */
  takeOpened(): Promise<{ term?: string }>
  addListener(event: 'opened', fn: (e: { term?: string }) => void): Promise<{ remove(): void }>
}

let plugin: AlertsPlugin | null = null
/**
 * ⚠️ NEVER FROM AN `async` FUNCTION, AND NEVER `await`ED. A Capacitor plugin is
 * a Proxy that answers every property, `then` included, so a promise resolving
 * to it (or an `await` of it) calls a native "then" that doesn't exist and
 * hangs: the first build's alerts never reached the phone (`lib/trackNotify.ts`
 * has the same warning).
 */
function native(): AlertsPlugin | null {
  if (!alertsSupported()) return null
  if (!plugin) plugin = registerPlugin<AlertsPlugin>(PLUGIN)
  return plugin
}

/** Can this device keep alerts? */
export function alertsSupported(): boolean {
  return pluginRegistered(PLUGIN)
}

function words() {
  const t = getT()
  return {
    one: t('podcasts.alert_new_one', { term: '{term}' }),
    many: t('podcasts.alert_new_other', { term: '{term}', count: '{count}' }),
  }
}

/** The list as the phone now has it, merged into the setting, and handed back. */
async function sync(): Promise<void> {
  const p = native()
  if (!p) return
  const mine = useSettingsStore.getState().podcastAlerts
  let merged = mine
  try {
    const theirs = (await p.get()).alerts ?? []
    merged = mine.map((a) => {
      const there = theirs.find((b) => b.term.toLowerCase() === a.term.toLowerCase())
      if (!there) return a
      const seen = [...new Set([...a.seen, ...there.seen])].slice(-ALERT_SEEN_MAX)
      return seen.length === a.seen.length ? a : { ...a, seen }
    })
    if (merged.some((a, i) => a !== mine[i])) useSettingsStore.getState().set('podcastAlerts', merged)
  } catch {
    // Nothing on the phone yet.
  }
  await p.set({ alerts: merged, words: words(), country: countryOf(navigator.language) })
}

/** Ask the phone to look now (it notifies for anything new). */
export async function checkAlertsNow(): Promise<void> {
  const p = native()
  if (!p || useSettingsStore.getState().podcastAlerts.length === 0) return
  await sync()
  try {
    await p.check()
    localStorage.setItem(LAST_CHECK, String(Date.now()))
  } catch {
    // Offline: the next opening, or iOS, tries again.
  }
  await sync()
}

/** Add an alert for `term`; what is out there now counts as seen. Returns false if notifications are refused. */
export async function addAlert(term: string, seenNow: string[]): Promise<boolean> {
  const clean = term.trim()
  if (!clean) return false
  const list = useSettingsStore.getState().podcastAlerts
  if (!list.some((a) => a.term.toLowerCase() === clean.toLowerCase())) {
    useSettingsStore.getState().set('podcastAlerts', sanitiseAlerts([...list, { term: clean, at: Date.now(), seen: seenNow }]))
  }
  await sync()
  return askToNotify()
}

export function removeAlert(term: string): PodcastAlert[] {
  const before = useSettingsStore.getState().podcastAlerts
  useSettingsStore.getState().set('podcastAlerts', before.filter((a) => a.term.toLowerCase() !== term.toLowerCase()))
  void sync()
  return before
}

export function restoreAlerts(list: PodcastAlert[]): void {
  useSettingsStore.getState().set('podcastAlerts', list)
  void sync()
}

/** The notification permission, asked for the first time an alert is set. */
async function askToNotify(): Promise<boolean> {
  try {
    const notify = registerPlugin<{ permission(): Promise<{ state: string }>; request(): Promise<{ state: string }> }>('JukeboxNotify')
    const now = (await notify.permission()).state
    if (now === 'granted') return true
    if (now === 'denied') return false
    return (await notify.request()).state === 'granted'
  } catch {
    return false
  }
}

/**
 * Once, at launch: hand the phone the list, check if it has been a while, keep
 * the phone's copy current as the list changes (here or synced from another
 * device), and open an alert's results when its notification is tapped.
 */
export function startAlerts(open: (term: string) => void): void {
  if (!alertsSupported()) return
  void (async () => {
    const p = native()
    if (!p) return
    await sync()
    const last = Number(localStorage.getItem(LAST_CHECK) ?? 0)
    if (Date.now() - last > OPEN_CHECK_MS) void checkAlertsNow()
    const opened = await p.takeOpened().catch(() => ({ term: undefined }))
    if (opened.term) open(opened.term)
    await p.addListener('opened', (e) => { if (e.term) open(e.term) })
  })().catch(() => {})
  useSettingsStore.subscribe((now, before) => {
    if (now.podcastAlerts !== before.podcastAlerts) void native()?.set({ alerts: now.podcastAlerts, words: words(), country: countryOf(navigator.language) })
  })
}


/** "Show this alert's results": a tapped notification asking the Find page to search. */
export const useFindRequest = create<{ term: string | null; n: number; ask(term: string): void }>((set) => ({
  term: null,
  n: 0,
  ask: (term) => set((s) => ({ term, n: s.n + 1 })),
}))
