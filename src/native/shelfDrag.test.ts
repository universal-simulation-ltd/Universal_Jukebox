import { describe, expect, it } from 'vitest'
import { restFor } from './shelfDrag'

const stops = [0, 300, 600, 900, 1200]

describe('restFor', () => {
  it('a small slow drag goes back to the shelf it left', () => {
    expect(restFor(stops, 300, 340, 0)).toBe(300)
    expect(restFor(stops, 300, 250, 0)).toBe(300)
  })
  it('a slow drag past a third of the way goes on to the next', () => {
    expect(restFor(stops, 300, 420, 0)).toBe(600)
    expect(restFor(stops, 300, 180, 0)).toBe(0)
  })
  it('a flick goes to the next shelf, however short', () => {
    expect(restFor(stops, 300, 330, 0.5)).toBe(600)
    expect(restFor(stops, 600, 570, -0.5)).toBe(300)
  })
  it('a hard flick passes several', () => {
    expect(restFor(stops, 0, 200, 4)).toBe(900)
  })
  it('turned back before letting go stays', () => {
    expect(restFor(stops, 300, 420, -0.5)).toBe(300)
  })
  it('stops at the ends', () => {
    expect(restFor(stops, 1200, 1200, 2)).toBe(1200)
    expect(restFor(stops, 0, 0, -2)).toBe(0)
    expect(restFor(stops, 900, 1180, 6)).toBe(1200)
  })
  it('caught between shelves on the way, a flick goes on from the nearest', () => {
    expect(restFor(stops, 450, 500, 0.5)).toBe(600)
  })
})
