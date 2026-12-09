import type React from "react";
import { Action, ActionPanel, Icon, Keyboard, showHUD, showToast, Toast } from "@raycast/api";
import { showFailureToast } from "@raycast/utils";
import { markdownLink } from "../lib/format.ts";
import { defaultTarget, openIn, type OpenTarget } from "../lib/open.ts";
import { forgetPage, hideHost } from "../lib/store.ts";
import type { Page } from "../lib/types.ts";
import { browsers, prefs } from "../prefs.ts";
import { AskClaudeView } from "./ask-claude-view.tsx";
import { HiddenSitesView } from "./hidden-sites-view.tsx";
import { VisitsView } from "./visits-view.tsx";

export async function openPage(page: Page, target?: OpenTarget) {
  try {
    await openIn(page.url, target);
    await showHUD(target ? `Opened in ${target.title}` : "Opened");
  } catch (e) {
    await showFailureToast(e, { title: "Couldn't open the page" });
  }
}

export function primaryTitle(page: Page, target?: OpenTarget): string {
  const where = target ? ` in ${target.title}` : "";
  return page.kind === "search" ? `Search ${page.engine ?? ""} Again${where}`.replace("  ", " ") : `Open${where}`;
}

export function PageActions(props: {
  page: Page;
  searchText?: string;
  onChanged?: () => void;
  onSearchSite?: (host: string) => void;
  inVisits?: boolean;
  extra?: React.ReactNode;
}) {
  const { page } = props;
  const { targets } = browsers();
  const p = prefs();
  const target = defaultTarget(page, targets, p);
  const others = targets.filter((t) => t.id !== target?.id);
  const ask = props.searchText?.trim();

  return (
    <ActionPanel title={page.title}>
      <ActionPanel.Section>
        <Action title={primaryTitle(page, target)} icon={Icon.Globe} onAction={() => openPage(page, target)} />
        <ActionPanel.Submenu title="Open in…" icon={Icon.AppWindowList} shortcut={Keyboard.Shortcut.Common.Open}>
          {others.map((t) => (
            <Action key={t.id} title={t.title} icon={{ fileIcon: t.appPath }} onAction={() => openPage(page, t)} />
          ))}
          <Action title="Default Browser" icon={Icon.Globe} onAction={() => openPage(page)} />
        </ActionPanel.Submenu>
        {ask && (
          <Action.Push
            title="Ask Claude to Find It"
            icon={Icon.Stars}
            shortcut={{ modifiers: ["cmd"], key: "return" }}
            target={<AskClaudeView description={ask} />}
          />
        )}
      </ActionPanel.Section>
      {props.extra}
      <ActionPanel.Section>
        <Action.CopyToClipboard title="Copy Link" content={page.url} shortcut={Keyboard.Shortcut.Common.Copy} />
        <Action.CopyToClipboard
          title="Copy as Markdown Link"
          content={markdownLink(page)}
          shortcut={{ modifiers: ["cmd", "shift"], key: "m" }}
        />
        <Action.CopyToClipboard
          title="Copy Title"
          content={page.kind === "search" ? (page.query ?? page.title) : page.title}
          shortcut={{ modifiers: ["cmd", "shift"], key: "." }}
        />
      </ActionPanel.Section>
      <ActionPanel.Section>
        {!props.inVisits && (
          <Action.Push
            title="Show Every Visit"
            icon={Icon.Clock}
            shortcut={Keyboard.Shortcut.Common.ToggleQuickLook}
            target={<VisitsView page={page} />}
          />
        )}
        {props.onSearchSite && (
          <Action
            title={`Show Everything From ${page.host}`}
            icon={Icon.Filter}
            shortcut={{ modifiers: ["cmd"], key: "d" }}
            onAction={() => props.onSearchSite?.(page.host)}
          />
        )}
        <Action
          title={`Hide ${page.host} From Results`}
          icon={Icon.EyeDisabled}
          style={Action.Style.Destructive}
          shortcut={Keyboard.Shortcut.Common.Remove}
          onAction={async () => {
            hideHost(page.host);
            props.onChanged?.();
            await showToast({
              style: Toast.Style.Success,
              title: `${page.host} hidden`,
              message: "Undo in Hidden Sites",
            });
          }}
        />
        <Action
          title="Forget This Page"
          icon={Icon.Trash}
          style={Action.Style.Destructive}
          shortcut={Keyboard.Shortcut.Common.RemoveAll}
          onAction={async () => {
            forgetPage(page.id);
            props.onChanged?.();
            await showToast({
              style: Toast.Style.Success,
              title: "Removed from the search index",
              message: "The browser keeps its own copy.",
            });
          }}
        />
        <Action.Push title="Hidden Sites" icon={Icon.Eye} target={<HiddenSitesView onChanged={props.onChanged} />} />
      </ActionPanel.Section>
    </ActionPanel>
  );
}
