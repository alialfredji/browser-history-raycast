// Pure-logic and index tests on fake browser files. Run: npm test
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

const tmp = mkdtempSync(join(tmpdir(), "bh-test-"));
process.env.BH_DATA_DIR = join(tmp, "data");

const { normalizeUrl, cleanTitle } = await import("../src/lib/normalize.ts");
const { parseQuery, meaningfulWords } = await import("../src/lib/query.ts");
const { rank, textScore } = await import("../src/lib/rank.ts");
const { openArgs, defaultTarget } = await import("../src/lib/open.ts");
const { parseAnswer, buildPrompt, askCandidates } = await import("../src/lib/ask.ts");
const store = await import("../src/lib/store.ts");
const { shortWhen, sectionOf, markdownLink } = await import("../src/lib/format.ts");
type Page = import("../src/lib/types.ts").Page;
type Source = import("../src/lib/types.ts").Source;

let n = 0;
const t = (name: string, fn: () => void) => {
  fn();
  n++;
  console.log(`ok ${name}`);
};

// ------------------------------------------------------------ normalize
t("drops unread counts in front of titles", () => {
  assert.equal(cleanTitle("(371) Raycast for Developers - YouTube"), "Raycast for Developers - YouTube");
  assert.equal(cleanTitle("(99+) Feed | LinkedIn"), "Feed | LinkedIn");
  assert.equal(cleanTitle("Inbox (8) - Gmail"), "Inbox (8) - Gmail");
});
t("strips tracking tags and #part, keeps the page", () => {
  const a = normalizeUrl("https://www.raycast.com/?utm_source=x&gad_source=1#pricing")!;
  const b = normalizeUrl("https://raycast.com/")!;
  assert.equal(a.key, b.key);
  assert.equal(a.url, "https://www.raycast.com/");
  assert.equal(normalizeUrl("https://claude.ai/artifact/abc?via=auto_preview")!.key, "claude.ai/artifact/abc");
});
t("keeps real query params and hash routes", () => {
  assert.equal(normalizeUrl("https://x.com/watch?v=1")!.key, "x.com/watch?v=1");
  const a = normalizeUrl("https://app.dev/#/lesson/1")!;
  const b = normalizeUrl("https://app.dev/#/lesson/2")!;
  assert.notEqual(a.key, b.key);
});
t("trailing slash and http vs https", () => {
  assert.equal(normalizeUrl("https://a.com/docs/")!.key, normalizeUrl("https://a.com/docs")!.key);
  assert.notEqual(normalizeUrl("http://a.com/x")!.key, normalizeUrl("https://a.com/x")!.key);
});
t("google and youtube searches become search rows", () => {
  const g = normalizeUrl("https://www.google.com/search?q=sqlite+fts5&sca_esv=123&ei=abc")!;
  assert.equal(g.kind, "search");
  assert.equal(g.query, "sqlite fts5");
  assert.equal(g.engine, "Google");
  assert.equal(g.key, normalizeUrl("https://www.google.se/search?q=SQLite%20FTS5")!.key.replace("google", "google"));
  const y = normalizeUrl("https://www.youtube.com/results?search_query=raycast+react")!;
  assert.equal(y.engine, "YouTube");
});
t("logins, oauth and redirects are noise", () => {
  for (const u of [
    "https://accounts.google.com/v3/signin/identifier",
    "https://login.microsoftonline.com/common/oauth2/authorize",
    "https://app.example.com/oauth/callback?code=1",
    "https://www.google.com/url?q=https://x.com",
    "https://abc.frame.claudeusercontent.com/_f/1",
    "https://www.raycast.com/users/sign_in",
  ]) {
    assert.equal(normalizeUrl(u)!.noise, true, u);
  }
  assert.equal(normalizeUrl("https://github.com/alialfredji/x/pull/3")!.noise, false);
  assert.equal(normalizeUrl("https://developers.cloudflare.com/auth/")!.noise, false);
});
t("skips browser-internal links", () => {
  for (const u of ["chrome://settings", "about:blank", "chrome-extension://x/y.html", "javascript:void(0)", "not a url"]) {
    assert.equal(normalizeUrl(u), null, u);
  }
});

