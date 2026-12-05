# Flimmer

A German TV guide as a PWA, covering public and private channels. It needs no build step and no server of its own.

## Deploy on GitHub Pages

1. Push the contents of this folder to the root of a repository.
2. Go to **Settings → Pages**, set **Source: Deploy from a branch**, and pick `main` with folder `/ (root)`.
3. Open `https://<user>.github.io/<repo>/` and install it from the browser menu, or with **App installieren** in the channel picker.

All paths are relative, so the app works under a sub-path. The service worker serves files network-first, so a new push appears on the next visit without a version bump.

## What it shows

One screen of channel lanes. Each lane is one of your channels, and you swipe the lanes left and right through time: late at night tomorrow is already there, early in the morning last night is still there, and swiping towards the end adds the next day. The channel column and the hour ruler stay in place, a blue line marks now, and the running show fills in as it progresses. If a show started off-screen, its title moves along so it stays readable.

The switcher at the top jumps to **Jetzt**, **20:15**, **22:00** or **Zeit** (any day of the coming week, any time). Tap a show to see its picture, time, episode title, description, hosts, cast and director. The button at the top right chooses the channels. It follows the phone's light or dark mode, and the arrow keys scroll by half an hour on a computer.

Add `?demo` to the address to use generated sample data instead of the live feed.

## Data

Schedules come straight from the browser out of MagentaTV's public schedule feed (`feed.entertainment.tv.theplatform.eu`). It needs no login and sends `Access-Control-Allow-Origin: *`. It is undocumented and not an official API, so it can change without notice. Its parameters live in `js/api.js`.

- Pictures and people come from the programme feed (`mdeprod-all-programs`), one small request when a show is opened. Pictures are shrunk by Telekom's image server (`ngiss.t-online.de`); if that fails, the original loads.
- The feed allows at most 2000 channel-hours per request. The app fetches whole TV days (05:00 to 05:00) in batches that stay below that limit, and only draws the shows near the screen, so several days stay smooth to swipe.
- Data is cached in the browser (Cache API): today for 2 hours, future days for 12 hours. When offline, the last data loaded is shown.
- The channel list and your channels are kept in `localStorage`.

## Files

```
index.html             app shell and icons
styles.css             all styling
js/api.js              feed access and parsing
js/store.js            TV days, caching, channels
js/demo.js             sample schedules for demo mode
js/app.js              the list, detail sheet, channel picker, PWA bits
sw.js                  offline shell
manifest.webmanifest   install metadata and shortcuts
fonts/                 Archivo (SIL Open Font License)
icons/                 app icons
```
