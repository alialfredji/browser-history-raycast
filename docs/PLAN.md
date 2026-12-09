# Browser History for Raycast: plan

Status: built 9 Dec 2026, all 3 phases. See README.md. Decisions: Arc in (opens in Chrome Personal), Safari in (Raycast already had Full Disk Access), Ask Claude built now.
Mockup: `docs/mockup/index.html`. Private page: https://claude.ai/artifact/VdCVmt4DCo2NuRHeS53Xwr

## Goal

Search every page you visited, in every browser and profile, from one Raycast window.
Find it in a few letters, even if you only remember part of it.
Press Enter and it opens in the same browser and profile it came from.

## What you get

One Raycast command: **Search Browser History**.

- Type a few letters in any order. `rms 2830` finds "KPS-4341 … Pull Request #2830 · cbf-re-ipex-kp-rms".
- Empty search shows Today, Yesterday, Last 7 Days, Earlier.
- Dropdown: All Browsers, or one browser and profile (Chrome · IKEA, Arc · Mysocial, …).
- Right pane: title, link, browser and profile, last visit, how many visits, which other browsers have it.
- `↵` opens it where it came from. `⌘K` shows all actions.

Actions (`⌘K`):

| Action | Key |
|---|---|
| Open in the same browser and profile | `↵` |
| Open in another browser or profile | `⌘O` |
| Copy link | `⌘⇧C` |
| Copy as Markdown link | `⌘⇧M` |
| Copy title | `⌘⇧.` |
| Show every visit to this page | `⌘Y` |
| Show everything from this site | `⌘D` |
| Hide this site from results | `⌃X` |

## What makes it smart

1. **Part words, any order.** `rayc list` finds "Raycast API: List". Searches title, link and site together.
2. **Ranked like the address bar.** Good match first, then pages you visit often and recently. Pages you typed by hand rank higher (Chrome tracks this: 721 pages in your Personal profile).
3. **Time words.** `yesterday`, `today`, `last week`, `november`, `2025`. They filter and drop out of the search text.
4. **Site filter.** `site:github` or `⌘D` on any row.
5. **One row per page.** Copies that only differ by `#part` or tracking tags are merged (about 2,200 extra rows in Chrome Personal alone). The same page in two browsers is one row, with "Also in Arc".
6. **Noise hidden.** Login, redirect, OAuth and embedded frame pages are left out (about 2,000 in Chrome Personal). A preference turns them back on.
7. **Your Google searches are rows too.** "You searched: raycast list detail". Enter searches again. 915 in Chrome, 2,019 in Arc.

## What's on this Mac (checked 9 Dec)

| Browser · profile | Pages | Visits | Covers |
|---|---|---|---|
| Chrome · Personal | 18,948 | 45,221 | Jan 2026 to today |
| Chrome · IKEA | 1,835 | 4,197 | Mar to Jun 2026 |
| Chrome · Socials test | 263 | 662 | Sep to Nov 2026 |
| Arc · Ali Alfredji | 32,984 | 130,659 | Sep 2024 to Jun 2026 |
| Arc · Mysocial | 3,060 | 7,567 | Dec 2024 to Jan 2026 |
| Brave · Work | 123 | 196 | Sep to Nov 2026 |
| Safari | ? | ? | Locked. Needs Full Disk Access for Raycast. File last written 27 Nov. |

About 57,000 pages before Safari.
Left out on purpose: the agent Brave (`~/.agent-browser/brave-agent`, that's the agents' browser), empty Chrome profiles, an old Chromium from 2022.
New profiles show up by themselves: the extension reads each browser's profile list.
Private windows are never saved by any browser, so they can't be searched.

## Where Enter takes you

| From | Enter does |
|---|---|
| Chrome profile | `open -na "Google Chrome" --args --profile-directory="Profile 2" <url>`. IKEA links open in the IKEA profile. |
| Brave profile | Same, with Brave. |
| Safari | Opens in Safari. |
| Arc | You stopped using Arc in June. My pick: open in Chrome · Personal. `⌘O` can still open it in Arc. |

## How it's built

```
Raycast extension (TypeScript, React, @raycast/api)
   │ searches
   ▼
Its own index: one SQLite file in the extension's folder, full-text (FTS5)
   │ refreshed from
   ▼
Chrome, Arc, Brave "History" files · Safari History.db
```

- The browsers lock their history file while open. We copy it first, then read the copy. Other Raycast extensions do the same.
- Only new visits are read on each refresh, so a refresh is small.
- A background command refreshes every 15 minutes. Opening the search reads the ready index, no waiting.
- Favicons come from the browsers' own icon cache on disk. Everything stays on your Mac.
- Search uses a part-word index (FTS5 trigram), so `rayc` finds Raycast without scanning every row.

New repo: `~/dev/projects/browser-history-raycast` (private GitHub `alialfredji/browser-history-raycast`).
Same setup as Convos and Ask Claude: `npm run dev`, `npm run install:local`, `npm test`.

You already have the store extensions for Chrome, Safari and Arc. Each one only searches its own browser. This one searches all of them in one list and ranks them together.

## Build steps

### Phase 1: one list, every browser (the core)
- [ ] Scaffold, preferences (browsers to include, show noise).
- [ ] Find browsers and profiles. Skip the agent Brave.
- [ ] Index: copy, read new visits, write to the FTS5 index. Tests on copies of your real files.
- [ ] List with sections, browser dropdown, preview pane.
- [ ] Enter opens in the same browser and profile. Copy actions.

### Phase 2: smart search
- [ ] Ranking by match, visits, recency, typed.
- [ ] Time words and `site:`.
- [ ] Merge copies of the same page, hide noise.
- [ ] Google searches as rows.
- [ ] Every visit to a page (`⌘Y`), everything from a site (`⌘D`), hide site.
- [ ] Background refresh every 15 minutes.
- [ ] Safari, after you give Raycast Full Disk Access.

### Phase 3 (only if you want it)
- [ ] "Ask Claude to find it": describe a page in words when typing fails. Sends titles and sites of the top 200 matches to Claude through your local `claude -p` (Max plan, like Ask Claude). Nothing else leaves the Mac.
- [ ] A small CLI (`bh search …`) so Claude Code can search your history too.

## How I'll test

- Unit tests for the time words, `site:`, merging and ranking.
- Build the index from copies of your real history. Measure: first build time, then search time on 57,000 pages. Target: under 50 ms per keystroke.
- Run the index code under `env -i` to copy Raycast's empty environment. This bit Ask Claude before.
- Open it in the real Raycast and take screenshots with `orca computer`.
- Open one link from each browser and profile. Check it lands in the right one.

## Risks

- Chrome writes visits to disk in batches. A page you opened seconds ago can be a minute late.
- Safari needs Raycast to have Full Disk Access. One switch in System Settings.
- The first index of Arc (130,000 visits) takes a few seconds, once.
- Arc has no reliable way to open a link in a chosen profile. That's one reason my pick sends Arc links to Chrome.

## Decide before I build

1. **Arc:** include its 33,000 pages (back to Sep 2024)? Where should they open? My pick: include, open in Chrome · Personal.
2. **Safari:** give Raycast Full Disk Access so Safari is in? My pick: yes, Phase 2.
3. **Ask Claude fallback (Phase 3):** later, after a week with v1? My pick: later.
