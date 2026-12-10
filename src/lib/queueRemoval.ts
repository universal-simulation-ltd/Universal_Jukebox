// queueRemoval.ts — what is left of the queue once songs have left the library.
//
// James, 2026-12-10: "I removed the library to start clean but the current
// song still plays". Removing a folder (or the whole library) changed the
// library and nothing else, so the queue went on holding songs that were no
// longer in Jukebox: the one on now played to its end, and the next ones were
// still lined up behind it. `stores/playerStore.ts` calls this when a folder
// goes and acts on the answer. Pure, so the rule is tested.
//
// ⚠️ It walks `order`, not `queue`. `order` is what plays (a song taken out of
// Up next is gone from `order` but still in `queue`; see `toggleShuffle`), so
// the queue array is left as it is and only the order shrinks.

export interface QueueAfterRemoval {
  /** The play order without the songs that have gone. Empty: nothing is left. */
  order: number[]
  /**
   * Where the cursor goes in the new order. If the song on now stayed, its new
   * place. If it went, the place of the next song that stayed, which equals
   * `order.length` when nothing after it stayed.
   */
  cursor: number
  /** The song on now went with the folder. */
  currentGone: boolean
}

/**
 * The queue without the songs whose ids are not in `kept`. Null when every song
 * in the play order is still there, so a caller has nothing to do.
 */
export function queueWithout(
  queue: readonly { id: string }[],
  order: readonly number[],
  cursor: number,
  kept: ReadonlySet<string>,
): QueueAfterRemoval | null {
  const stays = (orderIndex: number): boolean => {
    const track = queue[order[orderIndex]]
    return !!track && kept.has(track.id)
  }
  const staying = order.map((_, i) => stays(i))
  if (staying.every(Boolean)) return null

  const nextOrder = order.filter((_, i) => staying[i])
  // Songs that stayed AHEAD of the cursor: that is where the cursor lands,
  // whether the song on now stayed (its own place) or went (the next one's).
  const before = staying.slice(0, Math.max(cursor, 0)).filter(Boolean).length
  const currentGone = cursor >= 0 && cursor < order.length && !staying[cursor]
  return {
    order: nextOrder,
    cursor: cursor < 0 ? -1 : before,
    currentGone,
  }
}
