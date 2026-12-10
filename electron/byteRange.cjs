// One HTTP byte range, for `musicLibrary.cjs`'s `jukebox-music:` replies.
// Apart from Electron so it can be tested (`byteRange.test.mjs`).

/** `bytes=a-b`, `bytes=a-` or `bytes=-n`, clamped to the file; null if absent or unreadable. */
function parseRange(header, size) {
  const match = /^bytes=(\d*)-(\d*)$/.exec((header || '').trim())
  if (!match || (match[1] === '' && match[2] === '')) return null
  let start
  let end
  if (match[1] === '') {
    start = Math.max(0, size - Number(match[2]))
    end = size - 1
  } else {
    start = Number(match[1])
    end = match[2] === '' ? size - 1 : Math.min(Number(match[2]), size - 1)
  }
  if (start > end || start >= size) return 'unsatisfiable'
  return { start, end }
}

module.exports = { parseRange }
