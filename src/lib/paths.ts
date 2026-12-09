import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

/**
 * Shared by the Raycast extension and the `bh` CLI, so both see the same index.
 * Outside Raycast's own folder on purpose: the terminal can read it without extra permissions.
 */
export function dataDir(): string {
  const dir = process.env.BH_DATA_DIR || join(homedir(), ".local/share/browser-history");
  mkdirSync(dir, { recursive: true });
  return dir;
}

export const indexPath = () => join(dataDir(), "index.db");

export function faviconDir(): string {
  // "icons" (not "favicons"): a new folder name so Raycast drops images it cached from older builds.
  const dir = join(dataDir(), "icons");
  mkdirSync(dir, { recursive: true });
  return dir;
}

export const appSupport = () => join(homedir(), "Library/Application Support");
