# Install Tell-Tail

Use an Apple Silicon Mac running macOS 14 or later, or Linux on x86-64 or ARM64. The terminal and browser dashboards come in one free, open-source binary. No account or extra server is required.

## Install and try it

Paste both lines in a terminal. The installer downloads the binary to `~/.local/bin`. The second line opens a local demo with sample data.

```sh
curl -fsSL https://tell-tail.dev/install.sh | bash
~/.local/bin/tell-tail --demo --window 5
```

Watch **Entries / sec** and **Last record**. Timeout messages appear around 16 seconds. Press **Space** to hold the display while counting continues. Press **q** to quit.

![The synthetic log demo during its six-second pause](screens/terminal-quiet.png "At 29 seconds the rate is zero. Last record is getting older. The earlier timeouts remain visible.")

If your shell can’t find `tell-tail`, add its directory to your current session. Put the first line in your shell profile to keep it there.

```sh
export PATH="$HOME/.local/bin:$PATH"
tell-tail --version
```

## Other ways to install

Choose one method. With Homebrew, use the Ding tap.

```sh
brew install ding-labs/tap/tell-tail
```

To upgrade an existing Homebrew installation, run `brew update && brew upgrade ding-labs/tap/tell-tail`.

With Rust 1.89 or later, install the published crate.

```sh
cargo install tell-tail --version {{version}} --locked
```

Or [download a native binary for v{{version}}](https://github.com/zuchka/tell-tail/releases/tag/v{{version}}). Run `command -v tell-tail` to see which copy your shell uses.

[Troubleshoot installation](troubleshooting.md)

## Connect your own tools

The demo works on both platforms. Automatic desktop log discovery and the managed Codex collector require macOS. On Linux, specify a [supported log directory](mcp.md#supported-sources).

[Try the quickstart](index.md) · [Set up Codex tracing](watch.md#tracing)