// ------------------------------------------------------------ query
const NOW = new Date(2026, 11, 9, 16, 0).getTime(); // Wed 9 Dec 2026
const day = (y: number, m: number, d: number) => new Date(y, m, d).getTime();
t("plain words", () => {
  const q = parseQuery("billing 2830", NOW);
  assert.deepEqual(q.words, ["billing", "2830"]);
  assert.equal(q.range, undefined);
});
t("yesterday, today, igår", () => {
  const y = parseQuery("pull yesterday", NOW);
  assert.deepEqual(y.words, ["pull"]);
  assert.equal(y.range!.from, day(2026, 11, 8));
  assert.equal(y.range!.to, day(2026, 11, 9));
  assert.equal(parseQuery("igår", NOW).range!.label, "yesterday");
  assert.equal(parseQuery("today github", NOW).range!.from, day(2026, 11, 9));
});
t("this week and last week (Monday start)", () => {
  assert.equal(parseQuery("this week", NOW).range!.from, day(2026, 11, 7));
  const lw = parseQuery("pr last week", NOW);
  assert.equal(lw.range!.from, day(2026, 10, 30));
  assert.equal(lw.range!.to, day(2026, 11, 7));
  assert.deepEqual(lw.words, ["pr"]);
});
t("last N days", () => {
  const q = parseQuery("docs last 3 days", NOW);
  assert.equal(q.range!.from, day(2026, 11, 7));
  assert.deepEqual(q.words, ["docs"]);
});
t("month names pick the latest one in the past", () => {
  assert.equal(parseQuery("november", NOW).range!.from, day(2026, 10, 1));
  assert.equal(parseQuery("december", NOW).range!.from, day(2026, 11, 1));
  assert.equal(parseQuery("agents january", NOW).range!.from, day(2026, 0, 1));
  assert.equal(parseQuery("oktober", NOW).range!.from, day(2026, 9, 1));
});
t("month + year, year alone, short month only next to a year", () => {
  const a = parseQuery("nov 2025 shopify", NOW);
  assert.equal(a.range!.from, day(2025, 10, 1));
  assert.deepEqual(a.words, ["shopify"]);
  const y = parseQuery("agents 2025", NOW);
  assert.equal(y.range!.from, day(2025, 0, 1));
  assert.equal(y.range!.to, day(2026, 0, 1));
  assert.deepEqual(parseQuery("jan mar", NOW).words, ["jan", "mar"]);
  assert.equal(parseQuery("pr 2830", NOW).range, undefined, "numbers that aren't years stay words");
  assert.equal(parseQuery("pr 2045", NOW).range, undefined, "future years stay words");
});
t("site: and excluded words", () => {
  const q = parseQuery("pull site:https://www.github.com/foo -linkedin", NOW);
  assert.equal(q.site, "github.com");
  assert.deepEqual(q.excludes, ["linkedin"]);
  assert.deepEqual(q.words, ["pull"]);
  assert.ok(q.filters.includes("site: github.com"));
});
t("meaningful words drop filler", () => {
  assert.deepEqual(meaningfulWords("the article about agent memory I read last month"), ["agent", "memory"]);
});

// ------------------------------------------------------------ rank
const page = (o: Partial<Page>): Page => ({
  id: 1,
  url: "https://example.com/",
  title: "",
  host: "example.com",
  kind: "page",
  query: null,
  engine: null,
  visits: 1,
  typed: 0,
  firstAt: NOW,
  lastAt: NOW,
  noise: false,
  sources: [],
  ...o,
});
t("title match beats link-only match", () => {
  const a = page({ id: 1, title: "Raycast API: List", url: "https://developers.raycast.com/api/list" });
  const b = page({ id: 2, title: "Something else", url: "https://x.com/raycast-list" });
  assert.ok(textScore(a, ["rayc", "list"]).score > textScore(b, ["rayc", "list"]).score);
  assert.equal(rank([b, a], ["rayc", "list"], { now: NOW })[0].id, 1);
});
t("often used and recent pages rank higher on equal text", () => {
  const old = page({ id: 1, title: "Docs", lastAt: NOW - 200 * 864e5, visits: 1 });
  const fav = page({ id: 2, title: "Docs", lastAt: NOW - 864e5, visits: 40, typed: 5 });
  assert.equal(rank([old, fav], ["docs"], { now: NOW })[0].id, 2);
});

