// What was dropped onto the window: folders, songs and playlists.
//
// ⚠️ EVERYTHING HAS TO BE TAKEN FROM THE EVENT AT ONCE. The browser empties the
// drop's list as soon as the handler returns, so both ways of asking are called
// for every item before the first `await`.
//
// Chrome, Edge and the desktop app hand over the folder itself, which can be
// kept: it is remembered like one chosen in the picker. Firefox and Safari give
// a listing that lasts until the page closes, the same as their own picker.
//
// ⚠️ THE DESKTOP APP'S ELECTRON (33) NEVER ANSWERS `getAsFileSystemHandle` FOR A
// DROP: the promise neither resolves nor rejects, so a drop did nothing at all.
// It is given a moment there, then the listing is used, and the folder asks to
// be chosen again on the next launch. Electron 44 answers in a millisecond
// (both checked 2026-12-25), so the desktop app keeps the folder once it moves up.

import { isDesktopApp } from './host'

const DESKTOP_WAIT_MS = 1500

export interface Dropped {
  /** Folders that can be kept. */
  handles: FileSystemDirectoryHandle[]
  /** Folders as lists of files, each carrying `webkitRelativePath` as the picker's do. */
  folders: File[][]
  /** Files dropped on their own. */
  files: File[]
}

type HandleItem = DataTransferItem & { getAsFileSystemHandle?(): Promise<FileSystemHandle | null> }

function answered<T>(asked: Promise<T | null> | undefined): Promise<T | null> | undefined {
  if (!asked || !isDesktopApp()) return asked
  return Promise.race([asked, new Promise<null>((resolve) => setTimeout(resolve, DESKTOP_WAIT_MS, null))])
}

export async function readDrop(data: DataTransfer): Promise<Dropped> {
  const items = [...data.items].filter((i) => i.kind === 'file') as HandleItem[]
  const asked = items.map((item) => ({
    handle: answered(item.getAsFileSystemHandle?.().catch(() => null)),
    entry: item.webkitGetAsEntry?.() ?? null,
    file: item.getAsFile(),
  }))
  const out: Dropped = { handles: [], folders: [], files: [] }
  for (const { handle, entry, file } of asked) {
    const got = await handle
    if (got?.kind === 'directory') out.handles.push(got as FileSystemDirectoryHandle)
    else if (!got && entry?.isDirectory) out.folders.push(await filesIn(entry as FileSystemDirectoryEntry))
    else if (file) out.files.push(file)
  }
  return out
}

/** Every file under a folder, named from that folder down, as the folder picker names them. */
async function filesIn(root: FileSystemDirectoryEntry): Promise<File[]> {
  const out: File[] = []
  const stack = [root]
  while (stack.length > 0) {
    const reader = stack.pop()!.createReader()
    for (;;) {
      // A hundred or so at a time, until there are none.
      const batch = await new Promise<FileSystemEntry[]>((resolve) => reader.readEntries(resolve, () => resolve([])))
      if (batch.length === 0) break
      for (const entry of batch) {
        if (entry.name.startsWith('.') || entry.name === 'node_modules') continue
        if (entry.isDirectory) stack.push(entry as FileSystemDirectoryEntry)
        else {
          const file = await new Promise<File | null>((resolve) => (entry as FileSystemFileEntry).file(resolve, () => resolve(null)))
          if (!file) continue
          // Read-only and empty on a dropped file.
          Object.defineProperty(file, 'webkitRelativePath', { value: entry.fullPath.replace(/^\//, '') })
          out.push(file)
        }
      }
    }
  }
  return out
}
