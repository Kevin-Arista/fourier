// --- DOM refs ---
const authScreen   = document.getElementById('auth-screen')
const playerScreen = document.getElementById('player-screen')
const authBtn      = document.getElementById('auth-btn')
const closeBtn     = document.getElementById('close-btn')
const minimizeBtn  = document.getElementById('minimize-btn')
const disconnectBtn = document.getElementById('disconnect-btn')

// Main deck
const mainDeck     = document.querySelector('.main-deck')
const nowArt       = document.getElementById('now-art')
const nowTitle     = document.getElementById('now-title')
const nowArtist    = document.getElementById('now-artist')
const progressRing = document.getElementById('progress-ring')
const progCurrent  = document.getElementById('prog-current')
const progTotal    = document.getElementById('prog-total')
const prevBtn      = document.getElementById('prev-btn')
const playBtn      = document.getElementById('play-btn')
const nextBtn      = document.getElementById('next-btn')
const ringOverlay  = document.getElementById('ring-click-overlay')
const volumeToast  = document.getElementById('volume-toast')
const volumeVal    = document.getElementById('volume-val')

// Smoke
const smokeCanvas = document.getElementById('smoke-canvas')
const smokeCtx    = smokeCanvas.getContext('2d')
smokeCanvas.width  = 340
smokeCanvas.height = 440
const smokeBtn    = document.getElementById('smoke-btn')

// Control bar
const searchBtn   = document.getElementById('search-btn')
const playlistBtn = document.getElementById('playlist-btn')

// Overlay panel
const panelContent      = document.getElementById('panel-content')
const panelCloseBtn     = document.getElementById('panel-close-btn')
const panelTitleEl      = document.getElementById('panel-title')
const queuePanel        = document.getElementById('queue-panel')
const panelSearchBar    = document.getElementById('panel-search-bar')
const panelSearchInput  = document.getElementById('panel-search-input')

// Karaoke
const karaokeBtn     = document.getElementById('karaoke-btn')
const karaokeOverlay = document.getElementById('karaoke-overlay')
const lyricsDisplay  = document.getElementById('lyrics-display')

// Search input
const searchMode  = document.getElementById('search-mode')
const searchInput = document.getElementById('search-input')
const artBottom   = document.querySelector('.art-bottom')
const artWrapper  = document.querySelector('.art-wrapper')

// Ring: SVG viewBox 240×240, r=112 → circumference = 2π×112
const CIRCUMFERENCE = 2 * Math.PI * 112

// --- State ---
let pollInterval       = null
let progressTimer      = null
let localProgress      = 0
let trackDuration      = 0
let currentTrackId     = null
let isPlaying          = false
let currentVolume      = 50
let volumeToastTimer   = null
let volumeDebounceTimer = null
let panelMode          = 'hidden'  // 'hidden' | 'playlist' | 'search'
let karaokeActive      = false
let currentLyrics      = null

// Smoke state — on by default
let smokeActive      = true
let smokeAnimId      = null
let smokeBeatTimer   = null
let smokeParticles   = []
let currentBpm       = 120

/// Disc geometry (matches CSS: main-deck left:50px, size:240px, top:calc(50%-14px), h=440)
const DISC_CX = 170   // 50 + 120  (main-deck 240px wide, left=50)
const DISC_CY = 206   // (440/2 - 14) = 206 → translateY(-50%) → rendered center = 206

const root = document.documentElement

// =====================================================================
// SCALE — keep the 340×440 player centered and fitted to the window
// =====================================================================
function applyScale() {
  const scale = Math.min(window.innerWidth / 340, window.innerHeight / 440)
  const left  = (window.innerWidth  - 340 * scale) / 2
  const top   = (window.innerHeight - 440 * scale) / 2
  playerScreen.style.transform = `scale(${scale})`
  playerScreen.style.left      = `${left}px`
  playerScreen.style.top       = `${top}px`
}

window.addEventListener('resize', applyScale)
applyScale()


