import { useId, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react'
import type { DeckFaceProps } from './face'
import { AlbumPicture } from './AlbumPicture'
import { Scrubber } from './scrub'
import { useT } from '../../i18n'
import { rotary, rotaryDetents, turnShare } from '../../lib/scrub'

// The pocket player (James, 2026-09-10: "a 'modern' device option, maybe an
// iPod like device, or a phone"). A click-wheel player: the album art on its
// screen, a progress bar under it that fills as the track plays, and the wheel
// below with its centre button.
//
// Drawn in one SVG, portrait, 100 × 140 — which is the frame's ratio in
// `SHAPES`, so the focus ring and the hover target are the player's own outline.
//
// ⚠️ Nothing spins on this machine, which is honest: a pocket player has no
// moving part to watch. What `spinning` drives instead is the small lit arc
// travelling round the wheel, the way a thumb would, and the ♪ on the screen —
// both paused, never removed, when the music stops, for the reason the vinyl
// face gives (a removed animation snaps back to its start).
//
// ⚠️ ON NOW PLAYING THE WHEEL WORKS (James, 2026-09-16: "allow the user to tap
// on the controls to pause, forward back a track"): ⏮ and ⏭ change track, ⏯
// and the centre button play and pause. They are HTML buttons laid over the
// drawing, not SVG shapes, so they can be focused and announced — the SVG is
// `aria-hidden`. MENU and the rest of the body still open the album, which is
// what tapping every other machine does.
//
// ⚠️ AND IT SCROLLS, as the real one did (James, 2026-09-29: "iPod circling the
// trackpad"): a thumb going round the wheel moves through the song, clockwise
// on, anticlockwise back, with a tick per step. That makes the ring one
// control, laid over the ⏮ ⏭ ⏯ buttons — so a press that never goes round is
// sorted by WHERE it landed and pressed for them (`wheelTap`). The buttons
// stay underneath for the keyboard and VoiceOver; the centre button stays on
// top.

export default function PocketDeck({ progress, engaged, spinning, reduced, url, hue, labelFade, slide, controls }: DeckFaceProps) {
  const t = useT()
  const [held, setHeld] = useState<number | null>(null)
  /** Where the thumb has taken the lit arc, while it goes round. */
  const [thumb, setThumb] = useState<number | null>(null)
  const uid = useId().replace(/:/g, '')
  const screenClip = `jb-pocket-screen-${uid}`
  const body = `jb-pocket-body-${uid}`
  const wheel = `jb-pocket-wheel-${uid}`

  // The bar inside the screen, 8 → 92 across.
  const barWidth = Math.max(0, Math.min(1, held ?? progress)) * 84

  return (
    <div className="absolute inset-0">
      <svg viewBox="0 0 100 140" className="h-full w-full drop-shadow-xl" aria-hidden>
        <defs>
          <linearGradient id={body} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#f8fafc" />
            <stop offset="0.55" stopColor="#e2e8f0" />
            <stop offset="1" stopColor="#cbd5e1" />
          </linearGradient>
          <radialGradient id={wheel} cx="0.5" cy="0.42" r="0.6">
            <stop offset="0" stopColor="#ffffff" />
            <stop offset="1" stopColor="#e2e8f0" />
          </radialGradient>
          <clipPath id={screenClip}>
            <rect x="10" y="10" width="80" height="62" rx="3" />
          </clipPath>
        </defs>

        {/* The body. */}
        <rect x="1.5" y="1.5" width="97" height="137" rx="12" fill={`url(#${body})`} stroke="#94a3b8" strokeWidth="1" />

        {/* The screen: bezel, then the status strip under the art. */}
        <rect x="8" y="8" width="84" height="66" rx="4" fill="#0f172a" />
        <g clipPath={`url(#${screenClip})`}>
          {/* The screen with nothing on it, between one album and the next
              (`AlbumPicture`, over the drawing). */}
          <rect x="10" y="10" width="80" height="62" fill="#1e293b" />
          {/* The status strip along the bottom of the screen. */}
          <rect x="10" y="62" width="80" height="10" fill="#0f172a" opacity="0.88" />
          <rect x="16" y="66" width="68" height="2.2" rx="1.1" fill="#475569" />
          <rect x="16" y="66" width={barWidth * (68 / 84)} height="2.2" rx="1.1" fill="#E05504" />
          <text
            x="12.5"
            y="69.3"
            fontSize="5"
            fill="#f8fafc"
            style={{
              animation: reduced ? undefined : 'jb-pocket-note 1.2s ease-in-out infinite alternate',
              animationPlayState: spinning ? 'running' : 'paused',
            }}
          >
            {/* Still playing while a swipe has the pickup lifted: the player stays on screen now. */}
            {engaged || (slide?.lifted && spinning) ? '♪' : '❚❚'}
          </text>
        </g>

        {/* The click wheel. */}
        <circle cx="50" cy="106" r="26" fill={`url(#${wheel})`} stroke="#cbd5e1" strokeWidth="0.8" />
        <g fill="#94a3b8" fontSize="5.5" fontWeight="600" textAnchor="middle">
          <text x="50" y="87.5">{t('decks.pocket_menu')}</text>
          <text x="31" y="108">⏮</text>
          <text x="69" y="108">⏭</text>
          <text x="50" y="128">⏯</text>
        </g>
        {/* The lit arc a thumb would make going round. */}
        <g
          style={
            thumb === null
              ? {
                  transformOrigin: '50px 106px',
                  animation: reduced ? undefined : 'jb-spin 3.6s linear infinite',
                  animationPlayState: spinning ? 'running' : 'paused',
                }
              : // Under the thumb: the wheel answering.
                { transformOrigin: '50px 106px', transform: `rotate(${thumb}deg)` }
          }
        >
          <path d="M50 81 A25 25 0 0 1 67.7 88.3" fill="none" stroke="#E05504" strokeWidth="1.6" strokeLinecap="round" opacity="0.55" />
        </g>
        {/* The centre button. */}
        <circle cx="50" cy="106" r="9.5" fill="#f8fafc" stroke="#cbd5e1" strokeWidth="0.8" />
      </svg>
      <AlbumPicture style="pocket" url={url} hue={hue} slide={slide} labelFade={labelFade} />

      {controls && (
        <>
          {/* Positions are the drawing's own, as shares of its 100 × 140. */}
          <WheelButton label={t('decks.previous_track')} box={[23, 94, 17, 24]} onPress={controls.previous} />
          <WheelButton label={t('decks.next_track')} box={[60, 94, 17, 24]} onPress={controls.next} />
          <WheelButton label={t(controls.playing ? 'common.pause' : 'common.play')} box={[38, 117, 24, 15]} onPress={controls.toggle} />
          {engaged && controls.durationSec > 0 && (
            <Scrubber
              controls={controls}
              position={progress}
              held={held}
              setHeld={setHeld}
              detents={rotaryDetents(controls.durationSec)}
              label={t('decks.scrub_click_wheel')}
              className="aspect-square rounded-full"
              style={{ left: '50%', top: `${(106 / 140) * 100}%`, width: '52%', transform: 'translate(-50%, -50%)' }}
              begin={(x0, y0, from, el) => {
                const box = el.getBoundingClientRect()
                // The arc starts from wherever the thumb went down.
                const start = (Math.atan2(y0 - box.top - box.height / 2, x0 - box.left - box.width / 2) * 180) / Math.PI + 90
                return rotary(
                  box.left + box.width / 2,
                  box.top + box.height / 2,
                  x0,
                  y0,
                  from,
                  turnShare(controls.durationSec),
                  (degrees) => setThumb(start + degrees),
                )
              }}
              onEnd={() => setThumb(null)}
              onTap={(x, y, el) => wheelTap(x, y, el, controls)}
            />
          )}
          {/* Above the ring, so it is always the centre button. */}
          <WheelButton label={t(controls.playing ? 'common.pause' : 'common.play')} box={[40, 96, 20, 20]} onPress={controls.toggle} round />
        </>
      )}
    </div>
  )
}

/**
 * A press on the ring that never went round: the button under it. MENU, at
 * the top, is not answered here, so it goes on to the deck and opens the album
 * as it always has.
 */
function wheelTap(x: number, y: number, el: HTMLElement, controls: { previous(): void; next(): void; toggle(): void }): boolean {
  const box = el.getBoundingClientRect()
  const angle = (Math.atan2(y - box.top - box.height / 2, x - box.left - box.width / 2) * 180) / Math.PI
  if (angle > -45 && angle <= 45) controls.next()
  else if (angle > 45 && angle <= 135) controls.toggle()
  else if (angle > 135 || angle <= -135) controls.previous()
  else return false
  return true
}

/**
 * One part of the wheel, as a button over the drawing.
 *
 * ⚠️ STOPS THE CLICK, and the key. The whole deck is a button that opens the
 * album (`Deck.tsx`), so a press that got through would change track AND leave
 * the page. A swipe that ends on a button is still not a press: `DeckSwiper`
 * swallows that click in the capture phase, before it gets here.
 */
function WheelButton({
  label,
  box: [x, y, w, h],
  onPress,
  round = false,
}: {
  label: string
  /** x, y, width, height in the SVG's units. */
  box: [number, number, number, number]
  onPress(): void
  round?: boolean
}): ReactNode {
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
      className={`absolute ${round ? 'z-20' : ''} cursor-pointer transition-colors focus:outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#E05504] active:bg-slate-900/15 ${
        round ? 'rounded-full' : 'rounded-[40%]'
      }`}
      style={{ left: `${x}%`, top: `${(y / 140) * 100}%`, width: `${w}%`, height: `${(h / 140) * 100}%` }}
    />
  )
}
