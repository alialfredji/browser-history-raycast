// bh: search your browser history from the terminal (and from Claude Code).
// Same index as the Raycast extension: ~/.local/share/browser-history/index.db
import { askClaude } from "./lib/ask.ts";
import { isoMinute, plural } from "./lib/format.ts";
import { defaultTarget, openIn, targetsFor } from "./lib/open.ts";
import { parseQuery } from "./lib/query.ts";
import { discoverSources } from "./lib/sources.ts";
import {
  findPageByUrl,
  getPage,
  hiddenHosts,
  hideHost,
  isEmpty,
  lastSyncedAt,
  search,
  sourceStatuses,
  stats,
  syncAll,
  unhideHost,
  visitsOf,
} from "./lib/store.ts";
import type { Page } from "./lib/types.ts";

const HELP = `bh: search browser history (Chrome, Arc, Brave, Safari; every profile)

Usage:
  bh search <words…>      Every word must match (title, link or site). Part words work: "rayc".
  bh search --any <words…> Any word may match; pages matching more words rank first.
  bh recent               Most recent pages.
  bh ask "<description>"  Ask Claude to find a page you describe in words (uses claude -p).
  bh visits <id|url>      Every visit to one page, with time and browser.
  bh open <id>            Open a page in the browser and profile it came from.
  bh sync [--force]       Read new history from every browser now.
  bh sources              Browsers and profiles in the index.
  bh hide <site> | bh unhide <site> | bh hidden

Filters inside the search words:
  today, yesterday, this week, last week, this month, last month, last 3 days, 2 weeks ago,
  november, nov 2025, 2025, site:github, -word (leave out)

Options:
  --json          Machine-readable output.
  --limit N       How many results (default 15).
  --browser X     chrome | arc | brave | safari, or a profile id like "chrome:Profile 2".
  --noise         Include login, redirect and OAuth pages (hidden by default).
  --no-sync       Don't refresh the index first (it refreshes if older than 5 minutes).

Examples:
  bh search billing 2830
  bh search pull request yesterday site:github
  bh search --any vector database postgres --limit 30
  bh ask "the article about agent memory I read last month"
`;

interface Flags {
  json: boolean;
  limit: number;
  browser?: string;
  noise: boolean;
  sync: boolean;
  any: boolean;
  force: boolean;
  model?: string;
  rest: string[];
}

function parseFlags(argv: string[]): Flags {
  const f: Flags = { json: false, limit: 15, noise: false, sync: true, any: false, force: false, rest: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--json") f.json = true;
    else if (a === "--limit" || a === "-n") f.limit = Math.max(1, Number(argv[++i]) || 15);
    else if (a === "--browser" || a === "-b") f.browser = argv[++i];
    else if (a === "--noise") f.noise = true;
    else if (a === "--no-sync") f.sync = false;
    else if (a === "--any") f.any = true;
    else if (a === "--force") f.force = true;
    else if (a === "--model") f.model = argv[++i];
    else f.rest.push(a);
  }
  return f;
}

const labels = () => new Map(sourceStatuses().map((s) => [s.id, s.label]));

function toJson(p: Page, names: Map<string, string>) {
  return {
    id: p.id,
    title: p.title,
    url: p.url,
    site: p.host,
    kind: p.kind,
    ...(p.kind === "search" ? { searched: p.query, engine: p.engine } : {}),
    lastVisit: new Date(p.rangeLastAt ?? p.lastAt).toISOString(),
    firstVisit: new Date(p.firstAt).toISOString(),
    visits: p.visits,
    typed: p.typed,
    browsers: p.sources.map((s) => names.get(s) ?? s),
  };
}

function printPages(pages: Page[], f: Flags, header?: string) {
  const names = labels();
  if (f.json) {
    console.log(
      JSON.stringify(
        pages.map((p) => toJson(p, names)),
        null,
        2,
      ),
    );
    return;
  }
  if (header) console.log(header);
  if (!pages.length) {
    console.log('No matches. Try fewer or shorter words, --any, or: bh ask "<describe it>"');
    return;
  }
  for (const p of pages) {
    const title = p.kind === "search" ? `Searched ${p.engine}: ${p.query}` : p.title;
    const where = p.sources.map((s) => names.get(s) ?? s).join(", ");
    console.log(`[${p.id}] ${title}`);
    console.log(`     ${p.url}`);
    console.log(`     ${isoMinute(p.rangeLastAt ?? p.lastAt)} · ${plural(p.visits, "visit")} · ${where}`);
  }
}

function maybeSync(f: Flags) {
  if (!f.sync && !isEmpty()) return;
  if (!f.force && Date.now() - lastSyncedAt() < 5 * 60_000 && !isEmpty()) return;
  syncAll({ force: f.force });
}

