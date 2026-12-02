# Game Night — board game stats

A small web app for tracking the board games we play at home.

- **Scoreboard (`/`)**: made for a TV or wall screen. It shows a leaderboard with wins, losses, win rate and recent form, the most played games with cover art and who is best at each, recent plays, plays per month, and a head-to-head table of wins and losses per game and player. It refreshes every minute.
- **Public site on Cloudflare** (optional): a copy of the collection page on the internet, kept up to date from home, so guests don't need to reach the home server at all. See [Public site on Cloudflare](#public-site-on-cloudflare).
- **Our games (`/games`)**: a read-only page anyone can open, for guests and family to browse the collection. Search by name, designer or theme, filter by player count and playing time, and sort. Tap a game to see its details (players, time, age, complexity, description, expansions) and our record at it. A link like `/games#game-12` opens that game directly, so you can share it. The grid button on the scoreboard leads here.
- **Player pages (`/player?id=…`)**: each player's wins and losses per game, head to head, and every game they've played.
- **Manage (`/admin`)**, for everyone at home, guests too: log plays (game, date, who played, winners, optional scores, how long it took and notes), add games, and add players. The **+** button in the bottom-right corner of the scoreboard leads here.
- **Expansions**: add expansions under each game on the Games tab, either picked from BoardGameGeek's list for that game or typed by name. When you log a play, tick which expansions you used. An expansion found through the main BGG search is filed under its base game automatically, if that game is already in the collection.
- **BoardGameGeek lookup**: search BGG when you add a game. The app saves the name, year, cover image, player count, playing time, rating, weight, categories, mechanics, designers and description to the local database. Cover images are cached locally (only JPEG, PNG, WebP, GIF and AVIF pictures from public addresses, up to 10 MB).

Everything lives in one SQLite file (`/data/boardgames.db` in the container).

## BoardGameGeek token

BGG's XML API now requires a registered application token. Register at
<https://boardgamegeek.com/applications>, then set the token as `BGG_TOKEN`. Without a
token BGG search fails, but you can still add games manually on the Games tab.

### Linking games you added by hand

If games were added by hand (for example before you had a token), the Games tab
shows **Link your games to BoardGameGeek**. It searches BGG for each game using its
name and year, and you review the matches before anything changes. Linking fills in
player count, playing time, age, complexity, type, category, mechanism, designers
and description. Your own names, years, editions and image links are kept.
Requests are spaced out (about one a second) to be polite to BGG.

## Running locally

Needs Node.js 22.5 or newer (it uses the built-in `node:sqlite`).

```bash
npm install
```

```bash
DEV_USER_EMAIL=you@example.com BGG_TOKEN=your-token npm start
```

Then open <http://localhost:8080>. Data is stored in `./data` (change it with `DATA_DIR`).
Without the gateway nobody is signed in; `DEV_USER_EMAIL` pretends you are, which managing needs (or set `ADMIN_SIGN_IN=optional`). It is ignored
when `NODE_ENV=production`, as in the container.

## Who sees what

The app runs behind the [homelab gateway](https://github.com/gjerdingc/traefik-lab-lb) (Traefik with
Google sign-in), on one name. The gateway decides who reaches which path. To change anything you
must be at home **and** signed in with an allowed Google account: the gateway checks both, and the
app checks the sign-in again (`ADMIN_SIGN_IN`, below).

| Who | Collection (`/games`) | Scoreboard, players, stats | Manage (`/admin`) |
|---|---|---|---|
| Anyone on the internet | Yes | Sent to `/games` until they sign in | No |
| Signed in with an allowed Google account | Yes | Yes | Only at home |
| At home, not signed in | Yes | Yes | No: asked to sign in |

How the paths are laid out:

- `/games`, `/assets/`, `/covers/`, `/api/public/` and the icons `/favicon.svg` and `/apple-touch-icon.png`: open to everyone, read-only. `/api/public/` has the games and how often they're played, nothing about players.
- `/admin` and `/api/admin/`: everything that changes data (and the BoardGameGeek lookups). The gateway keeps them to home, and the app answers 401 to anyone not signed in. The change log records who did what.
- `/api/admin/` never answers a page from another site (it checks `Sec-Fetch-Site` and `Origin`), so another website can't make a visitor's browser change or download anything.
- Paths are case-sensitive, as in the gateway's rules: `/API/ADMIN/...` is a 404, not a way around them.
- Everything else: read-only stats. Any other method than GET and HEAD gets 405 from the app, whatever the gateway lets through.
- `/oauth2/`: sign in and out, served by the gateway.

