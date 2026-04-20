# fourier

A Tron-themed Spotify queue viewer and player controller built with Electron.

> **Spotify Premium is required.** Playback control endpoints are Premium-only features of the Spotify Web API.

---

## Prerequisites

- **macOS** (required for `.app` / `.dmg` builds)
- [Node.js](https://nodejs.org/) v18+ and npm
- A **Spotify Premium** account
- A Spotify Developer App (see step 1 below)

---

## Setup

### 1. Create a Spotify Developer App

1. Go to [https://developer.spotify.com/dashboard](https://developer.spotify.com/dashboard) and log in.
2. Click **Create app**.
3. Fill in any name and description. For **Redirect URIs**, add:
   ```
   http://127.0.0.1:8888/callback
   ```
4. Select **Web API** as the API/SDK you plan to use, then save.
5. From your app's settings page, copy the **Client ID**.

### 2. Clone and install dependencies

```bash
git clone <your-repo-url>
cd fourier
npm install
```

### 3. Configure environment variables

Copy the example env file and fill in your credentials:

```bash
cp .env.example .env
```

Open `.env` and replace the placeholder with your Client ID from step 1:

```
SPOTIFY_CLIENT_ID=your_client_id_here
SPOTIFY_REDIRECT_URI=http://127.0.0.1:8888/callback
SPOTIFY_REDIRECT_PORT=8888
```

> The redirect URI in `.env` must match **exactly** what you entered in the Spotify Dashboard.

---

## Running the App

```bash
npm start
```

The app window will appear. On first launch, click **Connect Spotify** and log in through the browser. After authorizing, the window will automatically update to show your queue.

Tokens are cached locally (in your OS user-data folder) so you only need to log in once.

---

## Building a Desktop App (macOS only)

To run Fourier as a proper macOS app without opening a terminal:

```bash
npm run build
```

This produces two outputs in the `dist/` folder:

- `dist/mac/Fourier.app` — the app bundle
- `dist/Fourier.dmg` — a drag-to-install disk image

**To install:**

1. Open `dist/mac/` in Finder and drag `Fourier.app` to your `/Applications` folder, **or** open the `.dmg` and follow the installer.
2. Launch from Spotlight, Launchpad, or pin it to your Dock — no terminal required.

> macOS may show a security warning on first launch since the app is unsigned. Go to **System Settings → Privacy & Security** and click **Open Anyway**.

---

## Features

### Playback Controls

| Action | How |
|--------|-----|
| Play / Pause | Click the center button or press `Space` |
| Next track | Click next button or press `→` |
| Previous track | Click previous button or press `←` |
| Seek | Click anywhere on the progress ring |
| Volume | Scroll wheel over the album art disc |
| Like / Unlike | Click the heart button (♡ / ♥) |

### Now Playing

- Album art displayed as a spinning disc
- Track title and artist with slide-in animation on track change
- Progress ring with current/total time display
- Dynamic **neon color theming** — extracts the dominant color from the album art and applies it to glows, the progress ring, and all UI accents

### Smoke Effect

A BPM-synced particle system emanates from the disc glow. The burst rate is driven by the track's tempo (fetched from the Spotify audio features API). Toggle with the smoke button or press `S`.

### Karaoke Mode

Press the karaoke button or `K` to open an overlay showing the current and next lyric line, synchronized to playback position. Lyrics are fetched from [lrclib.net](https://lrclib.net) (no API key required). If only plain lyrics are available, lines are distributed evenly over the track duration. Press `Escape` to exit.

### Search

Click the search button (or the search icon) to open an inline search input. Type a query and press `Enter` to search. Results appear in a slide-out panel — click any track to play it immediately.

### Library Panel

Click the playlist button to browse your Spotify library:

- **Liked Songs** — plays your saved tracks shuffled
- **Playlists** — all your playlists, played shuffled from the start
- **Saved Albums** — listed below playlists with artist info, played shuffled

### Keyboard Shortcuts

| Key | Action |
|-----|--------|
| `Space` | Play / Pause |
| `←` | Previous track |
| `→` | Next track |
| `K` | Toggle karaoke overlay |
| `S` | Toggle smoke effect |
| `Escape` | Exit karaoke |

---

## Window Behavior

- Always-on-top, frameless, and transparent — floats over any application
- Visible on all workspaces including full-screen apps
- Drag anywhere on screen
- Minimize and close buttons in the title bar
- Disconnect button to revoke the session and return to the auth screen

---

## External Services

| Service | Purpose | Key required |
|---------|---------|--------------|
| Spotify Web API | Playback, queue, search, library, audio features | Yes — Spotify Client ID |
| lrclib.net | Synced and plain lyrics | No |

---

## Notes

- The app uses **PKCE** (no client secret is ever stored or transmitted).
- `tokens.json` is written to your OS user-data directory (`app.getPath('userData')`), not the project folder.
- Polling interval is 5 seconds; progress advances locally every second between polls.
- Volume changes are debounced (150 ms) to avoid flooding the Spotify API.