async function main() {
  const [cmd = "help", ...argv] = process.argv.slice(2);
  const f = parseFlags(argv);
  const text = f.rest.join(" ");

  switch (cmd) {
    case "search":
    case "s": {
      maybeSync(f);
      const q = parseQuery(text);
      const pages = search(q, {
        browser: f.browser?.includes(":") ? undefined : f.browser,
        sourceId: f.browser?.includes(":") ? f.browser : undefined,
        showNoise: f.noise,
        limit: f.limit,
        any: f.any,
      });
      printPages(pages, f, f.json ? undefined : q.filters.length ? `Filters: ${q.filters.join(" · ")}\n` : undefined);
      return;
    }
    case "recent": {
      maybeSync(f);
      printPages(search(parseQuery(text), { limit: f.limit, showNoise: f.noise, browser: f.browser }), f);
      return;
    }
    case "ask": {
      if (!text) throw new Error('Describe the page: bh ask "the youtube video about raycast extensions"');
      maybeSync(f);
      const r = await askClaude(text, { model: f.model, showNoise: f.noise });
      if (f.json) {
        const names = labels();
        console.log(
          JSON.stringify(
            r.matches.map((m) => ({ ...toJson(m.page, names), why: m.why })),
            null,
            2,
          ),
        );
        return;
      }
      console.log(`Claude looked at ${r.candidates} pages in ${(r.ms / 1000).toFixed(1)} s.\n`);
      if (!r.matches.length) console.log("Claude found nothing that fits.");
      for (const m of r.matches) {
        printPages([m.page], { ...f, json: false });
        console.log(`     why: ${m.why}`);
      }
      return;
    }
    case "visits": {
      const page = /^\d+$/.test(text) ? getPage(Number(text)) : findPageByUrl(text);
      if (!page) throw new Error(`No page ${text} in the index.`);
      const names = labels();
      const visits = visitsOf(page.id, f.limit * 10);
      if (f.json) {
        console.log(
          JSON.stringify(
            {
              page: toJson(page, names),
              visits: visits.map((v) => ({
                at: new Date(v.at).toISOString(),
                browser: names.get(v.sourceId) ?? v.sourceId,
              })),
            },
            null,
            2,
          ),
        );
        return;
      }
      console.log(`${page.title}\n${page.url}\n${plural(page.visits, "visit")}\n`);
      for (const v of visits) console.log(`  ${isoMinute(v.at)}  ${names.get(v.sourceId) ?? v.sourceId}`);
      return;
    }
    case "open": {
      const page = getPage(Number(text));
      if (!page) throw new Error(`No page ${text}.`);
      const t = defaultTarget(page, targetsFor(discoverSources()), { arcOpensIn: "chrome" });
      await openIn(page.url, t);
      console.log(`Opened in ${t?.title ?? "default browser"}: ${page.url}`);
      return;
    }
    case "sync": {
      const t0 = Date.now();
      const res = syncAll({ force: f.force });
      if (f.json) return void console.log(JSON.stringify(res, null, 2));
      for (const s of res) {
        const note =
          s.status === "no-access"
            ? "needs Full Disk Access for this app (System Settings → Privacy & Security). Raycast reads it."
            : s.status === "error"
              ? `error: ${s.error}`
              : s.status === "unchanged"
                ? "no change"
                : `+${s.added ?? 0} visits`;
        console.log(`${s.label.padEnd(30)} ${String(s.pages).padStart(7)} pages   ${note}`);
      }
      const st = stats();
      console.log(
        `\n${plural(st.pages, "page")}, ${plural(st.searches, "search", "searches")}, ${plural(st.visits, "visit")} in ${Date.now() - t0} ms`,
      );
      return;
    }
    case "sources": {
      const rows = sourceStatuses();
      if (f.json) return void console.log(JSON.stringify(rows, null, 2));
      for (const s of rows)
        console.log(`${s.id.padEnd(22)} ${s.label.padEnd(30)} ${String(s.pages).padStart(7)} pages  ${s.status}`);
      return;
    }
    case "hide":
      hideHost(text.toLowerCase());
      console.log(`Hidden: ${text}`);
      return;
    case "unhide":
      unhideHost(text.toLowerCase());
      console.log(`Shown again: ${text}`);
      return;
    case "hidden":
      console.log(hiddenHosts().join("\n") || "Nothing hidden.");
      return;
    case "help":
    case "--help":
    case "-h":
      console.log(HELP);
      return;
    default:
      // `bh billing 2830` = search
      process.argv.splice(2, 0, "search");
      return main();
  }
}

main().catch((e) => {
  console.error(`bh: ${(e as Error).message}`);
  process.exit(1);
});
