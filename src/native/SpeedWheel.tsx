// SpeedWheel.tsx — the podcast speed as a spinning wheel (James, 2026-12-05:
// "Instead of number chips for 1x have a spinner to choose between them").
// The wheel itself is the SDK's `ValueWheel` (0.271.0), the suite's spinner.

import { ValueWheel } from '@unisim/sdk'
import '../components/valueWheel.css'
import { SPEEDS, formatSpeed } from '../lib/podcasts/speed'
import { SpeedIcon } from '../components/WheelIcons'

export function SpeedWheel({ speed, locale, label, onChange, onTapChosen }: {
  speed: number
  locale?: string
  label: string
  onChange(speed: number): void
  /** The speed already in the band was tapped: close the sheet. */
  onTapChosen?: () => void
}) {
  return (
    <ValueWheel
      values={SPEEDS}
      value={speed}
      format={(s) => formatSpeed(s, locale)}
      icon={(s) => <SpeedIcon speed={s} speeds={SPEEDS} />}
      label={label}
      onChange={onChange}
      onTapChosen={onTapChosen}
      same={(a, b) => Math.abs(a - b) < 0.001}
    />
  )
}
