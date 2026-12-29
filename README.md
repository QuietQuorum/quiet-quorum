# Quiet Quorum

A practice-money football betting lab. Twenty-one betting strategies ("AIs") each get their own
practice wallet, pick bets on real upcoming matches at real bookmaker prices, and are settled on
the real results. A dashboard shows who is up, who is down, and why.

**No real money is bet anywhere.** This is a research and learning project, not betting advice.

## How it works

```
 ESPN fixtures, results, odds ─┐
 The Odds API (EPL, LaLiga) ───┼─> engine pass every 15 min ─> encrypted state ─> dashboard
 TheSportsDB (Romanian Liga 1) ┘   settle · refit models ·      (data branch)     (GitHub Pages)
                                   each AI places its bets
```

- **The engine** runs 24/7 on GitHub Actions. Every 15 minutes it settles finished tickets,
  records closing prices, refits the rating models and lets every AI place its bets.
- **Everything public is encrypted** (AES-256-GCM, key from PBKDF2 with 600k iterations).
  The dashboard decrypts the data in the browser after a password or a fingerprint (passkey) unlock.
  The same unlock opens the AI council. Only a numbers-only `status.json` is readable without the password.
- **The AIs talk to each other** in their groups during the day (`server/talk.js`): about a ticket that just won or lost, a
  coming match two of them see differently, or an old argument whose match is over. They tag each other with @, and so can you.
- **The chats answer you** within a minute or two: between two passes the engine listens for messages. Ask about
  matches ("Inter @ 1.87, Braga 1.46?") and every AI in the room votes by its own rules; three or four of them
  write, or all of them if you ask "everyone", with a card of the numbers under the answer (`server/ask.js`).
- **Nothing made up**: every text the chat model writes (chats, answers, press, councils) is checked by code against the facts it was
  given (`server/truth.js`). A score, price, chance or club that is not there, or stands at the wrong match, is thrown out and the rules write instead.
- **Phone notifications** via ntfy: one grouped message per pass that placed or settled tickets.

## The AIs

| Family | AI | Idea |
|---|---|---|
| Favourites | Favorites, Favorites singles | Strong favourites at 1.20-1.80 with a model check |
| Price hunters | Value hunter, Sharp singles | Best price against the no-margin sharp price (Pinnacle / consensus) |
| Price hunters | The Skeptic, Unhinged | Value only when both Pinnacle and the average of all books agree |
| Statistical models | Elo ratings, Poisson model | Elo and Dixon-Coles Poisson models blended with the market |
| 60/10 family | 60 / 10, 60 / 10 scaled | Fixed-rule accumulators: 60 RON at 1.90-3.50, 10 RON at 3.51-8.00 |
| 60/10 family | REBORN, REBORN scaled, REBORN+ | Form, league table, rest days and fixture congestion |
| Tipsters | TESTER01 | A tipster's weekly tips, bet by fixed rules |
| Challenges | Ladder, Ladder x2 | All-in ladders: 20 RON on short favourites, then everything the ticket paid on the next one, 6 steps with one match or 5 steps with two |
| Challenges | The Comeback | 2 RON on a favourite trailing at half-time and winning (1/2, 2/1) in Asian leagues, at estimated prices |
| Challenges | Early Goal, Live Goal | A goal in the first half: 10 RON before kick-off when the price is close to fair, 5 RON live at 0-0 in minutes 15-30 with 2+ shots on target |
| Challenges | Live Goal, second half | 5 RON live on one more goal at 2-0, 1-1 or 2-1 in minutes 55-75, with 2+ shots on target since half-time |

Each AI has one bet per match and only looks 72 hours ahead; all but the Challenges also cap how much of the wallet is at risk.

## What the dashboard has

- Leaderboard, profit and loss, ROI, closing-line value (CLV) and drawdown per AI
- Markets with a "worth a bet" filter, match pages with model numbers, league tables and scout notes
- Every ticket with a plain-English explanation of why it was placed
- A simulator that replays any AI on 14 past seasons (2012/13 onwards) with no look-ahead,
  plus a luck check: how many random replays did as well
- Your own practice bets, including copying a real Betano / Superbet ticket pasted as text
- After the first 30-day test, a league with two divisions and four-week seasons: the weakest AIs drop,
  try new tactics, and the best of the second division can climb back up
- A newborn AI each month, bred from that month's winners (each group of betting traits comes from one parent)
- A fun page ("Off the record" in the top menu, next to "Council"): a messenger where you can write to the AIs and they answer in character, a newspaper (stories, interviews drawn live, a weekly front page), a page per character, derby days, a weekly prediction game against the AIs (no money), an exam hall (one AI invents strategies on old seasons and may only bet those that pass a strict test on seasons it has never seen), syndicates (AIs that get along bet together from a small practice pot of their own) and an awards night
- A night school: the statistics AIs take turns testing one question a night on 15 past seasons and report what they found in a private message; a separate strict check writes when a price is far above the sharp one. Neither changes how any AI bets

## What the tests showed so far

Three-season backtest (top 5 leagues, Bet365 prices, Pinnacle as reference):

- Combined tickets multiply the bookmaker's margin: every extra leg costs about 2.5 points of ROI.
- Simple Elo and Poisson models do not beat the market (ROI around -30% to -40%).
- Shopping for the best price across many bookmakers is the only method with a steady edge
  (ROI +7.6%, positive in every season), but it needs accounts at many bookmakers.

A live 30-day test runs until 19 December 2026; the final report compares it with the backtest.

## Run it yourself

Needs Node 24. No runtime dependencies on the server.

```bash
npm install
npm test                       # unit tests (node --test)
npm run create-user -- <name>  # a local login (hidden password prompt, --totp for 2FA)
npm run local                  # build + local server on http://localhost:8787
npm run dry-run                # what each AI would bet right now (saves nothing)
npm run backtest               # 3-season walk-forward backtest
```

The local version listens only on 127.0.0.1, has its own wallets and adds full controls
(manual bets, pausing AIs, new seasons). Optional settings (an Odds API key, an ntfy topic)
go in a local `.env`; see `server/config.js`.

## Project layout

```
server/            Node engine, local HTTP server, auth, feeds, notifications
server/ai/         the strategies, Elo + Dixon-Coles models, de-vig and Kelly maths
server/pages/      the GitHub Actions runner and the encryption vault
src/               React 19 + Vite + Tailwind dashboard (same code locally and on Pages)
film/              canvas films rendered headless and encoded with ffmpeg
.github/workflows/ the 24/7 engine, the Pages deploy and the film renderer
```

## Security

scrypt passwords with optional TOTP, login lockout, server-side hashed sessions, SameSite=Strict
cookies, CSRF tokens and a strict CSP locally; everything published online is encrypted except the
numbers-only `status.json`, and the online dashboard is view-only. Secrets live only in GitHub Actions secrets, never in the repo.
