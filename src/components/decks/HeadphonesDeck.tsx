import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode } from 'react'
import type { DeckFaceProps } from './face'
import { AlbumPicture } from './AlbumPicture'
import { useT } from '../../i18n'
import { mediaElements } from '../../lib/audio'
import { ensureGraph, ensureRunning } from '../../lib/audioGraph'

// Headphones (James, 2026-12-07: "a phone simulator with headphones coming
// out", then "how can we integrate it as a player instead of vinyl etc?"): a
// little phone with the album on its screen, earphones plugged into it, and
// pulses running down the curly wire to the beat.
//
// Drawn in one SVG, portrait, 100 × 150 — the frame's ratio in `SHAPES`.
//
// ⚠️ THE PLUG IS THE STATE, like the vinyl's arm: in the phone while the music
// plays, lying loose beside it when it stops, and left alone by a change of
// song (`plugged`, from `lib/plug.ts`). On Now Playing
// (`controls`) it is also a control: pull it out (drag it away, or tap it) and
// the music pauses; push it back in (drag it to the phone, or tap it) and it
// plays. The phone's ⏮ ⏯ ⏭ work too. All of them are HTML buttons over the
// drawing, so they can be focused and announced, and they stop their pointer
// and click events so the deck neither swipes nor opens the album under them.
//
// ⚠️ THE PULSES FOLLOW THE MUSIC where the app has an analyser (the website,
// Android: `ensureGraph`, which never builds one in the iPhone app because the
// audio graph stops the music on a locked iPhone). There, and on the podcast
// player (`meter` false), they come at a steady walk while it plays:
// decoration, like the notes drifting off the other machines, and they stop
// the moment the music does. A held chord still trickles: one at least every
// 0.9 s while there is sound.
//
// The colour is the theme's (`.jx-hp` in index.css reads `--jx-acc`).

type Pt = { x: number; y: number }

const W = 100
const H = 150
const JACK: Pt = { x: 50, y: 94 }
const LOOSE: Pt = { x: 26, y: 106 }
const SPLIT: Pt = { x: 52, y: 134 }
const PLUG_LEN = 9
const PLUG_IN = 9 // how near the jack a dropped plug goes back in
const SPEED = 48 // units a second along the wire

/** The wire from the plug to the split: a curl that dies out at both ends. */
function wire(from: Pt, to: Pt): Pt[] {
  const dx = to.x - from.x
  const dy = to.y - from.y
  const len = Math.hypot(dx, dy) || 1
  const nx = -dy / len
  const ny = dx / len
  const amp = Math.min(13, len * 0.26)
  const out: Pt[] = []
  for (let i = 0; i <= 48; i++) {
    const t = i / 48
    const curl = amp * Math.sin(2 * Math.PI * 1.25 * t) * Math.sin(Math.PI * t)
    out.push({ x: from.x + dx * t + nx * curl, y: from.y + dy * t + ny * curl })
  }
  return out
}

