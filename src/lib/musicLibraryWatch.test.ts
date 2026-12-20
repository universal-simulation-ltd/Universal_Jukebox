import { beforeEach, describe, expect, it, vi } from 'vitest'

const modifiedAt = vi.fn<() => Promise<number | null>>()
const importMusicLibrary = vi.fn<(options?: { quiet?: boolean }) => Promise<void>>(async () => {})
let roots: { source?: string; scannedAt: number }[] = []

vi.mock('./appleMusic', () => ({ musicLibraryModifiedAt: () => modifiedAt() }))
vi.mock('../stores/libraryStore', () => ({
  useLibraryStore: { getState: () => ({ roots, importMusicLibrary, hydrate: async () => {} }) },
}))

const { refreshIfMusicLibraryChanged } = await import('./musicLibraryWatch')

describe('refreshIfMusicLibraryChanged', () => {
  beforeEach(() => {
    modifiedAt.mockReset()
    importMusicLibrary.mockClear()
    roots = [{ source: 'music-library', scannedAt: 1000 }]
  })

  it('reads the library again, quietly, when it changed after the last read', async () => {
    modifiedAt.mockResolvedValue(2000)
    expect(await refreshIfMusicLibraryChanged()).toBe(true)
    expect(importMusicLibrary).toHaveBeenCalledWith({ quiet: true })
  })

  it('leaves it alone when nothing changed since', async () => {
    modifiedAt.mockResolvedValue(900)
    expect(await refreshIfMusicLibraryChanged()).toBe(false)
    expect(importMusicLibrary).not.toHaveBeenCalled()
  })

  it('does nothing where the change date is unknown (Mac, no access, older build)', async () => {
    modifiedAt.mockResolvedValue(null)
    expect(await refreshIfMusicLibraryChanged()).toBe(false)
    expect(importMusicLibrary).not.toHaveBeenCalled()
  })

  it('does nothing without a Music library in Jukebox', async () => {
    roots = [{ source: 'folder', scannedAt: 0 }]
    modifiedAt.mockResolvedValue(5000)
    expect(await refreshIfMusicLibraryChanged()).toBe(false)
    expect(modifiedAt).not.toHaveBeenCalled()
  })

  it('runs one refresh at a time', async () => {
    modifiedAt.mockResolvedValue(2000)
    const [a, b] = await Promise.all([refreshIfMusicLibraryChanged(), refreshIfMusicLibraryChanged()])
    expect([a, b].filter(Boolean)).toHaveLength(1)
    expect(importMusicLibrary).toHaveBeenCalledTimes(1)
  })
})
