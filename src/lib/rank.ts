import type { Page } from "./types.ts";

const DAY = 86_400_000;

const wordStart = (hay: string, w: string) => {
  let i = hay.indexOf(w);
  while (i >= 0) {
    if (i === 0 || /[^\p{L}\p{N}]/u.test(hay[i - 1])) return true;
    i = hay.indexOf(w, i + 1);
  }
  return false;
};

/** How well the words match: title beats site beats link; start of a word beats the middle. */
export function textScore(p: Pick<Page, "title" | "url" | "host">, words: string[]): { score: number; hits: number } {
  const title = p.title.toLowerCase();
  const host = p.host.toLowerCase();
  const url = p.url.toLowerCase();
  let score = 0;
  let hits = 0;
  for (const w of words) {
    let s = 0;
    if (wordStart(title, w)) s = 3;
    else if (title.includes(w)) s = 2;
    if (wordStart(host, w)) s = Math.max(s, 2.5);
    else if (host.includes(w)) s = Math.max(s, 1.5);
    if (!s && url.includes(w)) s = 1;
    if (s) hits++;
    score += s;
  }
  if (words.length && title.startsWith(words[0])) score += 1;
  if (words.length && host.startsWith(words.join(""))) score += 1.5;
  return { score, hits };
}

/** How much you use the page: visits, typed by hand, and how recent. Same idea as the address bar. */
export function usageScore(p: Pick<Page, "visits" | "typed" | "lastAt" | "rangeLastAt">, now = Date.now()): number {
  const last = p.rangeLastAt ?? p.lastAt;
  const ageDays = Math.max(0, (now - last) / DAY);
  const visits = Math.log2(1 + p.visits) * 1.4;
  const typed = p.typed > 0 ? 1.5 + Math.log2(1 + p.typed) : 0;
  const recent = 5 * Math.exp(-ageDays / 7) + 2.5 * Math.exp(-ageDays / 60);
  return visits + typed + recent;
}

export function rank(pages: Page[], words: string[], opts: { now?: number; any?: boolean } = {}): Page[] {
  const now = opts.now ?? Date.now();
  for (const p of pages) {
    const t = textScore(p, words);
    // In "any word" mode, pages matching more of the words go first.
    p.score = t.score * 4 + (opts.any ? t.hits * 6 : 0) + usageScore(p, now) - (p.kind === "search" ? 1 : 0);
  }
  return pages.sort((a, b) => (b.score ?? 0) - (a.score ?? 0) || b.lastAt - a.lastAt);
}
