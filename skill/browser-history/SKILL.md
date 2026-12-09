---
name: browser-history
description: Search Ali's own browser history (Chrome, Arc, Brave, Safari, every profile) with the local `bh` CLI. Use when Ali mentions a page, link, article, video, PR, doc or tool he "saw", "read", "visited", "had open" or "was on", asks "what was that link/site/repo…", wants a URL he can't remember, wants what he looked at on a day ("what did I read yesterday"), or when a task needs a link he already visited (Jira ticket, PR, AWS console page, doc). Also for "which sites did I use for X". Read-only and local; nothing leaves the Mac unless you run `bh ask`.
---

# Browser history (`bh`)

`bh` searches one local index of every browser and profile on this Mac:
Chrome (Personal, IKEA, …), Arc, Brave (Work) and Safari. About 60,000 pages back to 2024.
It is the same index the Raycast "Search Browser History" command uses.
It refreshes itself before a search if older than 5 minutes (Safari rows come from Raycast's refresh).

## Commands

```bash
bh search <words…>            # every word must match title, link or site; part words work ("rayc")
bh search --any <words…>      # any word may match; more matching words rank first (loose descriptions)
bh recent -n 30               # newest first
bh visits <id|url>            # every visit with time and browser
bh open <id>                  # open in the browser + profile it came from (only when Ali asks to open)
bh ask "<description>"        # Claude picks pages by meaning (uses claude -p, ~5 s)
bh sources                    # browsers, profiles, page counts
```

Add `--json` when you need to parse results, `-n 30` for more, `--browser chrome|arc|brave|safari`
or `--browser "chrome:Profile 2"` (IKEA) to limit, `--noise` to include login and redirect pages.

Filters can go inside the words:
`today`, `yesterday`, `this week`, `last week`, `this month`, `last month`, `last 3 days`, `2 weeks ago`,
`november`, `nov 2025`, `2025`, `site:github`, `-word` (leave out). Swedish works too: `igår`, `idag`, `förra veckan`.

## How to search well

1. Start narrow with 2–3 distinctive words: `bh search rms 2830`, `bh search shopify theme preview`.
2. No hits: fewer words, shorter parts (`kubern` not `kubernetes cluster`), or `--any`.
3. Remembered when? Add a time word: `bh search pull request yesterday site:github`.
4. Only a fuzzy memory ("the article about agent memory")? Use `bh search --any agent memory last month -n 30`
   and read the titles yourself. You are the AI here: you usually don't need `bh ask`.
5. Give Ali the full clickable URL from the result, plus title and when he visited.

Results look like:

```
[16282] KPS-4341: chore: move SharedSecrets to CDK and Node 24 · Pull Request #2830 · inter-ikea/cbf-re-ipex-kp-rms
     https://github.com/inter-ikea/cbf-re-ipex-kp-rms/pull/2830
     2026-12-09 14:17 · 28 visits · Chrome · Personal
```

## Rules

- Read-only. Don't open pages unless Ali asks (`bh open` brings a browser window forward).
- History is private: don't paste it into public places, issues or third-party services.
- Google, YouTube and DuckDuckGo searches are rows too (`Searched Google: …`), handy for "what did I search".

Source and docs: `~/dev/projects/browser-history-raycast` (README.md).
