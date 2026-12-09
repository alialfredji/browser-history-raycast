import { Action, ActionPanel, Color, Icon, List, open, showToast, Toast, Keyboard } from "@raycast/api";
import { showFailureToast } from "@raycast/utils";
import { useEffect, useMemo, useState } from "react";
import { AskClaudeView } from "./components/ask-claude-view.tsx";
import { HiddenSitesView } from "./components/hidden-sites-view.tsx";
import { PageItem } from "./components/page-item.tsx";
import { groupByDay, plural } from "./lib/format.ts";
import { parseQuery } from "./lib/query.ts";
import { BROWSER_NAMES } from "./lib/sources.ts";
import { isEmpty, search, sourceStatuses, syncAll } from "./lib/store.ts";
import type { BrowserKind, SourceStatus } from "./lib/types.ts";
import { browsers, prefs } from "./prefs.ts";

const FDA_SETTINGS = "x-apple.systempreferences:com.apple.preference.security?Privacy_AllFiles";

function SourceDropdown(props: { statuses: SourceStatus[]; onChange: (v: string) => void }) {
  const withPages = props.statuses.filter((s) => s.pages > 0);
  const kinds = [...new Set(withPages.map((s) => s.browser))];
  return (
    <List.Dropdown tooltip="Browser and profile" storeValue onChange={props.onChange}>
      <List.Dropdown.Item title="All Browsers" value="" icon={Icon.Globe} />
      {kinds.map((k) => {
        const profiles = withPages.filter((s) => s.browser === k);
        const app = browsers().sources.find((s) => s.browser === k)?.appPath;
        const icon = app ? { fileIcon: app } : Icon.Globe;
        return (
          <List.Dropdown.Section key={k} title={BROWSER_NAMES[k as BrowserKind]}>
            {profiles.length > 1 && (
              <List.Dropdown.Item title={`All ${BROWSER_NAMES[k as BrowserKind]}`} value={`browser:${k}`} icon={icon} />
            )}
            {profiles.map((s) => (
              <List.Dropdown.Item
                key={s.id}
                title={`${s.label}  ·  ${s.pages.toLocaleString("en-US")}`}
                value={`source:${s.id}`}
                icon={icon}
              />
            ))}
          </List.Dropdown.Section>
        );
      })}
    </List.Dropdown>
  );
}

