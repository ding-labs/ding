# Troubleshoot missing telemetry with doctor

If the dashboard is empty, check whether the collector received anything. This command reads configuration and status without sending a test call, changing settings or creating an archive.

```sh
tell-tail doctor
```

## Find the first missing signal

| What you see | What to do |
| --- | --- |
| Collector unavailable | For a managed Mac installation, run `tell-tail tracing status`. Use its dashboard address. |
| Receiver unavailable | Check that the configured exporter and the running collector use the same receiver port. |
| `tools.receiver` is `ok` and `tools.result` is `waiting` | Restart Codex after setup, run a tool, then check again. A listening port alone proves only that a connection is possible. |
| History has a gap | Check `tell-tail history status`. A gap marks an interruption or missed updates. The number of missed calls is unknown. |

Open **AI Activity → Sources**. Check followed files, rejected input and unreadable files. **Host capabilities** tells you which signals each client can supply.

![Desktop logs and MCP diagnostics with four files followed and no rejected files](screens/sources.png "Four files are being followed. An open failure here would point to a file access problem.")

![Tool telemetry showing Receiving telemetry and a recent receipt with no rejected batches](screens/receiving.png "This local receiver accepted sample results. Look for Receiving telemetry and a recent Last received time after you run a tool.")

## Check a script

```sh
tell-tail doctor --json --require tool-results
```

Without requirements, exit code **0** means the report ran. With `--require`, **0** means every requested check passed, **1** means at least one could not be verified, and **2** means invalid arguments or a report output error.

Repeat `--require` to check several signals. For a foreground collector, supply its actual web and receiver ports. [All checks and port options](desktop-activity.md#diagnose-collection-with-doctor)

[Set up Codex tracing →](watch.md#tracing) [Diagnose MCP servers →](servers.md)
{ .next }
