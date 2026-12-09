import { getPreferenceValues } from "@raycast/api";
import { targetsFor, type OpenTarget } from "./lib/open.ts";
import { discoverSources } from "./lib/sources.ts";
import type { Source } from "./lib/types.ts";

interface Raw {
  arcOpensIn?: string;
  showNoise?: boolean;
  askModel?: string;
  claudePath?: string;
}

export interface Prefs {
  arcOpensIn: "chrome" | "arc";
  showNoise: boolean;
  askModel: string;
  claudePath: string;
}

export function prefs(): Prefs {
  const p = getPreferenceValues<Raw>();
  return {
    arcOpensIn: p.arcOpensIn === "arc" ? "arc" : "chrome",
    showNoise: Boolean(p.showNoise),
    askModel: p.askModel?.trim() || "haiku",
    claudePath: p.claudePath?.trim() ?? "",
  };
}

let cache: { sources: Source[]; targets: OpenTarget[] } | undefined;

/** Browsers and profiles on this Mac, read once per command run. */
export function browsers(): { sources: Source[]; targets: OpenTarget[] } {
  if (!cache) {
    const sources = discoverSources();
    cache = { sources, targets: targetsFor(sources) };
  }
  return cache;
}
