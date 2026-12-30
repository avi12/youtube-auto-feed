# YouTube Auto Feed

YouTube couldn't make the subscriptions feed (`/feed/subscriptions`) update on its own, so I did. New uploads, live status changes (upcoming -> live -> ended), removed videos, edited titles and thumbnails - they all just show up. No refreshing, no missing that stream that went live 30 seconds ago.

Made by [Avi](https://avi12.com)

## Install

[![Chrome Web Store users](https://img.shields.io/chrome-web-store/users/jcdebdlnakhdinkindpogcehnhggbfad?labelColor=f1f3f4&color=white&label=Chrome%20Web%20Store%20users&style=flat-square&logo=googlechrome&logoColor=4285F4)](https://chromewebstore.google.com/detail/youtube-auto-feed/jcdebdlnakhdinkindpogcehnhggbfad)\
[![Firefox Add-ons users](https://img.shields.io/amo/users/youtube-auto-feed@avi12.com?labelColor=f1f3f4&color=white&label=Firefox%20Add-ons%20users%E2%A0%80%E3%85%A4&style=flat-square&logo=firefoxbrowser)](https://addons.mozilla.org/firefox/addon/youtube-auto-feed/)\
[![Opera Add-ons users](https://img.shields.io/badge/dynamic/regex?url=https%3A%2F%2Faddons.opera.com%2Fextensions%2Fdetails%2Fyoutube-auto-feed%2F&search=Downloads%3C%2Fdt%3E%3Cdd%3E%28%5B0-9%2C%5D%2B%29%3C%2Fdd%3E&replace=%241&labelColor=f1f3f4&color=white&label=Opera%20Add-ons%20users%E2%A0%80%E2%A0%80%E2%A0%80&style=flat-square&logo=opera&logoColor=FF1B2D)](https://addons.opera.com/extensions/details/youtube-auto-feed/)

## Features

- New uploads pop in right where they belong, no reload needed
- Live status flips (upcoming -> live -> ended) update on the spot
- Removed videos vanish; edited titles and thumbnails refresh themselves
- Leaves YouTube's sections exactly how it laid them out
- Optional "Live video pages": while you watch, the title, view count, subscriber count and the recommended videos (beside the player and on the end screen) keep themselves current, and deleted recommendations slide out
- Works on your phone too: on Firefox for Android the mobile site's feed stays live, and the videos you scrolled to stay put
- Chills out when the tab is hidden, and doesn't collect any of your data

## How it works

It piggybacks on YouTube's own InnerTube `/browse` response for the feed and checks it every few seconds (5s for the full feed, 10s just for metadata), taking a break while the tab is hidden. Each new snapshot gets diffed against the last one, and only the actual changes - adds, removals, repositions - get poked into the live grid through Polymer. That's why the feed updates in place instead of blinking through a reload.

## Browser support

Works on Chromium (Chrome, Edge, Opera) and Firefox, both on Manifest V3. On Firefox for Android it keeps the mobile site's (`m.youtube.com`) subscriptions feed live too.

| Browser             | Minimum version |
| ------------------- | --------------- |
| Chrome / Edge       | 111             |
| Opera               | 97              |
| Firefox             | 142             |
| Firefox for Android | 142             |

## Development

You'll want:

- Node.js 22.13 or newer (runs the Node tooling)
- [Bun](https://bun.com) 1.4.5 (the version's pinned in `package.json` under `packageManager`)
- [Rust](https://rustup.rs) (builds and runs the dev server)

Grab the dependencies and fire up the dev server:

```sh
bun install
bun run dev
```

That opens Edge on your subscriptions feed; `bun run dev:chrome`, `dev:opera`, `dev:firefox` and `dev:android` (Firefox for Android) do the same in the others. Each runs in a muted copy of your real browser profile under `user-profiles/`, so you're already signed in to YouTube, and every save hot swaps into the open tabs without reloading them.

## Build

```sh
bun run build            # Chrome (default)
bun run build:firefox    # Firefox MV3
bun run build:opera      # Opera

bun run zip              # bundle up an uploadable zip for whatever you just built
bun run crx              # zip Chrome and pack a signed .crx (key kept in the gitignored keys/)
```

## License

[GPL-3.0-or-later](LICENSE)
