# Diagnose MCP servers

When a plugin disappears, check whether its MCP server started. Tell-Tail reads the startup messages your desktop client already wrote. It never calls the server itself.

```sh
tell-tail mcp --demo --open
```

## Find the failure

1. Open **Live timeline** and find **demo-calendar**. The demo repeats every 16 seconds.
2. Choose **Failure groups**. Inspect the calendar failure to see the reason, the client and the recovery status.
3. Look for a later **ready** event from the same server run. Pause the display to inspect a specific point in the cycle.

![MCP timeline with a calendar authentication failure and a file server starting](screens/mcp-timeline.png "The calendar server needs a new sign-in. The file server is still starting.")

![Failure group evidence for the demo-calendar OAuth error with sign-in guidance](screens/mcp-issue.png "At this point in the cycle, Tell-Tail has seen the failure and is still waiting for recovery.")

## Check a real server

On macOS run `tell-tail mcp --open`. For a saved Codex Desktop log directory on Linux or macOS, replace the path below. For Claude Desktop use `--source claude-desktop`.

```sh
tell-tail mcp --source codex-desktop --log-dir /path/to/logs --open
```

Filter by client and server. A sign-in error, missing executable, timeout and unexpected disconnect each call for a different fix. Recognized copies in Claude’s aggregate and server logs count once. **Inspect** keeps both source locations.

## Verify recovery

For a record you can reopen, use **AI Activity → Tools & MCP → Reliability** in an [AI Activity session](watch.md). Group by **Passive MCP server**, apply the filters and open the recovered count.

![Recovered MCP group with one failure linked to Ready record 3](screens/recovery.png "Ready record 3 belongs to the failed run. An earlier ready event from another run could not close it.")

Silence proves nothing about recovery. If Tell-Tail can’t match the run or order its events, recovery remains indeterminate.

[Find unreliable tools →](reliability.md) [Check missing signals →](doctor.md)
{ .next }
