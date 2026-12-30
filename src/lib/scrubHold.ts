// A seek bar in the hand: while it is dragged the bar and its clock follow the
// finger, and the sound moves when it lets go.
//
// ⚠️ THE HELD PLACE MAY ONLY EXIST WHILE SOMETHING IS HOLDING IT. Each bar used
// to keep it from the first change until `pointerup` on the bar itself. A touch
// that ended any other way (cancelled by the system, or its last change landing
// after the lift) left it there for good: the sound played on and the clock
// stood still, with the seek never made. So:
//   - a change with nothing holding the bar (VoiceOver's adjust, a change after
//     the lift) seeks at once and is never held;
//   - every way a hold can end lets go: lift, cancel, blur, the page hidden.
//     All of them seek, a cancel too: the bar already showed that place.
//
// The state is here, plain, so it can be tested; `useScrub.ts` does the events.

export type Holder = 'mouse' | 'key' | number // a number is a touch's identifier

export interface ScrubHold {
  hold(by: Holder): void
  change(sec: number): void
  /** Let go: by that holder only, or, with none given, whoever has it. */
  release(by?: Holder): void
  /** What has it now, or null. */
  readonly holder: Holder | null
}

export function createScrubHold(show: (sec: number | null) => void, seek: (sec: number) => void): ScrubHold {
  let holder: Holder | null = null
  let place: number | null = null
  return {
    get holder() {
      return holder
    },
    hold(by) {
      // A finger is a mouse too, to the browser: the touch is the one that
      // counts, as iOS may cancel the pointer with the finger still dragging.
      if (typeof holder === 'number') return
      holder = by
    },
    change(sec) {
      if (holder === null) return seek(sec)
      place = sec
      show(sec)
    },
    release(by) {
      if (holder === null || (by !== undefined && by !== holder)) return
      holder = null
      const to = place
      place = null
      if (to === null) return
      seek(to)
      show(null)
    },
  }
}
