// Podcast playback speed: 0.8× to 3×, 1× unless chosen. The last choice is
// remembered (`settingsStore.podcastSpeed`) and Reset to defaults puts it back.

export const SPEED_MIN = 0.8
export const SPEED_MAX = 3
export const SPEED_DEFAULT = 1

/** The steps the speed button walks through and the picker offers. */
export const SPEEDS = [0.8, 0.9, 1, 1.1, 1.2, 1.3, 1.5, 1.75, 2, 2.5, 3] as const

/** Any value made a usable speed: a number in range, to two decimals; anything else is 1×. */
export function clampSpeed(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(n) || n <= 0) return SPEED_DEFAULT
  return Math.round(Math.min(SPEED_MAX, Math.max(SPEED_MIN, n)) * 100) / 100
}

/** The next step up, wrapping from the top back to the bottom. */
export function nextSpeed(current: number): number {
  const at = clampSpeed(current)
  return SPEEDS.find((s) => s > at + 0.001) ?? SPEEDS[0]
}

/** `1.25×` in the language's own number style. */
export function formatSpeed(speed: number, locale?: string): string {
  const n = clampSpeed(speed)
  let text: string
  try {
    text = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(n)
  } catch {
    text = String(n)
  }
  return `${text}×`
}
