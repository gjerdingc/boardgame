// The public copy of the collection: a folder of plain files (HTML, JS, JSON and cover pictures)
// that the publisher container uploads to Cloudflare. See "Public site on Cloudflare" in the README.
//
// Only what is listed below goes out: the games, how often we play them, how long they take and
// roughly when we last played. Nothing about players, notes, image links or the change log.
//
// Layout, in DATA_DIR/public-site:
//   site-<hash>/   one complete copy of the site; <hash> covers everything in it
//   current        the <hash> of the newest copy, swapped in only once that copy is complete
// The copy before the newest is kept too, in case the publisher is still uploading it.
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { DATA_DIR } = require("./db");

const ENABLED = /^(on|true|1|yes)$/i.test((process.env.PUBLIC_SITE || "").trim());
const EVERY_MINUTES = Math.max(1, Number(process.env.PUBLIC_SITE_EVERY_MINUTES) || 10);
// How exactly "last played" is shown: month (default), day, or off.
const LAST_PLAYED = ["month", "day", "off"].includes((process.env.PUBLIC_LAST_PLAYED || "").trim().toLowerCase())
  ? process.env.PUBLIC_LAST_PLAYED.trim().toLowerCase()
  : "month";

const OUT_DIR = path.join(DATA_DIR, "public-site");
const PUBLIC_DIR = path.join(__dirname, "..", "public");
const ASSETS = ["style.css", "common.js", "games.js", "favicon.svg", "apple-touch-icon.png"];
const EXT = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif", "image/avif": "avif" };

// Cloudflare serves these headers with every file (the _headers file is not published itself).
const HEADERS = `/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
  Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'
`;

const pick = (obj, keys) => Object.fromEntries(keys.filter((k) => obj[k] !== undefined).map((k) => [k, obj[k]]));

const GAME_FIELDS = ["id", "name", "year", "edition", "bgg_id", "min_players", "max_players", "playing_time",
  "min_age", "rating", "weight", "categories", "mechanics", "types", "designers"];

function lastPlayed(date) {
  if (!date || LAST_PLAYED === "off") return null;
  return LAST_PLAYED === "day" ? String(date).slice(0, 10) : String(date).slice(0, 7);
}

/**
 * Everything that goes into the site: [{ rel, data }] for files written here,
 * [{ rel, src, stat }] for cover pictures linked from the cover cache.
 */
async function collect({ games, game, cover }) {
  const files = [];
  const html = fs.readFileSync(path.join(PUBLIC_DIR, "games.html"), "utf8");
  if (!html.includes("<body>")) throw new Error("games.html has no plain <body> tag to mark as the static site");
  files.push({ rel: "index.html", data: html.replace("<body>", "<body data-static>") });
  for (const a of ASSETS) files.push({ rel: `assets/${a}`, data: fs.readFileSync(path.join(PUBLIC_DIR, "assets", a)) });
  for (const icon of ["favicon.svg", "apple-touch-icon.png"]) {
    files.push({ rel: icon, data: fs.readFileSync(path.join(PUBLIC_DIR, "assets", icon)) });
  }
  files.push({ rel: "_headers", data: HEADERS });

  const covers = new Map(); // game id -> cover path in the site
  const list = [];
  for (const g of games()) {
    const c = await cover(g.id).catch(() => null);
    if (c && EXT[c.type]) {
      const rel = `covers/${g.id}.${EXT[c.type]}`;
      const stat = fs.statSync(c.file);
      files.push({ rel, src: c.file, stat: `${stat.size}:${stat.mtimeMs}` });
      covers.set(g.id, rel);
    }
    list.push({
      ...pick(g, GAME_FIELDS),
      created_at: String(g.created_at || "").slice(0, 10), // for "Newest in collection"
      plays: g.plays,
      last_played: lastPlayed(g.last_played),
      cover: covers.get(g.id) || null,
      expansions: g.expansions.map((x) => pick(x, ["id", "name", "year", "edition"])),
    });

    const d = game(g.id);
    if (!d) continue;
    files.push({
      rel: `data/games/${g.id}.json`,
      data: JSON.stringify({
        ...pick(d, [...GAME_FIELDS, "description", "plays", "avg_duration", "timed_plays", "fastest", "longest"]),
        last_played: lastPlayed(d.last_played),
        cover: covers.get(g.id) || null,
        expansions: d.expansions.map((x) => pick(x, ["id", "name", "year", "edition", "plays"])),
      }),
    });
  }
  files.push({ rel: "data/collection.json", data: JSON.stringify(list) });
  return files;
}

function hashOf(files) {
  const h = crypto.createHash("sha256");
  for (const f of [...files].sort((a, b) => a.rel.localeCompare(b.rel))) {
    h.update(f.rel).update("\0").update(f.src ? `cover:${f.stat}` : f.data).update("\0");
  }
  return h.digest("hex").slice(0, 16);
}

function readCurrent() {
  try {
    return fs.readFileSync(path.join(OUT_DIR, "current"), "utf8").trim();
  } catch {
    return "";
  }
}

/** Write a new copy of the site if anything changed. Returns its hash. */
async function exportSite(sources) {
  const files = await collect(sources);
  const hash = hashOf(files);
  const dir = path.join(OUT_DIR, `site-${hash}`);
  const previous = readCurrent();
  if (previous === hash && fs.existsSync(dir)) return hash;

  const tmp = `${dir}.tmp`;
  fs.rmSync(tmp, { recursive: true, force: true });
  for (const f of files) {
    const file = path.join(tmp, f.rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    if (!f.src) {
      fs.writeFileSync(file, f.data);
      continue;
    }
    try {
      fs.linkSync(f.src, file); // same disk: no copy needed, and a replaced cover gets a new file
    } catch {
      fs.copyFileSync(f.src, file);
    }
  }
  fs.rmSync(dir, { recursive: true, force: true });
  fs.renameSync(tmp, dir);
  fs.writeFileSync(path.join(OUT_DIR, "current.tmp"), `${hash}\n`);
  fs.renameSync(path.join(OUT_DIR, "current.tmp"), path.join(OUT_DIR, "current"));

  // Keep the new copy and the one before it; the publisher may still be uploading that one.
  for (const name of fs.readdirSync(OUT_DIR)) {
    if (/^site-/.test(name) && name !== `site-${hash}` && name !== `site-${previous}`) {
      fs.rmSync(path.join(OUT_DIR, name), { recursive: true, force: true });
    }
  }
  console.log(`Public site exported: ${files.length} files (site-${hash})`);
  return hash;
}

function start(sources) {
  if (!ENABLED) return;
  fs.mkdirSync(OUT_DIR, { recursive: true });
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    try {
      await exportSite(sources);
    } catch (err) {
      console.error(`Public site export failed: ${err.message}`);
    } finally {
      running = false;
    }
  };
  run();
  setInterval(run, EVERY_MINUTES * 60 * 1000).unref();
}

module.exports = { start, exportSite, OUT_DIR };
