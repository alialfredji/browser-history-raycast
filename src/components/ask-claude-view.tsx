import { Action, ActionPanel, Color, Icon, List } from "@raycast/api";
import { useEffect, useState } from "react";
import { askClaude, askCandidates, type AskResult } from "../lib/ask.ts";
import { plural } from "../lib/format.ts";
import { prefs } from "../prefs.ts";
import { PageItem } from "./page-item.tsx";

export function AskClaudeView(props: { description: string }) {
  const { askModel, claudePath, showNoise } = prefs();
  const [result, setResult] = useState<AskResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [run, setRun] = useState(0);
  const [pool] = useState(() => askCandidates(props.description, { showNoise }).length);

  useEffect(() => {
    let live = true;
    setResult(null);
    setError(null);
    askClaude(props.description, { model: askModel, claudePath, showNoise })
      .then((r) => live && setResult(r))
      .catch((e) => live && setError((e as Error).message));
    return () => {
      live = false;
    };
  }, [run]);

  const retry = (
    <ActionPanel>
      <Action title="Ask Again" icon={Icon.RotateClockwise} onAction={() => setRun((n) => n + 1)} />
    </ActionPanel>
  );

  return (
    <List
      navigationTitle={`Ask Claude · ${props.description}`}
      isLoading={!result && !error}
      isShowingDetail={!!result?.matches.length}
      searchBarPlaceholder="Filter Claude's picks…"
    >
      {error ? (
        <List.EmptyView icon={Icon.Warning} title="Claude couldn't answer" description={error} actions={retry} />
      ) : !result ? null : (
        <List.EmptyView
          icon={Icon.MagnifyingGlass}
          title="Claude found nothing that fits"
          description={`Checked ${plural(result.candidates, "page")}. Try other words, or name the site or a time ("last month").`}
          actions={retry}
        />
      )}
      {!result && !error ? (
        // Raycast hides the empty view while loading, so the waiting message is a row.
        <List.Item
          id="asking"
          title="Asking Claude…"
          subtitle={`looking through ${plural(pool, "page")} from your history`}
          icon={{ source: Icon.Stars, tintColor: Color.Orange }}
        />
      ) : null}
      {result?.matches.length ? (
        <List.Section
          title="Claude's Picks"
          subtitle={`${result.matches.length} of ${plural(result.candidates, "page")} · ${(result.ms / 1000).toFixed(1)} s`}
        >
          {result.matches.map((m) => (
            <PageItem key={m.page.id} page={m.page} why={m.why} />
          ))}
        </List.Section>
      ) : null}
    </List>
  );
}
