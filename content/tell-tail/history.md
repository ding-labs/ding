# Explore past sessions

Keep a local record of tool results and MCP events so you can reopen an investigation after restarting Tell-Tail. Saved history is off by default.

## Save future activity

Review what the archive would keep.

```sh
tell-tail history preview
```

To opt in, enable history and check its status. The default limits are seven days and 100 MiB. A running desktop collector picks up the change.

```sh
tell-tail history enable --days 7 --mib 100
tell-tail history status
```

Open **AI Activity → Tools & MCP → Reliability**. Set **Evidence** to **Saved history**, choose **All retained**, then **Apply filters**. Select a count and bookmark the resulting page. At the same dashboard address, the bookmark reopens that exact revision or says it expired.

## Add one Codex CLI session

Run this from the project you want to recognize. Replace `backend` with a name you’ll remember. Replace `rollout.jsonl` with the path to one Codex CLI session file.

```sh
tell-tail history workspace --path "$PWD" --alias backend
tell-tail history import --format codex-rollout --file rollout.jsonl --dry-run
```

Check the selected calls, interrupted turns and unfinished calls. To import that file, repeat with `--apply`. Interrupted imports resume at the last committed checkpoint.

```sh
tell-tail history import --format codex-rollout --file rollout.jsonl --apply
```

![Reliability filtered to saved Codex CLI results for the backend workspace](screens/history.png "Select Codex CLI rollout and the registered workspace. This project has one saved shell call.")

Choose **Calls** and open a record. Check its branch or revision when available. Under **Codex CLI rollout evidence**, each offset points to a location in the original file.

![Request, result and output markers with different byte offsets in one session file](screens/offsets.png "The request starts at byte 690. The result and output marker follow in the same file.")

A verified match with a live exporter result counts once under **All sources**. Check **Unmatched imports** for ambiguous calls. [Worktrees and import options](desktop-activity.md#workspace-context-and-codex-cli-history)

Use `tell-tail history disable` to stop saving new records. Existing history remains subject to retention.

[Save an offline investigation →](desktop-activity.md#save-and-reopen-a-frozen-incident) [Review storage limits →](desktop-activity.md#saved-reliability-history)
{ .next }
