import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { create } from 'zustand'
import Cover from './Cover'
import { ModeButton } from './ModeButton'
import { mediaElements } from '../lib/audio'
import { ensureGraph, ensureRunning } from '../lib/audioGraph'
import { usePrefersReducedMotion } from '../lib/usePrefersReducedMotion'
import { useDialogFocus } from '../lib/useDialogFocus'
import { useLibraryStore } from '../stores/libraryStore'
import { currentTrack, usePlayerStore } from '../stores/playerStore'
import { useT } from '../i18n'

// Headphones: a little phone playing the song, with a pair of earphones
// plugged into it. The wire curls down the page and pulses run along it to the
// beat; pull the plug out of the phone and the music pauses, push it back in
// (or tap it) and it plays (James, 2026-12-07: "a phone simulator with
// headphones coming out", option B of the three player looks).
//
// Opened from the row under the song, like Bedside, and held in a STORE for
// the same reason (`useBedside`): turning the phone rebuilds that row.
//
// ⚠️ THE PULSES FOLLOW THE MUSIC where the app has an analyser (the website,
// Android). The iPhone app never builds one (`graphAllowed`: the audio graph
// stops the music on a locked iPhone), so there they come at a steady walk
// while the song plays: decoration, like the notes drifting off the deck, and
// they stop the moment the music does.
//
// The colour is the theme's (`--jx-acc`, which `installThemeColour` sets).

const useHeadphones = create<{ open: boolean; plugged: boolean }>(() => ({ open: false, plugged: true }))
const close = () => useHeadphones.setState({ open: false })

export function HeadphonesHost() {
  const open = useHeadphones((s) => s.open)
  return open ? <Headphones onClose={close} /> : null
}

export function HeadphonesButton() {
  const t = useT()
  return (
    <ModeButton
      label={t('player.headphones')}
      ariaLabel={t('player.headphones_aria')}
      mode="headphones"
      onClick={() => useHeadphones.setState({ open: true, plugged: true })}
    >
      <HeadphonesGlyph />
    </ModeButton>
  )
}

/** A pair of earphones on their wire. */
export function HeadphonesGlyph() {
  return (
    <svg viewBox="0 0 20 20" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M10 2.5v5M10 7.5c0 2.5-4 2.5-4 5.5M10 7.5c0 2.5 4 2.5 4 5.5" />
      <circle cx="6" cy="15" r="2.2" fill="currentColor" stroke="none" />
      <circle cx="14" cy="15" r="2.2" fill="currentColor" stroke="none" />
    </svg>
  )
}

type Pt = { x: number; y: number }

const PHONE_W = 168
const PHONE_H = 318
const PHONE_TOP = 12
const PLUG_LEN = 24
const PLUG_IN_RADIUS = 44
const PULSE_SPEED = 300 // px a second along the wire

/** The wire from the plug's end to where it splits: a curl that dies out at both ends. */
function wire(from: Pt, to: Pt, width: number): Pt[] {
  const dx = to.x - from.x
  const dy = to.y - from.y
  const len = Math.hypot(dx, dy) || 1
  const nx = -dy / len
  const ny = dx / len
  const amp = Math.min(width * 0.26, len * 0.24, 100)
  const out: Pt[] = []
  const N = 64
  for (let i = 0; i <= N; i++) {
    const t = i / N
    const curl = amp * Math.sin(2 * Math.PI * 1.25 * t) * Math.sin(Math.PI * t)
    out.push({ x: from.x + dx * t + nx * curl, y: from.y + dy * t + ny * curl })
  }
  return out
}

function pathOf(points: Pt[]): string {
  return points.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ')
}

/** Cumulative length at each point, for placing a pulse a distance along. */
function lengths(points: Pt[]): number[] {
  const out = [0]
  for (let i = 1; i < points.length; i++) out.push(out[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y))
  return out
}

function at(points: Pt[], cum: number[], s: number): Pt {
  let i = 1
  while (i < cum.length - 1 && cum[i] < s) i++
  const a = points[i - 1]
  const b = points[i]
  const span = cum[i] - cum[i - 1] || 1
  const k = Math.min(1, Math.max(0, (s - cum[i - 1]) / span))
  return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k }
}

