// Runs what the extension does with an empty environment, like Raycast (no PATH, no USER),
// on the real index and the real Claude login. Run via `npm test` (uses env -i).
import assert from "node:assert/strict";
import { askClaude } from "../src/lib/ask.ts";
import { resolveClaude } from "../src/lib/claude.ts";
import { parseQuery } from "../src/lib/query.ts";
import { discoverSources } from "../src/lib/sources.ts";
import { search, stats, syncAll } from "../src/lib/store.ts";

assert.equal(process.env.PATH, undefined, "run me under env -i");
console.log(`node ${process.version}`);

const sources = discoverSources();
assert.ok(sources.length > 0, "no browsers found");
assert.ok(!sources.some((s) => s.historyPath.includes(".agent-browser")), "agent browser must be skipped");
console.log(`ok sources: ${sources.map((s) => s.label).join(", ")}`);

let t0 = Date.now();
const res = syncAll();
console.log(`ok sync in ${Date.now() - t0} ms: ${res.map((r) => `${r.id}=${r.status}`).join(" ")}`);
const st = stats();
assert.ok(st.pages > 100, "index looks empty");
console.log(`ok index: ${st.pages} pages, ${st.searches} searches, ${st.visits} visits`);

for (const q of ["github", "billing 2830", "yesterday", "site:github pull last week", "november"]) {
  t0 = performance.now();
  const hits = search(parseQuery(q), { limit: 120 });
  const ms = performance.now() - t0;
  assert.ok(ms < 150, `"${q}" took ${ms} ms`);
  console.log(`ok search "${q}": ${hits.length} in ${ms.toFixed(1)} ms → ${hits[0]?.title.slice(0, 50) ?? "-"}`);
}

console.log(`ok claude: ${resolveClaude()}`);
if (!process.argv.includes("--no-ask")) {
  t0 = Date.now();
  const r = await askClaude("the github pull request about moving shared secrets to CDK", { model: "haiku" });
  assert.ok(r.matches.length > 0, "Claude found nothing");
  console.log(`ok ask claude: ${r.matches.length} picks from ${r.candidates} in ${Date.now() - t0} ms → ${r.matches[0].page.title.slice(0, 60)} (${r.matches[0].why})`);
}
console.log("\nenv test passed");
