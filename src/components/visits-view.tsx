import { Action, ActionPanel, Icon, List } from "@raycast/api";
import { daysAgo, longWhen, plural } from "../lib/format.ts";
import { visitsOf } from "../lib/store.ts";
import type { Page } from "../lib/types.ts";
import { browsers } from "../prefs.ts";
import { openPage } from "./page-actions.tsx";
import { sourceLabel } from "./page-item.tsx";

export function VisitsView(props: { page: Page }) {
  const { page } = props;
  const visits = visitsOf(page.id, 500);
  const { targets } = browsers();
  return (
    <List navigationTitle={`Every Visit · ${page.title}`} searchBarPlaceholder="Filter visits…">
      <List.Section title={page.title} subtitle={plural(page.visits, "visit")}>
        {visits.map((v, i) => {
          const target = targets.find((t) => t.id === v.sourceId || t.id === v.sourceId.split(":")[0]);
          return (
            <List.Item
              key={`${v.at}-${i}`}
              title={longWhen(v.at)}
              subtitle={sourceLabel(v.sourceId)}
              icon={target ? { fileIcon: target.appPath } : Icon.Clock}
              keywords={[sourceLabel(v.sourceId)]}
              accessories={[{ text: daysAgo(v.at) === 0 ? "today" : `${plural(daysAgo(v.at), "day")} ago` }]}
              actions={
                <ActionPanel>
                  <Action
                    title={`Open in ${target?.title ?? "Browser"}`}
                    icon={Icon.Globe}
                    onAction={() => openPage(page, target)}
                  />
                  <Action.CopyToClipboard title="Copy Link" content={page.url} />
                </ActionPanel>
              }
            />
          );
        })}
      </List.Section>
    </List>
  );
}
