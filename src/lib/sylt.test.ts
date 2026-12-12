import { describe, expect, it } from 'vitest'
import { readLyrics, syltToLrc } from './tags'

// An ID3v2.3 tag built by hand: the frames LRCGET writes, an untimed USLT and
// a timed SYLT (James, 2026-12-12: his songs showed untimed though they were
// timed before; 2,068 of his MP3s carry SYLT).
const enc = new TextEncoder()
const be32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]
function frame(id: string, body: number[]): number[] {
  return [...enc.encode(id), ...be32(body.length), 0, 0, ...body]
}
function tag(frames: number[][]): Uint8Array {
  const body = frames.flat()
  const n = body.length
  const size = [(n >> 21) & 127, (n >> 14) & 127, (n >> 7) & 127, n & 127]
  return new Uint8Array([...enc.encode('ID3'), 3, 0, 0, ...size, ...body])
}
const uslt = frame('USLT', [3, ...enc.encode('eng'), 0, ...enc.encode('Line one\nline two')])
function syltBody(format: number): number[] {
  return [3, ...enc.encode('XXX'), format, 1, 0,
    ...enc.encode('Line one'), 0, ...be32(24920),
    ...enc.encode('line two'), 0, ...be32(61_550)]
}

describe('SYLT, the timed lyric frame', () => {
  it('turns millisecond entries into LRC lines', () => {
    expect(syltToLrc(new Uint8Array(syltBody(2)))).toBe('[00:24.92]Line one\n[01:01.55]line two')
  })

  it('wins over the untimed USLT copy, whichever comes first', () => {
    expect(readLyrics(tag([uslt, frame('SYLT', syltBody(2))]))).toMatch(/^\[00:24\.92\]Line one/)
    expect(readLyrics(tag([frame('SYLT', syltBody(2)), uslt]))).toMatch(/^\[00:24\.92\]Line one/)
  })

  it('is skipped when timed in MPEG frames, leaving the untimed words', () => {
    expect(syltToLrc(new Uint8Array(syltBody(1)))).toBeUndefined()
    expect(readLyrics(tag([uslt, frame('SYLT', syltBody(1))]))).toBe('Line one\nline two')
  })

  it('reads UTF-16 entries', () => {
    const u16 = (s: string) => [0xff, 0xfe, ...[...s].flatMap((c) => [c.charCodeAt(0), 0]), 0, 0]
    const body = [1, ...enc.encode('eng'), 2, 1, ...u16(''), ...u16('Hé'), ...be32(1000)]
    expect(syltToLrc(new Uint8Array(body))).toBe('[00:01.00]Hé')
  })
})
