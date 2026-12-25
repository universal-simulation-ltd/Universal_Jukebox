import { beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ platform: 'ios', made: [] as string[], used: [] as string[] }))

vi.mock('@capacitor/core', () => ({ Capacitor: { getPlatform: () => state.platform } }))
vi.mock('@capacitor/filesystem', () => ({
  Directory: { Data: 'DATA', LibraryNoCloud: 'LIBRARY_NO_CLOUD' },
  Filesystem: {
    addListener: async () => ({ remove: async () => undefined }),
    mkdir: async (o: { path: string; directory: string }) => { state.made.push(`${o.directory}/${o.path}`); throw new Error('exists') },
    // As the plugin does it: Android knows no LIBRARY_NO_CLOUD.
    downloadFile: async (o: { path: string; directory: string }) => {
      if (state.platform === 'android' && o.directory !== 'DATA') throw new Error('no such folder')
      state.used.push(`${o.directory}/${o.path}`)
    },
    stat: async () => ({ size: 10 }),
    getUri: async (o: { path: string; directory: string }) => ({ uri: `file:///${o.directory}/${o.path}` }),
    deleteFile: async () => undefined,
  },
}))

import { downloadEpisode, fileUri } from './downloads'

describe('where a downloaded episode is kept', () => {
  beforeEach(() => { state.made = []; state.used = [] })

  it('iPhone: the no-cloud Library folder', async () => {
    state.platform = 'ios'
    const d = await downloadEpisode('a', 'https://x.test/a.mp3', undefined, () => undefined)
    expect(state.used).toEqual(['LIBRARY_NO_CLOUD/podcasts/a.mp3'])
    expect(state.made).toEqual([])
    expect(await fileUri(d.path)).toBe('file:///LIBRARY_NO_CLOUD/podcasts/a.mp3')
  })

  it('Android: the app’s own files, with the folder made first', async () => {
    state.platform = 'android'
    const d = await downloadEpisode('a', 'https://x.test/a.mp3', undefined, () => undefined)
    expect(state.made).toEqual(['DATA/podcasts'])
    expect(state.used).toEqual(['DATA/podcasts/a.mp3'])
    expect(await fileUri(d.path)).toBe('file:///DATA/podcasts/a.mp3')
  })
})
