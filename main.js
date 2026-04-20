require('dotenv').config()

const { app, BrowserWindow, ipcMain, shell } = require('electron')
const crypto = require('crypto')
const fs     = require('fs')
const http   = require('http')
const path   = require('path')

if (!app.requestSingleInstanceLock()) app.quit()

// --- PKCE helpers ---
function base64url(buf) {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '')
}

function generateVerifier() {
  return base64url(crypto.randomBytes(32))
}

function generateChallenge(verifier) {
  return base64url(crypto.createHash('sha256').update(verifier).digest())
}

// --- Config ---
const CLIENT_ID    = process.env.SPOTIFY_CLIENT_ID
const REDIRECT_URI = process.env.SPOTIFY_REDIRECT_URI
const REDIRECT_PORT = parseInt(process.env.SPOTIFY_REDIRECT_PORT, 10) || 8888
const SCOPES = [
  'user-read-playback-state',
  'user-read-currently-playing',
  'user-modify-playback-state',
  'user-read-recently-played',
  'user-library-read',
  'user-library-modify',
  'playlist-read-private',
  'playlist-read-collaborative',
].join(' ')

let win
let tokens = { access: null, refresh: null, expiresAt: 0 }
let codeVerifier = null

// --- Token persistence ---
function tokenPath() { return path.join(app.getPath('userData'), 'tokens.json') }

function saveTokens() {
  try { fs.writeFileSync(tokenPath(), JSON.stringify(tokens), 'utf8') } catch {}
}

function loadTokens() {
  try {
    const data = JSON.parse(fs.readFileSync(tokenPath(), 'utf8'))
    if (data?.access && data?.refresh && data?.expiresAt) tokens = data
  } catch {}
}

function createWindow() {
  win = new BrowserWindow({
    width: 340,
    height: 440,
    minWidth: 200,
    minHeight: 260,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    alwaysOnTop: true,
    resizable: true,
    hasShadow: true,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js'),
    },
  })

  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
  win.setAlwaysOnTop(true, 'screen-saver')
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'))
}

app.whenReady().then(() => { loadTokens(); createWindow() })

app.on('window-all-closed', () => app.quit())

// --- Auth flow ---
ipcMain.handle('start-auth', () => {
  codeVerifier = generateVerifier()
  const challenge = generateChallenge(codeVerifier)

  return new Promise((resolve, reject) => {
    const server = http.createServer(async (req, res) => {
      const reqUrl = new URL(req.url, 'http://127.0.0.1')
      if (reqUrl.pathname !== '/callback') { res.end(); return }

      const code = reqUrl.searchParams.get('code')
      res.writeHead(200, { 'Content-Type': 'text/html' })
      res.end('<html><body style="font-family:sans-serif;padding:2rem"><h2>Authenticated! You can close this tab.</h2><script>window.close()</script></body></html>')
      server.close()

      if (!code) { reject(new Error('No code in callback')); return }

      try {
        const body = new URLSearchParams({
          client_id: CLIENT_ID,
          grant_type: 'authorization_code',
          code,
          redirect_uri: REDIRECT_URI,
          code_verifier: codeVerifier,
        })
        const r = await fetch('https://accounts.spotify.com/api/token', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: body.toString(),
        })
        const data = await r.json()
        if (!data.access_token) throw new Error(data.error_description || 'Token exchange failed')
        tokens.access = data.access_token
        tokens.refresh = data.refresh_token
        tokens.expiresAt = Date.now() + data.expires_in * 1000
        saveTokens()
        resolve('ok')
      } catch (e) {
        reject(e)
      }
    })

    server.listen(REDIRECT_PORT, '127.0.0.1', () => {
      const authUrl = new URL('https://accounts.spotify.com/authorize')
      authUrl.searchParams.set('client_id', CLIENT_ID)
      authUrl.searchParams.set('response_type', 'code')
      authUrl.searchParams.set('redirect_uri', REDIRECT_URI)
      authUrl.searchParams.set('scope', SCOPES)
      authUrl.searchParams.set('code_challenge_method', 'S256')
      authUrl.searchParams.set('code_challenge', challenge)
      shell.openExternal(authUrl.toString())
    })

    server.on('error', reject)
  })
})

// --- Token refresh ---
async function ensureToken() {
  if (Date.now() < tokens.expiresAt - 30000) return tokens.access
  const body = new URLSearchParams({
    client_id: CLIENT_ID,
    grant_type: 'refresh_token',
    refresh_token: tokens.refresh,
  })
  const r = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  })
  const data = await r.json()
  tokens.access = data.access_token
  if (data.refresh_token) tokens.refresh = data.refresh_token
  tokens.expiresAt = Date.now() + data.expires_in * 1000
  saveTokens()
  return tokens.access
}

