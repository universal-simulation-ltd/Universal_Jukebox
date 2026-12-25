// Universal Jukebox's own Play feature graphic, rendered by the UNI·SIM store
// kit (Docs_UNI_SIM/store-kit/build.mjs reads it through store.json "layouts";
// the look is store.css). The screenshots use the kit's sleeve-* layouts.
//
//   round-the-record  1024×500: a close-up of a turntable with the record
//                     filling the banner, and every line of type running round
//                     the grooves, as the app's timed lyrics do. No phone and
//                     no straight line of text, unlike the other apps'
//                     graphics (store-listings README §7).

const CX = 512, CY = 972 // the spindle, well below the banner
const RECORD = 915, LABEL = 548
const R_NAME = 778, R_HEAD = 668, R_SIDE = 506

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
const f = (n) => n.toFixed(1)

/** Rough width of a line of Anton, in ems. */
const ems = (s) => [...s].reduce((n, c) => n + (/[iIlj1.,’'·]/.test(c) ? 0.24 : /[ ]/.test(c) ? 0.2 : /[mwMWœ]/.test(c) ? 0.68 : 0.45), 0)

/** The font size that keeps a line within `width`, at most `max`. */
const fit = (s, width, max) => Math.min(max, Math.floor(width / ems(s)))

const arc = (id, r) => `<path id="${id}" d="M${CX - r} ${CY}A${r} ${r} 0 0 1 ${CX + r} ${CY}" fill="none"/>`
const round = (id, cls, size, inner) => `<text class="${cls}" font-size="${size}" text-anchor="middle"><textPath href="#${id}" startOffset="50%">${inner}</textPath></text>`

function roundTheRecord(app, t, { strings }) {
  const { headline, label } = strings['01-turntable']
  // "Universal Jukebox · 33⅓ · Side A ·" without the name, which is above it.
  const side = label.split('·').slice(1, 3).map((x) => x.trim()).join('  ·  ')
  const [first, second] = headline.map((l) => l.replace(/\*/g, ''))
  const line = `${first} ${second}`
  let grooves = ''
  // Uneven spacing and a few wide bands, like the gaps between tracks.
  for (let r = LABEL + 26, i = 0; r < RECORD - 8; i++) {
    const gap = i % 17 === 16
    grooves += `<circle cx="${CX}" cy="${CY}" r="${r}" stroke="#fff" stroke-opacity="${gap ? 0.13 : 0.045 + (i % 3) * 0.018}" stroke-width="${gap ? 1.6 : 1}"/>`
    r += gap ? 9 : 5
  }
  // The strobe dots round the platter's edge.
  let dots = ''
  for (let a = -46; a <= 46; a += 1.15) {
    const k = (a * Math.PI) / 180, r = RECORD + 19
    dots += `<circle cx="${f(CX + r * Math.sin(k))}" cy="${f(CY - r * Math.cos(k))}" r="4.2"/>`
  }
  return `<div class="jk"><svg viewBox="0 0 1024 500" width="1024" height="500" fill="none">
    <defs>
      ${arc('jk-name', R_NAME)}${arc('jk-head', R_HEAD)}${arc('jk-side', R_SIDE)}
      <linearGradient id="jk-metal" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#8d8780"/><stop offset=".3" stop-color="#e9e4dc"/><stop offset=".55" stop-color="#b5aea5"/><stop offset=".8" stop-color="#f3eee6"/><stop offset="1" stop-color="#8d8780"/></linearGradient>
      <linearGradient id="jk-arm" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#f7f3ec"/><stop offset="1" stop-color="#b9b1a6"/></linearGradient>
      <radialGradient id="jk-label" gradientUnits="userSpaceOnUse" cx="${CX}" cy="470" r="420"><stop offset="0" stop-color="#d8382b"/><stop offset="1" stop-color="#a81f16"/></radialGradient>
      <filter id="jk-shadow" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="-7" dy="12" stdDeviation="8" flood-color="#000" flood-opacity=".5"/></filter>
    </defs>
    <circle cx="${CX}" cy="${CY}" r="${RECORD + 34}" fill="url(#jk-metal)"/>
    <g fill="#2a2320" fill-opacity=".72">${dots}</g>
    <circle cx="${CX}" cy="${CY}" r="${RECORD}" fill="#14100e"/>
    ${grooves}
    <path class="jk-sheen" d="M${CX} ${CY}L60 0H300Z" fill="#fff" fill-opacity=".055"/><path d="M${CX} ${CY}L640 0H800Z" fill="#fff" fill-opacity=".045"/>
    <circle cx="${CX}" cy="${CY}" r="${LABEL}" fill="url(#jk-label)"/>
    <circle cx="${CX}" cy="${CY}" r="${LABEL - 10}" stroke="#fff" stroke-opacity=".28" stroke-width="1.5"/>
    ${round('jk-name', 'jk-name', fit(app, 670, 112), esc(app))}
    ${round('jk-head', 'jk-head', fit(line, 605, 62), `${esc(first)} <tspan class="lit">${esc(second)}</tspan>`)}
    ${round('jk-side', 'jk-side', 30, esc(side))}
    <g filter="url(#jk-shadow)">
      <circle cx="968" cy="86" r="42" fill="#2a2320"/><circle cx="968" cy="86" r="27" fill="url(#jk-metal)"/>
      <path d="M968 86L934 300Q930 326 916 348" stroke="url(#jk-arm)" stroke-width="13" stroke-linecap="round"/>
      <g transform="rotate(31 908 366)"><rect x="894" y="338" width="28" height="56" rx="6" fill="#f4efe7"/><rect x="898" y="372" width="20" height="26" rx="4" fill="#ea580c"/></g>
    </g>
  </svg></div>`
}

export const FEATURE_GRAPHICS = { 'round-the-record': roundTheRecord }
