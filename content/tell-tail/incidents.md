# Save and share investigations

Keep the calls behind a failure rate or slow percentile. Open them again after the collector stops, even if the source logs are gone.

## Pick the evidence

Start with the [four-call search example](reliability.md) or your own **Tools & MCP → Reliability** view.

1. Filter by workspace, time or server. Choose **Tool execution** to follow one run across servers, or **MCP server execution** for a single server run.
2. Select **Investigate** on the row you want. **Highlights** links to the first failure, slowest call, observed gap and confirmed recovery when available.
3. Open a record to check it, then return to the investigation.

![Investigation highlights with the first failure and slowest timed call both pointing to Record 2](screens/highlights.png "Record 2 explains both the failure and the slowest timing. Five records include four identified calls and one observation with no call ID.")

## Review before sharing

Choose **Preview incident export**. Confirm the date range, number of records and fields. Choose **Save selected incident** only after checking the preview.

![Export preview listing included evidence and omitted private fields above Save selected incident](screens/export.png "The export omits requests, commands, output and paths. Tool names, server labels, workspace aliases and branch details may still identify your project.")

The file stays on your computer until you share it. To keep fewer records, narrow the filters and preview again.

## Reopen offline

From the download directory, run the following command. The offline viewer opens locally and needs no running collector or archive.

```sh
tell-tail incident open tell-tail-incident.json
```

![Offline incident showing the same four calls, two reported failures and 240 ms p95](screens/offline.png "Open p95 again. The saved file still points to the same 240 ms call.")

[Explore past sessions →](history.md) [Read export limits →](desktop-activity.md#save-and-reopen-a-frozen-incident)
{ .next }
