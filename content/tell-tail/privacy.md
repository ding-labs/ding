# Privacy and data storage

Tell-Tail is free and runs on your computer. The dashboard uses the local loopback address. There’s no hosted dashboard or account, and Tell-Tail sends no usage analytics. Anyone with access to your local dashboard can see what it displays.

## What stays on this machine?

| Feature | What it keeps |
| --- | --- |
| Demos | Synthetic events. They read no client logs. |
| Desktop logs and tracing | A limited set of recent events and tool metadata in memory. Live tool tracing requires setup. |
| [Local call inspection](commands.md) | An optional chat title and up to 1,536 bytes of a command or script in memory. The inspector reads matching requests and failure excerpts from local history when opened. |
| [Saved history](history.md) | An optional SQLite archive of outcomes, times, tool and server labels, exit codes and source references. It excludes prompts, commands, raw output and chat titles. |
| [Application logs](logs.md) | Metrics and up to 20 recent error previews in memory. Previews can contain secrets. The managed collector saves source settings, including paths, locally. |

The default archive limits are **7 days** and **100 MiB**. On macOS it lives under `~/Library/Application Support/Tell-Tail/history`. On Linux it uses `$XDG_DATA_HOME/tell-tail/history`, normally `~/.local/share/tell-tail/history`.

## What can leave this machine?

- **Exports** create local files. Review the preview before sharing. Tool names, workspace aliases and branches can identify a project.
- **Webhooks** send aggregate counts, the source name, your message and a session ID to the destination you configure.
- **Chat requests** can bring results into your conversation when you ask Codex or ChatGPT to inspect them. [Read the plugin privacy policy](/privacy).

![Export preview showing the included metadata and omitted private content](screens/export.png "Preview the selection before saving. An exported file remains available even after you clear history.")

## Stop or remove capture

Use `tell-tail history disable` to stop saving new evidence. **Deleting the archive is permanent.** `tell-tail history purge` also clears import checkpoints and invalidates bookmarks.

For managed capture, `tell-tail tracing disable` keeps the setup for later. Restart Codex after disabling. Removing the plugin alone leaves the collector running.

[Manage the collector →](plugin-tracing.md#upgrade-roll-back-or-uninstall-the-collector) [Review saved log settings →](log-sources.md#saved-settings-and-limits)
{ .next }
