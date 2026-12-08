# Monitor your first log

Follow a file with `tell-tail app.log` or pipe a process into `tell-tail`. The monitor measures the stream and writes reports to stdout. For a practice run in the browser, start the synthetic demo.

```sh
tell-tail --demo --window 5 --output web --open
```

## Watch a problem unfold

1. Check **Session entries**. The count climbs as lines arrive.
2. Watch **Error + fatal ratio**. About 16 seconds in, the demo starts producing timeouts. Scroll down to **Recent errors** to read them.
3. Around 24 seconds the stream goes quiet. **Last record** gets older. At 30 seconds traffic resumes. The cycle repeats every 40 seconds.

![Logs source card with a synthetic 40-second cycle, elapsed time, session entries and last record age](screens/log-source.png "A recent Last record and a rising entry count tell you the monitor is receiving lines.")

For the terminal dashboard, press **Space** to freeze the display, **?** for controls and **q** to quit.

Stop the browser demo with **Ctrl+C** in the terminal. Closing the tab leaves the monitor running.

## Use your own file

Replace `app.log` with your file. This command reads existing lines, then follows new ones.

```sh
tell-tail app.log --from start --output web --open
```

Omit `--from start` for new lines only. Tell-Tail retries a missing file and follows replacements after rotation.

| To monitor | Run |
| --- | --- |
| A file in the terminal | `tell-tail app.log` |
| A completed run | `tell-tail app.log --once` |
| A script’s output and errors | `python3 -u worker.py 2>&1 \| tell-tail` |
| Apple Unified Logs or the Linux system journal | `tell-tail desktop --open` |

## Add several files

In the 0.6.0 release, start a separate collector with `tell-tail ai --open`. From that **AI Activity** session, open **Sources → Manage sources → Add log file**. Enter a name and absolute path, choose where to start reading and save. Choose **View logs** to switch files.

![Add application log form with API server, an absolute file path and Beginning of file selected](screens/add-log.png "Give each file its own name, parser and window. Switching sources keeps the counts separate.")

Manage up to 16 files. **Pause** stops following that source. Removing it leaves the original file intact. [Source settings and persistence](log-sources.md#saved-settings-and-limits)

[Read metrics and errors →](metrics.md) [Configure parsing →](parsing.md)
{ .next }
