import {
  constants,
  copyFileSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { cleanTitle, fallbackTitle, normalizeUrl } from "./normalize.ts";
import { faviconDir, indexPath } from "./paths.ts";
import { rank } from "./rank.ts";
import { discoverSources } from "./sources.ts";
import type { Page, ParsedQuery, Source, SourceStatus, Visit } from "./types.ts";

const SCHEMA = `
PRAGMA journal_mode = WAL;
CREATE TABLE IF NOT EXISTS pages (
  id INTEGER PRIMARY KEY,
  key TEXT NOT NULL UNIQUE,
  url TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  host TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL DEFAULT 'page',
  query TEXT,
  engine TEXT,
  path TEXT NOT NULL DEFAULT '',
  noise INTEGER NOT NULL DEFAULT 0,
  visits INTEGER NOT NULL DEFAULT 0,
  typed INTEGER NOT NULL DEFAULT 0,
  first_at INTEGER NOT NULL DEFAULT 0,
  last_at INTEGER NOT NULL DEFAULT 0,
  forgotten INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS pages_last ON pages(last_at DESC);
CREATE INDEX IF NOT EXISTS pages_host ON pages(host);
CREATE TABLE IF NOT EXISTS visits (
  source_id TEXT NOT NULL,
  src_id INTEGER NOT NULL,
  page_id INTEGER NOT NULL,
  at INTEGER NOT NULL,
  PRIMARY KEY (source_id, src_id)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS visits_page ON visits(page_id, at);
CREATE INDEX IF NOT EXISTS visits_at ON visits(at);
CREATE TABLE IF NOT EXISTS page_sources (
  page_id INTEGER NOT NULL,
  source_id TEXT NOT NULL,
  last_at INTEGER NOT NULL,
  typed INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (page_id, source_id)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS page_sources_src ON page_sources(source_id, page_id);
CREATE TABLE IF NOT EXISTS sources (
  id TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  browser TEXT NOT NULL,
  cursor INTEGER NOT NULL DEFAULT 0,
  mtime REAL NOT NULL DEFAULT 0,
  fav_mtime REAL NOT NULL DEFAULT 0,
  synced_at INTEGER,
  status TEXT,
  error TEXT
);
CREATE TABLE IF NOT EXISTS hidden_hosts (host TEXT PRIMARY KEY);
CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT);
CREATE VIRTUAL TABLE IF NOT EXISTS pages_fts USING fts5(
  title, host, query, path, content='pages', content_rowid='id', tokenize='trigram remove_diacritics 1'
);
CREATE TRIGGER IF NOT EXISTS pages_ai AFTER INSERT ON pages BEGIN
  INSERT INTO pages_fts(rowid, title, host, query, path) VALUES (new.id, new.title, new.host, new.query, new.path);
END;
CREATE TRIGGER IF NOT EXISTS pages_ad AFTER DELETE ON pages BEGIN
  INSERT INTO pages_fts(pages_fts, rowid, title, host, query, path) VALUES ('delete', old.id, old.title, old.host, old.query, old.path);
END;
CREATE TRIGGER IF NOT EXISTS pages_au AFTER UPDATE OF title, path ON pages
  WHEN old.title IS NOT new.title OR old.path IS NOT new.path BEGIN
  INSERT INTO pages_fts(pages_fts, rowid, title, host, query, path) VALUES ('delete', old.id, old.title, old.host, old.query, old.path);
  INSERT INTO pages_fts(rowid, title, host, query, path) VALUES (new.id, new.title, new.host, new.query, new.path);
END;
`;

let shared: DatabaseSync | undefined;

export function openIndex(path = indexPath()): DatabaseSync {
  if (shared && path === indexPath()) return shared;
  const db = new DatabaseSync(path);
  db.exec("PRAGMA busy_timeout = 8000; PRAGMA cache_size = -65536; PRAGMA synchronous = NORMAL;");
  db.exec(SCHEMA);
  cleanOldTitles(db);
  if (path === indexPath()) shared = db;
  return db;
}

// One-time: strip unread counts like "(12) " from titles saved before cleanTitle existed.
function cleanOldTitles(db: DatabaseSync): void {
  if (db.prepare("SELECT 1 FROM meta WHERE k = 'titles_clean'").get()) return;
  const rows = db.prepare("SELECT id, title FROM pages WHERE title GLOB '([0-9]*) *'").all() as {
    id: number;
    title: string;
  }[];
  const set = db.prepare("UPDATE pages SET title = ? WHERE id = ?");
  db.exec("BEGIN");
  for (const r of rows) set.run(cleanTitle(r.title), r.id);
  db.prepare("INSERT OR REPLACE INTO meta(k, v) VALUES ('titles_clean', 1)").run();
  db.exec("COMMIT");
}

type Row = Record<string, unknown>;

// ---------------------------------------------------------------- sync

/** The part of a link worth searching: path and hash route, decoded, no query string. Keeps the index small. */
export function searchPath(url: string): string {
  try {
    const u = new URL(url);
    let p = u.pathname;
    try {
      p = decodeURIComponent(p);
    } catch {
      // keep it encoded
    }
    return (p + (u.hash.startsWith("#/") ? " " + u.hash : "")).slice(0, 300);
  } catch {
    return "";
  }
}

/** Copy a browser's history file (and its journal) so the browser's lock doesn't matter. */
function snapshot(path: string, dir: string): string {
  const name = path.split("/").pop()!;
  const dst = join(dir, name);
  copyFileSync(path, dst, constants.COPYFILE_FICLONE);
  for (const ext of ["-journal", "-wal", "-shm"]) {
    if (existsSync(path + ext)) {
      try {
        copyFileSync(path + ext, dst + ext, constants.COPYFILE_FICLONE);
      } catch {
        // A journal that vanished mid-copy is fine.
      }
    }
  }
  return dst;
}

function mtimeOf(path: string): number {
  let m = 0;
  for (const p of [path, path + "-journal", path + "-wal"]) {
    try {
      m = Math.max(m, statSync(p).mtimeMs);
    } catch {
      // missing is fine
    }
  }
  return m;
}

interface RawVisit {
  vid: number;
  t: number;
  url: string;
  title: string;
  typed: number;
}

const CHROMIUM_VISITS = `
SELECT v.id AS vid, (v.visit_time / 1000 - 11644473600000) AS t, u.url AS url, COALESCE(u.title, '') AS title, u.typed_count AS typed
FROM visits v JOIN urls u ON u.id = v.url
WHERE v.id > ? AND (v.transition & 255) NOT IN (3, 4)
ORDER BY v.id`;

const SAFARI_VISITS = `
SELECT v.id AS vid, CAST((v.visit_time + 978307200) * 1000 AS INTEGER) AS t, i.url AS url, COALESCE(v.title, '') AS title, 0 AS typed
FROM history_visits v JOIN history_items i ON i.id = v.history_item
WHERE v.id > ? AND v.redirect_destination IS NULL
ORDER BY v.id`;

export interface SyncOptions {
  /** Read every source even if its file did not change. */
  force?: boolean;
  /** Only these source ids. */
  only?: string[];
  sources?: Source[];
  db?: DatabaseSync;
}

/** Reads new visits from every browser into the index. Fast when nothing changed. */
export function syncAll(opts: SyncOptions = {}): SourceStatus[] {
  const db = opts.db ?? openIndex();
  const sources = (opts.sources ?? discoverSources()).filter((s) => !opts.only || opts.only.includes(s.id));
  const out: SourceStatus[] = [];
  for (const s of sources) out.push(syncSource(db, s, !!opts.force));
  db.prepare("INSERT OR REPLACE INTO meta(k, v) VALUES ('synced_at', ?)").run(String(Date.now()));
  if (out.reduce((n, s) => n + (s.added ?? 0), 0) > 5000) {
    try {
      db.exec("PRAGMA wal_checkpoint(TRUNCATE);");
    } catch {
      // another reader holds it; SQLite checkpoints later
    }
  }
  return out;
}

export function syncSource(db: DatabaseSync, s: Source, force = false): SourceStatus {
  const prev = db.prepare("SELECT cursor, mtime, fav_mtime FROM sources WHERE id = ?").get(s.id) as Row | undefined;
  db.prepare(
    "INSERT INTO sources(id, label, browser) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET label = excluded.label",
  ).run(s.id, s.label, s.browser);
  const base: SourceStatus = {
    id: s.id,
    label: s.label,
    browser: s.browser,
    pages: 0,
    syncedAt: Date.now(),
    status: "ok",
  };
  const setStatus = (status: SourceStatus["status"], error?: string) =>
    db
      .prepare("UPDATE sources SET status = ?, error = ?, synced_at = ? WHERE id = ?")
      .run(status, error ?? null, Date.now(), s.id);

  if (!existsSync(s.historyPath)) {
    setStatus("missing");
    return { ...base, status: "missing" };
  }
  const mtime = mtimeOf(s.historyPath);
  let cursor = Number(prev?.cursor ?? 0);
  if (!force && prev && Number(prev.mtime) === mtime && cursor > 0) {
    setStatus("ok");
    return { ...base, status: "unchanged", pages: pageCount(db, s.id) };
  }

  const dir = mkdtempSync(join(tmpdir(), "bh-"));
  let added = 0;
  try {
    let copy: string;
    try {
      copy = snapshot(s.historyPath, dir);
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      const status = code === "EPERM" || code === "EACCES" ? "no-access" : "error";
      // The terminal often lacks access that Raycast has: don't mark a working source as locked.
      if (!(status === "no-access" && cursor > 0)) setStatus(status, String((e as Error).message));
      return { ...base, status, error: (e as Error).message, pages: pageCount(db, s.id) };
    }
    const src = new DatabaseSync(copy);
    try {
      src.exec("PRAGMA query_only = 1;");
      const maxId = Number(
        (
          src
            .prepare(s.format === "safari" ? "SELECT MAX(id) m FROM history_visits" : "SELECT MAX(id) m FROM visits")
            .get() as Row
        )?.m ?? 0,
      );
      if (maxId < cursor) cursor = 0; // history was cleared or the profile reset
      const rows = src
        .prepare(s.format === "safari" ? SAFARI_VISITS : CHROMIUM_VISITS)
        .all(cursor) as unknown as RawVisit[];
      added = ingest(db, s, rows);
      cursor = Math.max(cursor, maxId);
    } finally {
      src.close();
    }
    db.prepare("UPDATE sources SET cursor = ?, mtime = ? WHERE id = ?").run(cursor, mtime, s.id);
    setStatus("ok");
    if (s.faviconsPath && existsSync(s.faviconsPath)) {
      const fm = mtimeOf(s.faviconsPath);
      if (force || Number(prev?.fav_mtime ?? 0) !== fm) {
        try {
          extractFavicons(s.faviconsPath, dir);
          db.prepare("UPDATE sources SET fav_mtime = ? WHERE id = ?").run(fm, s.id);
        } catch {
          // Icons are a nice-to-have.
        }
      }
    }
  } catch (e) {
    setStatus("error", String((e as Error).message));
    return { ...base, status: "error", error: (e as Error).message, pages: pageCount(db, s.id) };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  return { ...base, added, pages: pageCount(db, s.id) };
}

function ingest(db: DatabaseSync, s: Source, rows: RawVisit[]): number {
  if (!rows.length) return 0;
  const upsert = db.prepare(`
    INSERT INTO pages(key, url, title, host, kind, query, engine, noise, typed, first_at, last_at, path)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET
      title = CASE WHEN excluded.title <> '' AND (excluded.last_at >= pages.last_at OR pages.title = '') THEN excluded.title ELSE pages.title END,
      url = CASE WHEN excluded.last_at >= pages.last_at THEN excluded.url ELSE pages.url END,
      path = CASE WHEN excluded.last_at >= pages.last_at THEN excluded.path ELSE pages.path END,
      typed = MAX(pages.typed, excluded.typed)
    RETURNING id`);
  const visit = db.prepare("INSERT OR IGNORE INTO visits(source_id, src_id, page_id, at) VALUES (?, ?, ?, ?)");
  const ps = db.prepare(`
    INSERT INTO page_sources(page_id, source_id, last_at, typed) VALUES (?, ?, ?, ?)
    ON CONFLICT(page_id, source_id) DO UPDATE SET last_at = MAX(page_sources.last_at, excluded.last_at), typed = MAX(page_sources.typed, excluded.typed)`);
  // One upsert per page (latest title wins), then one insert per visit.
  const groups = new Map<
    string,
    { n: NonNullable<ReturnType<typeof normalizeUrl>>; last: RawVisit; typed: number; visits: RawVisit[] }
  >();
  for (const r of rows) {
    if (!Number.isFinite(r.t) || r.t <= 0) continue;
    const n = normalizeUrl(r.url);
    if (!n) continue;
    const g = groups.get(n.key);
    if (!g) groups.set(n.key, { n, last: r, typed: r.typed || 0, visits: [r] });
    else {
      g.visits.push(r);
      if (r.t >= g.last.t) g.last = r.title ? r : { ...r, title: g.last.title };
      g.typed = Math.max(g.typed, r.typed || 0);
    }
  }
  let added = 0;
  db.exec("BEGIN");
  try {
    db.exec("CREATE TEMP TABLE IF NOT EXISTS touched(id INTEGER PRIMARY KEY); DELETE FROM touched;");
    const touch = db.prepare("INSERT OR IGNORE INTO touched(id) VALUES (?)");
    for (const { n, last, typed, visits } of groups.values()) {
      const title = cleanTitle(n.kind === "search" ? n.query! : last.title || "").slice(0, 500);
      const first = visits[0].t;
      const id = Number(
        (
          upsert.get(
            n.key,
            n.url,
            title,
            n.host,
            n.kind,
            n.query,
            n.engine,
            n.noise ? 1 : 0,
            typed,
            first,
            last.t,
            searchPath(n.url),
          ) as Row
        ).id,
      );
      for (const v of visits) if (visit.run(s.id, v.vid, id, v.t).changes) added++;
      ps.run(id, s.id, last.t, typed);
      touch.run(id);
    }
    db.exec(`
      UPDATE pages SET visits = a.c, first_at = a.mn, last_at = a.mx
      FROM (SELECT page_id, COUNT(*) c, MIN(at) mn, MAX(at) mx FROM visits WHERE page_id IN (SELECT id FROM touched) GROUP BY page_id) a
      WHERE pages.id = a.page_id;
      DELETE FROM touched;`);
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
  return added;
}

/** Saves one small PNG per site from the browser's own icon cache. Nothing is fetched from the web. */
function extractFavicons(faviconsPath: string, dir: string) {
  const copy = snapshot(faviconsPath, dir);
  const out = faviconDir();
  const have = new Set(readdirSync(out));
  const src = new DatabaseSync(copy);
  try {
    const stmt = src.prepare(`
      SELECT m.page_url AS url, f.url AS icon, b.image_data AS png, b.width AS w
      FROM icon_mapping m JOIN favicons f ON f.id = m.icon_id JOIN favicon_bitmaps b ON b.icon_id = m.icon_id
      WHERE b.width BETWEEN 16 AND 64 AND b.image_data IS NOT NULL`);
    // Per site, pick the icon most of its pages use. Skip dark-mode and status variants
    // (a GitHub pull request with failing checks shows a red X).
    const perHost = new Map<string, Map<string, { count: number; png: Uint8Array; w: number }>>();
    for (const r of stmt.iterate() as Iterable<Row>) {
      let host: string;
      try {
        host = new URL(String(r.url)).hostname.toLowerCase().replace(/^www\./, "");
      } catch {
        continue;
      }
      if (!host || have.has(`${host}.png`)) continue;
      const png = r.png as Uint8Array;
      if (png[0] !== 0x89 || png[1] !== 0x50) continue; // PNG only: Raycast shows them directly
      const icon = String(r.icon);
      let icons = perHost.get(host);
      if (!icons) perHost.set(host, (icons = new Map()));
      const cur = icons.get(icon);
      const w = Number(r.w);
      if (!cur) icons.set(icon, { count: 1, png, w });
      else {
        cur.count++;
        if (Math.abs(w - 32) < Math.abs(cur.w - 32)) Object.assign(cur, { png, w });
      }
    }
    for (const [host, icons] of perHost) {
      let best: { score: number; png: Uint8Array } | undefined;
      for (const [icon, v] of icons) {
        const name = icon.toLowerCase();
        const score =
          v.count *
          (/dark/.test(name) ? 0.2 : 1) *
          (/(success|failure|pending|skipped|error|unread|badge)/.test(name) ? 0.05 : 1);
        if (!best || score > best.score) best = { score, png: v.png };
      }
      if (best) writeFileSync(join(out, `${host}.png`), best.png);
    }
  } finally {
    src.close();
  }
}

export function faviconFor(host: string): string | undefined {
  const p = join(faviconDir(), `${host}.png`);
  return existsSync(p) ? p : undefined;
}

// ---------------------------------------------------------------- read

function pageCount(db: DatabaseSync, sourceId: string): number {
  return Number(
    (db.prepare("SELECT COUNT(*) c FROM page_sources WHERE source_id = ?").get(sourceId) as Row | undefined)?.c ?? 0,
  );
}

export function sourceStatuses(db = openIndex()): SourceStatus[] {
  const rows = db
    .prepare(
      `SELECT s.id, s.label, s.browser, s.synced_at, s.status, s.error,
         (SELECT COUNT(*) FROM page_sources p WHERE p.source_id = s.id) AS pages
       FROM sources s ORDER BY pages DESC`,
    )
    .all() as Row[];
  return rows.map((r) => ({
    id: String(r.id),
    label: String(r.label),
    browser: r.browser as SourceStatus["browser"],
    pages: Number(r.pages),
    syncedAt: r.synced_at == null ? null : Number(r.synced_at),
    status: (r.status ?? "ok") as SourceStatus["status"],
    error: r.error ? String(r.error) : undefined,
  }));
}

export function lastSyncedAt(db = openIndex()): number {
  return Number((db.prepare("SELECT v FROM meta WHERE k = 'synced_at'").get() as Row | undefined)?.v ?? 0);
}

export function isEmpty(db = openIndex()): boolean {
  return !db.prepare("SELECT 1 FROM pages LIMIT 1").get();
}

function toPage(r: Row, sources: Map<number, string[]>): Page {
  const id = Number(r.id);
  const url = String(r.url);
  const host = String(r.host);
  return {
    id,
    url,
    title: String(r.title) || fallbackTitle(url, host),
    host,
    kind: r.kind === "search" ? "search" : "page",
    query: r.query == null ? null : String(r.query),
    engine: r.engine == null ? null : String(r.engine),
    visits: Number(r.visits),
    typed: Number(r.typed),
    firstAt: Number(r.first_at),
    lastAt: Number(r.last_at),
    noise: !!r.noise,
    sources: sources.get(id) ?? [],
    rangeLastAt: r.range_last == null ? undefined : Number(r.range_last),
  };
}

function sourcesFor(db: DatabaseSync, ids: number[]): Map<number, string[]> {
  const map = new Map<number, string[]>();
  if (!ids.length) return map;
  for (let i = 0; i < ids.length; i += 500) {
    const chunk = ids.slice(i, i + 500);
    const rows = db
      .prepare(
        `SELECT page_id, source_id FROM page_sources WHERE page_id IN (${chunk.map(() => "?").join(",")}) ORDER BY last_at DESC`,
      )
      .all(...chunk) as Row[];
    for (const r of rows) {
      const k = Number(r.page_id);
      if (!map.has(k)) map.set(k, []);
      map.get(k)!.push(String(r.source_id));
    }
  }
  return map;
}

const ftsPhrase = (w: string) => `"${w.replace(/"/g, '""')}"`;

export interface SearchOptions {
  sourceId?: string;
  /** Match browsers by kind, e.g. "chrome" covers every Chrome profile. */
  browser?: string;
  showNoise?: boolean;
  limit?: number;
  /** Any word instead of every word (loose descriptions). */
  any?: boolean;
  now?: number;
}

/** Search the index. Empty words = most recent first. */
export function search(q: ParsedQuery, opts: SearchOptions = {}, db = openIndex()): Page[] {
  const where: string[] = ["p.forgotten = 0", "p.host NOT IN (SELECT host FROM hidden_hosts)"];
  const args: (string | number)[] = [];
  const selectExtra: string[] = [];
  const selectArgs: (string | number)[] = [];
  if (!opts.showNoise) where.push("p.noise = 0");

  const long = q.words.filter((w) => [...w].length >= 3);
  const short = q.words.filter((w) => [...w].length < 3);
  if (q.words.length) {
    if (opts.any) {
      const parts: string[] = [];
      if (long.length) {
        parts.push(`p.id IN (SELECT rowid FROM pages_fts WHERE pages_fts MATCH ?)`);
        args.push(long.map(ftsPhrase).join(" OR "));
      }
      for (const w of short) {
        parts.push("(instr(lower(p.title), ?) > 0 OR instr(lower(p.host), ?) > 0)");
        args.push(w, w);
      }
      where.push(`(${parts.join(" OR ")})`);
    } else {
      if (long.length) {
        where.push(`p.id IN (SELECT rowid FROM pages_fts WHERE pages_fts MATCH ?)`);
        args.push(long.map(ftsPhrase).join(" AND "));
      }
      for (const w of short) {
        where.push("(instr(lower(p.title), ?) > 0 OR instr(lower(p.url), ?) > 0)");
        args.push(w, w);
      }
    }
  }
  for (const x of q.excludes) {
    where.push("instr(lower(p.title), ?) = 0 AND instr(lower(p.url), ?) = 0");
    args.push(x, x);
  }
  if (q.site) {
    where.push("instr(p.host, ?) > 0");
    args.push(q.site.toLowerCase());
  }
  if (opts.sourceId) {
    where.push("EXISTS (SELECT 1 FROM page_sources s WHERE s.page_id = p.id AND s.source_id = ?)");
    args.push(opts.sourceId);
  } else if (opts.browser) {
    where.push(
      "EXISTS (SELECT 1 FROM page_sources s WHERE s.page_id = p.id AND (s.source_id = ? OR s.source_id LIKE ?))",
    );
    args.push(opts.browser, `${opts.browser}:%`);
  }
  let order = "p.last_at DESC";
  if (q.range) {
    selectExtra.push("(SELECT MAX(at) FROM visits v WHERE v.page_id = p.id AND v.at >= ? AND v.at < ?) AS range_last");
    selectArgs.push(q.range.from, q.range.to);
    where.push("EXISTS (SELECT 1 FROM visits v WHERE v.page_id = p.id AND v.at >= ? AND v.at < ?)");
    args.push(q.range.from, q.range.to);
    order = "range_last DESC";
  }
  const hasText = q.words.length > 0;
  const cap = hasText ? 4000 : (opts.limit ?? 200);
  const sql = `SELECT p.*${selectExtra.length ? ", " + selectExtra.join(", ") : ""} FROM pages p WHERE ${where.join(
    " AND ",
  )} ORDER BY ${order} LIMIT ${cap}`;
  let rows: Row[];
  try {
    rows = db.prepare(sql).all(...selectArgs, ...args) as Row[];
  } catch (e) {
    // A stray quote or FTS keyword: fall back to plain substring search.
    if (!/fts5|syntax/i.test(String(e))) throw e;
    rows = [];
  }
  let pages = rows.map((r) => toPage(r, new Map()));
  if (hasText) pages = rank(pages, q.words, { now: opts.now, any: opts.any }).slice(0, opts.limit ?? 120);
  const srcs = sourcesFor(
    db,
    pages.map((p) => p.id),
  );
  for (const p of pages) p.sources = srcs.get(p.id) ?? [];
  return pages;
}

export function getPage(id: number, db = openIndex()): Page | undefined {
  const r = db.prepare("SELECT * FROM pages WHERE id = ?").get(id) as Row | undefined;
  if (!r) return undefined;
  return toPage(r, sourcesFor(db, [id]));
}

export function findPageByUrl(url: string, db = openIndex()): Page | undefined {
  const n = normalizeUrl(url);
  if (!n) return undefined;
  const r = db.prepare("SELECT * FROM pages WHERE key = ?").get(n.key) as Row | undefined;
  return r ? toPage(r, sourcesFor(db, [Number(r.id)])) : undefined;
}

export function visitsOf(pageId: number, limit = 200, db = openIndex()): Visit[] {
  const rows = db
    .prepare(
      "SELECT v.at, v.source_id, p.url FROM visits v JOIN pages p ON p.id = v.page_id WHERE v.page_id = ? ORDER BY v.at DESC LIMIT ?",
    )
    .all(pageId, limit) as Row[];
  return rows.map((r) => ({ at: Number(r.at), sourceId: String(r.source_id), url: String(r.url) }));
}

export function hideHost(host: string, db = openIndex()) {
  db.prepare("INSERT OR IGNORE INTO hidden_hosts(host) VALUES (?)").run(host);
}
export function unhideHost(host: string, db = openIndex()) {
  db.prepare("DELETE FROM hidden_hosts WHERE host = ?").run(host);
}
export function hiddenHosts(db = openIndex()): string[] {
  return (db.prepare("SELECT host FROM hidden_hosts ORDER BY host").all() as Row[]).map((r) => String(r.host));
}
/** Removes a page from the index. Browsers keep their own copy. */
export function forgetPage(id: number, db = openIndex()) {
  db.prepare("UPDATE pages SET forgotten = 1 WHERE id = ?").run(id);
}

export function stats(db = openIndex()): { pages: number; visits: number; searches: number } {
  const r = db
    .prepare(
      "SELECT (SELECT COUNT(*) FROM pages WHERE kind='page') pages, (SELECT COUNT(*) FROM pages WHERE kind='search') searches, (SELECT COUNT(*) FROM visits) visits",
    )
    .get() as Row;
  return { pages: Number(r.pages), visits: Number(r.visits), searches: Number(r.searches) };
}
