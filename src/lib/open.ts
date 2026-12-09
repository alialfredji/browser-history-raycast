import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { BROWSER_NAMES } from "./sources.ts";
import type { BrowserKind, Page, Source } from "./types.ts";

/** A place a link can open: a Chrome or Brave profile, Arc, Safari. */
export interface OpenTarget {
  id: string;
  title: string;
  browser: BrowserKind;
  appPath: string;
  /** Chromium profile folder, when the browser supports picking one. */
  profileDir?: string;
}

/** Browsers whose profile can be chosen from the command line. Arc and Dia use spaces instead. */
const PROFILE_FLAG = new Set<BrowserKind>(["chrome", "brave", "edge", "vivaldi"]);

export function targetsFor(sources: Source[]): OpenTarget[] {
  const out: OpenTarget[] = [];
  const seenApp = new Set<string>();
  for (const s of sources) {
    if (!existsSync(s.appPath)) continue;
    if (PROFILE_FLAG.has(s.browser)) {
      out.push({ id: s.id, title: s.label, browser: s.browser, appPath: s.appPath, profileDir: s.profileDir });
    } else if (!seenApp.has(s.appPath)) {
      seenApp.add(s.appPath);
      out.push({
        id: s.browser === "safari" ? "safari" : s.browser,
        title: BROWSER_NAMES[s.browser],
        browser: s.browser,
        appPath: s.appPath,
      });
    }
  }
  return out;
}

export interface OpenPrefs {
  /** Where pages from Arc open: "chrome" = Chrome's first profile, "arc" = Arc itself. */
  arcOpensIn: "chrome" | "arc";
}

/** Where Enter sends a page: the browser and profile it was last visited in. */
export function defaultTarget(
  page: Pick<Page, "sources">,
  targets: OpenTarget[],
  prefs: OpenPrefs,
): OpenTarget | undefined {
  const byId = new Map(targets.map((t) => [t.id, t]));
  for (const sid of page.sources) {
    const browser = sid.split(":")[0] as BrowserKind;
    if (browser === "arc" && prefs.arcOpensIn === "chrome") {
      const chrome = byId.get("chrome:Default") ?? targets.find((t) => t.browser === "chrome");
      if (chrome) return chrome;
    }
    const exact = byId.get(sid) ?? byId.get(browser);
    if (exact) return exact;
  }
  return targets.find((t) => t.id === "chrome:Default") ?? targets[0];
}

/** Arguments for /usr/bin/open. */
export function openArgs(url: string, t: OpenTarget): string[] {
  if (t.profileDir && PROFILE_FLAG.has(t.browser)) {
    return ["-na", t.appPath, "--args", `--profile-directory=${t.profileDir}`, url];
  }
  return ["-a", t.appPath, url];
}

export function openIn(url: string, t?: OpenTarget): Promise<void> {
  const args = t ? openArgs(url, t) : [url];
  return new Promise((resolve, reject) =>
    execFile("/usr/bin/open", args, { timeout: 10_000 }, (err) => (err ? reject(err) : resolve())),
  );
}
