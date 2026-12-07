import { useState } from 'react'
import { quietUnavailable } from '../lib/audioGraph'
import { WheelSheet } from '@unisim/sdk'
import './valueWheel.css'
import { LevelIcon } from './WheelIcons'
import { LOUD_STEPS_DB, QUIET_STEPS_DB, useSettingsStore } from '../stores/settingsStore'
import { ModeButton } from './ModeButton'
import { useT } from '../i18n'

// "Quiet" and "Loud" in the row under the records, beside Output (James,
// 2026-09-28: add Extra quiet "to the options bar at bottom of now playing" —
// "on click don't show slider, instead cycle through a few different options",
// then "also add an option for 'loud' with +10, 20, 30 db"). Each tap steps
// Off → ±10 → ±20 → ±30 dB → Off. Both drive the one `levelDb` setting, so
// tapping Loud while Quiet is on starts Loud from +10 and turns Quiet off. The
// Settings ▸ Sound slider moves in 5 dB steps; a level set there between these
// steps goes on to the next step further out.
// Since 2026-12-06 a tap opens a wheel of those steps instead of moving on one
// (James: "on all the rotating icons on click open up a drawer with a spinner
// like we did for x speed. Do this for quiet and loud too").
// Hold either one (half a second) and it goes straight back to off, 0 dB
// (James, 2026-11-21: "if you tap and hold, it should then revert to the
// original number"). The release after the hold isn't also a tap.

export default function LevelButton({ kind }: { kind: 'quiet' | 'loud' }) {
  const levelDb = useSettingsStore((s) => s.levelDb)
  const set = useSettingsStore((s) => s.set)
  const [picking, setPicking] = useState(false)
  const t = useT()
  if (quietUnavailable()) return null
  const sign = kind === 'quiet' ? -1 : 1
  // How far out THIS button is, in positive dB; 0 when off or the other one is on.
  const mine = Math.max(0, sign * levelDb)
  const steps: readonly number[] = kind === 'quiet' ? QUIET_STEPS_DB : LOUD_STEPS_DB
  const on = mine > 0
  const word = kind === 'quiet' ? t('player.level_quiet') : t('player.level_loud')
  const db = (v: number) => t(v < 0 ? 'player.level_minus_db' : 'player.level_plus_db', { db: t.num(Math.round(Math.abs(v))) })
  const shown = db(sign * mine)
  // The wheel: off, then each step further out. A level set between steps in
  // Settings ▸ Sound opens on the step nearest it.
  const values = [0, ...steps]
  const nearest = values.reduce((a, b) => (Math.abs(b - sign * mine) < Math.abs(a - sign * mine) ? b : a), 0)

  return (
    <>
      <ModeButton
        label={on ? shown : word}
        on={on}
        ariaLabel={on ? `${word}, ${shown}. ${t('player.level_hold_off')}` : word}
        onClick={() => setPicking(true)}
        onLongPress={() => set('levelDb', 0)}
      >
        {kind === 'quiet' ? <QuietGlyph /> : <LoudGlyph />}
      </ModeButton>
      {picking && (
        <WheelSheet
          title={word}
          label={word}
          values={values}
          value={nearest}
          format={(v) => (v === 0 ? t('common.off') : db(v))}
          icon={(v) => <LevelIcon db={v} />}
          onChange={(v) => set('levelDb', v)}
          onClose={() => setPicking(false)}
        />
      )}
    </>
  )
}

const stroke = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round' } as const

/** A speaker with one small wave. */
export function QuietGlyph() {
  return (
    <svg viewBox="0 0 20 20" className="h-[18px] w-[18px]" {...stroke} aria-hidden>
      <path d="M3 8v4h3l4 3.5v-11L6 8z" />
      <path d="M13.5 8.2a2.6 2.6 0 0 1 0 3.6" />
    </svg>
  )
}

/** A speaker with three waves. */
export function LoudGlyph() {
  return (
    <svg viewBox="0 0 20 20" className="h-[18px] w-[18px]" {...stroke} aria-hidden>
      <path d="M2.5 8v4h3l4 3.5v-11L5.5 8z" />
      <path d="M12.5 8.2a2.6 2.6 0 0 1 0 3.6M14.7 6.3a5.3 5.3 0 0 1 0 7.4M16.9 4.4a8 8 0 0 1 0 11.2" />
    </svg>
  )
}
