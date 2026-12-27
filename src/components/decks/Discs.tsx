// The jukebox's single and the CD, as each machine draws them — shared with the
// copies `DeckSwiper` slides in, so the one that arrives IS the one that plays.
// Two drawings of the same disc is a disc that changes as it lands.

interface FaceProps {
  url: string | null
  hue: number
  /** See `labelFade` in `face.ts`. */
  labelFade?: string
}

/** Everything on a 45 that turns with it, over its black. */
export function SingleFace({ url, hue, labelFade }: FaceProps) {
  return (
    <>
      <div
        className="absolute inset-0 rounded-full opacity-[0.18]"
        style={{
          background:
            'repeating-radial-gradient(circle at 50% 50%, transparent 0 3px, rgba(255,255,255,.5) 3px 4px)',
        }}
      />
      {/* A single's label is half the disc — bigger than the LP's 30%
          inset next door, which is what makes the two records tell apart
          at a glance even before the hole is noticed. */}
      <div
        className="absolute overflow-hidden rounded-full ring-1 ring-white/10"
        style={{ inset: '25%' }}
      >
        {url ? (
          <img src={url} alt="" className="h-full w-full object-cover" style={{ animation: labelFade }} />
        ) : (
          <div
            className="h-full w-full"
            style={{
              background: `linear-gradient(135deg, hsl(${hue} 46% 62%), hsl(${(hue + 28) % 360} 44% 44%))`,
            }}
          />
        )}
      </div>
      {/* The big centre hole. A 45 has one you can see across a room, and
          it is the whole reason this reads as a single. */}
      <div
        className="absolute rounded-full bg-[#241408]"
        style={{ inset: '43%', boxShadow: 'inset 0 1px 2px rgba(0,0,0,.8)' }}
      />
    </>
  )
}

/** Everything on a CD that turns with it, over its silver. */
export function CdFace({ url, hue, labelFade }: FaceProps) {
  return (
    <>
      {/* The spectral sheen, and the data spiral as fine rings. Both turn
          WITH the disc; the gloss below deliberately does not. */}
      <div
        className="absolute inset-0 rounded-full mix-blend-overlay"
        style={{
          // ⚠️ 0.3, and it was 0.55 first. At the higher value the disc
          // read as a pastel rainbow rather than as silver with a sheen on
          // it — which is the difference between a CD and a novelty
          // frisbee. The spectrum has to be the SECOND thing you notice.
          opacity: 0.3,
          background:
            'conic-gradient(from 0deg, rgba(255,0,140,.75), rgba(255,196,0,.75), rgba(0,224,180,.75), rgba(70,120,255,.75), rgba(255,0,140,.75))',
        }}
      />
      <div
        className="absolute inset-0 rounded-full opacity-[0.14]"
        style={{
          background:
            'repeating-radial-gradient(circle at 50% 50%, transparent 0 2px, rgba(255,255,255,.6) 2px 3px)',
        }}
      />
      {/* The printed label — the album art, the same trick as the record's
          centre label, and deliberately the same size as it: two decks
          that crop the artwork differently look like a bug in one. */}
      <div className="absolute overflow-hidden rounded-full ring-1 ring-slate-900/20" style={{ inset: '30%' }}>
        {url ? (
          <img src={url} alt="" className="h-full w-full object-cover" style={{ animation: labelFade }} />
        ) : (
          <div
            className="h-full w-full"
            style={{
              background: `linear-gradient(135deg, hsl(${hue} 46% 62%), hsl(${(hue + 28) % 360} 44% 44%))`,
            }}
          />
        )}
      </div>
      {/* The clear plastic hub inside the printed area, then the hole.
          This hub is the single detail that stops the disc reading as a
          small silver record, so it is drawn as a thing — a rim and a
          highlight — rather than as a pale disc sitting on the artwork,
          which is what a flat fill looked like.

          ⚠️ It is SMALLER than a real CD's clamping area, on purpose. At
          true scale it swallows the middle of the album art, and the
          artwork is the reason any of these decks exist. */}
      <div
        className="absolute rounded-full ring-1 ring-slate-900/25"
        style={{
          inset: '42%',
          background: 'radial-gradient(circle at 38% 34%, rgba(255,255,255,.95), rgba(203,213,225,.8))',
        }}
      />
      <div
        className="absolute rounded-full bg-slate-100 ring-1 ring-slate-900/20 dark:bg-slate-900"
        style={{ inset: '47%' }}
      />
    </>
  )
}

/** A whole 45, still, filling its parent. */
export function Single({ url, hue }: FaceProps) {
  return (
    <div className="absolute inset-0 rounded-full bg-[#120c09] shadow-xl">
      <SingleFace url={url} hue={hue} />
    </div>
  )
}

/** A whole CD, still, filling its parent. */
export function CompactDisc({ url, hue }: FaceProps) {
  return (
    <div
      className="absolute inset-0 overflow-hidden rounded-full shadow-lg"
      style={{ background: 'radial-gradient(circle at 50% 50%, #eff3f8 0%, #c6cfdc 42%, #9dabbd 74%, #808d9f 100%)' }}
    >
      <CdFace url={url} hue={hue} />
    </div>
  )
}
