import { ALBUM_BOX, SHAPES, type BoxedStyle } from './face'
import { ARC_ACROSS, slideInner, slideOuter, type DeckSlide } from './slide'

// The album as a PICTURE on a machine: the phone's screen, the pocket player's,
// the cassette's label. It is the part that changes with the track, so on a
// swipe it alone travels, and the machine stays (James, 2026-12-27: "just have
// the album that moves onto the screen into the perfect position instead of
// having a different phone every time").
//
// ⚠️ HTML OVER THE SVG, NOT AN `<image>` IN IT. A CSS transform inside an SVG
// is in the drawing's units, so the finger's pixels would move it two or three
// times too far on a machine drawn 100 units wide.
//
// ⚠️ ALWAYS A SQUARE, CROPPED. At the side it is the whole sleeve; on a screen
// that is wider than it is tall, the top and bottom are clipped away as it
// lands (`Seat.crop`) rather than the picture being squashed.

type PictureStyle = Exclude<BoxedStyle, 'reel'>

/** The square itself, filling its parent, `crop` of it hidden at the top and at the bottom. */
export function AlbumSquare({ style, url, hue, crop, transition, labelFade }: {
  style: PictureStyle
  url: string | null
  hue: number
  crop: number
  transition?: string
  labelFade?: string
}) {
  const cut = `inset(${(crop * 100).toFixed(3)}% 0% round ${ALBUM_BOX[style].radius * 100}%)`
  return (
    <div
      className="absolute inset-0"
      data-album-picture
      style={{ background: `hsl(${hue} 44% 50%)`, clipPath: cut, WebkitClipPath: cut, transition }}
    >
      {url && <img src={url} alt="" draggable={false} className="h-full w-full object-cover" style={{ animation: labelFade }} />}
    </div>
  )
}

/** The square at its place on the machine, following a swipe when there is one. */
export function AlbumPicture({ style, url, hue, slide, labelFade }: {
  style: PictureStyle
  url: string | null
  hue: number
  slide?: DeckSlide
  labelFade?: string
}) {
  const { of: [W, H], x, y, w, h } = ALBUM_BOX[style]
  const crop = SHAPES[style].seat?.crop ?? 0
  return (
    <div
      className="pointer-events-none absolute aspect-square"
      style={{ left: `${(x / W) * 100}%`, width: `${(w / W) * 100}%`, top: `${((y + h / 2 - w / 2) / H) * 100}%` }}
      aria-hidden
    >
      <div className="absolute inset-0" style={slide ? slideOuter(slide) : undefined}>
        <div className="absolute inset-0" style={slide ? slideInner(slide) : undefined}>
          <AlbumSquare
            style={style}
            url={url}
            hue={hue}
            crop={crop * (1 - (slide?.away ?? 0))}
            transition={slide?.animate ? `clip-path ${slide.ms ?? 240}ms ${ARC_ACROSS}, -webkit-clip-path ${slide.ms ?? 240}ms ${ARC_ACROSS}` : undefined}
            labelFade={labelFade}
          />
        </div>
      </div>
    </div>
  )
}
