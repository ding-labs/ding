# Watch your AI assistant work

Which tools ran, and which one failed? Follow a single execution from the activity feed.

```sh
tell-tail ai --demo --open
```

## Find one run

1. Choose **Pause display**. Collection continues while you look around.
2. Search for `demo-deploy`. Search covers every retained page. Use **More filters** to narrow the results by client, plugin, server or outcome.
3. Open **demo-deploy · status**. Check **Execution** and **Duration**, then choose **Show calls in this execution**.

![Activity filtered to one failed deployment check](screens/search.png "One result matches demo-deploy. Reset clears the search and filters.")

![Event evidence showing a failed status check and a 194 ms duration](screens/failed-call.png "The host reported a failure. The tool supplied no separate error verdict.")

**Linked evidence** connects events from the same execution. **Nearby in time** can include unrelated work. Switch to **Problems** to see grouped failures or **Tools & MCP** to focus on plugins and server activity.

## Watch your own desktop

On macOS, start with `tell-tail ai --open`. It reads supported Codex Desktop events and MCP logs from Codex and Claude Desktop. Look for reconnects, plugin installation, marketplace sync, browser startup and runtime checks. On Linux, point Tell-Tail at a [supported log directory](mcp.md#supported-sources).

## See live Codex tool results { #tracing }

On an Apple Silicon Mac, the following opt-in setup adds an exporter to your Codex configuration and starts a local collector at login. It keeps tool metadata in memory by default.

```sh
tell-tail tracing enable
tell-tail tracing status
```

Restart Codex once. Open the dashboard address shown by **tracing status**, run a tool in Codex and look for its name and outcome there. Plugins appear as Codex reports them. Parallel calls can have separate rows and timings.

Prefer staying in your chat? [Install the Tell-Tail panel](plugin-tracing.md#install-the-desktop-plugin) and choose **Tell-Tail** in the side panel. Switch **All desktop activity** on to look across chats. [Manage or remove the collector](plugin-tracing.md#upgrade-roll-back-or-uninstall-the-collector).

[Inspect a failed command →](commands.md) [Missing tool results →](desktop-activity.md#diagnose-collection-with-doctor)
{ .next }