// =====================================================================
// SMOKE PARTICLE SYSTEM
// =====================================================================
class SmokeParticle {
  constructor(burst = false) {
    // Spawn near the disc perimeter so smoke appears to emanate from the glow
    const angle  = Math.random() * Math.PI * 2
    const r      = 55 + Math.random() * 65
    this.x       = DISC_CX + Math.cos(angle) * r
    this.y       = DISC_CY + Math.sin(angle) * r
    this.vx      = (Math.random() - 0.5) * 0.45
    this.vy      = -(0.18 + Math.random() * 0.55)
    this.size    = burst ? 55 + Math.random() * 55 : 28 + Math.random() * 42
    this.grow    = burst ? 0.6 + Math.random() * 0.6 : 0.2 + Math.random() * 0.35
    this.maxOp   = burst ? 0.12 + Math.random() * 0.10 : 0.03 + Math.random() * 0.06
    this.opacity = 0
    this.life    = 0
    this.maxLife = burst ? 55 + Math.random() * 70 : 100 + Math.random() * 150
  }
  update() {
    this.life++
    this.x    += this.vx
    this.y    += this.vy
    this.size += this.grow
    const t = this.life / this.maxLife
    if      (t < 0.25) this.opacity = this.maxOp * (t / 0.25)
    else if (t > 0.65) this.opacity = this.maxOp * ((1 - t) / 0.35)
    else               this.opacity = this.maxOp
    return this.life < this.maxLife
  }
  draw(ctx, neonRgb) {
    // Fade particles that drift near the window edges so the rectangle stays invisible
    const margin   = 50
    const edgeDist = Math.min(this.x, 340 - this.x, this.y, 440 - this.y)
    const edgeFade = edgeDist < margin ? Math.max(0, edgeDist / margin) : 1
    const op = this.opacity * edgeFade
    if (op <= 0.002) return

    const g = ctx.createRadialGradient(this.x, this.y, 0, this.x, this.y, this.size)
    g.addColorStop(0,   `rgba(${neonRgb}, ${op.toFixed(3)})`)
    g.addColorStop(0.45,`rgba(${neonRgb}, ${(op * 0.35).toFixed(3)})`)
    g.addColorStop(1,   `rgba(${neonRgb}, 0)`)
    ctx.fillStyle = g
    ctx.beginPath()
    ctx.arc(this.x, this.y, this.size, 0, Math.PI * 2)
    ctx.fill()
  }
}

function smokeBurst() {
  if (!smokeActive) return
  for (let i = 0; i < 6; i++) smokeParticles.push(new SmokeParticle(true))
}

function animateSmoke() {
  if (!smokeActive) return
  smokeCtx.clearRect(0, 0, 340, 440)

  // Compute neon color once per frame
  const neonRgb = getComputedStyle(root).getPropertyValue('--neon-rgb').trim() || '0, 243, 255'

  // Ambient trickle
  if (smokeParticles.length < 22 && Math.random() < 0.14) {
    smokeParticles.push(new SmokeParticle(false))
  }

  smokeParticles = smokeParticles.filter(p => {
    const alive = p.update()
    if (alive) p.draw(smokeCtx, neonRgb)
    return alive
  })

  smokeAnimId = requestAnimationFrame(animateSmoke)
}

function updateSmokeBeatTimer() {
  if (smokeBeatTimer) { clearInterval(smokeBeatTimer); smokeBeatTimer = null }
  if (smokeActive && isPlaying) {
    const beatMs = (60 / currentBpm) * 1000
    smokeBeatTimer = setInterval(smokeBurst, beatMs)
  }
}

function toggleSmoke() {
  smokeActive = !smokeActive
  smokeBtn.classList.toggle('active', smokeActive)
  if (smokeActive) {
    animateSmoke()
    updateSmokeBeatTimer()
  } else {
    cancelAnimationFrame(smokeAnimId)
    smokeCtx.clearRect(0, 0, 340, 440)
    smokeParticles = []
    updateSmokeBeatTimer()
  }
}

smokeBtn.classList.add('active')  // smoke is on by default
smokeBtn.addEventListener('click', toggleSmoke)

// =====================================================================
// STARTUP — skip auth screen if tokens are already persisted
// =====================================================================
window.addEventListener('DOMContentLoaded', async () => {
  const status = await window.spotify.checkAuth()
  if (status === 'ok') {
    playerScreen.classList.remove('hidden')
    startPolling()
  } else {
    authScreen.classList.remove('hidden')
  }
})

// --- Window controls ---
closeBtn.addEventListener('click',    () => window.spotify.closeWindow())
minimizeBtn.addEventListener('click', () => window.spotify.minimizeWindow())
disconnectBtn.addEventListener('click', async () => {
  await window.spotify.clearAuth()
  clearInterval(pollInterval)
  clearInterval(progressTimer)
  playerScreen.classList.add('hidden')
  authScreen.classList.remove('hidden')
})

