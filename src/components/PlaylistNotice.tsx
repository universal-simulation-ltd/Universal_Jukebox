import { useEffect, useRef } from 'react'
import { useT } from '../i18n'
import { usePlaylistNotice } from '../lib/playlistIo'

/** What the last playlist import did, with the songs it couldn't find folded under it. Closed by its ✕. */
export default function PlaylistNotice() {
  const t = useT()
  const notice = usePlaylistNotice((s) => s.notice)
  const card = useRef<HTMLDivElement>(null)
  // It sits under the shelves, and the playlist may have been dropped anywhere:
  // brought to the middle, with the shelf it filled just above it.
  useEffect(() => {
    if (notice) card.current?.scrollIntoView({ block: 'center' })
  }, [notice])
  if (!notice) return null
  return (
    <div ref={card} className="mx-auto mb-4 max-w-xl rounded-2xl border border-slate-200 bg-white px-4 py-3 text-left text-[13.5px] text-slate-800 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200">
      <div className="flex items-start justify-between gap-3">
        <p role="status" className="min-w-0 break-words">{notice.text}</p>
        <button
          type="button"
          onClick={() => usePlaylistNotice.setState({ notice: null })}
          aria-label={t('common.close')}
          className="-m-2 grid h-9 w-9 shrink-0 place-items-center text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
        >
          ✕
        </button>
      </div>
      {notice.missing.length > 0 && (
        <details className="mt-1">
          <summary className="cursor-pointer text-slate-600 dark:text-slate-300">{t.plural('shelves.playlist_missing', notice.missing.length)}</summary>
          <ul className="mt-1.5 max-h-60 space-y-1 overflow-y-auto text-[12.5px] text-slate-600 dark:text-slate-400">
            {notice.missing.map((song, i) => <li key={i} className="break-words">{song}</li>)}
          </ul>
        </details>
      )}
    </div>
  )
}