const pathOf = (pts: Pt[]) => pts.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(2)} ${p.y.toFixed(2)}`).join(' ')

function lengths(pts: Pt[]): number[] {
  const out = [0]
  for (let i = 1; i < pts.length; i++) out.push(out[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y))
  return out
}

function at(pts: Pt[], cum: number[], s: number): Pt {
  let i = 1
  while (i < cum.length - 1 && cum[i] < s) i++
  const a = pts[i - 1]
  const b = pts[i]
  const k = Math.min(1, Math.max(0, (s - cum[i - 1]) / (cum[i] - cum[i - 1] || 1)))
  return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k }
}

export default function HeadphonesDeck({ progress, spinning, plugged = spinning, reduced, url, hue, labelFade, slide, controls, meter = true }: DeckFaceProps) {
  const t = useT()
  const [drag, setDrag] = useState<Pt | null>(null)
  // Let go of, and waiting for the player to agree: the music takes a moment to
  // stop, and until it did the plug jumped back into the phone.
  const [dropped, setDropped] = useState<Pt | null>(null)
  useEffect(() => {
    if (!dropped) return
    const id = window.setTimeout(() => setDropped(null), 600)
    return () => window.clearTimeout(id)
  }, [dropped])
  useEffect(() => setDropped(null), [plugged])
  const plug = drag ?? dropped ?? (plugged ? JACK : LOOSE)
  const points = wire({ x: plug.x, y: plug.y + PLUG_LEN }, SPLIT)
  const cum = lengths(points)

  const live = useRef({ points, cum })
  live.current = { points, cum }

  // ── The pulses ─────────────────────────────────────────────────────────────
  const layer = useRef<SVGGElement>(null)
  const buds = useRef<SVGGElement>(null)
  const flowing = plugged && !reduced && !drag
  useEffect(() => {
    const g = layer.current
    const budGroup = buds.current
    if (!g || !flowing) return
    const NS = 'http://www.w3.org/2000/svg'
    let analyser: AnalyserNode | null = null
    let bins: Uint8Array<ArrayBuffer> | null = null
    if (meter) {
      const built = ensureGraph(mediaElements())
      if (built) {
        ensureRunning()
        analyser = built.analyser
        bins = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount))
      }
    }
    let frame = 0
    let last = performance.now()
    let lastBeat = 0
    let heard = 0
    let avg = 0
    let glow = 0
    const pulses: { s: number; el: SVGCircleElement }[] = []
    const spawn = () => {
      const el = document.createElementNS(NS, 'circle')
      el.setAttribute('r', '1.7')
      el.setAttribute('class', 'jx-hp-pulse')
      g.appendChild(el)
      pulses.push({ s: 0, el })
      glow = 1
    }
    const tick = (now: number) => {
      frame = requestAnimationFrame(tick)
      const dt = Math.min(0.1, (now - last) / 1000)
      last = now
      let e = 0
      if (analyser && bins) {
        analyser.getByteFrequencyData(bins)
        for (let i = 0; i < 6; i++) e += bins[i]
        e /= 6 * 255
        if (e > 0.02) heard = now
      }
      if (analyser && now - heard < 1200) {
        avg = avg ? avg * 0.94 + e * 0.06 : e
        if ((e > 0.15 && e > avg * 1.15 && now - lastBeat > 220) || now - lastBeat > 900) {
          lastBeat = now
          spawn()
        }
      } else if (now - lastBeat > 520) {
        lastBeat = now
        spawn()
      }
      const { points: pts, cum: c } = live.current
      const total = c[c.length - 1]
      for (let i = pulses.length - 1; i >= 0; i--) {
        const p = pulses[i]
        p.s += SPEED * dt
        if (p.s > total) {
          p.el.remove()
          pulses.splice(i, 1)
          continue
        }
        const q = at(pts, c, p.s)
        p.el.setAttribute('cx', q.x.toFixed(2))
        p.el.setAttribute('cy', q.y.toFixed(2))
        p.el.style.opacity = String(Math.min(1, (total - p.s) / 10))
      }
      glow = Math.max(0, glow - dt * 3)
      budGroup?.style.setProperty('--hp-beat', glow.toFixed(3))
    }
    frame = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(frame)
      pulses.forEach((p) => p.el.remove())
      budGroup?.style.removeProperty('--hp-beat')
    }
  }, [flowing, meter])

  // ── Pulling the plug ───────────────────────────────────────────────────────
  const box = useRef<HTMLDivElement>(null)
  const grab = useRef<{ id: number; moved: boolean; x: number; y: number } | null>(null)
  const toUnits = (e: PointerEvent): Pt => {
    const r = box.current!.getBoundingClientRect()
    return {
      x: Math.min(W - 6, Math.max(6, ((e.clientX - r.left) / r.width) * W)),
      y: Math.min(SPLIT.y - 12, Math.max(JACK.y - 2, ((e.clientY - r.top) / r.height) * H)),
    }
  }
  const plugIn = () => { if (controls && !controls.playing) controls.toggle() }
  const pullOut = () => { if (controls?.playing) controls.toggle() }
  const plugHandlers = controls && {
    onPointerDown: (e: PointerEvent) => {
      e.stopPropagation()
      ;(e.currentTarget as Element).setPointerCapture(e.pointerId)
      grab.current = { id: e.pointerId, moved: false, x: e.clientX, y: e.clientY }
    },
    onPointerMove: (e: PointerEvent) => {
      const g = grab.current
      if (!g || g.id !== e.pointerId) return
      e.stopPropagation()
      if (!g.moved && Math.hypot(e.clientX - g.x, e.clientY - g.y) < 6) return
      g.moved = true
      setDrag(toUnits(e))
    },
    onPointerUp: (e: PointerEvent) => {
      const g = grab.current
      if (!g || g.id !== e.pointerId) return
      e.stopPropagation()
      grab.current = null
      setDrag(null)
      if (!g.moved) return // the click that follows does it
      const p = toUnits(e)
      const goesIn = Math.hypot(p.x - JACK.x, p.y - JACK.y) < PLUG_IN
      if (goesIn !== plugged) setDropped(goesIn ? JACK : LOOSE)
      if (goesIn) plugIn()
      else pullOut()
    },
    onPointerCancel: () => {
      grab.current = null
      setDrag(null)
    },
  }

  const budL: Pt = { x: SPLIT.x - 13, y: SPLIT.y + 10 }
  const budR: Pt = { x: SPLIT.x + 13, y: SPLIT.y + 10 }
  const bar = Math.max(0, Math.min(1, progress)) * 38

  return (
    <div ref={box} className="jx-hp absolute inset-0">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-full w-full" aria-hidden>
        {/* The wire, the earphones and the plug, under the phone so the plug
            goes into it. */}
        <path d={pathOf(points)} className="jx-hp-wire" fill="none" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
        <g ref={layer} />
        <path d={`M${SPLIT.x} ${SPLIT.y} C${SPLIT.x - 3} ${SPLIT.y + 7} ${budL.x + 4} ${budL.y - 9} ${budL.x} ${budL.y - 4}`} className="jx-hp-wire" fill="none" strokeWidth="1.5" strokeLinecap="round" />
        <path d={`M${SPLIT.x} ${SPLIT.y} C${SPLIT.x + 3} ${SPLIT.y + 7} ${budR.x - 4} ${budR.y - 9} ${budR.x} ${budR.y - 4}`} className="jx-hp-wire" fill="none" strokeWidth="1.5" strokeLinecap="round" />
        <circle cx={SPLIT.x} cy={SPLIT.y} r="1.9" className="jx-hp-body" />
        <g ref={buds}>
          {[budL, budR].map((b, i) => (
            <g key={i} transform={`translate(${b.x} ${b.y})`}>
              <g className="jx-hp-bud">
                <ellipse rx="6.2" ry="5.4" className="jx-hp-body" />
                <circle r="2.9" className="jx-hp-acc jx-hp-glow" />
              </g>
            </g>
          ))}
        </g>
        <g transform={`translate(${plug.x} ${plug.y})`}>
          <rect x="-1.1" y="-1" width="2.2" height="4.6" rx="0.8" fill="#b8b0a6" />
          <rect x="-2.5" y="3.2" width="5" height={PLUG_LEN - 2.6} rx="1.4" className="jx-hp-body" />
        </g>

        {/* The phone. */}
        <rect x="24" y="2" width="52" height="92" rx="9" className="jx-hp-phone" />
        <rect x="27" y="5" width="46" height="86" rx="6.5" fill="#f6f2ec" />
        {/* The empty place the album slides out of and in to — `AlbumPicture`, below. */}
        <rect x="31.3" y="10.3" width="37.4" height="37.4" rx="2.3" fill="rgba(0,0,0,.08)" />
        <rect x="31" y="56" width="38" height="1.4" rx="0.7" fill="rgba(0,0,0,.12)" />
        <rect x="31" y="56" width={bar} height="1.4" rx="0.7" className="jx-hp-fill-svg" />
        <g fill="#1c1714">
          <path d="M34 72h1.2v6H34zM40.5 72.3v5.4a.4.4 0 0 1-.6.3l-3.9-2.7a.4.4 0 0 1 0-.6l3.9-2.7a.4.4 0 0 1 .6.3Z" />
          <path d="M64.8 72H66v6h-1.2zM59.5 72.3v5.4a.4.4 0 0 0 .6.3l3.9-2.7a.4.4 0 0 0 0-.6l-3.9-2.7a.4.4 0 0 0-.6.3Z" />
        </g>
        <circle cx="50" cy="75" r="6.5" className="jx-hp-play-svg" />
        {plugged ? (
          <path d="M47.6 72.4h1.6v5.2h-1.6zM50.8 72.4h1.6v5.2h-1.6z" fill="#fff" />
        ) : (
          <path d="M48.3 72.2v5.6a.4.4 0 0 0 .6.35l4.6-2.8a.4.4 0 0 0 0-.7l-4.6-2.8a.4.4 0 0 0-.6.35Z" fill="#fff" />
        )}
        <rect x="44" y="86.5" width="12" height="1.2" rx="0.6" fill="rgba(0,0,0,.25)" />
      </svg>
      <AlbumPicture style="headphones" url={url} hue={hue} slide={slide} labelFade={labelFade} />

      {controls && (
        <>
          <PhoneButton label={t('decks.previous_track')} box={[31, 68, 13, 14]} onPress={controls.previous} />
          <PhoneButton label={t(controls.playing ? 'common.pause' : 'common.play')} box={[43, 68, 14, 14]} onPress={controls.toggle} round />
          <PhoneButton label={t('decks.next_track')} box={[56, 68, 13, 14]} onPress={controls.next} />
          <button
            type="button"
            aria-label={t(plugged ? 'decks.headphones_unplug' : 'decks.headphones_plug_in')}
            title={t(plugged ? 'decks.headphones_unplug' : 'decks.headphones_plug_in')}
            {...plugHandlers}
            onClick={(e: MouseEvent) => {
              e.stopPropagation()
              if (plugged) pullOut()
              else plugIn()
            }}
            onKeyDown={(e: KeyboardEvent) => e.stopPropagation()}
            className="absolute z-20 touch-none rounded-full focus:outline-none focus-visible:outline focus-visible:outline-2"
            style={{
              left: `${(plug.x / W) * 100}%`,
              top: `${((plug.y + 4) / H) * 100}%`,
              width: '22%',
              aspectRatio: '1',
              transform: 'translate(-50%, -50%)',
              cursor: drag ? 'grabbing' : 'grab',
            }}
          />
        </>
      )}
    </div>
  )
}

/** One of the phone's buttons, over the drawing. Stops the click: see the top. */
function PhoneButton({ label, box: [x, y, w, h], onPress, round = false }: { label: string; box: [number, number, number, number]; onPress(): void; round?: boolean }): ReactNode {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={(e: MouseEvent) => {
        e.stopPropagation()
        onPress()
      }}
      onKeyDown={(e: KeyboardEvent) => e.stopPropagation()}
      className={`absolute cursor-pointer focus:outline-none focus-visible:outline focus-visible:outline-2 active:bg-slate-900/10 ${round ? 'rounded-full' : 'rounded-[30%]'}`}
      style={{ left: `${x}%`, top: `${(y / H) * 100}%`, width: `${w}%`, height: `${(h / H) * 100}%` }}
    />
  )
}