// --- Auth ---
authBtn.addEventListener('click', async () => {
  authBtn.textContent = 'OPENING BROWSER...'
  authBtn.disabled = true
  try {
    await window.spotify.startAuth()
    authBtn.textContent = 'CONNECTED!'
    setTimeout(() => {
      authScreen.classList.add('hidden')
      playerScreen.classList.remove('hidden')
      startPolling()
    }, 800)
  } catch {
    authBtn.textContent = 'ERROR — TRY AGAIN'
    authBtn.disabled = false
  }
})

// --- Playback controls ---
prevBtn.addEventListener('click', async () => {
  await window.spotify.playerAction('previous')
  setTimeout(fetchAndRender, 400)
})

playBtn.addEventListener('click', async () => {
  const action = isPlaying ? 'pause' : 'play'
  await window.spotify.playerAction(action)
  isPlaying = !isPlaying
  syncPlayState(isPlaying)
  setTimeout(fetchAndRender, 400)
})

nextBtn.addEventListener('click', async () => {
  await window.spotify.playerAction('next')
  setTimeout(fetchAndRender, 400)
})

function syncPlayState(playing) {
  playBtn.textContent = playing ? '⏸' : '▶'
  playerScreen.classList.toggle('playing', playing)
  if (!playing) clearInterval(progressTimer)
  updateSmokeBeatTimer()
}

// =====================================================================
// VOLUME — scroll wheel on the main circle
// =====================================================================
function showVolumeToast(vol) {
  volumeToast.classList.remove('hidden', 'fade')
  volumeVal.textContent = `vol ${vol}%`
  clearTimeout(volumeToastTimer)
  volumeToastTimer = setTimeout(() => {
    volumeToast.classList.add('fade')
    setTimeout(() => volumeToast.classList.add('hidden'), 400)
  }, 1100)
}

document.querySelector('.main-deck').addEventListener('wheel', (e) => {
  e.preventDefault()
  const delta = e.deltaY < 0 ? 5 : -5
  currentVolume = Math.max(0, Math.min(100, currentVolume + delta))
  showVolumeToast(currentVolume)
  clearTimeout(volumeDebounceTimer)
  volumeDebounceTimer = setTimeout(() => {
    volumeDebounceTimer = null
    window.spotify.playerAction('volume', { volume_percent: currentVolume })
  }, 150)
}, { passive: false })

// =====================================================================
// KEYBOARD SHORTCUTS
// Space = play/pause | ← = previous | → = next
// =====================================================================
document.addEventListener('keydown', (e) => {
  if (document.activeElement === searchInput) return
  if (playerScreen.classList.contains('hidden')) return
  // Escape always exits karaoke if active
  if (e.code === 'Escape' && karaokeActive) { toggleKaraoke(); return }
  switch (e.code) {
    case 'Space':
      e.preventDefault(); playBtn.click(); break
    case 'ArrowLeft':
      e.preventDefault(); prevBtn.click(); break
    case 'ArrowRight':
      e.preventDefault(); nextBtn.click(); break
    case 'KeyK':
      e.preventDefault(); toggleKaraoke(); break
    case 'KeyS':
      e.preventDefault(); toggleSmoke(); break
  }
})

// =====================================================================
// SEARCH — ⌕ button opens, Enter searches, 1.5 s preview then plays,
//           Escape cancels at any stage
// =====================================================================
searchBtn.addEventListener('click', openSearch)

function openSearch() {
  artBottom.classList.add('search-active')
  searchMode.classList.remove('hidden')
  searchInput.value = ''
  searchInput.placeholder = 'search…'
  searchInput.disabled = false
  searchInput.focus()
}

function closeSearch() {
  searchInput.disabled = false
  artBottom.classList.remove('search-active')
  searchMode.classList.add('hidden')
  if (panelMode === 'search') closePanel()
}

