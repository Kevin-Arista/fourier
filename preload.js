const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('spotify', {
  checkAuth:        ()               => ipcRenderer.invoke('check-auth'),
  startAuth:        ()               => ipcRenderer.invoke('start-auth'),
  getQueue:         ()               => ipcRenderer.invoke('get-queue'),
  getAudioFeatures: (trackId)        => ipcRenderer.invoke('get-audio-features', trackId),
  playerAction:     (action, params) => ipcRenderer.invoke('player-action', action, params),
  searchTracks:     (query)          => ipcRenderer.invoke('search-tracks', query),
  checkLiked:       (trackId)        => ipcRenderer.invoke('check-liked', trackId),
  toggleLike:       (trackId, save)  => ipcRenderer.invoke('toggle-like', trackId, save),
  getLyrics:        (info)           => ipcRenderer.invoke('get-lyrics', info),
  getPlaylists:     ()               => ipcRenderer.invoke('get-playlists'),
  getSavedAlbums:   ()               => ipcRenderer.invoke('get-saved-albums'),
  playContext:      (uri)            => ipcRenderer.invoke('play-context', uri),
  playPlaylist:     (id)             => ipcRenderer.invoke('play-playlist', id),
  clearAuth:        ()               => ipcRenderer.invoke('clear-auth'),
  closeWindow:      ()               => ipcRenderer.send('close-window'),
  minimizeWindow:   ()               => ipcRenderer.send('minimize-window'),
})
