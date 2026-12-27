import { useEffect, useRef, useState } from 'react'

/** Further back than this in one step is a new song, not the clock ticking. */
const BACK = 0.03
const REWIND_MS = 450

/**
 * `progress`, but wound back rather than jumping back when a new song starts —
 * for tape, whose packs show it. The machine used to be swapped for another on
 * a change of track, so nobody saw its reels jump from full to empty; now that
 * it stays (`ALBUM_BOX`), they are in plain sight.
 */
export function useRewound(progress: number, reduced: boolean): number {
  /** Where the winding has got to, or null when it is simply `progress`. */
  const [winding, setWinding] = useState<number | null>(null)
  const shown = useRef(progress)
  const target = useRef(progress)
  const frame = useRef<number | null>(null)
  target.current = progress

  // Decided during render, so the jump is never painted.
  const jumped = !reduced && winding === null && shown.current - progress > BACK
  const value = winding ?? (jumped ? shown.current : progress)

  useEffect(() => {
    if (!jumped) {
      if (winding === null) shown.current = progress
      return
    }
    const from = shown.current
    const began = performance.now()
    const step = (now: number) => {
      const t = Math.min(1, Math.max(0, (now - began) / REWIND_MS))
      const eased = 1 - (1 - t) ** 3
      if (t < 1) {
        setWinding(from + (target.current - from) * eased)
        frame.current = requestAnimationFrame(step)
      } else {
        frame.current = null
        shown.current = target.current
        setWinding(null)
      }
    }
    if (frame.current === null) {
      setWinding(from)
      frame.current = requestAnimationFrame(step)
    }
  }, [jumped, progress, winding])
  useEffect(() => () => {
    if (frame.current !== null) cancelAnimationFrame(frame.current)
    frame.current = null
  }, [])
  return value
}