// --- Check auth (used on startup to skip auth screen if token exists) ---
ipcMain.handle('check-auth', async () => {
  if (!tokens.refresh) return 'not_authed'
  try { await ensureToken(); return 'ok' } catch { return 'not_authed' }
})

// --- Queue fetch ---
ipcMain.handle('get-queue', async () => {
  if (!tokens.access) return { error: 'not_authed' }
  try {
    const token = await ensureToken()
    const h = { Authorization: `Bearer ${token}` }
    const [queueRes, playerRes, recentRes] = await Promise.all([
      fetch('https://api.spotify.com/v1/me/player/queue',              { headers: h }),
      fetch('https://api.spotify.com/v1/me/player',                    { headers: h }),
      fetch('https://api.spotify.com/v1/me/player/recently-played?limit=3', { headers: h }),
    ])

    if (queueRes.status === 204 || playerRes.status === 204) return { queue: [], current: null }

    const queueData  = await queueRes.json()
    const playerData = await playerRes.json()
    const recentData = recentRes.ok ? await recentRes.json() : { items: [] }

    const currentId  = playerData.item?.id
    const recentTrack = (recentData.items || [])
      .find(item => item.track?.id && item.track.id !== currentId)
      ?.track ?? null

    return {
      current:          playerData.item || null,
      progress_ms:      playerData.progress_ms || 0,
      duration_ms:      playerData.item?.duration_ms || 0,
      is_playing:       playerData.is_playing || false,
      volume_percent:   playerData.device?.volume_percent ?? null,
      queue:            (queueData.queue || []).slice(0, 12),
      recent_track:     recentTrack,
    }
  } catch (e) {
    return { error: e.message }
  }
})

// --- Audio features ---
ipcMain.handle('get-audio-features', async (_, trackId) => {
  if (!tokens.access) return { error: 'not_authed' }
  try {
    const token = await ensureToken()
    const r = await fetch(`https://api.spotify.com/v1/audio-features/${trackId}`, {
      headers: { Authorization: `Bearer ${token}` },
    })
    if (!r.ok) return { error: `status ${r.status}` }
    return await r.json()
  } catch (e) {
    return { error: e.message }
  }
})

// --- Playback control ---
ipcMain.handle('player-action', async (_, action, params = {}) => {
  if (!tokens.access) return { error: 'not_authed' }
  const base = 'https://api.spotify.com/v1/me/player'
  const endpoints = {
    play:       { method: 'PUT',  url: `${base}/play` },
    pause:      { method: 'PUT',  url: `${base}/pause` },
    next:       { method: 'POST', url: `${base}/next` },
    previous:   { method: 'POST', url: `${base}/previous` },
    seek:       { method: 'PUT',  url: `${base}/seek?position_ms=${params.position_ms ?? 0}` },
    volume:     { method: 'PUT',  url: `${base}/volume?volume_percent=${Math.round(params.volume_percent ?? 50)}` },
    'play-uri': { method: 'PUT',  url: `${base}/play` },
  }
  const ep = endpoints[action]
  if (!ep) return { error: 'unknown action' }
  try {
    const token = await ensureToken()
    const opts = { method: ep.method, headers: { Authorization: `Bearer ${token}` } }
    if (action === 'play-uri') {
      const uris = params.uris ?? (params.uri ? [params.uri] : null)
      if (uris) {
        opts.headers['Content-Type'] = 'application/json'
        opts.body = JSON.stringify({ uris, offset: { position: 0 } })
      }
    }
    await fetch(ep.url, opts)
    return { ok: true }
  } catch (e) {
    return { error: e.message }
  }
})

// --- Search ---
ipcMain.handle('search-tracks', async (_, query) => {
  if (!tokens.access) return { error: 'not_authed' }
  try {
    const token = await ensureToken()
    const r = await fetch(
      `https://api.spotify.com/v1/search?q=${encodeURIComponent(query)}&type=track&limit=5`,
      { headers: { Authorization: `Bearer ${token}` } }
    )
    if (!r.ok) return { error: `status ${r.status}` }
    const data = await r.json()
    return { tracks: data.tracks?.items ?? [] }
  } catch (e) {
    return { error: e.message }
  }
})