// ------------------------------------------------------------ open
const targets = [
  { id: "chrome:Default", title: "Chrome · Personal", browser: "chrome" as const, appPath: "/A/Chrome.app", profileDir: "Default" },
  { id: "chrome:Profile 2", title: "Chrome · Work", browser: "chrome" as const, appPath: "/A/Chrome.app", profileDir: "Profile 2" },
  { id: "arc", title: "Arc", browser: "arc" as const, appPath: "/A/Arc.app" },
  { id: "safari", title: "Safari", browser: "safari" as const, appPath: "/A/Safari.app" },
];
t("Enter opens in the profile it came from", () => {
  assert.equal(defaultTarget({ sources: ["chrome:Profile 2"] }, targets, { arcOpensIn: "chrome" })!.title, "Chrome · Work");
  assert.equal(defaultTarget({ sources: ["safari"] }, targets, { arcOpensIn: "chrome" })!.id, "safari");
});
t("Arc pages open in Chrome unless set to Arc", () => {
  assert.equal(defaultTarget({ sources: ["arc:Default"] }, targets, { arcOpensIn: "chrome" })!.id, "chrome:Default");
  assert.equal(defaultTarget({ sources: ["arc:Profile 3"] }, targets, { arcOpensIn: "arc" })!.id, "arc");
});
t("open arguments", () => {
  assert.deepEqual(openArgs("https://a.com", targets[1]), ["-na", "/A/Chrome.app", "--args", "--profile-directory=Profile 2", "https://a.com"]);
  assert.deepEqual(openArgs("https://a.com", targets[3]), ["-a", "/A/Safari.app", "https://a.com"]);
});

// ------------------------------------------------------------ format
t("time labels and sections", () => {
  assert.equal(shortWhen(new Date(2026, 11, 9, 15, 42).getTime(), NOW), "15:42");
  assert.equal(shortWhen(new Date(2026, 11, 8, 9, 0).getTime(), NOW), "Yesterday");
  assert.equal(sectionOf(new Date(2026, 11, 3).getTime(), NOW), "Last 7 Days");
  assert.equal(sectionOf(new Date(2025, 1, 3).getTime(), NOW), "Earlier");
  assert.equal(shortWhen(new Date(2024, 10, 29).getTime(), NOW), "Nov '24");
  assert.equal(markdownLink({ title: "A [b]", url: "https://x.com/(y)" }), "[A \\[b\\]](https://x.com/(y%29)");
});

// ------------------------------------------------------------ ask
t("Claude's answer: JSON in prose, unknown ids dropped, no repeats", () => {
  const cands = [page({ id: 7, title: "Agent memory" }), page({ id: 9, title: "Other" })];
  const m = parseAnswer('Sure:\n```json\n{"matches":[{"id":7,"why":"about memory"},{"id":7},{"id":123}]}\n```', cands);
  assert.equal(m.length, 1);
  assert.equal(m[0].page.id, 7);
  assert.deepEqual(parseAnswer("no json here", cands), []);
  assert.ok(buildPrompt("memory", cands, NOW).includes("7 | 2026-12-09"));
});