function fmt(sec: number): string {
  const s = Math.max(0, Math.floor(sec))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

function Headphones({ onClose }: { onClose(): void }) {
  const dialogRef = useDialogFocus()
  const t = useT()
  const reduced = usePrefersReducedMotion()
  const track = usePlayerStore(currentTrack)
  const playing = usePlayerStore((s) => s.playing)
  const currentSec = usePlayerStore((s) => s.currentSec)
  const durationSec = usePlayerStore((s) => s.durationSec)
  const toggle = usePlayerStore((s) => s.toggle)
  const next = usePlayerStore((s) => s.next)
  const previous = usePlayerStore((s) => s.previous)
  const album = useLibraryStore((s) => (track ? s.albums.find((a) => a.id === track.albumId) : undefined))
  const plugged = useHeadphones((s) => s.plugged)

  // The stage's size, for the wire.
  const stageRef = useRef<HTMLDivElement>(null)
  const [stage, setStage] = useState({ w: 360, h: 640 })
  useEffect(() => {
    const el = stageRef.current
    if (!el) return
    const measure = () => setStage({ w: el.clientWidth, h: el.clientHeight })
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  }, [onClose])

  const cx = stage.w / 2
  const jack: Pt = { x: cx, y: PHONE_TOP + PHONE_H }
  const split: Pt = { x: cx + Math.min(40, stage.w * 0.08), y: Math.max(jack.y + 160, stage.h - 96) }
  const rest: Pt = { x: cx - Math.min(90, stage.w * 0.24), y: Math.min(jack.y + 110, split.y - 60) }

  // Where the plug's tip is: in the jack, where it was let go, or under a finger.
  const [loose, setLoose] = useState<Pt>(rest)
  const [drag, setDrag] = useState<Pt | null>(null)
  const plug: Pt = drag ?? (plugged ? jack : loose)
  const start: Pt = { x: plug.x, y: plug.y + PLUG_LEN }
  const points = wire(start, split, stage.w)
  const cum = lengths(points)

  // Read by the animation loop without restarting it every render.
  const live = useRef({ points, cum, plugged, playing, reduced })
  live.current = { points, cum, plugged, playing, reduced }

  const plugIn = () => {
    useHeadphones.setState({ plugged: true })
    if (!usePlayerStore.getState().playing && track) toggle()
  }
  const unplug = (where: Pt) => {
    setLoose(where)
    useHeadphones.setState({ plugged: false })
    if (usePlayerStore.getState().playing) toggle()
  }

  // ── Dragging the plug ──────────────────────────────────────────────────────
  const grab = useRef<{ id: number; moved: boolean; from: Pt } | null>(null)
  const local = (e: React.PointerEvent): Pt => {
    const r = stageRef.current!.getBoundingClientRect()
    return {
      x: Math.min(stage.w - 16, Math.max(16, e.clientX - r.left)),
      y: Math.min(split.y - 40, Math.max(PHONE_TOP + PHONE_H - 10, e.clientY - r.top)),
    }
  }
  const onDown = (e: React.PointerEvent) => {
    e.preventDefault()
    ;(e.currentTarget as Element).setPointerCapture(e.pointerId)
    grab.current = { id: e.pointerId, moved: false, from: local(e) }
  }
  const onMove = (e: React.PointerEvent) => {
    const g = grab.current
    if (!g || g.id !== e.pointerId) return
    const p = local(e)
    if (!g.moved && Math.hypot(p.x - g.from.x, p.y - g.from.y) < 6) return
    g.moved = true
    setDrag(p)
  }
  const onUp = (e: React.PointerEvent) => {
    const g = grab.current
    if (!g || g.id !== e.pointerId) return
    grab.current = null
    if (!g.moved) {
      // A tap: a loose plug goes back in.
      setDrag(null)
      if (!plugged) plugIn()
      return
    }
    const p = local(e)
    setDrag(null)
    if (Math.hypot(p.x - jack.x, p.y - jack.y) < PLUG_IN_RADIUS) plugIn()
    else unplug(p)
  }
  const onCancel = () => {
    grab.current = null
    setDrag(null)
  }

  // ── The pulses ─────────────────────────────────────────────────────────────
  const pulseLayer = useRef<SVGGElement>(null)
  const buds = useRef<SVGGElement>(null)
  useEffect(() => {
    const layer = pulseLayer.current
    if (!layer) return
    const NS = 'http://www.w3.org/2000/svg'
    let analyser: AnalyserNode | null = null
    let bins: Uint8Array<ArrayBuffer> | null = null
    let frame = 0
    let last = performance.now()
    let lastBeat = 0
    let avg = 0
    let heard = 0
    let glow = 0
    const pulses: { s: number; el: SVGCircleElement }[] = []

    const spawn = () => {
      const el = document.createElementNS(NS, 'circle')
      el.setAttribute('r', '4.5')
      el.setAttribute('class', 'jx-hp-pulse')
      layer.appendChild(el)
      pulses.push({ s: 0, el })
      glow = 1
    }

    const tick = (now: number) => {
      frame = requestAnimationFrame(tick)
      const dt = Math.min(0.1, (now - last) / 1000)
      last = now
      const { points: pts, cum: c, plugged: on, playing: going, reduced: still } = live.current
      const flowing = on && going && !still

      if (flowing) {
        if (!analyser) {
          const built = ensureGraph(mediaElements())
          if (built) {
            ensureRunning()
            analyser = built.analyser
            bins = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount))
          }
        }
        let e = 0
        if (analyser && bins) {
          analyser.getByteFrequencyData(bins)
          for (let i = 0; i < 6; i++) e += bins[i]
          e /= 6 * 255
          if (e > 0.02) heard = now
        }
        // The analyser counts only while it is hearing something: a suspended
        // context, or a browser that hands it silence, falls back to the walk.
        if (analyser && now - heard < 1200) {
          avg = avg ? avg * 0.94 + e * 0.06 : e
          // On a beat, and never less than a slow trickle while there is
          // sound: a held chord or a steady drone still flows down the wire.
          if ((e > 0.15 && e > avg * 1.15 && now - lastBeat > 220) || now - lastBeat > 900) {
            lastBeat = now
            spawn()
          }
        } else if (now - lastBeat > 520) {
          lastBeat = now
          spawn()
        }
      }

      const total = c[c.length - 1]
      for (let i = pulses.length - 1; i >= 0; i--) {
        const p = pulses[i]
        p.s += PULSE_SPEED * dt
        if (p.s > total || !on) {
          p.el.remove()
          pulses.splice(i, 1)
          continue
        }
        const q = at(pts, c, p.s)
        p.el.setAttribute('cx', q.x.toFixed(1))
        p.el.setAttribute('cy', q.y.toFixed(1))
        p.el.style.opacity = String(Math.min(1, (total - p.s) / 60))
      }

      glow = Math.max(0, glow - dt * 3)
      if (buds.current) buds.current.style.setProperty('--hp-beat', glow.toFixed(3))
    }
    frame = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(frame)
      pulses.forEach((p) => p.el.remove())
    }
  }, [])

  const progress = durationSec > 0 ? Math.min(1, currentSec / durationSec) : 0
  const budY = split.y + 44
  const budL: Pt = { x: split.x - 52, y: budY }
  const budR: Pt = { x: split.x + 52, y: budY }

  return createPortal(
    <div
      role="dialog"
      ref={dialogRef}
      tabIndex={-1}
      aria-modal="true"
      aria-label={t('player.headphones')}
      onClick={(e) => e.stopPropagation()}
      className="jx-hp outline-none fixed inset-0 z-[1100] flex flex-col bg-[#f6f2ec] text-[#1c1714] dark:bg-[#14110f] dark:text-[#f4eee8]"
      style={{
        paddingTop: 'max(12px, env(safe-area-inset-top))',
        paddingBottom: 'max(12px, env(safe-area-inset-bottom))',
      }}
    >
      <div className="flex items-center justify-between px-5">
        <p className="text-[13px] opacity-60">{plugged ? t('player.headphones_pull_hint') : t('player.headphones_plug_hint')}</p>
        <button
          type="button"
          onClick={onClose}
          aria-label={t('player.close_headphones')}
          className="inline-flex h-11 w-11 items-center justify-center rounded-full opacity-70 transition hover:bg-black/5 hover:opacity-100 dark:hover:bg-white/10"
        >
          <svg viewBox="0 0 20 20" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
            <path d="M5 5l10 10M15 5L5 15" />
          </svg>
        </button>
      </div>

      <div ref={stageRef} className="relative flex-1 touch-none select-none overflow-hidden">
        {/* The wire, the earphones and the plug: under the phone, so the plug
            disappears into it. */}
        <svg className="absolute inset-0 h-full w-full" aria-hidden>
          <path d={pathOf(points)} fill="none" stroke="currentColor" strokeOpacity="0.85" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
          <g ref={pulseLayer} />
          <path d={`M${split.x} ${split.y} C${split.x - 8} ${split.y + 22} ${budL.x + 10} ${budY - 26} ${budL.x} ${budY - 12}`} fill="none" stroke="currentColor" strokeOpacity="0.85" strokeWidth="4" strokeLinecap="round" />
          <path d={`M${split.x} ${split.y} C${split.x + 8} ${split.y + 22} ${budR.x - 10} ${budY - 26} ${budR.x} ${budY - 12}`} fill="none" stroke="currentColor" strokeOpacity="0.85" strokeWidth="4" strokeLinecap="round" />
          <circle cx={split.x} cy={split.y} r="5" fill="currentColor" />
          <g ref={buds} className="jx-hp-buds">
            {[budL, budR].map((b, i) => (
              <g key={i} transform={`translate(${b.x} ${b.y})`}>
                <g className="jx-hp-bud">
                  <ellipse rx="17" ry="15" fill="currentColor" />
                  <circle r="8" className="jx-hp-acc" />
                </g>
              </g>
            ))}
          </g>
          {/* The plug: a metal barrel with its sleeve, tip up. */}
          <g transform={`translate(${plug.x} ${plug.y})`}>
            <rect x="-3" y="-2" width="6" height="12" rx="2" fill="#b8b0a6" />
            <rect x="-6.5" y="9" width="13" height={PLUG_LEN - 7} rx="3.5" fill="currentColor" />
          </g>
        </svg>

        {/* The phone. */}
        <div
          className="absolute rounded-[28px] bg-[#1c1714] p-2 shadow-[0_18px_30px_-14px_rgba(0,0,0,.55)] dark:bg-[#2b2522]"
          style={{ left: cx - PHONE_W / 2, top: PHONE_TOP, width: PHONE_W, height: PHONE_H }}
        >
          <div className="flex h-full flex-col items-center rounded-[21px] bg-[#f6f2ec] px-3 pt-4 pb-3 text-[#1c1714]">
            <div className="h-[118px] w-[118px] overflow-hidden rounded-[10px] shadow-[0_6px_12px_rgba(0,0,0,.25)]">
              <Cover album={album} className="h-full w-full" rounded={false} />
            </div>
            <p className="mt-3 w-full truncate text-center text-[13px] font-semibold">{track?.title ?? t('player.bedside_nothing_playing')}</p>
            <p className="w-full truncate text-center text-[11px] opacity-60">{track?.artist ?? track?.albumArtist ?? ''}</p>
            <div className="mt-3 h-[3px] w-full overflow-hidden rounded-full bg-black/10">
              <div className="jx-hp-fill h-full rounded-full" style={{ width: `${progress * 100}%` }} />
            </div>
            <div className="mt-1 flex w-full justify-between text-[9.5px] tabular-nums opacity-55">
              <span>{fmt(currentSec)}</span>
              <span>{durationSec > 0 ? `-${fmt(durationSec - currentSec)}` : ''}</span>
            </div>
            <div className="mt-auto flex items-center gap-4">
              <button type="button" onClick={previous} aria-label={t('player.headphones_previous')} className="inline-flex h-9 w-9 items-center justify-center rounded-full hover:bg-black/5">
                <svg viewBox="0 0 20 20" className="h-4 w-4" fill="currentColor" aria-hidden><path d="M5 4h2v12H5zM16 4.5v11a.7.7 0 0 1-1.1.6L8 10.6a.7.7 0 0 1 0-1.2l6.9-5.5a.7.7 0 0 1 1.1.6Z" /></svg>
              </button>
              <button
                type="button"
                onClick={() => (plugged ? toggle() : plugIn())}
                aria-label={playing ? t('common.pause') : t('common.play')}
                className="jx-hp-play inline-flex h-11 w-11 items-center justify-center rounded-full text-white"
              >
                {playing ? (
                  <svg viewBox="0 0 20 20" className="h-4 w-4" fill="currentColor" aria-hidden><path d="M6 3.5h2.4v13H6zM11.6 3.5H14v13h-2.4z" /></svg>
                ) : (
                  <svg viewBox="0 0 20 20" className="h-4 w-4 translate-x-[1px]" fill="currentColor" aria-hidden><path d="M6.3 3.4A1 1 0 0 0 4.8 4.3v11.4a1 1 0 0 0 1.5.9l9.4-5.7a1 1 0 0 0 0-1.8L6.3 3.4Z" /></svg>
                )}
              </button>
              <button type="button" onClick={next} aria-label={t('player.headphones_next')} className="inline-flex h-9 w-9 items-center justify-center rounded-full hover:bg-black/5">
                <svg viewBox="0 0 20 20" className="h-4 w-4" fill="currentColor" aria-hidden><path d="M13 4h2v12h-2zM4 4.5v11a.7.7 0 0 0 1.1.6l6.9-5.5a.7.7 0 0 0 0-1.2L5.1 3.9a.7.7 0 0 0-1.1.6Z" /></svg>
              </button>
            </div>
          </div>
        </div>

        {/* The plug's handle: a finger-sized target over it. */}
        <button
          type="button"
          aria-label={plugged ? t('player.headphones_unplug') : t('player.headphones_plug_in')}
          onClick={(e) => {
            // Keyboard and screen readers: the tap does it.
            if (e.detail !== 0) return
            if (plugged) unplug(rest)
            else plugIn()
          }}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onCancel}
          className="absolute h-14 w-14 -translate-x-1/2 rounded-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
          style={{ left: plug.x, top: plug.y - 16, cursor: drag ? 'grabbing' : 'grab' }}
        />
      </div>
    </div>,
    document.body,
  )
}
