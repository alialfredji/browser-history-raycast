import { Action, ActionPanel, Icon, List } from "@raycast/api";
import { useState } from "react";
import { hiddenHosts, unhideHost } from "../lib/store.ts";

export function HiddenSitesView(props: { onChanged?: () => void }) {
  const [hosts, setHosts] = useState(() => hiddenHosts());
  return (
    <List navigationTitle="Hidden Sites">
      <List.EmptyView icon={Icon.Eye} title="No hidden sites" description="Hide a site from any result with ⌃X." />
      {hosts.map((h) => (
        <List.Item
          key={h}
          title={h}
          icon={Icon.EyeDisabled}
          actions={
            <ActionPanel>
              <Action
                title="Show Again"
                icon={Icon.Eye}
                onAction={() => {
                  unhideHost(h);
                  setHosts(hiddenHosts());
                  props.onChanged?.();
                }}
              />
            </ActionPanel>
          }
        />
      ))}
    </List>
  );
}
