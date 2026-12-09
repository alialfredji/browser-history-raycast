import type { ParsedQuery, TimeRange } from "./types.ts";

const DAY = 86_400_000;

const MONTHS: [string[], number][] = [
  [["january", "januari"], 0],
  [["february", "februari"], 1],
  [["march", "mars"], 2],
  [["april"], 3],
  [["may", "maj"], 4],
  [["june", "juni"], 5],
  [["july", "juli"], 6],
  [["august", "augusti"], 7],
  [["september", "sept"], 8],
  [["october", "oktober"], 9],
  [["november"], 10],
  [["december"], 11],
];
const MONTH_ABBR = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH_LABEL = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

const startOfDay = (t: number) => {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};
const addDays = (t: number, n: number) => {
  const d = new Date(t);
  d.setDate(d.getDate() + n);
  return d.getTime();
};
const startOfWeek = (t: number) => {
  const d = new Date(startOfDay(t));
  const dow = (d.getDay() + 6) % 7; // Monday = 0
  d.setDate(d.getDate() - dow);
  return d.getTime();
};
const monthRange = (year: number, month: number): [number, number] => [
  new Date(year, month, 1).getTime(),
  new Date(year, month + 1, 1).getTime(),
];

interface Rule {
  re: RegExp;
  range: (m: RegExpMatchArray, now: number) => TimeRange | null;
}

const UNIT: Record<string, number> = { day: 1, days: 1, dag: 1, dagar: 1, week: 7, weeks: 7, month: 30, months: 30 };

/** Time words, longest first. Each regex matches whole words inside " <query> ". */
const RULES: Rule[] = [
  {
    re: /\s(?:past|last|senaste)\s(\d{1,3})\s(days?|weeks?|months?|dagar|dag)\s/,
    range: (m, now) => ({
      from: startOfDay(now) - (Number(m[1]) * UNIT[m[2]] - 1) * DAY,
      to: now + 1,
      label: `last ${m[1]} ${m[2]}`,
    }),
  },
  {
    re: /\s(\d{1,3})\s(days?|weeks?|months?)\sago\s/,
    range: (m, now) => {
      const back = Number(m[1]) * UNIT[m[2]];
      const span = UNIT[m[2]] === 1 ? 1 : UNIT[m[2]];
      const from = startOfDay(now) - back * DAY - (span > 1 ? Math.floor(span / 2) * DAY : 0);
      return { from, to: from + span * DAY, label: `${m[1]} ${m[2]} ago` };
    },
  },
  {
    re: /\s(?:last|förra)\s(?:week|veckan)\s/,
    range: (_m, now) => ({ from: startOfWeek(now) - 7 * DAY, to: startOfWeek(now), label: "last week" }),
  },
  {
    re: /\s(?:this|denna|den här)\s(?:week|veckan|vecka)\s/,
    range: (_m, now) => ({ from: startOfWeek(now), to: now + 1, label: "this week" }),
  },
  {
    re: /\s(?:last|förra)\s(?:month|månaden)\s/,
    range: (_m, now) => {
      const d = new Date(now);
      const [from, to] = monthRange(d.getFullYear(), d.getMonth() - 1);
      return { from, to, label: "last month" };
    },
  },
  {
    re: /\s(?:this|denna)\s(?:month|månad)\s/,
    range: (_m, now) => {
      const d = new Date(now);
      return { from: monthRange(d.getFullYear(), d.getMonth())[0], to: now + 1, label: "this month" };
    },
  },
  {
    re: /\s(?:yesterday|igår|igar)\s/,
    range: (_m, now) => ({ from: addDays(startOfDay(now), -1), to: startOfDay(now), label: "yesterday" }),
  },
  { re: /\s(?:today|idag)\s/, range: (_m, now) => ({ from: startOfDay(now), to: now + 1, label: "today" }) },
];