The app reads who is signed in from `X-Auth-Request-Email`, which the gateway sets and removes from what clients send. **Never publish the container's port**: reached around the gateway, anyone could change the data or claim to be someone else.

### Gateway setup

Needs Google sign-in set up in the gateway (`COMPOSE_PROFILES=sso`, `SSO_DOMAIN`, see its guide), with the app's name under `SSO_DOMAIN`, and a Let's Encrypt certificate so guests' phones trust it.

1. **IP lists**: add one named `home` with your home network (IPv4 and, if you use it, IPv6 prefix).
2. **Settings → Google sign-in**: the accounts that may see the stats from outside.
3. **Add app**: the app's name, backend `http://boardgame-stats:8080`, Let's Encrypt, **LAN only** off, **Require Google sign-in** off, and these **Path rules**:

```
/admin                          from=home  sign-in
/api/admin/                     from=home  sign-in=401
/admin /api/admin/              deny
/games /assets/ /covers/ /api/public/ /favicon.svg /apple-touch-icon.png  open  read-only
/                               from=home  optional  read-only
/api/                           sign-in=401  read-only
/                               sign-in=/games  read-only
```

Top to bottom: manage from home only, signed in, and from nowhere else. The collection is open. At home everything else is readable without signing in. Elsewhere the API answers 401 and pages go to `/games` until you sign in. The **+** button on the scoreboard only shows where `/api/admin/` answers, so not from outside. At home without signing in it shows too, and takes you through Google sign-in to `/admin`.

`from=home` uses the client's own address. Reach the gateway from home directly (split DNS to the gateway's local address), not through a port forward that rewrites the source.
**Check this before you open the app to the internet**: visit it from a phone on mobile data and look at the gateway's **Traffic** page. The address shown must be the phone's public one, not your router's or a `172.x` Docker address. If every visitor looks like they are at home (source NAT or hairpin NAT on the port forward, Cloudflare Tunnel, Docker hiding IPv6 clients behind its bridge), `from=home` matches everyone.

To let everyone at home manage without signing in again (guests logging their own games), set
`ADMIN_SIGN_IN=optional` and use `optional` instead of `sign-in` / `sign-in=401` in the first two
rules. Then the only thing between the internet and the admin pages is the client's address.

Nothing here names a domain: changing it means the gateway's `ALLOWED_DOMAINS`, `SSO_DOMAIN` and the app's name, DNS, the redirect URI of the Google OAuth client, and a new QR code (`public/assets/games-qr.*`).

## Public site on Cloudflare

The collection page can also live on Cloudflare (free), as plain files with no server and no
database behind them. Guests on the internet then never reach the home server: if the public site
were broken into, all there is to find is what it already shows.

```
home: app ──writes──▶ /opt/boardgame/public-site ──read by──▶ publisher ──uploads──▶ Cloudflare
```

- **The app** (`PUBLIC_SITE=on`) writes a copy of the site every 10 minutes
  (`PUBLIC_SITE_EVERY_MINUTES`), only when something changed: the collection page, and for each
  game its details, how many times we've played it, how long it usually takes us and when we last
  played it. Never players, winners, scores, notes, image links or the change log
  (`src/publicSite.js` lists exactly what goes out). Cover pictures come from the app's cache.
- **The publisher** (`boardgame-publisher`, from `publisher/`) checks for a new copy every
  10 minutes (`PUBLISH_EVERY_MINUTES`) and uploads it with Cloudflare's `wrangler`, as an
  assets-only Worker. It only reads the copy, holds the Cloudflare token instead of the app, and
  isn't on the `proxy` network, so it can't reach the app. Only files that changed are uploaded.
- All connections go out from home; nothing on the internet connects in. Changes show up on the
  public site within about 20 minutes.

"Last played" shows only the month (`PUBLIC_LAST_PLAYED=month`), so the site doesn't tell
anyone which evenings we're at home playing. Set `day` for exact dates or `off` to leave it out.

### Setting it up

1. **Cloudflare account**: sign up at <https://dash.cloudflare.com> (free). Under
   **Workers & Pages**, pick your `workers.dev` subdomain if asked (the site will be at
   `https://our-games.<subdomain>.workers.dev`).
2. **Account ID**: on the **Workers & Pages** overview (or the account home), copy the Account ID.
3. **API token**: **My Profile → API Tokens → Create Token → Create Custom Token**, with
   **Account · Workers Scripts · Edit**, limited to your account. If the first upload is refused
   for lack of a permission, use the **Edit Cloudflare Workers** template instead. The token can
   only change Workers, so even if it leaked, no one could reach home with it.
