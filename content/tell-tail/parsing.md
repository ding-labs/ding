# Configure log parsing

If errors are visible in your file but missing from the counts, first check **Severity recognized**. Tell-Tail can read a line without knowing its severity.

```sh
tell-tail --demo --window 5 --output web --open
```

## Find unrecognized lines

After about 12 seconds, expand **Understand parsing coverage**. The demo mixes plain text, JSON, logfmt, syslog and colored console output. Tell-Tail recognizes each line independently. Numeric levels and conflicting fields can need a hint.

![Expanded parsing coverage with roughly 80 percent recognized and hints about conflicting fields and numeric levels](screens/coverage.png "The missing fifth of the window still counts toward throughput and the error ratio.")

## Choose one rule

For a Pino log, replace `app.log` with your file. Pino uses **50** for errors. Python uses the same number for fatal errors.

```sh
tell-tail app.log --from start --profile pino --output web --open
```

| Your input | Option |
| --- | --- |
| Python, OpenTelemetry or Serilog JSON | `--profile python`, `--profile otel` or `--profile serilog` |
| A literal field named `log.level` | `--level-field log.level` |
| A `level` field inside a `log` object | `--level-path /log/level` |
| Docker or CRI container logs | `--envelope docker` or `--envelope cri` |

Try `tell-tail --demo --profile pino --output web --open` to see the matching profile without a file. Recheck the percentage and confirm that a known error lands in **Recent errors**.

## Check the input itself

Expand **Ingestion diagnostics**. Parse failures, oversized records and pending bytes each point to a different cause. A partial line can be waiting for its newline. A growing file backlog means the reader is behind. Set the record limit with `--max-record-bytes`. An oversized line counts once as unknown.

![Ingestion diagnostics showing parse failures, skipped bytes, partial records and file backlog](screens/diagnostics.png "Here the parse failure count is zero. Unknown severity can occur even when the record is valid.")

[Compare parser profiles →](log-formats.md#explicit-json-profiles) [Create an alert →](alerts.md)
{ .next }
