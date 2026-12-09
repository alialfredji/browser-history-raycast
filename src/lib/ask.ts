import type { DatabaseSync } from "node:sqlite";
import { askOnce } from "./claude.ts";
import { meaningfulWords, parseQuery } from "./query.ts";
import { openIndex, search } from "./store.ts";
import type { Page } from "./types.ts";

export interface AskMatch {
  page: Page;
  why: string;
}

export interface AskResult {
  matches: AskMatch[];
  candidates: number;
  ms: number;
}

/**
 * The pages Claude gets to choose from: anything sharing a word with the description
 * (in the time range, if one was said), topped up with recent pages.
 */
export function askCandidates(
  description: string,
  opts: { now?: number; limit?: number; showNoise?: boolean } = {},
  db: DatabaseSync = openIndex(),
): Page[] {
  const now = opts.now ?? Date.now();
  const limit = opts.limit ?? 250;
  const parsed = parseQuery(description, now);
  const words = meaningfulWords([...parsed.words, parsed.site ?? ""].join(" "));
  const base = { ...parsed, words: [], site: undefined };
  const seen = new Set<number>();
  const out: Page[] = [];
  const add = (ps: Page[]) => {
    for (const p of ps) {
      if (out.length >= limit) return;
      if (!seen.has(p.id)) {
        seen.add(p.id);
        out.push(p);
      }
    }
  };
  if (words.length) add(search({ ...base, words }, { any: true, limit, showNoise: opts.showNoise, now }, db));
  if (out.length < limit)
    add(search(base, { limit: Math.max(60, limit - out.length), showNoise: opts.showNoise, now }, db));
  return out;
}

const day = (t: number) => new Date(t).toISOString().slice(0, 10);

export const ASK_SYSTEM =
  "You find web pages in a person's own browser history. You get their description and a numbered list of pages they visited. " +
  "Pick the pages that best fit the description, best first. Judge by meaning, not exact words. " +
  'Reply with JSON only, no prose: {"matches":[{"id":<number>,"why":"<under 12 words>"}]}. ' +
  'At most 8 matches. If nothing fits, reply {"matches":[]}. Never invent ids.';

export function buildPrompt(description: string, candidates: Page[], now = Date.now()): string {
  const lines = candidates.map((p) => {
    const what = p.kind === "search" ? `searched ${p.engine ?? ""} for: ${p.query}` : p.title.slice(0, 160);
    return `${p.id} | ${day(p.lastAt)} | ${p.visits} visits | ${p.host} | ${what}`;
  });
  return `Today is ${day(now)}.\n\nDescription: ${description}\n\nPages (id | last visit | visits | site | title):\n${lines.join("\n")}`;
}

export function parseAnswer(text: string, candidates: Page[]): AskMatch[] {
  const byId = new Map(candidates.map((p) => [p.id, p]));
  const json = text.match(/\{[\s\S]*\}/)?.[0];
  if (!json) return [];
  let data: { matches?: { id?: unknown; why?: unknown }[] };
  try {
    data = JSON.parse(json);
  } catch {
    return [];
  }
  const out: AskMatch[] = [];
  for (const m of data.matches ?? []) {
    const page = byId.get(Number(m.id));
    if (page && !out.some((x) => x.page.id === page.id)) out.push({ page, why: String(m.why ?? "").slice(0, 120) });
  }
  return out;
}

export async function askClaude(
  description: string,
  opts: { model?: string; claudePath?: string; now?: number; showNoise?: boolean } = {},
  db: DatabaseSync = openIndex(),
): Promise<AskResult> {
  const t0 = Date.now();
  const candidates = askCandidates(description, { now: opts.now, showNoise: opts.showNoise }, db);
  if (!candidates.length) return { matches: [], candidates: 0, ms: Date.now() - t0 };
  const answer = await askOnce(buildPrompt(description, candidates, opts.now), {
    model: opts.model,
    claudePath: opts.claudePath,
    system: ASK_SYSTEM,
  });
  return { matches: parseAnswer(answer, candidates), candidates: candidates.length, ms: Date.now() - t0 };
}
