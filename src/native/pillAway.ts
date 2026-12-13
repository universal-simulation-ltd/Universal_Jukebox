// pillAway.ts — swipe the mini player down to put it away (James, 2026-12-13:
// "allow user to swipe away now playing pill but be sure it's deliberate").
//
// Down is the one way the pill didn't already go (left and right change the
// song, up opens the record, a hold resumes), and down is the suite's
// "swipe down closes". To be sure it is meant:
//   • the drag must be plainly downward before the pill moves at all
//     (LOCK_PX of travel, mostly vertical); a sideways or upward start is
//     left to the pill's own gestures;
//   • the pill rides under the finger and fades, so you see it going;
//   • it goes only if let go past AWAY_PX (more than the pill is tall), with a
//     tick as the finger crosses that line and again if it comes back over it;
//     short of it the pill springs back. No flick: speed alone never sends it;
//   • it pauses what was playing and offers Undo for a few seconds
//     (`PillAwayUndo` in NativeApp). Anything starting to play brings it back.
// Both pills use it: the music's (`MiniPlayer`) and the podcast's (`PodcastMini`).
// ⚠️ Each pill carries `data-swipe-x`, or the SDK's PullDrawer (it listens on
// the window) takes the same downward drag as a pull and opens the search box.

import { useEffect, useRef, useState } from 'react'
import { create } from 'zustand'
import { haptic } from '../lib/haptics'
import { usePlayerStore } from '../stores/playerStore'
import { usePodcastStore } from '../stores/podcastStore'

const LOCK_PX = 12
const AWAY_PX = 90
const LEAVE_MS = 200

type Away = {
  /** The pill is put away. Only for this run of the app. */
  hidden: boolean
  /** What was playing when it went, for Undo to start again; null when nothing was. */
  was: 'music' | 'podcast' | null
  /** Undo is on offer. */
  undo: boolean
}

export const usePillAway = create<Away>(() => ({ hidden: false, was: null, undo: false }))

/** Put the pill away: pause whatever plays and remember it for Undo. */
function putAway() {
  const music = usePlayerStore.getState()
  const pod = usePodcastStore.getState()
  let was: Away['was'] = null
  if (music.playing) {
    was = 'music'
    music.toggle()
  } else if (pod.player.playing) {
    was = 'podcast'
    pod.pause()
  }
  usePillAway.setState({ hidden: true, was, undo: true })
}

/** Undo: the pill back, and what was playing playing again. */
export function bringPillBack() {
  const { was } = usePillAway.getState()
  usePillAway.setState({ hidden: false, was: null, undo: false })
  if (was === 'music' && !usePlayerStore.getState().playing) usePlayerStore.getState().toggle()
  if (was === 'podcast' && !usePodcastStore.getState().player.playing) usePodcastStore.getState().toggle()
}

export function dismissPillUndo() {
  usePillAway.setState({ undo: false })
}

// Anything starting to play, from anywhere (a song tapped, the lock screen,
// headphones), brings the pill back.
usePlayerStore.subscribe((now, before) => {
  if (now.playing && !before.playing && usePillAway.getState().hidden) usePillAway.setState({ hidden: false, was: null, undo: false })
})
usePodcastStore.subscribe((now, before) => {
  if (now.player.playing && !before.player.playing && usePillAway.getState().hidden) usePillAway.setState({ hidden: false, was: null, undo: false })
})

/**
 * The drag. Spread `handlers` on the pill's outer element (they see touches
 * that start on its buttons too) and give it `style`; `onClickCapture` eats
 * the click a drag can end with on Android.
 */
export function usePillSwipeAway() {
  const start = useRef<{ x: number; y: number; axis: 'down' | 'other' | null; past: boolean } | null>(null)
  const dragged = useRef(false)
  const [dy, setDy] = useState(0)
  const [phase, setPhase] = useState<'rest' | 'drag' | 'leave'>('rest')

  useEffect(() => {
    if (phase !== 'leave') return
    const timer = window.setTimeout(() => {
      putAway()
      haptic('thunk')
      setPhase('rest')
      setDy(0)
    }, LEAVE_MS)
    return () => window.clearTimeout(timer)
  }, [phase])

  const reset = () => {
    start.current = null
    setPhase('rest')
    setDy(0)
  }

  const handlers = {
    onTouchStart: (e: React.TouchEvent) => {
      const t = e.touches[0]
      dragged.current = false
      start.current = t && e.touches.length === 1 ? { x: t.clientX, y: t.clientY, axis: null, past: false } : null
    },
    onTouchMove: (e: React.TouchEvent) => {
      const s = start.current
      const t = e.touches[0]
      if (!s || !t) return
      const x = t.clientX - s.x
      const y = t.clientY - s.y
      if (s.axis === null) {
        if (Math.hypot(x, y) < LOCK_PX) return
        // Plainly down: half as far again down as sideways.
        s.axis = y > 0 && y > Math.abs(x) * 1.5 ? 'down' : 'other'
        if (s.axis === 'down') {
          dragged.current = true
          setPhase('drag')
        }
      }
      if (s.axis !== 'down') return
      const down = Math.max(0, y)
      const past = down >= AWAY_PX
      if (past !== s.past) {
        s.past = past
        haptic('tick')
      }
      setDy(down)
    },
    onTouchEnd: () => {
      const s = start.current
      if (!s || s.axis !== 'down') return void (start.current = null)
      start.current = null
      if (s.past) setPhase('leave')
      else reset()
    },
    onTouchCancel: reset,
    onClickCapture: (e: React.MouseEvent) => {
      if (!dragged.current) return
      dragged.current = false
      e.stopPropagation()
      e.preventDefault()
    },
  }

  const style: React.CSSProperties =
    phase === 'drag'
      ? { transform: `translateY(${dy}px)`, opacity: Math.max(0.3, 1 - dy / (AWAY_PX * 1.4)), transition: 'none' }
      : phase === 'leave'
        ? { transform: 'translateY(160%)', opacity: 0, transition: `transform ${LEAVE_MS}ms ease-in, opacity ${LEAVE_MS}ms ease-in` }
        : {}

  return { handlers, style, className: phase === 'rest' ? '' : ' away-drag' }
}
