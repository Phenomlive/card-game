# Card Table: Call Bridge · 29 · Hearts · Bridge · Rummy 500 · Texas Hold'em

A browser card game you can play against bots or with friends online. Deployed on Cloudflare, online games run on a small room server (a Worker with Durable Objects, free plan, no credit card), so nobody can see anyone else's cards. On any plain static host it falls back to peer-to-peer play, with no server at all.

## Games

| Game | Highlights |
|---|---|
| **Call Bridge** | Spades are always trump. Configurable scoring: minimum call, +0.1 for each extra trick, an **overtrick penalty** (taking call + N or more tricks counts as a failure), an instant win for making a call of 8 or more, a fixed number of hands or a target score, must-trump and must-beat rules, and a redeal for weak hands. |
| **29** | Bidding from 16 to 28 and hidden trump, with **optional trump calling when void** (a setting). Contracts can also be **No Trump** (the highest card of the led suit wins) or **Reverse** (no trump, order flipped to 7 > 8 > Q > K > 10 > A > 9 > J, same card points). Like a trump suit, both stay hidden until someone calls for trump; Reverse only flips the order from then on. Also includes seventh-card trump, Pair/Marriage (±4), Double/Redouble (decided on the first 4 cards, before the rest are dealt), and Single Hand. Redeals (each optional, all on by default): no points in the first 4 cards (the player may ask), all four jacks in the first 4 cards (automatic), and opponents dealt no trump (found when trump is revealed). |
| **Hearts** | Standard rules: passing left, right, across, then hold; the 2♣ leads; hearts must be broken; Q♠ is worth 13; shooting the moon. Optional: the Q♠ can't be discarded until hearts are broken (on by default), the Q♠ can only be passed together with another spade (on by default; with no other spade you keep it), and the J♦ counts −10. Your hand is sorted with hearts at the right end. |
| **Bridge** | International contract bridge: an auction with levels 1–7 in ♣ ♦ ♥ ♠ NT, doubles and redoubles; the declarer plays both hands, with dummy face up after the opening lead. **Chicago** scoring (a set of deals, each scored on its own as in duplicate, vulnerability rotating every 4 deals) or **rubber** scoring (below/above the line, games and the rubber bonus, optional honours). Bots bid a simple natural system: 5-card majors, 15–17 1NT, strong 2♣, weak twos. |
| **Rummy 500** | 2–8 players, each for themselves: 13 cards each for two players, 7 for more, and two decks from five players up. Draw from the stock, or take any card from the spread-out discard pile along with every card above it, as long as you meld or lay off that card in the same turn. Meld sets and runs (ace high or low), lay off on anyone's melds, then discard. Melded cards score for whoever put them down (2–9 = face value, or 5 each as an option; 10–K = 10; ace = 15, or 1 when low); cards left in hand count against you. First to 500 (adjustable) wins. Option: you must keep a card to discard when going out. |
| **Texas Hold'em** | No-limit, 2–8 players, with play chips only (no real money). Played as a tournament: everyone starts with the same stack, the blinds double every few hands (adjustable), and the last player with chips wins. Blinds, betting rounds, all-ins with side pots, split pots, and the heads-up blind rule. Bots judge their hands by simulating thousands of run-outs; Easy bots call too much, Hard bots bluff more. |

Every game's options can be changed in the lobby before the game starts. Scores are always visible above the table, with each side's progress in the current hand. The game has sound effects (synthesised in the browser); the 🔊 button turns them off.

## Running locally

You need Node.js 22.19 or later (the builders use the version in `.node-version`).

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # rule tests + thousands of simulated bot games
npm run build      # production build in dist/
npm run dev:server # build, then run the site + room server locally (http://localhost:8787)
```

`npm run dev` has no room server, so online rooms there use peer-to-peer mode.

## How online play works

- One player clicks *Create online room* and gets a 5-letter code and an invite link. Friends join with either. Empty seats are filled by bots when the game starts.
- The room creator controls the options, seats and start. If they drop out, the next player in the room takes over until they're back.
- **Turn timer** (lobby setting: Off or 15–90 s; online rooms default to 30 s): if a player doesn't act in time, a bot makes the move for them, so an idle player can't stall the table.
- If a player refreshes or drops out, their turn waits 15 seconds for them (or until the turn timer runs out), then a bot plays their seat until they reconnect. A refresh rejoins the room automatically, and they're told how many moves the bot made for them.
- Games against bots are saved in the browser as they're played: after a refresh or a closed tab, *Resume* on the home screen carries on where you left off.
- **Bot level** (lobby setting: Easy, Normal or Hard). Easy bots often play a random legal card. Hard bots remember every card played this hand (public information only) to cash cards nobody can beat, and in Hearts to hunt the Q♠. A bot standing in for an absent or slow player always plays at Normal.

The app picks one of two modes by itself:

**Room server (deployed on Cloudflare).** The game runs in a Durable Object, one per room ([worker/room.ts](worker/room.ts)). Players' browsers connect over WebSocket, and each receives only their own view, so no one, not even the room's creator, can find other hands with the browser's developer tools. Anyone can leave without ending the game. The room is saved, so it survives server restarts. A room is deleted 6 hours after everyone has left. Games against bots never touch the server.

**Peer-to-peer (any other static host, or `npm run dev`).** Used when `/api/health` doesn't answer.
- The host's browser runs the game, and browsers connect directly using WebRTC. Only the first introduction goes through the free public **PeerJS** signaling server.
- Other players still only receive their own cards, but the host's browser holds the whole game in memory, and closing the host tab ends the game.
- A few very strict networks block direct connections. In that case, add a free TURN server in [src/net/ice.ts](src/net/ice.ts).

To keep the static site on another host but use a room server on Cloudflare, build with `VITE_ROOM_SERVER=https://your-worker.workers.dev npm run build`.

## Free deployment (no credit card)

All of these are free with no credit card. Only Cloudflare runs the room server; the others serve the static site with peer-to-peer online play.

### Option 1: Cloudflare Workers (recommended: includes the room server)
1. Push this repo to GitHub.
2. Go to dash.cloudflare.com, then **Workers & Pages → Create → Import a repository**, and pick the repo.
3. Set the build command to `npm run build`. Leave the deploy command as `npx wrangler deploy`. Click Deploy.

[wrangler.jsonc](wrangler.jsonc) sets up both the static site and the room server. Or deploy from your own machine with `npm run deploy`; the first time, wrangler asks you to log in.

Free plan limits reset daily at 00:00 UTC. If a limit is reached, online rooms stop working until then; you are never charged. The limits are 100,000 requests and 13,000 GB-s of Durable Object time a day. That's roughly 29 hours of active games a day across all rooms, and a paused room waiting for a human costs nothing.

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
  net/         core.ts (room: lobby, seats, owner, game; shared with the server),
               server.ts (WebSocket client), host.ts/client.ts (peer-to-peer), protocol
worker/        Cloudflare Worker + GameRoom Durable Object (the room server)
  ui/          React screens: Home, Lobby, Table, Rules
tests/         rule unit tests + bot-vs-bot simulations
```

Each game is a pure state machine (`init`, `apply`, `pending`, `systemStep`, `viewFor`, `botAct`). The same engine and room code run in single-player mode, in the peer-to-peer host and on the room server. Bots only receive their own player's view, so they can't cheat. To add a new game, implement `GameEngine` in `src/core/types.ts` and register it in `src/games/index.ts`.