function renderSearchResults(tracks) {
  panelMode = 'search'
  openPanel('Results')
  panelContent.innerHTML = ''
  for (const track of tracks) {
    if (!track) continue
    const item = document.createElement('div')
    item.className = 'queue-item'

    const thumb = document.createElement('img')
    thumb.className = 'queue-thumb'
    thumb.src = track.album?.images?.[2]?.url || track.album?.images?.[0]?.url || ''
    thumb.alt = ''

    const text = document.createElement('div')
    text.className = 'queue-text'

    const titleEl = document.createElement('div')
    titleEl.className = 'queue-title'
    titleEl.textContent = track.name || '—'

    const artistEl = document.createElement('div')
    artistEl.className = 'queue-artist'
    artistEl.textContent = track.artists?.map(a => a.name).join(', ') || ''

    text.append(titleEl, artistEl)
    item.append(thumb, text)

    item.addEventListener('click', async () => {
      await window.spotify.playerAction('play-uri', { uris: [track.uri] })
      closePanel()
      closeSearch()
      setTimeout(fetchAndRender, 600)
    })

    panelContent.appendChild(item)
  }

  panelSearchInput.value = ''
  panelSearchInput.placeholder = 'search again…'
  panelSearchInput.disabled = false
  panelSearchInput.focus()
}

searchInput.addEventListener('keydown', async (e) => {
  if (e.key === 'Escape') { closeSearch(); return }
  if (e.key !== 'Enter') return

  const query = searchInput.value.trim()
  if (!query) return

  searchInput.disabled = true
  searchInput.placeholder = 'searching…'
  const result = await window.spotify.searchTracks(query)

  if (result?.tracks?.length) {
    renderSearchResults(result.tracks)
    searchInput.value = ''
    searchInput.disabled = false
  } else {
    searchInput.disabled = false
    searchInput.value = ''
    searchInput.placeholder = 'not found'
    setTimeout(() => { searchInput.placeholder = 'search…' }, 1500)
    searchInput.focus()
  }
})

searchInput.addEventListener('blur', () => {
  if (panelMode === 'search') return
  setTimeout(() => {
    if (document.activeElement !== searchInput) closeSearch()
  }, 150)
})

panelSearchInput.addEventListener('keydown', async (e) => {
  if (e.key === 'Escape') { closePanel(); closeSearch(); return }
  if (e.key !== 'Enter') return

  const query = panelSearchInput.value.trim()
  if (!query) return

  panelSearchInput.disabled = true
  panelSearchInput.placeholder = 'searching…'
  const result = await window.spotify.searchTracks(query)

  if (result?.tracks?.length) {
    renderSearchResults(result.tracks)
  } else {
    panelSearchInput.disabled = false
    panelSearchInput.value = ''
    panelSearchInput.placeholder = 'not found'
    setTimeout(() => { panelSearchInput.placeholder = 'search again…' }, 1500)
    panelSearchInput.focus()
  }
})

// =====================================================================
// OVERLAY PANEL — open / close
// =====================================================================
function openPanel(title) {
  panelTitleEl.textContent = title || ''
  queuePanel.classList.remove('hidden')
  mainDeck.classList.add('hidden')
  panelSearchBar.classList.toggle('hidden', panelMode !== 'search')
}

function closePanel() {
  queuePanel.classList.add('hidden')
  panelMode = 'hidden'
  playlistBtn.classList.remove('active')
  mainDeck.classList.remove('hidden')
  panelSearchBar.classList.add('hidden')
}

panelCloseBtn.addEventListener('click', () => { closePanel(); closeSearch() })

// =====================================================================
// PLAYLIST PANEL
// =====================================================================
let playlistsCache = null

playlistBtn.addEventListener('click', togglePlaylistView)

function togglePlaylistView() {
  if (panelMode === 'playlist') {
    closePanel()
  } else {
    panelMode = 'playlist'
    playlistBtn.classList.add('active')
    openPanel('Playlists')
    if (playlistsCache) {
      renderLibrary(playlistsCache)
    } else {
      loadPlaylists()
    }
  }
}

async function loadPlaylists() {
  panelContent.innerHTML = '<div class="playlist-msg">loading…</div>'
  const [plRes, albRes] = await Promise.all([
    window.spotify.getPlaylists(),
    window.spotify.getSavedAlbums(),
  ])

  if (panelMode !== 'playlist') return

  if (plRes?.error) {
    const isAuthErr = /40[13]/.test(plRes.error) || plRes.error === 'not_authed'
    panelContent.innerHTML = ''
    const msg = document.createElement('div')
    msg.className = 'playlist-msg'
    msg.textContent = isAuthErr ? 'Library access needs re-auth.' : `Error: ${plRes.error}`
    panelContent.appendChild(msg)
    if (isAuthErr) {
      const btn = document.createElement('button')
      btn.className = 'playlist-reconnect-btn'
      btn.textContent = 'RECONNECT'
      btn.addEventListener('click', async () => {
        btn.textContent = 'OPENING…'
        btn.disabled = true
        try {
          await window.spotify.startAuth()
          playlistsCache = null
          await loadPlaylists()
        } catch {
          btn.textContent = 'RECONNECT'
          btn.disabled = false
        }
      })
      panelContent.appendChild(btn)
    }
    return
  }

  playlistsCache = { playlists: plRes.playlists || [], albums: albRes.albums || [] }
  renderLibrary(playlistsCache)
}