// --- Library: check liked / toggle like ---
ipcMain.handle('check-liked', async (_, trackId) => {
  if (!tokens.access) return { error: 'not_authed' }
  try {
    const token = await ensureToken()
    const r = await fetch(
      `https://api.spotify.com/v1/me/tracks/contains?ids=${trackId}`,
      { headers: { Authorization: `Bearer ${token}` } }
    )
    if (!r.ok) return { error: `status ${r.status}` }
    const data = await r.json()
    return { liked: data[0] ?? false }
  } catch (e) {
    return { error: e.message }
  }
})

ipcMain.handle('toggle-like', async (_, trackId, save) => {
  if (!tokens.access) return { error: 'not_authed' }
  try {
    const token = await ensureToken()
    await fetch('https://api.spotify.com/v1/me/tracks', {
      method:  save ? 'PUT' : 'DELETE',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body:    JSON.stringify({ ids: [trackId] }),
    })
    return { ok: true }
  } catch (e) {
    return { error: e.message }
  }
})

// --- Playlists ---
ipcMain.handle('get-playlists', async () => {
  if (!tokens.access) return { error: 'not_authed' }
  try {
    const token = await ensureToken()
    let url = 'https://api.spotify.com/v1/me/playlists?limit=50'
    const all = []
    while (url) {
      const r = await fetch(url, { headers: { Authorization: `Bearer ${token}` } })
      if (!r.ok) return { error: `status ${r.status}` }
      const data = await r.json()
      all.push(...(data.items || []))
      url = data.next || null
    }
    return { playlists: all }
  } catch (e) {
    return { error: e.message }
  }
})

ipcMain.handle('get-saved-albums', async () => {
  if (!tokens.access) return { error: 'not_authed' }
  try {
    const token = await ensureToken()
    let url = 'https://api.spotify.com/v1/me/albums?limit=50'
    const all = []
    while (url) {
      const r = await fetch(url, { headers: { Authorization: `Bearer ${token}` } })
      if (!r.ok) return { error: `status ${r.status}` }
      const data = await r.json()
      all.push(...(data.items || []).map(i => i.album))
      url = data.next || null
    }
    return { albums: all }
  } catch (e) {
    return { error: e.message }
  }
})

ipcMain.handle('play-context', async (_, contextUri) => {
  if (!tokens.access) return { error: 'not_authed' }
  try {
    const token = await ensureToken()
    const h = { Authorization: `Bearer ${token}` }
    await fetch('https://api.spotify.com/v1/me/player/shuffle?state=true', { method: 'PUT', headers: h })
    await fetch('https://api.spotify.com/v1/me/player/play', {
      method: 'PUT',
      headers: { ...h, 'Content-Type': 'application/json' },
      body: JSON.stringify({ context_uri: contextUri }),
    })
    return { ok: true }
  } catch (e) {
    return { error: e.message }
  }
})

ipcMain.handle('play-playlist', async (_, playlistId) => {
  if (!tokens.access) return { error: 'not_authed' }
  try {
    const token = await ensureToken()
    const h = { Authorization: `Bearer ${token}` }
    // Enable shuffle first so playback starts at a random position
    await fetch('https://api.spotify.com/v1/me/player/shuffle?state=true', { method: 'PUT', headers: h })
    await fetch('https://api.spotify.com/v1/me/player/play', {
      method: 'PUT',
      headers: { ...h, 'Content-Type': 'application/json' },
      body: JSON.stringify({ context_uri: `spotify:playlist:${playlistId}` }),
    })
    return { ok: true }
  } catch (e) {
    return { error: e.message }
  }
})

// --- Lyrics (lrclib.net — free, no key, returns synced LRC) ---
ipcMain.handle('get-lyrics', async (_, { artist, title, album, durationSec }) => {
  try {
    const p = new URLSearchParams({ artist_name: artist, track_name: title })
    if (album)       p.set('album_name', album)
    if (durationSec) p.set('duration',   String(durationSec))
    const r = await fetch(`https://lrclib.net/api/get?${p}`)
    if (r.status === 404) return { synced: null, plain: null }
    if (!r.ok) return { error: `status ${r.status}` }
    const data = await r.json()
    return { synced: data.syncedLyrics || null, plain: data.plainLyrics || null }
  } catch (e) {
    return { error: e.message }
  }
})

// --- Clear auth ---
ipcMain.handle('clear-auth', () => {
  tokens = { access: null, refresh: null, expiresAt: 0 }
  try { fs.unlinkSync(tokenPath()) } catch {}
  return 'ok'
})

// --- Window drag / close ---
ipcMain.on('close-window', () => app.quit())
ipcMain.on('minimize-window', () => win.minimize())
