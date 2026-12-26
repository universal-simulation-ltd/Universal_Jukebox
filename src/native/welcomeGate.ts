// When the welcome card (Welcome.tsx) can show.

import { isNativeShell } from '../lib/nativeFile'
import { phoneScreens } from './shell'

/** Whether the welcome can show in this build at all. */
export function welcomeEnabled(): boolean {
  return isNativeShell() || (import.meta.env.DEV && phoneScreens())
}