function makeLibraryItem({ thumb, name, sub, onClick }) {
  const item = document.createElement('div')
  item.className = 'playlist-item'

  const img = document.createElement('img')
  img.className = 'playlist-thumb'
  img.src = thumb || ''
  img.alt = ''

  const text = document.createElement('div')
  text.className = 'queue-text'

  const nameEl = document.createElement('div')
  nameEl.className = 'playlist-name'
  nameEl.textContent = name || '—'

  const subEl = document.createElement('div')
  subEl.className = 'playlist-count'
  subEl.textContent = sub || ''

  text.append(nameEl, subEl)
  item.append(img, text)
  item.addEventListener('click', onClick)
  return item
}

function renderLibrary({ playlists, albums }) {
  panelContent.innerHTML = ''

  // ── Liked Songs ──────────────────────────────────────────
  const likedItem = document.createElement('div')
  likedItem.className = 'playlist-item liked-songs-item'
  likedItem.innerHTML = `
    <div class="liked-songs-icon">♥</div>
    <div class="queue-text">
      <div class="playlist-name">Liked Songs</div>
      <div class="playlist-count">your saved tracks</div>
    </div>`
  likedItem.addEventListener('click', async () => {
    await window.spotify.playContext('spotify:collection:tracks')
    closePanel()
    setTimeout(fetchAndRender, 700)
  })
  panelContent.appendChild(likedItem)

  // ── Playlists ─────────────────────────────────────────────
  for (const pl of playlists) {
    if (!pl) continue
    panelContent.appendChild(makeLibraryItem({
      thumb: pl.images?.[0]?.url || '',
      name:  pl.name || '—',
      sub:   `${pl.tracks?.total ?? 0} tracks`,
      onClick: async () => {
        await window.spotify.playContext(`spotify:playlist:${pl.id}`)
        closePanel()
        setTimeout(fetchAndRender, 700)
      },
    }))
  }

  // ── Saved Albums ──────────────────────────────────────────
  if (albums.length) {
    const divider = document.createElement('div')
    divider.className = 'playlist-msg'
    divider.textContent = '── albums ──'
    panelContent.appendChild(divider)

    for (const al of albums) {
      if (!al) continue
      panelContent.appendChild(makeLibraryItem({
        thumb: al.images?.[1]?.url || al.images?.[0]?.url || '',
        name:  al.name || '—',
        sub:   al.artists?.map(a => a.name).join(', ') || '',
        onClick: async () => {
          await window.spotify.playContext(`spotify:album:${al.id}`)
          closePanel()
          setTimeout(fetchAndRender, 700)
        },
      }))
    }
  }
}

// =====================================================================
// KARAOKE
// =====================================================================
karaokeBtn.addEventListener('click', toggleKaraoke)

function toggleKaraoke() {
  karaokeActive = !karaokeActive
  karaokeBtn.classList.toggle('active', karaokeActive)
  karaokeOverlay.classList.toggle('hidden', !karaokeActive)
  if (karaokeActive) renderLyrics()
}

function parseLrc(lrc) {
  const lines = []
  for (const raw of lrc.split('\n')) {
    const m = raw.match(/\[(\d{2}):(\d{2}[.\d]*)\](.*)/)
    if (m) {
      const ms = (parseInt(m[1]) * 60 + parseFloat(m[2])) * 1000
      const text = m[3].trim()
      if (text) lines.push({ time: ms, text })
    }
  }
  return lines.sort((a, b) => a.time - b.time)
}

