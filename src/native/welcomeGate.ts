// When the welcome card (Welcome.tsx) can show, apart from the component so
// TabChooser can wait on it.

import { welcomePending } from '@unisim/sdk'
import { isNativeShell } from '../lib/nativeFile'
import { HAD_JUKEBOX_BEFORE } from './firstRun'
import { phoneScreens } from './shell'

/** Whether the welcome can show in this build at all. */
export function welcomeEnabled(): boolean {
  return isNativeShell() || (import.meta.env.DEV && phoneScreens())
}

/** Whether the welcome is still to come here (for a first-run step that waits on it). */
export function welcomeStillToCome(): boolean {
  return welcomeEnabled() && welcomePending(!HAD_JUKEBOX_BEFORE)
}
