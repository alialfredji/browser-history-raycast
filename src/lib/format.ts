import type { Page } from "./types.ts";

const DAY = 86_400_000;
const pad = (n: number) => String(n).padStart(2, "0");
const startOfDay = (t: number) => {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};

export function daysAgo(t: number, now = Date.now()): number {
  return Math.round((startOfDay(now) - startOfDay(t)) / DAY);
}

export const hhmm = (t: number) => {
  const d = new Date(t);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

/** Short label for the list: "15:42", "Yesterday", "Mon", "24 Nov", "3 Mar 2025". */
export function shortWhen(t: number, now = Date.now()): string {
  const n = daysAgo(t, now);
  const d = new Date(t);
  if (n <= 0) return hhmm(t);
  if (n === 1) return "Yesterday";
  if (n < 7) return d.toLocaleDateString("en-GB", { weekday: "short" });
  if (d.getFullYear() === new Date(now).getFullYear()) {
    return d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  }
  // Older years: "Nov '24" fits the narrow column next to the preview.
  return `${d.toLocaleDateString("en-GB", { month: "short" })} '${String(d.getFullYear()).slice(2)}`;
}

/** Long label for details: "Today 15:42", "Mon 7 Dec 09:10", "3 Mar 2025 20:02". */
export function longWhen(t: number, now = Date.now()): string {
  const n = daysAgo(t, now);
  const d = new Date(t);
  if (n <= 0) return `Today ${hhmm(t)}`;
  if (n === 1) return `Yesterday ${hhmm(t)}`;
  const sameYear = d.getFullYear() === new Date(now).getFullYear();
  const date = d.toLocaleDateString("en-GB", {
    weekday: n < 7 ? "short" : undefined,
    day: "numeric",
    month: "short",
    ...(sameYear ? {} : { year: "numeric" }),
  });
  return `${date} ${hhmm(t)}`;
}

export const isoMinute = (t: number) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${hhmm(t)}`;
};

export type SectionName = "Today" | "Yesterday" | "Last 7 Days" | "This Month" | "Earlier";

export function sectionOf(t: number, now = Date.now()): SectionName {
  const n = daysAgo(t, now);
  if (n <= 0) return "Today";
  if (n === 1) return "Yesterday";
  if (n < 7) return "Last 7 Days";
  if (n < 31) return "This Month";
  return "Earlier";
}

export function groupByDay(pages: Page[], now = Date.now()): { name: SectionName; pages: Page[] }[] {
  const out: { name: SectionName; pages: Page[] }[] = [];
  for (const p of pages) {
    const name = sectionOf(p.rangeLastAt ?? p.lastAt, now);
    let g = out.find((x) => x.name === name);
    if (!g) out.push((g = { name, pages: [] }));
    g.pages.push(p);
  }
  return out;
}

export const plural = (n: number, one: string, many = one + "s") =>
  `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

export const markdownLink = (p: Pick<Page, "title" | "url">) =>
  `[${p.title.replace(/([[\]])/g, "\\$1")}](${p.url.replace(/\)/g, "%29")})`;

export function escapeMd(s: string): string {
  return s.replace(/([\\`*_{}[\]<>#|])/g, "\\$1");
}
