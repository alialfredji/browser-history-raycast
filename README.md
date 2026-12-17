# Browser History for Raycast

Search every page you visited in Chrome, Arc, Brave and Safari, every profile, in one Raycast list.
Enter opens it in the browser and profile it came from.
When typing doesn't find it, ask Claude to find it from a description.
The same index works from the terminal as `bh`, so Claude Code can search your history too.

Everything stays on your Mac. Only "Ask Claude" sends titles and sites of up to 250 likely pages to Claude, through your local `claude` login.

## Quick start

Needs macOS, [Raycast](https://raycast.com) and Node.js 22.18 or newer. "Ask Claude" also needs the `claude` CLI, logged in.

```bash
git clone https://github.com/alialfredji/browser-history-raycast.git
cd browser-history-raycast
npm install
npm run install:local  # build into Raycast
npm run install:cli    # link bh into ~/.local/bin
```

Then open Raycast and run **Search Browser History**.

## Commands

- **Search Browser History**: the list. Empty search shows Today, Yesterday, Last 7 Days, This Month, Earlier.
- **Refresh Browser History**: the background job. Runs by itself every 15 minutes; you never need to open it.
  Search already reads new visits each time it opens. The background run keeps the index current for `bh` and Claude Code,
  and it is the only way Safari pages reach `bh` (the terminal can't read Safari). Turn it off in Raycast settings if you don't care about that.

| Key | Action |
|---|---|
| `↵` | Open in the browser and profile it came from (Arc pages: Chrome Personal, see preferences) |
| `⌘O` | Open in another browser or profile |
| `⌘↵` | Ask Claude to find it (uses what you typed as the description) |
| `⌘⇧C` / `⌘⇧M` / `⌘⇧.` | Copy link / Markdown link / title |
| `⌘Y` | Every visit to the page |
| `⌘D` | Everything from this site |
| `⌃X` | Hide this site from results (undo in Hidden Sites) |
| `⌃⇧X` | Forget this page (the browser keeps its own copy) |

## Ask Claude

- Default model: Haiku (about 2 to 5 s). Change it in the extension preferences ("Ask Claude Model": Haiku, Sonnet, Opus).
- On Claude's results, ⌘K → "Ask Again with Sonnet / Opus" tries a stronger model once, or "Change Default Model…".
- Terminal: `bh ask "…" --model sonnet`.
- Runs your local `claude` CLI (your Claude login, no API key).

## Search

- Part words, any order: `rayc list`, `pr 2830`.
- Time words: `today`, `yesterday`, `this week`, `last week`, `this month`, `last month`, `last 3 days`, `2 weeks ago`, `november`, `nov 2025`, `2025`. Swedish: `idag`, `igår`, `förra veckan`.
- `site:github`, `-word` to leave out.
- Ranked like the address bar: match quality, then visits, typed-by-hand, and recency.
- One row per page: `#part` and tracking tags (utm, fbclid, gclid, via…) are merged; the same page in several browsers shows all of them.
- Login, OAuth, redirect and embedded-frame pages are hidden (preference to show them).
- Google, YouTube, DuckDuckGo, Bing, Perplexity and Kagi searches show as "Your Searches".

## Terminal and Claude Code: `bh`

```bash
bh search pr 2830
bh search pull request yesterday site:github
bh search --any agent memory last month -n 30
bh ask "the youtube video about the best raycast extensions"
bh visits 16282
bh sources
bh --help
```

Installed at `~/.local/bin/bh` (symlink to `bin/bh`, runs `src/cli.ts` with Node's built-in TypeScript).
Claude Code skill: `skill/browser-history/SKILL.md`, linked into `~/.agents/skills` and `~/.claude/skills`.

## How it works

```
Raycast extension / bh CLI
   │ search (SQLite FTS5 trigram, ~1 to 40 ms)
   ▼
~/.local/share/browser-history/index.db   (+ icons/ from the browsers' own icon cache)
   │ sync: copy each History file (APFS clone), read only visits newer than the last one
   ▼
Chrome, Arc, Brave, Edge, Vivaldi, Dia profiles (from "Local State")  and  ~/Library/Safari/History.db
```

- Uses `node:sqlite` (built into Raycast's Node 22 and Node 26). No native modules.
- The index keeps visits after a browser drops them (Chrome keeps about 90 days).
- First build: about 6 s for ~60,000 pages and ~245,000 visits. Refresh with no change: under 50 ms.
- Skipped on purpose: the agent Brave in `~/.agent-browser`.
- Safari needs Full Disk Access for the app reading it. Raycast has it; the terminal doesn't, so `bh` keeps the Safari rows Raycast wrote.

## Develop

```bash
npm install
npm test               # 35 unit tests on fake browser files + real index and Claude under env -i
npm run lint
npm run install:local  # build into Raycast
npm run install:cli    # link bh into ~/.local/bin
npm run dev            # hot reload while editing
```

`npm test` runs the env test under your `node`. To match Raycast exactly:

```bash
env -i HOME="$HOME" "$HOME/Library/Application Support/com.raycast.macos/NodeJS/runtime/22.22.2/bin/node" --no-warnings --experimental-strip-types scripts/env-test.ts
```

Icon: `swift scripts/make-icon.swift assets/icon.png`. Plan and mockup: [docs/PLAN.md](docs/PLAN.md), `docs/mockup/index.html`.
