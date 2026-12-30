import { useEffect, useRef, useState, type ChangeEvent, type PointerEvent, type TouchEvent } from 'react'
import { createScrubHold, type ScrubHold } from './scrubHold'

/**
 * A seek bar's drag (`scrubHold.ts` has the rules). `held` is the place under
 * the finger, or null when the audio clock should show; `bar` goes on the
 * `<input type="range">`.
 */
export function useScrub(seek: (sec: number) => void) {
  const [held, setHeld] = useState<number | null>(null)
  const seekRef = useRef(seek)
  seekRef.current = seek
  const ref = useRef<ScrubHold | null>(null)
  const scrub = (ref.current ??= createScrubHold(setHeld, (sec) => seekRef.current(sec)))

  // On the window, not the bar: a mouse can let go anywhere.
  useEffect(() => {
    const mouse = () => scrub.release('mouse')
    const touch = (e: globalThis.TouchEvent) => {
      for (const t of Array.from(e.changedTouches)) scrub.release(t.identifier)
    }
    const hidden = () => {
      if (document.hidden) scrub.release()
    }
    window.addEventListener('pointerup', mouse)
    window.addEventListener('pointercancel', mouse)
    window.addEventListener('touchend', touch)
    window.addEventListener('touchcancel', touch)
    document.addEventListener('visibilitychange', hidden)
    return () => {
      window.removeEventListener('pointerup', mouse)
      window.removeEventListener('pointercancel', mouse)
      window.removeEventListener('touchend', touch)
      window.removeEventListener('touchcancel', touch)
      document.removeEventListener('visibilitychange', hidden)
    }
  }, [scrub])

  return {
    held,
    bar: {
      onChange: (e: ChangeEvent<HTMLInputElement>) => scrub.change(Number(e.target.value)),
      onPointerDown: (e: PointerEvent) => {
        if (e.pointerType !== 'touch') scrub.hold('mouse')
      },
      onTouchStart: (e: TouchEvent) => scrub.hold(e.changedTouches[0].identifier),
      onKeyDown: () => scrub.hold('key'),
      onKeyUp: () => scrub.release('key'),
      onBlur: () => scrub.release(),
    },
  }
}
