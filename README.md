# TikTok Video Downloader — Without Watermark

A clean, lightly glassmorphic TikTok downloader with four tools in one page.
**Designed & built by UM4R F4ROOQ.**

![TikTok Video Downloader screenshot](screenshot.svg)

🔗 Live: https://tiktok-video-downloader-xi.vercel.app

## Features

- 🎬 **Video downloader** — TikTok videos **without watermark**, HD and SD, with preview player
- 🎵 **Audio downloader** — extract the MP3 sound from any TikTok post, with player
- 🖼️ **Image downloader** — download every photo from TikTok photo / slideshow posts, individually or all at once
- 👤 **Profile videos downloader** — load a whole TikTok profile, select videos (or Select All), and bulk-download them without watermark
- ⚡ **Direct download** — one click saves the file straight to your device. No video player page, no three-dots menu
- Paste-from-clipboard, recent-links history, short-link (vm/vt) and share-text support, auto-detection of profile vs post links
- Mobile-first responsive UI with a touch of glassmorphism and TikTok cyan/pink accents

## Tech

- Static `index.html` (no build step) + Vercel serverless functions in `api/`
  - `api/resolve.js` — resolves a post to no-watermark HD/SD video, MP3 audio, and images via the public TikWM API
  - `api/profile.js` — profile header + paginated video listing with layered fallbacks
  - `api/download.js` — allowlisted download proxy that streams files with `Content-Disposition: attachment`
- Downloads save in-page via blob fetch with progress, falling back to the proxy; expired links are re-resolved automatically

## Note

Please only download content you own or have permission to use. This project is not affiliated with TikTok.
