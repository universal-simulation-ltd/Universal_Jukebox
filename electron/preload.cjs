const { contextBridge, ipcRenderer } = require('electron')

// The page's half of the SDK's hub handoff (`installHubHandoff` in main.cjs),
// and the only bridge the page gets. Spelled out rather than required: a
// sandboxed preload can `require` only `electron` and a few built-ins, so the
// SDK's PRELOAD_SNIPPET is copied here verbatim — its channel names must match.
contextBridge.exposeInMainWorld('unisimDesktop', {
  openHub: (url, session) => ipcRenderer.invoke('unisim:open-hub', { url, session }),
  clearHub: () => ipcRenderer.invoke('unisim:clear-hub'),
  checkForUpdate: () => ipcRenderer.invoke('unisim:update-check'),
  downloadUpdate: () => ipcRenderer.invoke('unisim:update-download'),
  // Jukebox's own, not the SDK's: asks main.cjs to run the page's pending
  // folder-permission requests as if clicked — see 'jukebox:with-gesture'.
  withGesture: () => ipcRenderer.invoke('jukebox:with-gesture'),
  // Jukebox's own: was the last folder chosen one Chromium won't hand out whole
  // (Downloads, the home folder)? Asking clears it.
  folderRefused: () => ipcRenderer.invoke('jukebox:folder-refused'),
  // The Mac's Music app library (`musicLibrary.cjs`): the same calls the
  // iPhone's plugin answers. `available` is read synchronously, at first render.
  musicLibrary: {
    available: process.platform === 'darwin',
    call: (op, args) => ipcRenderer.invoke('jukebox:music-library', op, args),
  },
})
