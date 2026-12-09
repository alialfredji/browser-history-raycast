export type BrowserKind = "chrome" | "arc" | "brave" | "edge" | "vivaldi" | "dia" | "safari";

/** One browser profile whose history we read. */
export interface Source {
  /** Stable id, e.g. "chrome:Default", "arc:Profile 3", "safari". */
  id: string;
  browser: BrowserKind;
  /** Chromium profile folder ("Default", "Profile 2"); empty for Safari. */
  profileDir: string;
  /** Name the person gave the profile ("Personal", "IKEA"); empty for Safari. */
  profileName: string;
  /** "Chrome · IKEA", "Safari". */
  label: string;
  historyPath: string;
  faviconsPath?: string;
  appPath: string;
  format: "chromium" | "safari";
}

export type PageKind = "page" | "search";

export interface Page {
  id: number;
  url: string;
  title: string;
  host: string;
  kind: PageKind;
  /** Search text, for kind "search". */
  query: string | null;
  /** "Google", "YouTube", … for kind "search". */
  engine: string | null;
  visits: number;
  typed: number;
  firstAt: number;
  lastAt: number;
  noise: boolean;
  /** Source ids that have this page, most recent first. */
  sources: string[];
  /** Last visit inside the time filter, when one is set. */
  rangeLastAt?: number;
  score?: number;
}

export interface Visit {
  at: number;
  sourceId: string;
  url: string;
}

export interface SourceStatus {
  id: string;
  label: string;
  browser: BrowserKind;
  pages: number;
  syncedAt: number | null;
  status: "ok" | "no-access" | "missing" | "error" | "unchanged";
  error?: string;
  added?: number;
}

export interface TimeRange {
  from: number;
  to: number;
  label: string;
}

export interface ParsedQuery {
  words: string[];
  excludes: string[];
  site?: string;
  range?: TimeRange;
  /** Human labels for the filters that were pulled out ("yesterday", "site: github"). */
  filters: string[];
}
