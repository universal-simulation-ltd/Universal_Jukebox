// The first open of the app: which tabs go on the bar (James, 2026-12-06: "On
// the first time of launching Jukebox, ask the user what they want to select
// for the bottom navigation ... in the future we might add more and they would
// have to appear there as well"). Once, on a fresh install only (`firstRun`);
// someone who had the app keeps the bar they made. The rows are every tab the
// bar can carry (`PHONE_TABS`, through NativeApp's tab list), so a tab added
// later is offered here with no change to this file. All start unticked
// (the suite rule for switches); the button goes live once one is ticked.
// Closed without choosing, the bar stays as it comes. Tune is not offered: it
// is always on the bar, where the tabs can be changed again.

import { useEffect, useState } from 'react'
import { BottomSheet, WELCOME_CLOSED_EVENT } from '@unisim/sdk'
import { useT, type MessageKey } from '../i18n'
import { PHONE_TABS, hiddenLast } from '../lib/tabs'
import { useSettingsStore, type HomeTab } from '../stores/settingsStore'
import { HAD_JUKEBOX_BEFORE } from './firstRun'
import { welcomeStillToCome } from './welcomeGate'

const CHOSEN_KEY = 'jukebox:tabs-chosen'

function alreadyAsked(): boolean {
  try {
    return localStorage.getItem(CHOSEN_KEY) !== null
  } catch {
    return true
  }
}

function markAsked() {
  try {
    localStorage.setItem(CHOSEN_KEY, '1')
  } catch { /* nothing to keep it in: it asks again next time */ }
}

export function TabChooser({ tabs }: { tabs: readonly { view: string; label: MessageKey; Icon: () => JSX.Element }[] }) {
  const t = useT()
  // A fresh install, or a welcome still waiting from a launch that was closed
  // before it was put away: the chooser follows the welcome either way.
  const [open, setOpen] = useState(() => (!HAD_JUKEBOX_BEFORE || welcomeStillToCome()) && !alreadyAsked())
  const [picked, setPicked] = useState<HomeTab[]>([])
  const [waiting, setWaiting] = useState(() => open && welcomeStillToCome())
  useEffect(() => {
    if (!waiting) return
    const go = () => setWaiting(false)
    window.addEventListener(WELCOME_CLOSED_EVENT, go)
    return () => window.removeEventListener(WELCOME_CLOSED_EVENT, go)
  }, [waiting])
  if (!open || waiting) return null
  const offered = tabs.filter((tab): tab is typeof tab & { view: HomeTab } => PHONE_TABS.includes(tab.view as HomeTab))

  const close = () => {
    markAsked()
    setOpen(false)
  }
  const done = () => {
    // The ticked ones in the bar's own order; the rest hidden, after them.
    const hiddenTabs = PHONE_TABS.filter((tab) => !picked.includes(tab))
    useSettingsStore.getState().patch({ tabOrder: hiddenLast([...PHONE_TABS], hiddenTabs), hiddenTabs })
    close()
  }

  return (
    <BottomSheet label={t('native.choose_tabs_title')} title={t('native.choose_tabs_title')} onClose={close}>
      <div className="jx-tabpick">
        <ul className="jx-list">
          {offered.map(({ view, label, Icon }) => {
            const on = picked.includes(view)
            return (
              <li key={view}>
                <button
                  type="button"
                  className={`jx-row jx-tabpick-row${on ? ' on' : ''}`}
                  aria-pressed={on}
                  onClick={() => setPicked((p) => (on ? p.filter((x) => x !== view) : [...p, view]))}
                >
                  <span className="jx-tabpick-icon" aria-hidden><Icon /></span>
                  <b>{t(label)}</b>
                  <span className="jx-tabpick-tick" aria-hidden>
                    {on && <svg viewBox="0 0 16 16"><path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>}
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
        <p className="jx-fine">{t('native.choose_tabs_note')}</p>
        <button type="button" className="jx-btn primary" disabled={picked.length === 0} onClick={done}>
          {t('native.choose_tabs_go')}
        </button>
      </div>
    </BottomSheet>
  )
}
