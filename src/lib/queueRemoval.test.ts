import { describe, expect, it } from 'vitest'
import { queueWithout } from './queueRemoval'

const song = (id: string) => ({ id })
const queue = ['a', 'b', 'c', 'd', 'e'].map(song)

describe('queueWithout', () => {
  it('has nothing to do when every song stayed', () => {
    expect(queueWithout(queue, [0, 1, 2, 3, 4], 2, new Set(['a', 'b', 'c', 'd', 'e']))).toBeNull()
  })

  it('empties the queue when the whole library went', () => {
    expect(queueWithout(queue, [0, 1, 2, 3, 4], 2, new Set())).toEqual({ order: [], cursor: 0, currentGone: true })
  })

  it('keeps the song on now where it is, and drops the others that went', () => {
    // b and d went; c was on now (cursor 2) and is now at 1.
    expect(queueWithout(queue, [0, 1, 2, 3, 4], 2, new Set(['a', 'c', 'e']))).toEqual({
      order: [0, 2, 4],
      cursor: 1,
      currentGone: false,
    })
  })

  it('points at the next song that stayed when the one on now went', () => {
    // c (on now) and d went: e is next, at 2 in the new order.
    expect(queueWithout(queue, [0, 1, 2, 3, 4], 2, new Set(['a', 'b', 'e']))).toEqual({
      order: [0, 1, 4],
      cursor: 2,
      currentGone: true,
    })
  })

  it('says when nothing after the song on now stayed', () => {
    const left = queueWithout(queue, [0, 1, 2, 3, 4], 3, new Set(['a', 'b']))
    expect(left).toEqual({ order: [0, 1], cursor: 2, currentGone: true })
    expect(left!.cursor).toBe(left!.order.length)
  })

  it('walks the play order, not the queue, so shuffle is kept', () => {
    // Shuffled: e, c, a, d, b, with c on now. a went.
    expect(queueWithout(queue, [4, 2, 0, 3, 1], 1, new Set(['b', 'c', 'd', 'e']))).toEqual({
      order: [4, 2, 3, 1],
      cursor: 1,
      currentGone: false,
    })
  })

  it('ignores songs already taken out of Up next', () => {
    // d was taken out (not in the order) and has since gone: nothing to do.
    expect(queueWithout(queue, [0, 1, 2, 4], 1, new Set(['a', 'b', 'c', 'e']))).toBeNull()
  })

  it('leaves a queue that has not started with no cursor', () => {
    expect(queueWithout(queue, [0, 1, 2], -1, new Set(['b']))).toEqual({ order: [1], cursor: -1, currentGone: false })
  })
})