export default function Command() {
  const { showNoise } = prefs();
  const [text, setText] = useState("");
  const [filter, setFilter] = useState("");
  const [version, setVersion] = useState(0);
  const [syncing, setSyncing] = useState(true);
  const [empty, setEmpty] = useState(() => isEmpty());
  const [statuses, setStatuses] = useState<SourceStatus[]>(() => sourceStatuses());

  // Show the index right away, then read new visits from the browsers.
  useEffect(() => {
    const timer = setTimeout(async () => {
      const first = isEmpty();
      const toast = first
        ? await showToast({
            style: Toast.Style.Animated,
            title: "Building your history index",
            message: "Only the first time. About 10 seconds.",
          })
        : undefined;
      try {
        syncAll();
      } catch (e) {
        await showFailureToast(e, { title: "Couldn't read browser history" });
      } finally {
        setStatuses(sourceStatuses());
        setEmpty(isEmpty());
        setSyncing(false);
        setVersion((v) => v + 1);
        await toast?.hide();
      }
    }, 20);
    return () => clearTimeout(timer);
  }, []);

  const parsed = useMemo(() => parseQuery(text), [text]);
  const pages = useMemo(() => {
    const [kind, value] = filter.includes(":")
      ? [filter.slice(0, filter.indexOf(":")), filter.slice(filter.indexOf(":") + 1)]
      : ["", ""];
    return search(parsed, {
      sourceId: kind === "source" ? value : undefined,
      browser: kind === "browser" ? value : undefined,
      showNoise,
      limit: parsed.words.length ? 120 : 200,
    });
  }, [parsed, filter, version, showNoise]);

  const refresh = () => setVersion((v) => v + 1);
  const searchSite = (host: string) => setText(`site:${host} `);
  const safari = statuses.find((s) => s.id === "safari");
  const needsAccess = safari?.status === "no-access";
  const filters = parsed.filters.join(" · ");
  const hasWords = parsed.words.length > 0;
  const trimmed = text.trim();

  const item = (p: (typeof pages)[number]) => (
    <PageItem key={p.id} page={p} searchText={trimmed} onChanged={refresh} onSearchSite={searchSite} />
  );

  const askItem = trimmed ? (
    <List.Section title="Can't Find It?">
      <List.Item
        id="ask-claude"
        title={`Ask Claude: “${trimmed}”`}
        icon={{ source: Icon.Stars, tintColor: Color.Orange }}
        detail={
          <List.Item.Detail
            markdown={`## Ask Claude to find it\n\nDescribe the page in your own words, like *the article about agent memory I read last month*.\n\nClaude reads the titles and sites of up to 250 likely pages from your history and picks the best fits. Nothing else leaves your Mac. Uses your local \`claude\` login.`}
          />
        }
        actions={
          <ActionPanel>
            <Action.Push
              title="Ask Claude to Find It"
              icon={Icon.Stars}
              shortcut={{ modifiers: ["cmd"], key: "return" }}
              target={<AskClaudeView description={trimmed} />}
            />
          </ActionPanel>
        }
      />
    </List.Section>
  ) : null;

  const accessItem =
    needsAccess && !trimmed ? (
      <List.Section title="Setup">
        <List.Item
          id="safari-access"
          title="Safari history needs Full Disk Access"
          subtitle="Turn on Raycast in Privacy & Security"
          icon={{ source: Icon.Lock, tintColor: Color.Orange }}
          detail={
            <List.Item.Detail
              markdown={`## Let Raycast read Safari history\n\nmacOS protects Safari's history file.\n\n1. Press Enter to open **Privacy & Security → Full Disk Access**.\n2. Turn on **Raycast** (add it with **+** if it's not listed).\n3. Come back and press **⌘R**.\n\nChrome, Arc and Brave work without this.`}
            />
          }
          actions={
            <ActionPanel>
              <Action title="Open Full Disk Access Settings" icon={Icon.Gear} onAction={() => open(FDA_SETTINGS)} />
              <Action
                title="Check Again"
                icon={Icon.RotateClockwise}
                shortcut={Keyboard.Shortcut.Common.Refresh}
                onAction={async () => {
                  const [s] = syncAll({ only: ["safari"], force: true });
                  setStatuses(sourceStatuses());
                  refresh();
                  await showToast({
                    style: s?.status === "ok" ? Toast.Style.Success : Toast.Style.Failure,
                    title:
                      s?.status === "ok" ? `Safari added: ${plural(s.pages, "page")}` : "Still no access to Safari",
                  });
                }}
              />
            </ActionPanel>
          }
        />
      </List.Section>
    ) : null;

  let body: React.ReactNode;
  if (hasWords) {
    const found = pages.filter((p) => p.kind === "page");
    const searches = pages.filter((p) => p.kind === "search");
    body = (
      <>
        <List.Section title="Best Matches" subtitle={[String(found.length), filters].filter(Boolean).join(" · ")}>
          {found.map(item)}
        </List.Section>
        <List.Section title="Your Searches" subtitle={String(searches.length)}>
          {searches.map(item)}
        </List.Section>
      </>
    );
  } else {
    body = groupByDay(pages).map((g, i) => (
      <List.Section key={g.name} title={g.name} subtitle={i === 0 && filters ? filters : undefined}>
        {g.pages.map(item)}
      </List.Section>
    ));
  }

  return (
    <List
      isShowingDetail={pages.length > 0 || !!trimmed || needsAccess}
      isLoading={syncing}
      filtering={false}
      searchText={text}
      onSearchTextChange={setText}
      searchBarPlaceholder="Search history… (try: yesterday, site:github, november)"
      searchBarAccessory={<SourceDropdown statuses={statuses} onChange={setFilter} />}
      actions={
        <ActionPanel>
          <Action.Push title="Hidden Sites" icon={Icon.Eye} target={<HiddenSitesView onChanged={refresh} />} />
        </ActionPanel>
      }
    >
      <List.EmptyView
        icon={empty ? Icon.Hourglass : Icon.MagnifyingGlass}
        title={empty ? "Building your history index…" : "No pages match"}
        description={
          empty
            ? "Reading Chrome, Arc, Brave and Safari. Only the first time."
            : "Try fewer letters, another browser, or ask Claude below."
        }
      />
      {accessItem}
      {body}
      {askItem}
    </List>
  );
}
