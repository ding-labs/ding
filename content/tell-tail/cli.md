# Command reference { #tell-tail }

## Install and try it

[Install or upgrade Tell-Tail](install.md) and run the [quickstart](index.md). Run `tell-tail --help` for log options or add `--help` after a subcommand.

| Command | Purpose |
| --- | --- |
| <span id="ai-activity"></span>`tell-tail ai --open` | [Desktop activity and tool results](desktop-activity.md) |
| <span id="desktop-system-logs"></span>`tell-tail desktop --open` | [System logs on macOS or Linux](workspaces.md) |
| <span id="mcp-diagnostics"></span>`tell-tail mcp --open` | [Passive MCP diagnostics](mcp.md) |
| <span id="tool-call-tracing"></span>`tell-tail tracing status` | [Managed collector on macOS](plugin-tracing.md) |
| `tell-tail doctor` | [Read-only collection checks](desktop-activity.md#diagnose-collection-with-doctor) |
| `tell-tail history status` | [Saved history and imports](desktop-activity.md#saved-reliability-history) |
| `tell-tail incident open FILE` | [Offline investigation](desktop-activity.md#save-and-reopen-a-frozen-incident) |
| <span id="built-in-demo"></span>`tell-tail --demo --window 5` | [Synthetic log stream](demo.md) |

## Everyday workflows

[Parsing options](log-formats.md){ #log-formats-with-minimal-setup } · [Browser controls](dashboard.md){ #local-web-dashboard } · [Counting rules](monitoring.md){ #what-is-counted } · [Operating limits](operations.md){ #operational-behavior }

{{inputs}}

{{alerts}}

## Development

See [build and test instructions](https://github.com/zuchka/tell-tail/blob/{{ref}}/README.md#development) in the repository.

## License

Tell-Tail uses the [MIT license](https://github.com/zuchka/tell-tail/blob/{{ref}}/LICENSE).
