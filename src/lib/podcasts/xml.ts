// A small, forgiving XML reader for podcast feeds and OPML files.
//
// ⚠️ NOT `DOMParser`. The tests run in Node, where there is none, and a feed is
// data from a stranger's server: this never builds DOM nodes, never runs
// anything and never fetches anything a document names (no DTDs, no external
// entities). It reads elements, attributes, text and CDATA, decodes the XML
// entities and the handful of HTML ones feeds use anyway, and gives up quietly
// on whatever it does not understand rather than throwing.

export interface XmlElement {
  /** The tag as written, prefix included: `itunes:duration`. */
  name: string
  attrs: Record<string, string>
  children: XmlNode[]
}

export type XmlNode = XmlElement | string

const NAMED: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“',
  ndash: '–', mdash: '—', hellip: '…', copy: '©', reg: '®', trade: '™',
  eacute: 'é', egrave: 'è', agrave: 'à', aacute: 'á', uuml: 'ü', ouml: 'ö', auml: 'ä',
  ccedil: 'ç', ntilde: 'ñ', szlig: 'ß', iacute: 'í', oacute: 'ó', uacute: 'ú',
}

/** `&amp;`, `&#39;`, `&#x2019;` and friends, decoded. Unknown names are left as written. */
export function decodeEntities(text: string): string {
  if (!text.includes('&')) return text
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, (whole, body: string) => {
    if (body[0] === '#') {
      const code = body[1] === 'x' || body[1] === 'X' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10)
      if (!Number.isFinite(code) || code < 0 || code > 0x10ffff) return whole
      try {
        return String.fromCodePoint(code)
      } catch {
        return whole
      }
    }
    return NAMED[body.toLowerCase()] ?? whole
  })
}

function readAttrs(raw: string): Record<string, string> {
  const attrs: Record<string, string> = {}
  const re = /([^\s=/]+)\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/g
  let m: RegExpExecArray | null
  while ((m = re.exec(raw))) attrs[m[1]] = decodeEntities(m[3] ?? m[4] ?? m[5] ?? '')
  return attrs
}

/**
 * The document's root element, or null when there is none. Mismatched closing
 * tags close back to the nearest open element of that name (or are ignored),
 * so a sloppy feed still reads.
 */
export function parseXml(source: string): XmlElement | null {
  const root: XmlElement = { name: '#document', attrs: {}, children: [] }
  const stack: XmlElement[] = [root]
  let i = 0
  const n = source.length
  const top = () => stack[stack.length - 1]
  const pushText = (text: string) => {
    if (!text) return
    const kids = top().children
    const last = kids[kids.length - 1]
    if (typeof last === 'string') kids[kids.length - 1] = last + text
    else kids.push(text)
  }
  while (i < n) {
    const lt = source.indexOf('<', i)
    if (lt < 0) {
      pushText(decodeEntities(source.slice(i)))
      break
    }
    if (lt > i) pushText(decodeEntities(source.slice(i, lt)))
    if (source.startsWith('<!--', lt)) {
      const end = source.indexOf('-->', lt + 4)
      i = end < 0 ? n : end + 3
      continue
    }
    if (source.startsWith('<![CDATA[', lt)) {
      const end = source.indexOf(']]>', lt + 9)
      pushText(source.slice(lt + 9, end < 0 ? n : end))
      i = end < 0 ? n : end + 3
      continue
    }
    if (source.startsWith('<?', lt)) {
      const end = source.indexOf('?>', lt + 2)
      i = end < 0 ? n : end + 2
      continue
    }
    if (source.startsWith('<!', lt)) {
      // A DOCTYPE, maybe with an internal subset in brackets. Skipped whole.
      let depth = 0
      let j = lt + 2
      for (; j < n; j++) {
        const c = source[j]
        if (c === '[') depth++
        else if (c === ']') depth--
        else if (c === '>' && depth <= 0) break
      }
      i = j + 1
      continue
    }
    // A tag. Find its end, minding quoted attribute values that hold a `>`.
    let j = lt + 1
    let quote: string | null = null
    for (; j < n; j++) {
      const c = source[j]
      if (quote) {
        if (c === quote) quote = null
      } else if (c === '"' || c === "'") quote = c
      else if (c === '>') break
    }
    const body = source.slice(lt + 1, j)
    i = j + 1
    if (body.startsWith('/')) {
      const name = body.slice(1).trim()
      for (let k = stack.length - 1; k > 0; k--) {
        if (stack[k].name === name) {
          stack.length = k
          break
        }
      }
      continue
    }
    const selfClosing = body.endsWith('/')
    const inner = selfClosing ? body.slice(0, -1) : body
    const nameEnd = inner.search(/[\s]/)
    const name = (nameEnd < 0 ? inner : inner.slice(0, nameEnd)).trim()
    if (!name) continue
    const el: XmlElement = { name, attrs: nameEnd < 0 ? {} : readAttrs(inner.slice(nameEnd)), children: [] }
    top().children.push(el)
    if (!selfClosing) stack.push(el)
  }
  return root.children.find((c): c is XmlElement => typeof c !== 'string') ?? null
}

/** The part after the prefix: `itunes:image` → `image`. */
export function localName(name: string): string {
  const at = name.indexOf(':')
  return at < 0 ? name : name.slice(at + 1)
}

/** Direct child elements, by full name (`title`, `itunes:author`). */
export function childrenNamed(el: XmlElement, name: string): XmlElement[] {
  return el.children.filter((c): c is XmlElement => typeof c !== 'string' && c.name === name)
}

/** The first direct child of one of these names. */
export function child(el: XmlElement, ...names: string[]): XmlElement | undefined {
  for (const name of names) {
    const found = el.children.find((c): c is XmlElement => typeof c !== 'string' && c.name === name)
    if (found) return found
  }
  return undefined
}

/** Every element below this one, depth first. */
export function descendants(el: XmlElement, name: string, out: XmlElement[] = []): XmlElement[] {
  for (const c of el.children) {
    if (typeof c === 'string') continue
    if (c.name === name) out.push(c)
    descendants(c, name, out)
  }
  return out
}

/** All the text inside, CDATA included, trimmed. */
export function textOf(el: XmlElement | undefined): string {
  if (!el) return ''
  let out = ''
  const walk = (e: XmlElement) => {
    for (const c of e.children) out += typeof c === 'string' ? c : (walk(c), '')
  }
  walk(el)
  return out.trim()
}
