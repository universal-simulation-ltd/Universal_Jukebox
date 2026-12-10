import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'

const { parseRange } = createRequire(import.meta.url)('./byteRange.cjs')

describe('parseRange', () => {
  it('reads a closed range, the way NativeFile.slice asks', () => {
    expect(parseRange('bytes=0-9', 100)).toEqual({ start: 0, end: 9 })
  })
  it('runs an open range to the end, the way <audio> asks', () => {
    expect(parseRange('bytes=40-', 100)).toEqual({ start: 40, end: 99 })
  })
  it('reads the last n bytes, where some tags live', () => {
    expect(parseRange('bytes=-10', 100)).toEqual({ start: 90, end: 99 })
  })
  it('clamps an end past the file', () => {
    expect(parseRange('bytes=90-500', 100)).toEqual({ start: 90, end: 99 })
  })
  it('refuses a start past the file', () => {
    expect(parseRange('bytes=100-', 100)).toBe('unsatisfiable')
  })
  it('has no range for no header, or one it cannot read', () => {
    expect(parseRange(null, 100)).toBeNull()
    expect(parseRange('bytes=-', 100)).toBeNull()
    expect(parseRange('bytes=0-1,5-9', 100)).toBeNull()
  })
})
