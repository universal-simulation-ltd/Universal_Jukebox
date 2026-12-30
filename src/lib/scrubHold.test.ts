import { describe, expect, it, vi } from 'vitest'
import { createScrubHold } from './scrubHold'

const make = () => {
  const show = vi.fn()
  const seek = vi.fn()
  return { show, seek, s: createScrubHold(show, seek) }
}

describe('scrubHold', () => {
  it('follows the finger and seeks once, on the lift', () => {
    const { s, show, seek } = make()
    s.hold(7)
    s.change(10)
    s.change(20)
    expect(seek).not.toHaveBeenCalled()
    s.release(7)
    expect(seek.mock.calls).toEqual([[20]])
    expect(show).toHaveBeenLastCalledWith(null)
  })

  it('a change after the lift seeks at once and is not held', () => {
    const { s, show, seek } = make()
    s.hold(7)
    s.release(7)
    s.change(30)
    expect(seek.mock.calls).toEqual([[30]])
    expect(show).not.toHaveBeenCalled()
  })

  it('a cancelled pointer does not let go of a finger still dragging', () => {
    const { s, seek } = make()
    s.hold(7)
    s.hold('mouse')
    s.change(10)
    s.release('mouse')
    expect(s.holder).toBe(7)
    expect(seek).not.toHaveBeenCalled()
    s.release(7)
    expect(seek.mock.calls).toEqual([[10]])
  })

  it('another finger lifting does not let go', () => {
    const { s, seek } = make()
    s.hold(1)
    s.change(10)
    s.release(2)
    expect(seek).not.toHaveBeenCalled()
  })

  it('blur or the page going away lets go of whatever has it, once', () => {
    const { s, show, seek } = make()
    s.hold('key')
    s.change(5)
    s.release()
    s.release()
    expect(seek.mock.calls).toEqual([[5]])
    expect(show).toHaveBeenLastCalledWith(null)
  })
})
