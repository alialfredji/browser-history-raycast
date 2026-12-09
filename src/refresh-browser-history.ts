import { environment, LaunchType, showHUD } from "@raycast/api";
import { plural } from "./lib/format.ts";
import { stats, syncAll } from "./lib/store.ts";

/** Runs every 15 minutes in the background, so the search window opens on a fresh index. */
export default async function Command() {
  const res = syncAll();
  if (environment.launchType === LaunchType.UserInitiated) {
    const added = res.reduce((n, s) => n + (s.added ?? 0), 0);
    const locked = res.some((s) => s.status === "no-access");
    const st = stats();
    await showHUD(
      `${plural(added, "new visit")} · ${plural(st.pages, "page")} indexed${locked ? " · Safari needs Full Disk Access" : ""}`,
    );
  }
}
