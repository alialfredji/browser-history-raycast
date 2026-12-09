import { existsSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { appSupport } from "./paths.ts";
import type { BrowserKind, Source } from "./types.ts";

interface ChromiumBrowser {
  browser: BrowserKind;
  name: string;
  /** Folder under ~/Library/Application Support. */
  dir: string;
  appPath: string;
}

export const CHROMIUM_BROWSERS: ChromiumBrowser[] = [
  { browser: "chrome", name: "Chrome", dir: "Google/Chrome", appPath: "/Applications/Google Chrome.app" },
  { browser: "arc", name: "Arc", dir: "Arc/User Data", appPath: "/Applications/Arc.app" },
  { browser: "brave", name: "Brave", dir: "BraveSoftware/Brave-Browser", appPath: "/Applications/Brave Browser.app" },
  { browser: "edge", name: "Edge", dir: "Microsoft Edge", appPath: "/Applications/Microsoft Edge.app" },
  { browser: "vivaldi", name: "Vivaldi", dir: "Vivaldi", appPath: "/Applications/Vivaldi.app" },
  { browser: "dia", name: "Dia", dir: "Dia/User Data", appPath: "/Applications/Dia.app" },
];

export const SAFARI_APP = "/Applications/Safari.app";
export const safariHistoryPath = () => join(homedir(), "Library/Safari/History.db");

export const BROWSER_NAMES: Record<BrowserKind, string> = {
  chrome: "Chrome",
  arc: "Arc",
  brave: "Brave",
  edge: "Edge",
  vivaldi: "Vivaldi",
  dia: "Dia",
  safari: "Safari",
};

/** Browsers driven by agents, never the person's own history. */
const EXCLUDED_ROOTS = [join(homedir(), ".agent-browser")];

function profileNames(root: string): Record<string, string> {
  try {
    const state = JSON.parse(readFileSync(join(root, "Local State"), "utf8"));
    const cache = state?.profile?.info_cache ?? {};
    const out: Record<string, string> = {};
    for (const [dir, info] of Object.entries(cache)) out[dir] = String((info as { name?: string }).name ?? dir);
    return out;
  } catch {
    return {};
  }
}

/** Every browser profile on this Mac that has a history file. */
export function discoverSources(base = appSupport()): Source[] {
  const out: Source[] = [];
  for (const b of CHROMIUM_BROWSERS) {
    const root = join(base, b.dir);
    if (!existsSync(root) || EXCLUDED_ROOTS.some((x) => root.startsWith(x))) continue;
    const names = profileNames(root);
    let dirs: string[] = [];
    try {
      dirs = readdirSync(root).filter((d) => d === "Default" || /^Profile \d+$/.test(d));
    } catch {
      continue;
    }
    for (const dir of dirs.sort(profileOrder)) {
      const historyPath = join(root, dir, "History");
      if (!existsSync(historyPath)) continue;
      const profileName = names[dir] ?? (dir === "Default" ? "Default" : dir);
      out.push({
        id: `${b.browser}:${dir}`,
        browser: b.browser,
        profileDir: dir,
        profileName,
        label: `${b.name} · ${profileName}`,
        historyPath,
        faviconsPath: join(root, dir, "Favicons"),
        appPath: b.appPath,
        format: "chromium",
      });
    }
  }
  const safari = safariHistoryPath();
  if (existsSync(join(homedir(), "Library/Safari"))) {
    out.push({
      id: "safari",
      browser: "safari",
      profileDir: "",
      profileName: "",
      label: "Safari",
      historyPath: safari,
      appPath: SAFARI_APP,
      format: "safari",
    });
  }
  return out;
}

function profileOrder(a: string, b: string): number {
  const n = (s: string) => (s === "Default" ? 0 : Number(s.replace(/\D/g, "")) || 999);
  return n(a) - n(b);
}
