// WheelIcons.tsx — a picture beside each choice on a spinner (the SDK `ValueWheel`'s
// `icon`), so the wheel reads at a glance (James, 2026-12-07: "Have a look in
// every spinner if there's icons or images we can add to each choice to make
// it more visual"). Each one DRAWS ITS VALUE, rather than being the same
// symbol on every row: the speed's needle swings, the level's bars fill, the
// sleep clock fills up. The Player wheel uses the machines' own miniatures.
//
// Ink is `currentColor` (the wheel row's colour); the accent is `.jx-wheel-acc`
// (valueWheel.css), which follows the theme colour.

const SIZE = 'h-8 w-8'
const line = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round' } as const

/** A speedometer: the needle across a half dial, slow on the left, fast on the right. */
export function SpeedIcon({ speed, speeds }: { speed: number; speeds: readonly number[] }) {
  const i = Math.max(0, speeds.findIndex((s) => Math.abs(s - speed) < 0.001))
  const share = speeds.length > 1 ? i / (speeds.length - 1) : 0.5
  const a = Math.PI * (1 - share) // π (left) → 0 (right)
  const x = 16 + Math.cos(a) * 10
  const y = 20 - Math.sin(a) * 10
  return (
    <svg viewBox="0 0 32 32" className={SIZE} aria-hidden>
      <path d="M4 20a12 12 0 0 1 24 0" {...line} strokeOpacity="0.35" strokeWidth="2.4" />
      <path d={`M4 20a12 12 0 0 1 ${(16 + Math.cos(a) * 12 - 4).toFixed(2)} ${(-Math.sin(a) * 12).toFixed(2)}`} className="jx-wheel-acc" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
      <path d={`M16 20L${x.toFixed(2)} ${y.toFixed(2)}`} {...line} strokeWidth="2" />
      <circle cx="16" cy="20" r="2.2" fill="currentColor" />
    </svg>
  )
}

/**
 * A level meter: six bars, three lit at 0 dB. Quiet takes bars away (−10 two,
 * −20 one, −30 none), Loud adds them (+10 four … +30 all six).
 */
export function LevelIcon({ db }: { db: number }) {
  const lit = Math.max(0, Math.min(6, 3 + Math.round(db / 10)))
  return (
    <svg viewBox="0 0 32 32" className={SIZE} aria-hidden>
      {Array.from({ length: 6 }, (_, i) => {
        const h = 6 + i * 3.6
        return (
          <rect
            key={i}
            x={3 + i * 4.6}
            y={27 - h}
            width="3.2"
            height={h}
            rx="1.2"
            className={i < lit ? 'jx-wheel-acc' : undefined}
            fill="currentColor"
            fillOpacity={i < lit ? 1 : 0.22}
          />
        )
      })}
    </svg>
  )
}

/**
 * The sleep timer as a clock filling up: the first hour as a wedge (15 min a
 * quarter), and past an hour an outer ring for the rest. Off is the moon,
 * faint and crossed.
 */
export function SleepIcon({ minutes }: { minutes: number | null }) {
  if (minutes === null) {
    return (
      <svg viewBox="0 0 32 32" className={SIZE} aria-hidden>
        <path d="M20.5 7.5a9 9 0 1 0 4 12.6 7 7 0 0 1-4-12.6Z" {...line} strokeOpacity="0.45" />
        <path d="M6 26 26 6" {...line} strokeOpacity="0.45" />
      </svg>
    )
  }
  const first = Math.min(60, minutes) / 60
  const rest = Math.max(0, Math.min(60, minutes - 60)) / 60
  const wedge = (share: number, r: number) => {
    if (share >= 0.999) return `M16 ${16 - r}a${r} ${r} 0 1 1 0 ${2 * r}a${r} ${r} 0 1 1 0 ${-2 * r}Z`
    const a = share * 2 * Math.PI
    const x = 16 + Math.sin(a) * r
    const y = 16 - Math.cos(a) * r
    return `M16 16L16 ${16 - r}A${r} ${r} 0 ${share > 0.5 ? 1 : 0} 1 ${x.toFixed(2)} ${y.toFixed(2)}Z`
  }
  const arc = (share: number, r: number) => {
    const a = share * 2 * Math.PI
    const x = 16 + Math.sin(a) * r
    const y = 16 - Math.cos(a) * r
    return share >= 0.999
      ? `M16 ${16 - r}a${r} ${r} 0 1 1 0 ${2 * r}a${r} ${r} 0 1 1 0 ${-2 * r}`
      : `M16 ${16 - r}A${r} ${r} 0 ${share > 0.5 ? 1 : 0} 1 ${x.toFixed(2)} ${y.toFixed(2)}`
  }
  return (
    <svg viewBox="0 0 32 32" className={SIZE} aria-hidden>
      <circle cx="16" cy="16" r="10" {...line} strokeOpacity="0.35" />
      <path d={wedge(first, 10)} className="jx-wheel-acc" fill="currentColor" />
      {rest > 0 && <path d={arc(rest, 14)} className="jx-wheel-acc" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />}
    </svg>
  )
}

/** The podcast shows' order: a bookmark (as followed), a fresh dot (latest episode), A to Z. */
export function ShowsOrderIcon({ order }: { order: 'followed' | 'latest' | 'name' }) {
  return (
    <svg viewBox="0 0 32 32" className={SIZE} aria-hidden>
      {order === 'name' ? (
        <>
          <text x="4" y="14" fontSize="11" fontWeight="700" fill="currentColor">A</text>
          <text x="4" y="28" fontSize="11" fontWeight="700" fill="currentColor" fillOpacity="0.5">Z</text>
          <path d="M23 6v20M19 22l4 4 4-4" className="jx-wheel-acc" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </>
      ) : (
        <>
          <path d="M5 10h13M5 16h13M5 22h13" {...line} strokeOpacity="0.45" />
          {order === 'followed' ? (
            <path d="M21 6h7v19l-3.5-3-3.5 3Z" className="jx-wheel-acc" fill="currentColor" />
          ) : (
            <>
              <circle cx="24.5" cy="10" r="4" className="jx-wheel-acc" fill="currentColor" />
              <path d="M24.5 17v8M21.5 22l3 3 3-3" {...line} />
            </>
          )}
        </>
      )}
    </svg>
  )
}
