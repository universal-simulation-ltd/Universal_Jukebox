// The one-time welcome on the phone app's first ever launch (James,
// 2026-12-18: "the same welcome card" as Workplace Assess's): the SDK's
// <WelcomeCard>, in Jukebox's words and record-label red. It comes first; the
// tab chooser (TabChooser.tsx) waits until it closes.
//
// Fresh installs only: `fresh` is `firstRun`'s HAD_JUKEBOX_BEFORE, read before
// any store writes its keys. Someone updating never sees it. Phone app only:
// never the website or the Windows/Mac app (both run `isNativeShell()` false);
// in `npm run dev`, `?app` shows it too. Not in the store captures, which run
// the built bundle in a browser. Reset to defaults in Tune brings it back once
// (Settings.tsx, resetWelcome()).
//
// The language line offers what Tune this app's Language row offers (the
// SDK's offeredLanguages(), the card's default) and sets it the same way
// (LanguageRow in Settings.tsx), so the two always agree.

import { WelcomeCard, useGlobalPreferences, useUniversal, type Language } from '@unisim/sdk'
import { useT } from '../i18n'
import { HAD_JUKEBOX_BEFORE } from './firstRun'
import { welcomeEnabled } from './welcomeGate'

export function Welcome() {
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
      fresh={!HAD_JUKEBOX_BEFORE}
    />
  )
}
