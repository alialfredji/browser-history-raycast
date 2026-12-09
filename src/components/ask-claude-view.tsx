import { Action, ActionPanel, Color, Icon, List, openExtensionPreferences } from "@raycast/api";
import { useEffect, useState } from "react";
import { askClaude, askCandidates, type AskResult } from "../lib/ask.ts";
import { plural } from "../lib/format.ts";
import { prefs } from "../prefs.ts";
import { PageItem } from "./page-item.tsx";

const MODEL_NAMES: Record<string, string> = { haiku: "Haiku", sonnet: "Sonnet", opus: "Opus" };

export function AskClaudeView(props: { description: string }) {
  const { askModel, claudePath, showNoise } = prefs();
  const [model, setModel] = useState(askModel);
  const [result, setResult] = useState<AskResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [run, setRun] = useState(0);
  const [pool] = useState(() => askCandidates(props.description, { showNoise }).length);

  useEffect(() => {
    let live = true;
    setResult(null);
    setError(null);
    askClaude(props.description, { model, claudePath, showNoise })
      .then((r) => live && setResult(r))
      .catch((e) => live && setError((e as Error).message));
    return () => {
      live = false;
    };
  }, [run]);

  const askWith = (m: string) => {
    setModel(m);
    setRun((n) => n + 1);
  };
  const modelActions = (
    <ActionPanel.Section title={`Model: ${MODEL_NAMES[model] ?? model}`}>
      <Action title="Ask Again" icon={Icon.RotateClockwise} onAction={() => askWith(model)} />
      {Object.entries(MODEL_NAMES)
        .filter(([m]) => m !== model)
        .map(([m, name]) => (
          <Action key={m} title={`Ask Again with ${name}`} icon={Icon.Stars} onAction={() => askWith(m)} />
        ))}
      <Action title="Change Default Model…" icon={Icon.Gear} onAction={openExtensionPreferences} />
    </ActionPanel.Section>
  );
  const retry = <ActionPanel>{modelActions}</ActionPanel>;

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
          title={`Asking Claude ${MODEL_NAMES[model] ?? model}…`}
          actions={retry}
          subtitle={`looking through ${plural(pool, "page")} from your history`}
          icon={{ source: Icon.Stars, tintColor: Color.Orange }}
        />
      ) : null}
      {result?.matches.length ? (
        <List.Section
          title="Claude's Picks"
          subtitle={`${result.matches.length} of ${plural(result.candidates, "page")} · ${MODEL_NAMES[model] ?? model} · ${(result.ms / 1000).toFixed(1)} s`}
        >
          {result.matches.map((m) => (
            <PageItem key={m.page.id} page={m.page} why={m.why} extra={modelActions} />
          ))}
        </List.Section>
      ) : null}
    </List>
  );
}
