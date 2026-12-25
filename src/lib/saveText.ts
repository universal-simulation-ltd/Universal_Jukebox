import { isNativeShell } from './nativeFile'

/**
 * Save a small text file (a backup, a playlist, a list of podcasts).
 *
 * ⚠️ IN THE PHONE APPS IT IS WRITTEN TO `Directory.Documents`, because neither
 * web view saves a download. On iOS that is the app's own folder in Files (On
 * My iPhone › Universal Jukebox), whose scan ignores anything but music. On
 * Android it is the shared Documents folder, where an app may write (and see)
 * its own files under scoped storage; see the note on `usesChosenFolder` in
 * `nativeFile.ts`. From either, Files can move it anywhere else. Everywhere
 * else, an ordinary download.
 */
export async function saveTextFile(name: string, text: string, type: string): Promise<void> {
  if (isNativeShell()) {
    const { Filesystem, Directory, Encoding } = await import('@capacitor/filesystem')
    await Filesystem.writeFile({ path: name, data: text, directory: Directory.Documents, encoding: Encoding.UTF8 })
    return
  }
  const url = URL.createObjectURL(new Blob([text], { type }))
  try {
    const a = document.createElement('a')
    a.href = url
    a.download = name
    document.body.appendChild(a)
    a.click()
    a.remove()
  } finally {
    // After the click has been handled; revoking at once can cancel it.
    setTimeout(() => URL.revokeObjectURL(url), 10_000)
  }
}
