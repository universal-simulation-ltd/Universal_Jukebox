// The one-time welcome on the phone app (James,
// 2026-12-18: "the same welcome card" as Workplace Assess's): the SDK's
// <WelcomeCard>, in Jukebox's words and record-label red. On a
// fresh install a second card asks which tabs go on the bar.
//
// Everyone sees it once, people updating included (SDK 0.312.0, James
// 2026-12-18: a reminder of what the app is, and a chance to pick a
// language). The tab question still only follows it on a fresh install. Phone app only:
// never the website or the Windows/Mac app (both run `isNativeShell()` false);
// in `npm run dev`, `?app` shows it too. Not in the store captures, which run
// the built bundle in a browser. Reset to defaults in Tune brings it back once
// (Settings.tsx, resetWelcome()).
//
// The language line offers what Tune this app's Language row offers (the
// SDK's offeredLanguages(), the card's default) and sets it the same way
// (LanguageRow in Settings.tsx), so the two always agree.

import { WelcomeCard, useGlobalPreferences, useUniversal, type Language } from '@unisim/sdk'
import { useT, type MessageKey } from '../i18n'
import { PHONE_TABS, hiddenLast } from '../lib/tabs'
import { useSettingsStore, type HomeTab } from '../stores/settingsStore'
import { HAD_JUKEBOX_BEFORE } from './firstRun'
import { welcomeEnabled } from './welcomeGate'

/**
 * The second card (SDK 0.326.0, James 2026-12-26; it was this app's own sheet,
 * TabChooser, from 2026-12-06): which tabs go on the bar. A fresh install only:
 * someone who had the app keeps the bar they made. It offers every tab the bar
 * can carry (PHONE_TABS), so one added later is asked about with no change
 * here. Tune is not offered: it is always on the bar.
 */
export function Welcome({ tabs }: { tabs: readonly { view: string; label: MessageKey; Icon: () => JSX.Element }[] }) {
  const t = useT()
  const { split } = useGlobalPreferences()
  const { appLanguage, setGlobalLanguage, setAppLanguage } = useUniversal()
  const pick = (lang: Language) => {
    if (split) {
      setAppLanguage(lang)
    } else {
      if (appLanguage) setAppLanguage(null)
      setGlobalLanguage(lang)
    }
  }
  return (
    <WelcomeCard
      icon={`${import.meta.env.BASE_URL}icon-192.png`}
      title={t('native.welcome_card_title')}
      body={t('native.welcome_card_body')}
      colors={['#7a160e', '#b42318']}
      onLanguage={pick}
      enabled={welcomeEnabled()}
      tabs={HAD_JUKEBOX_BEFORE ? null : {
        options: tabs
          .filter((tab) => PHONE_TABS.includes(tab.view as HomeTab))
          .map(({ view, label, Icon }) => ({ id: view, label: t(label), icon: <Icon /> })),
        onChoose: (ids) => {
          // The chosen ones in the bar's own order; the rest hidden, after them.
          const hiddenTabs = PHONE_TABS.filter((tab) => !ids.includes(tab))
          useSettingsStore.getState().patch({ tabOrder: hiddenLast([...PHONE_TABS], hiddenTabs), hiddenTabs })
        },
        tune: 'Tune',
      }}
      signOff
    />
  )
}
