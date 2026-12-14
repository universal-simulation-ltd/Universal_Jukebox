// CycleDots: after the label of a chip or pill that steps through options,
// one dot per option with the one showing filled (James, 2026-12-14: "Have a
// symbol on the chips which cycle options to hint that they do that", then
// "Try it" on the position dots). They say that a tap steps on, how many
// choices there are, and which one is showing; they move along as you tap.
// Decorative: the chip's own label (and its aria-label) say the rest.

export default function CycleDots({ at, of }: { at: number; of: number }) {
  return (
    <span aria-hidden="true" style={{ display: 'inline-flex', gap: 2.5, marginInlineStart: 1 }}>
      {Array.from({ length: of }, (_, i) => (
        <span
          key={i}
          style={{ width: 4, height: 4, borderRadius: '50%', background: 'currentColor', opacity: i === at ? 0.85 : 0.25 }}
        />
      ))}
    </span>
  )
}
