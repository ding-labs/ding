---
title: Start here
hide: [toc]
---

# See what’s busy, what’s gone quiet and what failed. { #tell-tail }

Follow a file in your terminal. Replace `app.log` with your file. Tell-Tail waits for new lines. Add `--from start` to include existing ones.

```sh
tell-tail app.log
```

## Try it with sample data { #install }

No file handy? Run `tell-tail --demo --window 5`. To install and start the same demo on Apple Silicon (macOS 14+) or Linux (x86-64 or ARM64), paste both lines.

```sh
curl -fsSL https://tell-tail.dev/install.sh | bash
~/.local/bin/tell-tail --demo --window 5
```

[Other install options](install.md) · [Privacy](privacy.md)

Watch errors rise around 16 seconds. The stream goes quiet at 24 seconds and resumes at 30. Press **Space** to freeze or resume and **q** to quit.

![Terminal dashboard showing the synthetic log stream and recent timeout messages](screens/terminal-errors.png "Tell-Tail 0.6.0. Nearly half the lines in this five-second window report errors. The demo reads no personal logs.")

For a pipe, run `my-app 2>&1 | tell-tail`. To see a file in the browser, run `tell-tail app.log --output web --open`.

<div class="paths" id="go-further" markdown="1">

[**01** Read the monitor](logs.md){ #your-first-log-stream }

[**02** Watch tool calls](watch.md){ #explore-ai-activity }

[**03** Check an MCP server](servers.md){ #inspect-desktop-mcp-logs }

</div>
