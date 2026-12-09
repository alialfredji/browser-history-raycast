import type React from "react";
import { Color, Icon, Image, List } from "@raycast/api";
import { escapeMd, longWhen, plural, shortWhen } from "../lib/format.ts";
import { faviconFor } from "../lib/store.ts";
import type { Page } from "../lib/types.ts";
import { browsers } from "../prefs.ts";
import { PageActions } from "./page-actions.tsx";

const labelCache = new Map<string, string>();
export function sourceLabel(id: string): string {
  if (!labelCache.size) for (const s of browsers().sources) labelCache.set(s.id, s.label);
  return labelCache.get(id) ?? id;
}
function appOf(id: string): string | undefined {
  return browsers().sources.find((s) => s.id === id)?.appPath;
}

export function pageIcon(page: Page): Image.ImageLike {
  if (page.kind === "search") return { source: Icon.MagnifyingGlass, tintColor: Color.SecondaryText };
  const fav = faviconFor(page.host);
  return fav ? { source: fav } : { source: Icon.Globe, tintColor: Color.SecondaryText };
}

function detailMarkdown(page: Page, why?: string): string {
  const head =
    page.kind === "search"
      ? `### Searched ${page.engine ?? ""}: ${escapeMd(page.query ?? "")}`
      : `### ${escapeMd(page.title)}`;
  const lines = [head, "", `\`${page.url.replace(/`/g, "%60")}\``];
  if (why) lines.push("", `**Claude:** ${escapeMd(why)}`);
  return lines.join("\n");
}

export function PageDetail(props: { page: Page; why?: string }) {
  const { page } = props;
  const when = page.rangeLastAt ?? page.lastAt;
  return (
    <List.Item.Detail
      markdown={detailMarkdown(page, props.why)}
      metadata={
        <List.Item.Detail.Metadata>
          <List.Item.Detail.Metadata.TagList title="From">
            {page.sources.map((s, i) => (
              <List.Item.Detail.Metadata.TagList.Item
                key={s}
                text={sourceLabel(s)}
                color={i === 0 ? Color.Blue : undefined}
              />
            ))}
          </List.Item.Detail.Metadata.TagList>
          <List.Item.Detail.Metadata.Label title="Last Visit" text={longWhen(page.lastAt)} />
          {page.rangeLastAt && page.rangeLastAt !== page.lastAt && (
            <List.Item.Detail.Metadata.Label title="In This Range" text={longWhen(when)} />
          )}
          <List.Item.Detail.Metadata.Label
            title="Visits"
            text={plural(page.visits, "visit") + (page.typed ? ` · typed ${page.typed}×` : "")}
          />
          <List.Item.Detail.Metadata.Label title="First Seen" text={longWhen(page.firstAt)} />
          <List.Item.Detail.Metadata.Separator />
          <List.Item.Detail.Metadata.Label title="Site" text={page.host} />
        </List.Item.Detail.Metadata>
      }
    />
  );
}

export function PageItem(props: {
  page: Page;
  searchText?: string;
  why?: string;
  onChanged?: () => void;
  onSearchSite?: (host: string) => void;
  extra?: React.ReactNode;
}) {
  const { page } = props;
  const when = page.rangeLastAt ?? page.lastAt;
  const top = page.sources[0];
  const app = top ? appOf(top) : undefined;
  const title = page.kind === "search" ? (page.query ?? page.title) : page.title;
  return (
    <List.Item
      id={String(page.id)}
      title={title}
      subtitle={page.kind === "search" ? (page.engine ?? undefined) : undefined}
      icon={pageIcon(page)}
      accessories={[
        ...(app ? [{ icon: { fileIcon: app }, tooltip: page.sources.map(sourceLabel).join(", ") }] : []),
        { text: shortWhen(when), tooltip: longWhen(when) },
      ]}
      detail={<PageDetail page={page} why={props.why} />}
      actions={
        <PageActions
          page={page}
          searchText={props.searchText}
          onChanged={props.onChanged}
          onSearchSite={props.onSearchSite}
          extra={props.extra}
        />
      }
    />
  );
}