4. **Stack variables** in Portainer: `PUBLIC_SITE=on`, `CLOUDFLARE_ACCOUNT_ID`,
   `CLOUDFLARE_API_TOKEN`, and optionally `PUBLIC_SITE_NAME` (the Worker's name, default
   `our-games`). Then **Pull and redeploy**.
5. Check the publisher's log in Portainer: within a few minutes it says `Publishing site-…` and
   wrangler prints the site's address.

To use your own name instead of `workers.dev`, add a **Custom domain** to the Worker in the
Cloudflare dashboard (the domain must be on Cloudflare). To make a printed QR code point to the
public site, generate a new one for that address (`public/assets/games-qr.*`).

### Closing the collection on the home gateway

Once the public site works, the home app no longer needs to be open to everyone. Replace the
path rules under [Gateway setup](#gateway-setup) with these, so that away from home everything
needs a Google sign-in:

```
/admin                          from=home  sign-in
/api/admin/                     from=home  sign-in=401
/admin /api/admin/              deny
/                               from=home  optional  read-only
/api/                           sign-in=401  read-only
/                               sign-in  read-only
```

Or turn **LAN only** on for the app to keep it off the internet completely. Then the stats can be
seen only at home (or over a VPN to home, such as WireGuard or Tailscale).

## Backups

Every day the app writes a copy of the database to `/data/backups/boardgames-YYYY-MM-DD.db` and keeps the last `BACKUP_KEEP_DAYS` (default 30). Anyone at home can download any of them, or a fresh one, under **Manage → History**, which also lists who changed what.

Copies on the same disk don't survive losing the disk: also copy `/opt/boardgame/backups` somewhere else, for instance from a NAS that pulls it. To restore, stop the stack, delete `boardgames.db-wal` and `boardgames.db-shm` in `/opt/boardgame`, replace `boardgames.db` with a backup, and start it again.

## Deployment

GitHub Actions builds the image on every push to `main` (not for README-only changes) and
pushes it to `ghcr.io/gjerdingc/boardgame` as `:latest` and `:sha-<short commit>`, for amd64
and arm64. The publisher's image goes to `ghcr.io/gjerdingc/boardgame-publisher` the same way. It first starts the container and checks that it answers; if that fails, nothing is pushed. Pull requests are built and checked, not pushed.

Portainer stack from this repository, compose path `docker-compose.yml`. The host only pulls
the image, so it needs internet access to `ghcr.io`, but no build tools. Stack environment variables:

| Variable | What it does |
|---|---|
| `BGG_TOKEN` | BoardGameGeek API token, see above |
| `BACKUP_KEEP_DAYS` | Daily backups to keep, default 30 |
| `ADMIN_SIGN_IN` | `required` (default): changing anything needs a signed-in user. `optional`: anyone who reaches `/admin` may (see Gateway setup) |
| `PUBLIC_SITE` | `on`: write the public copy of the collection for the publisher. Default `off` |
| `PUBLIC_LAST_PLAYED` | `month` (default), `day` or `off`: how the public site shows when a game was last played |
| `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` | For the publisher; without them it publishes nothing. See [Public site on Cloudflare](#public-site-on-cloudflare) |
| `PUBLIC_SITE_NAME` | The Worker's name on Cloudflare, default `our-games` |

The container `boardgame-stats` has no host port. It joins the external Docker network
`proxy` and serves plain HTTP on port 8080; the gateway terminates HTTPS. It runs as the
`node` user (the entrypoint makes `/data` writable for it first).

Data is kept on the host in `/opt/boardgame` (mounted at `/data`): `boardgames.db` with its
`-wal` and `-shm` files, `backups/`, the cover image cache `covers/` and, with `PUBLIC_SITE=on`,
the public copy `public-site/` (rewritten by the app; no need to back it up). Docker creates the
folder on the first deploy.

To update, push to `main`, wait for the **image** workflow under the repository's **Actions** tab to
go green (a minute or two), then use **Pull and redeploy** on the stack. Or let Portainer do it:
under the stack's **GitOps updates**, turn on automatic updates (polling, for example every 5
minutes) with **Re-pull image** and **Force redeployment** on. Portainer then pulls `:latest` at
every check and only replaces the container when the image has changed.

To roll back, change the image in `docker-compose.yml` to an earlier `:sha-<short commit>` tag
(they are listed under the repository's **Packages**), or set it in the stack's editor.

To build the image on your own machine: `docker build -t boardgame .`