// ------------------------------------------------------------ index on fake browser files
function fakeChrome(path: string, rows: { id: number; url: string; title: string; t: number; typed?: number }[]) {
  mkdirSync(join(path, ".."), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(`CREATE TABLE urls(id INTEGER PRIMARY KEY, url TEXT, title TEXT, visit_count INT, typed_count INT, last_visit_time INT);
           CREATE TABLE visits(id INTEGER PRIMARY KEY, url INT, visit_time INT, transition INT)`);
  const u = db.prepare("INSERT INTO urls VALUES (?, ?, ?, 1, ?, ?)");
  const v = db.prepare("INSERT INTO visits VALUES (?, ?, ?, 0)");
  for (const r of rows) {
    const chromeT = (r.t + 11644473600000) * 1000;
    u.run(r.id, r.url, r.title, r.typed ?? 0, chromeT);
    v.run(r.id, r.id, chromeT);
  }
  db.close();
}
function fakeSafari(path: string, rows: { id: number; url: string; title: string; t: number }[]) {
  const db = new DatabaseSync(path);
  db.exec(`CREATE TABLE history_items(id INTEGER PRIMARY KEY, url TEXT);
           CREATE TABLE history_visits(id INTEGER PRIMARY KEY, history_item INT, visit_time REAL, title TEXT, redirect_destination INT)`);
  for (const r of rows) {
    db.prepare("INSERT INTO history_items VALUES (?, ?)").run(r.id, r.url);
    db.prepare("INSERT INTO history_visits VALUES (?, ?, ?, ?, NULL)").run(r.id, r.id, r.t / 1000 - 978307200, r.title);
  }
  db.close();
}

const chromeFile = join(tmp, "Chrome/Default/History");
const workFile = join(tmp, "Chrome/Profile 2/History");
const safariFile = join(tmp, "Safari/History.db");
mkdirSync(join(tmp, "Safari"), { recursive: true });
const H = 3_600_000;
fakeChrome(chromeFile, [
  { id: 1, url: "https://developers.raycast.com/api-reference/user-interface/list", title: "List | Raycast API", t: NOW - 1 * H, typed: 1 },
  { id: 2, url: "https://www.google.com/search?q=sqlite+fts5+trigram", title: "sqlite fts5 trigram - Google Search", t: NOW - 2 * H },
  { id: 3, url: "https://accounts.google.com/signin", title: "Sign in", t: NOW - 2 * H },
  { id: 4, url: "https://claude.ai/artifact/abc?via=auto_preview", title: "Convos for Raycast", t: NOW - 26 * H },
  { id: 5, url: "https://claude.ai/artifact/abc#now", title: "Convos for Raycast", t: NOW - 3 * H },
]);
fakeChrome(workFile, [
  { id: 1, url: "https://github.com/acme/billing/pull/2830", title: "PROJ-123: move SharedSecrets · Pull Request #2830", t: NOW - 25 * H },
]);
fakeSafari(safariFile, [
  { id: 1, url: "https://claude.ai/artifact/abc", title: "Convos for Raycast", t: NOW - 30 * H },
  { id: 2, url: "https://www.anthropic.com/engineering/building-effective-agents", title: "Building effective agents", t: day(2025, 9, 2) },
]);
const src = (id: string, label: string, historyPath: string, format: "chromium" | "safari"): Source => ({
  id,
  browser: id.startsWith("safari") ? "safari" : "chrome",
  profileDir: id.split(":")[1] ?? "",
  profileName: label,
  label,
  historyPath,
  appPath: "/x",
  format,
});
const SOURCES = [
  src("chrome:Default", "Chrome · Personal", chromeFile, "chromium"),
  src("chrome:Profile 2", "Chrome · Work", workFile, "chromium"),
  src("safari", "Safari", safariFile, "safari"),
];

t("sync reads every source", () => {
  const res = store.syncAll({ sources: SOURCES });
  assert.deepEqual(
    res.map((r) => r.status),
    ["ok", "ok", "ok"],
  );
  assert.equal(res[0].added, 5);
});
t("second sync with no change is a no-op", () => {
  const res = store.syncAll({ sources: SOURCES });
  assert.ok(res.every((r) => r.status === "unchanged"));
});
t("same page in three links and two browsers is one row", () => {
  const hits = store.search(parseQuery("convos", NOW), { now: NOW });
  assert.equal(hits.length, 1);
  assert.equal(hits[0].visits, 3);
  assert.deepEqual(new Set(hits[0].sources), new Set(["chrome:Default", "safari"]));
});
t("part words in any order", () => {
  assert.equal(store.search(parseQuery("list rayc", NOW), { now: NOW })[0].title, "List | Raycast API");
  assert.equal(store.search(parseQuery("billing 2830", NOW), { now: NOW })[0].sources[0], "chrome:Profile 2");
});
t("noise hidden unless asked", () => {
  assert.equal(store.search(parseQuery("sign", NOW), { now: NOW }).length, 0);
  assert.equal(store.search(parseQuery("sign", NOW), { now: NOW, showNoise: true }).length, 1);
});
t("google search is a search row", () => {
  const s = store.search(parseQuery("trigram", NOW), { now: NOW });
  assert.equal(s[0].kind, "search");
  assert.equal(s[0].query, "sqlite fts5 trigram");
});
t("time words filter by visits in the range", () => {
  const y = store.search(parseQuery("yesterday", NOW), { now: NOW });
  assert.ok(y.some((p) => p.title.includes("PROJ-123")));
  assert.ok(y.some((p) => p.title === "Convos for Raycast"));
  assert.ok(!y.some((p) => p.title.startsWith("List")));
  assert.equal(store.search(parseQuery("agents 2025", NOW), { now: NOW })[0].title, "Building effective agents");
});
t("profile and browser filters", () => {
  assert.equal(store.search(parseQuery("", NOW), { sourceId: "chrome:Profile 2" }).length, 1);
  assert.equal(store.search(parseQuery("", NOW), { browser: "safari" }).length, 2);
});
t("site filter and excluded words", () => {
  assert.equal(store.search(parseQuery("site:github", NOW), {}).length, 1);
  assert.equal(store.search(parseQuery("raycast -list", NOW), {}).every((p) => !p.title.includes("List")), true);
});
t("hide a site, forget a page", () => {
  store.hideHost("github.com");
  assert.equal(store.search(parseQuery("billing", NOW), {}).length, 0);
  store.unhideHost("github.com");
  const p = store.search(parseQuery("billing", NOW), {})[0];
  store.forgetPage(p.id);
  assert.equal(store.search(parseQuery("billing", NOW), {}).length, 0);
});
t("new visits are picked up incrementally", () => {
  const db = new DatabaseSync(chromeFile);
  const tt = (NOW + 11644473600000) * 1000;
  db.prepare("INSERT INTO urls VALUES (6, 'https://nodejs.org/api/sqlite.html', 'SQLite | Node.js', 1, 0, ?)").run(tt);
  db.prepare("INSERT INTO visits VALUES (6, 6, ?, 0)").run(tt);
  db.close();
  const res = store.syncAll({ sources: SOURCES.slice(0, 1), force: true });
  assert.equal(res[0].added, 1);
  assert.equal(store.search(parseQuery("node sqlite", NOW), {})[0].host, "nodejs.org");
});
t("visits of a page", () => {
  const p = store.search(parseQuery("convos", NOW), {})[0];
  assert.equal(store.visitsOf(p.id).length, 3);
});
t("ask candidates: any word, topped up with recent pages", () => {
  const c = askCandidates("that thing about effective agents", { now: NOW, limit: 50 });
  assert.equal(c[0].title, "Building effective agents");
  assert.ok(c.length >= 4);
});
t("locked file reports no-access, keeps old rows", () => {
  const locked = { ...SOURCES[2], historyPath: "/var/root/History.db" };
  const [r] = store.syncAll({ sources: [locked], force: true });
  assert.ok(r.status === "no-access" || r.status === "missing");
  assert.equal(store.search(parseQuery("", NOW), { browser: "safari" }).length, 2);
});

rmSync(tmp, { recursive: true, force: true });
console.log(`\n${n} tests passed`);