async function fetchLyrics(track, durationMs) {
  currentLyrics = null
  const artist     = track.artists?.[0]?.name || ''
  const title      = track.name || ''
  const album      = track.album?.name || ''
  const durationSec = Math.round((durationMs || 0) / 1000)

  const res = await window.spotify.getLyrics({ artist, title, album, durationSec })
  if (res?.synced) {
    currentLyrics = parseLrc(res.synced)
  } else if (res?.plain) {
    // No timestamps — distribute lines evenly over the track duration
    const lines = res.plain.split('\n').filter(l => l.trim())
    const step  = durationMs / (lines.length + 1)
    currentLyrics = lines.map((text, i) => ({ time: (i + 1) * step, text }))
  }
  if (karaokeActive) renderLyrics()
}

function renderLyrics() {
  if (!currentLyrics?.length) {
    lyricsDisplay.innerHTML = '<div class="lyric-line current">🎤</div>'
    return
  }

  let idx = 0
  for (let i = 0; i < currentLyrics.length; i++) {
    if (currentLyrics[i].time <= localProgress) idx = i
    else break
  }

  const current = document.createElement('div')
  current.className = 'lyric-line current'
  current.textContent = currentLyrics[idx]?.text || '🎤'

  const nodes = [current]
  const nextText = currentLyrics[idx + 1]?.text
  if (nextText) {
    const next = document.createElement('div')
    next.className = 'lyric-line next'
    next.textContent = nextText
    nodes.push(next)
  }

  lyricsDisplay.replaceChildren(...nodes)
}

// --- Time formatting ---
function fmtMs(ms) {
  const s = Math.floor(ms / 1000)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

// =====================================================================
// ALBUM ART → NEON COLOR
// =====================================================================
function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255
  const max = Math.max(r, g, b), min = Math.min(r, g, b)
  let h = 0, s = 0
  const l = (max + min) / 2
  if (max !== min) {
    const d = max - min
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
    switch (max) {
      case r: h = ((g - b) / d + (g < b ? 6 : 0)) / 6; break
      case g: h = ((b - r) / d + 2) / 6; break
      case b: h = ((r - g) / d + 4) / 6; break
    }
  }
  return [h, s, l]
}

function hslToRgb(h, s, l) {
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s
  const p = 2 * l - q
  const hue = (t) => {
    if (t < 0) t += 1
    if (t > 1) t -= 1
    if (t < 1/6) return p + (q - p) * 6 * t
    if (t < 1/2) return q
    if (t < 2/3) return p + (q - p) * (2/3 - t) * 6
    return p
  }
  return [
    Math.round(hue(h + 1/3) * 255),
    Math.round(hue(h)       * 255),
    Math.round(hue(h - 1/3) * 255),
  ]
}

async function extractDominantColor(url) {
  return new Promise(resolve => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas')
        canvas.width = canvas.height = 64
        const ctx = canvas.getContext('2d')
        ctx.drawImage(img, 0, 0, 64, 64)
        const { data } = ctx.getImageData(0, 0, 64, 64)

        const samples = []
        for (let i = 0; i < data.length; i += 4) {
          if (data[i + 3] < 200) continue
          const [h, s, l] = rgbToHsl(data[i], data[i + 1], data[i + 2])
          if (s > 0.18 && l > 0.1 && l < 0.9) samples.push({ h, s })
        }

        if (samples.length < 20) { resolve(null); return }

        samples.sort((a, b) => b.s - a.s)
        const top = samples.slice(0, Math.max(1, Math.floor(samples.length * 0.25)))
        let sinSum = 0, cosSum = 0
        for (const { h, s } of top) {
          sinSum += Math.sin(h * 2 * Math.PI) * s
          cosSum += Math.cos(h * 2 * Math.PI) * s
        }
        const avgH = ((Math.atan2(sinSum, cosSum) / (2 * Math.PI)) + 1) % 1
        resolve(hslToRgb(avgH, 1.0, 0.58))
      } catch {
        resolve(null)
      }
    }
    img.onerror = () => resolve(null)
    img.src = url
  })
}

async function updateTrackColor(track) {
  const url = track?.album?.images?.[0]?.url
  if (!url) return
  const rgb = await extractDominantColor(url)
  if (!rgb) return
  const [r, g, b] = rgb
  root.style.setProperty('--neon',      `rgb(${r}, ${g}, ${b})`)
  root.style.setProperty('--neon-rgb',  `${r}, ${g}, ${b}`)
  root.style.setProperty('--neon-glow', `rgba(${r}, ${g}, ${b}, 0.35)`)
}

