import { describe, expect, it } from 'vitest'
import { BOOT_BLANK_MS, BOOT_MAX_MS, BOOT_MAX_WEB_MS, bootPhase } from './boot'

describe('what shows while the library is read at launch', () => {
  it('is blank at first, so a quick read never flashes a loading screen', () => {
    expect(bootPhase(true, 0)).toBe('blank')
    expect(bootPhase(true, BOOT_BLANK_MS - 1)).toBe('blank')
  })

  it('is the turning record for a slow read, never the front door', () => {
    expect(bootPhase(true, BOOT_BLANK_MS)).toBe('waiting')
    // Past the old 2.5s cap, where the welcome screen used to show.
    expect(bootPhase(true, 2500)).toBe('waiting')
    expect(bootPhase(true, BOOT_MAX_MS - 1)).toBe('waiting')
  })

  it('opens the moment the library is back', () => {
    expect(bootPhase(false, 0)).toBe('open')
    expect(bootPhase(false, BOOT_BLANK_MS)).toBe('open')
  })

  it('gives up on a read that never settles, and shows the app', () => {
    expect(bootPhase(true, BOOT_MAX_MS)).toBe('open')
  })

  it('gives up sooner in a browser, where a database can hang for good', () => {
    expect(bootPhase(true, BOOT_MAX_WEB_MS - 1, BOOT_MAX_WEB_MS)).toBe('waiting')
    expect(bootPhase(true, BOOT_MAX_WEB_MS, BOOT_MAX_WEB_MS)).toBe('open')
  })
})
