# Troubleshooting

## My shell can’t find Tell-Tail

Try `~/.local/bin/tell-tail --version`. If that works, [add the install directory to your PATH](install.md#install-and-try-it). If a command rejects an option, compare `command -v tell-tail` with the location you installed.

## The browser didn’t open

Visit the exact `127.0.0.1` address and port printed by Tell-Tail. Keep the terminal running. Stop a foreground monitor with **Ctrl+C**. For the managed Mac collector, use the URL from `tell-tail tracing status`.

## I see events but no tool calls

```sh
tell-tail doctor
```

Check **AI Activity → Sources**. Passive desktop logs show connections and server failures. [Live Codex tool results](watch.md#tracing) require an exporter and a Codex restart. [Command inspection](commands.md) is a separate choice. The demo can’t verify live receipt.

## An MCP server still looks broken

Open **Failure groups** and check the client, server and run. Another run’s success won’t close this failure. [Look for the matching ready event](servers.md#verify-recovery).

## My file looks empty or shows no errors

By default Tell-Tail waits for new lines. Try `tell-tail app.log --from start --output web --open`. If session entries climb but the error count seems low, [check severity recognition](parsing.md).

![Ingestion diagnostics for parse failures, oversized records, pending bytes and backlog](screens/diagnostics.png "Pending bytes can be a partial line. A rising file backlog means the reader is falling behind.")

## My saved link expired

A restart can invalidate an in-memory selection. Saved bookmarks also expire when records age out or are purged. Refresh for the remaining records. To preserve a specific result independently of retention, [save an incident](incidents.md).

[Diagnose missing telemetry →](doctor.md) [Find less common issues →](operations.md#diagnosing-unexpected-results)
{ .next }
