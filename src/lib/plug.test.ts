import { describe, expect, it } from 'vitest'
import { CHANGE_GRACE_MS, CHANGE_LIMIT_MS, plugAfter, type PlugFacts } from './plug'

const facts = (f: Partial<PlugFacts>): PlugFacts => ({ playing: false, between: false, loading: false, sinceChangeMs: 60_000, ...f })

describe('plugAfter', () => {
  it('goes in when music plays and out at once when it is paused', () => {
    expect(plugAfter(false, facts({ playing: true }))).toBe(true)
    expect(plugAfter(true, facts({}))).toBe(false)
  })

  it('stays out through a change of song and its countdown', () => {
    expect(plugAfter(false, facts({ sinceChangeMs: 0, loading: true }))).toBe(false)
    expect(plugAfter(false, facts({ sinceChangeMs: 900, between: true }))).toBe(false)
  })

  it('stays in through the silence between two songs', () => {
    expect(plugAfter(true, facts({ sinceChangeMs: 0 }))).toBe(true)
    expect(plugAfter(true, facts({ sinceChangeMs: 3000, loading: true }))).toBe(true)
    expect(plugAfter(true, facts({ between: true }))).toBe(true)
  })

  it('comes out if the next song never starts', () => {
    expect(plugAfter(true, facts({ sinceChangeMs: CHANGE_GRACE_MS }))).toBe(false)
    expect(plugAfter(true, facts({ sinceChangeMs: CHANGE_LIMIT_MS, loading: true }))).toBe(false)
  })
})
