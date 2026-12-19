# Card Table: Call Bridge · 29 · Hearts

A browser card game you can play against bots or with friends online. **There is no backend.** The whole app is a static site, and online games run peer-to-peer.

## Games

| Game | Highlights |
|---|---|
| **Call Bridge** | Spades are always trump. Configurable scoring: minimum call, +0.1 for each extra trick, an **overtrick penalty** (taking call + N or more tricks counts as a failure), an instant win for making a call of 8 or more, a fixed number of hands or a target score, must-trump and must-beat rules, and a redeal for weak hands. |
| **29** | Bidding from 16 to 28 and hidden trump, with **optional trump calling when void** (a setting). Contracts can also be **No Trump** (the highest card of the led suit wins) or **Reverse** (no trump, order flipped to 7 > 8 > Q > K > 10 > A > 9 > J, same card points). Also includes seventh-card trump, Pair/Marriage (±4), Double/Redouble, and Single Hand. |
| **Hearts** | Standard rules: passing left, right, across, then hold; the 2♣ leads; hearts must be broken; Q♠ is worth 13; shooting the moon. The J♦ counting −10 is optional. |

Every game's options can be changed in the lobby before the game starts.

## Running locally

You need Node.js 18 or later.

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # rule tests + thousands of simulated bot games
npm run build      # production build in dist/
```

## How online play works (without a backend)

- The **host** clicks *Create online room* and gets a 5-letter code and an invite link.
- Friends join with the code or by opening the link. Empty seats are filled by bots when the host starts the game.
- Browsers connect directly using WebRTC. Only the first introduction goes through the free public **PeerJS** signaling server, which needs no account.
- The **host's browser runs the game.** It shuffles, enforces the rules, plays the bots, and sends each player only what they're allowed to see, so other players' hands are never sent.
- **Turn timer** (lobby setting: Off or 15–90 s; online rooms default to 30 s): if a player doesn't act in time, a bot makes the move for them, so an idle player can't stall the table.
- If a player refreshes or drops out, a bot plays their seat until they reconnect. They automatically get their seat back.
- **Keep the host tab open.** Closing it ends the game.
- A few very strict networks (some corporate or campus Wi-Fi) block direct peer-to-peer connections. If friends can't connect, add a free TURN server in [src/net/ice.ts](src/net/ice.ts). For example, Metered's "Open Relay" has a free tier and needs no card.

## Free deployment (no credit card)

The site is static (`npm run build` produces `dist/`), so any static host works. All of these are free with no credit card.

### Option 1: Cloudflare Pages (recommended: unlimited bandwidth)
1. Push this repo to GitHub.
2. Go to dash.cloudflare.com, then **Workers & Pages → Create → Pages → Connect to Git**, and pick the repo.
3. Set the build command to `npm run build` and the output directory to `dist`. Click Deploy.

### Option 2: Netlify
1. Go to app.netlify.com, then **Add new site → Import from Git**, and pick the repo.
2. The settings are read from [netlify.toml](netlify.toml) automatically. Click Deploy.

### Option 3: GitHub Pages
1. Push to GitHub on the `main` branch.
2. Go to **Settings → Pages → Source: GitHub Actions**.
3. The workflow in [.github/workflows/deploy.yml](.github/workflows/deploy.yml) tests, builds, and publishes the site on every push.

Vercel also works (framework preset "Vite"), but its free Hobby tier is for non-commercial use only.

## Project structure

```
src/
  core/        cards, shuffling (crypto seed), trick resolution, engine interface
  games/       one folder per game: engine.ts (pure rules), bot.ts, rules.ts
  session/     runner.ts: authoritative game loop (bots, timers, auto-steps)
  net/         PeerJS host/client, message protocol, ICE config
  ui/          React screens: Home, Lobby, Table, Rules
tests/         rule unit tests + bot-vs-bot simulations
```

Each game is a pure state machine (`init`, `apply`, `pending`, `systemStep`, `viewFor`, `botAct`). The same engine runs in single-player mode and as the online host. Bots only receive their own player's view, so they can't cheat. To add a new game, implement `GameEngine` in `src/core/types.ts` and register it in `src/games/index.ts`.
