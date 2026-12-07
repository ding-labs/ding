# Find slow and unreliable tools

Four search calls ran. Two reported problems. One took **240 ms**. Open the underlying calls to see whether the slowest one also failed.

[Download the sample trace](reliability.ndjson){ download="reliability.ndjson" }. Run this command in the folder where you saved it. Replay reads the sample locally and leaves your client settings alone.

```sh
tell-tail ai --trace-replay reliability.ndjson --open
```

## Read the failure rate

1. Open **Tools & MCP → Reliability**. Set **Time range** to **All retained** and select **Apply filters**. The sample uses timestamps near the start of 1970, outside the default last hour.
2. Find **docs.search**. Open **Calls** to see all four, then use Back. Open **Reported failure** to see the two distinct calls with problems.
3. Under **Execution failed / known**, select **1** to see the failed execution. Select **3** to see every call with a known execution outcome.

![Reliability table for docs.search showing four calls, two failures, a median of 90 ms and p95 of 240 ms](screens/reliability.png "One of three known executions failed. The tool reported an error on a different call. The fourth call lacks an execution verdict.")

A call with several failure reasons still counts once. **All metrics** separates denied, incomplete and conflicting results. Switch **Group by** to **Tool transport server** to compare servers.

## Open the slowest calls

Select **p95**. Tell-Tail ranks the three calls that have durations. Open the highlighted record to see the outcome. Then try **p50** for the median.

![Three timed search calls ranked at 40, 90 and 240 ms with the last row highlighted](screens/percentile.png "The 240 ms call reported a tool error even though its host execution succeeded. With only three timings, p95 is the slowest sample.")

The selection stays fixed as new results arrive. Use **Refresh to current evidence** to include them. For a missing timestamp, try **First receipt** to see when the collector received the event. [Metric definitions](desktop-activity.md#investigate-reliability)

[Save this investigation →](incidents.md) [Explore saved history →](history.md)
{ .next }
