import Cover from './Cover'
import type { Album } from '../lib/types'
import { DEFAULT_RINGS, grooveGradient } from '../lib/grooves'

/**
 * A 45 in its album's colours — a single, the jukebox's record: a bigger label
 * and a hole you can see across a room. Drawn in proportions, so it is right at
 * whatever size the shelf gives it (the reel's `Medium` is a fixed 76px
 * drawing, and scaled up it has too few, too-thick grooves).
 */
export default function Record45({ album, grooves = DEFAULT_RINGS }: { album: Album | undefined; grooves?: number }) {
  return (
    <span className="relative block aspect-square w-full overflow-hidden rounded-full bg-[#120c09] shadow-lg ring-1 ring-black/10">
      <span
        className="absolute inset-0 rounded-full opacity-[0.18]"
        style={{ background: grooveGradient(grooves, 0.25) }}
      />
      <span className="absolute overflow-hidden rounded-full ring-1 ring-white/10" style={{ inset: '25%' }}>
        <Cover album={album} className="h-full w-full" rounded={false} />
      </span>
      <span className="absolute rounded-full bg-slate-100 dark:bg-slate-900" style={{ inset: '43%' }} />
    </span>
  )
}

/**
 * A song on the Shelves tab: its album's sleeve with the 45 inside, sliding out
 * to the RIGHT as it reaches the middle of the shelf (James, 2026-12-12: "show
 * the album with the disc coming out to the right on the actively selected
 * one"), as on the pill and Now Playing. The shelf item's `--shelf-in` moves it
 * (index.css, `.jb-sleeve-45`), so it follows the finger.
 */
export function SleeveRecord({ album, grooves }: { album: Album | undefined; grooves?: number }) {
  return (
    <span className="relative block aspect-square w-full">
      <span className="jb-sleeve-45 absolute inset-[4%] block" aria-hidden>
        <Record45 album={album} grooves={grooves} />
      </span>
      <Cover album={album} className="relative block aspect-square w-full rounded-md shadow-lg ring-1 ring-black/10" />
    </span>
  )
}