// =====================================================================
// BPM SYNC
// =====================================================================
function applyAudioFeatures(features) {
  currentBpm = features?.tempo ?? 120
  const dur  = (240 / currentBpm).toFixed(3)
  const half = (120 / currentBpm).toFixed(3)
  root.style.setProperty('--beat-duration', `${dur}s`)
  root.style.setProperty('--beat-half',     `${half}s`)
  updateSmokeBeatTimer()
}

async function fetchAudioFeatures(trackId) {
  const f = await window.spotify.getAudioFeatures(trackId)
  if (!f?.error) applyAudioFeatures(f)
}

// =====================================================================
// PROGRESS
// =====================================================================
function updateProgressUI(progress, duration) {
  const pct = duration ? progress / duration : 0
  progressRing.style.strokeDashoffset = CIRCUMFERENCE * (1 - pct)
  progCurrent.textContent = fmtMs(progress)
  progTotal.textContent   = fmtMs(duration)
}

function startProgressTick(progress, duration, playing) {
  clearInterval(progressTimer)
  localProgress = progress
  trackDuration = duration
  if (!playing || !duration) return
  progressTimer = setInterval(() => {
    localProgress = Math.min(localProgress + 1000, trackDuration)
    updateProgressUI(localProgress, trackDuration)
    if (karaokeActive && currentLyrics) renderLyrics()
  }, 1000)
}

// =====================================================================
// RING CLICK → SEEK
// =====================================================================
ringOverlay.addEventListener('click', (e) => {
  if (!trackDuration) return

  const rect  = ringOverlay.getBoundingClientRect()
  const x     = e.clientX - rect.left  - rect.width  / 2
  const y     = e.clientY - rect.top   - rect.height / 2
  const dist  = Math.sqrt(x * x + y * y)

  if (dist < 97 || dist > 127) return

  let angle = Math.atan2(x, -y)
  if (angle < 0) angle += 2 * Math.PI
  const pct    = angle / (2 * Math.PI)
  const seekMs = Math.round(pct * trackDuration)
  seekTo(seekMs)
})

async function seekTo(ms) {
  localProgress = ms
  startProgressTick(ms, trackDuration, isPlaying)
  updateProgressUI(ms, trackDuration)
  await window.spotify.playerAction('seek', { position_ms: ms })
}

// =====================================================================
// MAIN RENDER
// =====================================================================
function renderPlayer(data) {
  if (data.error === 'not_authed') return
  if (data.error) { console.error(data.error); return }

  if (data.current) {
    const trackChanged = currentTrackId !== data.current.id

    if (trackChanged) {
      fetchAudioFeatures(data.current.id)
      updateTrackColor(data.current)
      fetchLyrics(data.current, data.duration_ms)
      currentTrackId = data.current.id

      // Neon flash on the circle
      artWrapper.classList.remove('track-change')
      void artWrapper.offsetWidth
      artWrapper.classList.add('track-change')
      artWrapper.addEventListener('animationend', () => artWrapper.classList.remove('track-change'), { once: true })

      // Title + artist slide in
      nowTitle.classList.remove('new-track')
      nowArtist.classList.remove('new-track')
      void nowTitle.offsetWidth
      nowTitle.classList.add('new-track')
      nowArtist.classList.add('new-track')
    }

    // Sync volume from device state (not while user is actively scrolling)
    if (data.volume_percent !== null && !volumeDebounceTimer) {
      currentVolume = data.volume_percent
    }

    const art = data.current.album?.images?.[1]?.url || data.current.album?.images?.[0]?.url || ''
    nowArt.src            = art
    nowTitle.textContent  = data.current.name || '—'
    nowArtist.textContent = data.current.artists?.map(a => a.name).join(', ') || '—'

    startProgressTick(data.progress_ms, data.duration_ms, data.is_playing)
    updateProgressUI(data.progress_ms, data.duration_ms)

    isPlaying = !!data.is_playing
    syncPlayState(isPlaying)

  } else {
    nowArt.src = ''; nowTitle.textContent = '—'
    nowArtist.textContent = 'Nothing playing'
    clearInterval(progressTimer)
    updateProgressUI(0, 0)
    isPlaying = false
    syncPlayState(false)
  }
}

// =====================================================================
// POLLING
// =====================================================================
async function fetchAndRender() {
  const data = await window.spotify.getQueue()
  renderPlayer(data)
}

function startPolling() {
  fetchAndRender()
  pollInterval = setInterval(fetchAndRender, 5000)
  if (smokeActive && !smokeAnimId) animateSmoke()
}
