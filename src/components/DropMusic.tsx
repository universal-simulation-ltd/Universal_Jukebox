import { useEffect, useState } from 'react'
import { useT } from '../i18n'
import { readDrop } from '../lib/dropped'
import { importPlaylistFile } from '../lib/playlistIo'
import { isPlaylistFile } from '../lib/playlists'
import { navigate } from '../lib/route'
import { useLibraryStore } from '../stores/libraryStore'

/**
 * Drop a music folder, some songs or a playlist anywhere on the window. The
 * website and the desktop app only: a phone has nothing to drag from.
 *
 * It listens on the window whatever is on screen, because a drop nobody takes
 * makes the browser open the file in place of the app.
 */
export default function DropMusic() {
  const t = useT()
  const [over, setOver] = useState(false)

  useEffect(() => {
    // A cover dragged from the page itself is offered as a file too.
    let fromPage = false
    const wanted = (e: DragEvent) => !fromPage && !!e.dataTransfer?.types.includes('Files')
    const started = () => { fromPage = true }
    const ended = () => { fromPage = false }
    // A drag that leaves says so differently in every browser; one that is
    // still here keeps saying so, so silence is how it is known to have gone.
    let quiet = 0
    const gone = () => {
      window.clearTimeout(quiet)
      setOver(false)
    }
    const onOver = (e: DragEvent) => {
      if (!wanted(e)) return
      e.preventDefault()
      e.dataTransfer!.dropEffect = 'copy'
      setOver(true)
      window.clearTimeout(quiet)
      quiet = window.setTimeout(gone, 600)
    }
    const onDrop = (e: DragEvent) => {
      gone()
      if (!wanted(e)) return
      e.preventDefault()
      void take(e.dataTransfer!)
    }
    window.addEventListener('dragstart', started)
    window.addEventListener('dragend', ended)
    window.addEventListener('dragover', onOver)
    window.addEventListener('pointerdown', ended)
    window.addEventListener('drop', onDrop)
    return () => {
      window.clearTimeout(quiet)
      window.removeEventListener('dragstart', started)
      window.removeEventListener('dragend', ended)
      window.removeEventListener('dragover', onOver)
      window.removeEventListener('pointerdown', ended)
      window.removeEventListener('drop', onDrop)
    }
  }, [])

  if (!over) return null
  return (
    <div className="pointer-events-none fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/40 p-4">
      <p className="u-box u-box--frame bg-white px-6 py-5 text-center text-[15px] font-semibold text-slate-900 dark:bg-slate-900 dark:text-slate-100">
        {t('app.drop_music')}
      </p>
    </div>
  )
}

/** Folders one after another (a scan started during another stops it), then the songs, then the playlists they fill. */
async function take(data: DataTransfer): Promise<void> {
  const { handles, folders, files } = await readDrop(data)
  const library = useLibraryStore.getState()
  for (const handle of handles) await library.addFolderHandle(handle)
  for (const list of folders) await library.addFiles(list)
  const playlists = files.filter((f) => isPlaylistFile(f.name))
  const songs = files.filter((f) => !isPlaylistFile(f.name))
  if (songs.length > 0) await library.addFiles(songs, 'Chosen files')
  if (playlists.length === 0) return
  for (const file of playlists) await importPlaylistFile(file)
  // Where the shelf is, and what the import says about it. With no music yet
  // the page there is the front door, which asks for some.
  navigate({ view: 'jukebox' })
}
