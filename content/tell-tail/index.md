---
title: Quickstart
hide: [toc]
---

<div class="intro" markdown="1">

![](assets/tell-tail/fox-lilac.webp){ .fox width=214 height=143 }

<span class="eyebrow">Tell-Tail quickstart</span>

# See what your AI assistant is doing. { #tell-tail }

Find a failed tool call in the next two minutes. Tell-Tail is free, runs locally, and needs no account.

</div>

## Try it with sample data { #install }

```sh
curl -fsSL https://tell-tail.dev/install.sh | bash
~/.local/bin/tell-tail ai --demo --open
```

Apple Silicon on macOS 14+ or Linux x86-64/ARM64. [More install options](install.md) · [Privacy](privacy.md)

In **AI Activity**, select **demo-deploy · status**. The tool failed after **194 ms**. Select **Show calls in this execution** to see what else ran. This demo reads no client logs. Stop it with **Ctrl+C**.

<div class="paths" id="go-further" markdown="1">

[**01** Understand what your AI assistant is doing](watch.md){ #explore-ai-activity }

[**02** Debug your AI infrastructure](servers.md){ #inspect-desktop-mcp-logs }

[**03** Monitor virtually any application log locally](logs.md){ #your-first-log-stream }

</div>

![AI Activity with four tool calls and a failed demo-deploy status check](screens/activity.png "The red row is the failed check. The calendar call above it was denied before it could run.")