function monthIndex(word: string, withYear: boolean): number | null {
  for (const [names, i] of MONTHS) if (names.includes(word)) return i;
  // Short forms ("nov") only next to a year, so a search for "jan" or "mar" stays a search.
  if (withYear) {
    const i = MONTH_ABBR.indexOf(word);
    if (i >= 0) return i;
  }
  return null;
}

/**
 * Splits what the person typed into search words and filters:
 * time words (yesterday, last week, november, 2025…), site:github, and -excluded words.
 */
export function parseQuery(raw: string, now = Date.now()): ParsedQuery {
  let q = ` ${raw.toLowerCase().replace(/\s+/g, " ").trim()} `;
  const filters: string[] = [];
  let range: TimeRange | undefined;

  for (const rule of RULES) {
    const m = q.match(rule.re);
    if (!m) continue;
    const r = rule.range(m, now);
    if (!r) continue;
    q = q.replace(m[0], " ");
    range = range ?? r;
    filters.push(r.label);
    break;
  }

  // "november", "nov 2025", "2025", "may 2024"
  if (!range) {
    const thisYear = new Date(now).getFullYear();
    const tokens = q.trim().split(" ").filter(Boolean);
    const yearAt = tokens.findIndex((t) => /^20\d\d$/.test(t) && Number(t) <= thisYear && Number(t) >= 2000);
    const year = yearAt >= 0 ? Number(tokens[yearAt]) : null;
    let monthAt = -1;
    let month: number | null = null;
    for (let i = 0; i < tokens.length; i++) {
      const near = year !== null && Math.abs(i - yearAt) === 1;
      const mi = monthIndex(tokens[i], near);
      if (mi !== null) {
        monthAt = i;
        month = mi;
        break;
      }
    }
    if (month !== null) {
      const cur = new Date(now);
      const y = year ?? (month > cur.getMonth() ? cur.getFullYear() - 1 : cur.getFullYear());
      const [from, to] = monthRange(y, month);
      range = { from, to, label: `${MONTH_LABEL[month]}${year ? " " + y : y !== cur.getFullYear() ? " " + y : ""}` };
    } else if (year !== null) {
      range = { from: new Date(year, 0, 1).getTime(), to: new Date(year + 1, 0, 1).getTime(), label: String(year) };
    }
    if (range) {
      const drop = new Set([monthAt, month !== null && year !== null ? yearAt : year !== null ? yearAt : -1]);
      q = ` ${tokens.filter((_, i) => !drop.has(i)).join(" ")} `;
      filters.push(range.label);
    }
  }

  let site: string | undefined;
  const s = q.match(/\s(?:site|in):(\S+)\s/);
  if (s) {
    site = s[1]
      .replace(/^https?:\/\//, "")
      .replace(/^www\./, "")
      .replace(/\/.*$/, "");
    q = q.replace(s[0], " ");
    filters.push(`site: ${site}`);
  }

  const words: string[] = [];
  const excludes: string[] = [];
  for (const t of q.trim().split(" ")) {
    if (!t) continue;
    if (t.length > 1 && t.startsWith("-")) excludes.push(t.slice(1));
    else words.push(t);
  }
  if (excludes.length) filters.push(`without ${excludes.join(", ")}`);
  return { words, excludes, site, range, filters };
}

/** Words for an "any word" search (Ask Claude candidates, `bh search --any`): drops filler words. */
const STOP = new Set(
  "a an the and or but of in on at to for from with by about as is was were be been it its this that these those i me my we our you your he she they them there here what which who where when how why some something thing things one ones page pages site website web link article read saw seen looked look visited visit remember think thought maybe like just also really very find found earlier before ago recently time last week month year day days today yesterday och att det som en ett jag var den har".split(
    " ",
  ),
);

export function meaningfulWords(text: string): string[] {
  const seen = new Set<string>();
  for (const w of text.toLowerCase().split(/[^\p{L}\p{N}.\-_]+/u)) {
    const t = w.replace(/^[.\-_]+|[.\-_]+$/g, "");
    if (t.length >= 2 && !STOP.has(t)) seen.add(t);
  }
  return [...seen];
}
