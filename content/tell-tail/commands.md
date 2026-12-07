# Inspect commands and failures

A tool can launch a command successfully and still return a failing exit code. Here, Codex ran `cargo test --lib`. The process exited with **101**. Which test failed?

![Command inspector showing cargo test, the chat title, shell exit code 101 and expanded input](screens/command.png "Show shell command reveals the exact input. Show calls in this chat isolates the matching conversation, even when titles repeat.")

## Turn on local inspection

This is a separate opt-in for Codex on an Apple Silicon Mac. It can expose private commands, local paths and secrets. The built-in demo has no real chat history.

For a **new collector**, run the following command.

```sh
tell-tail tracing enable --inspect-calls
```

For an **existing collector**, run `tell-tail tracing upgrade --inspect-calls` instead. An upgrade restarts the collector and clears its in-memory activity. Restart Codex once, then use the dashboard URL from `tell-tail tracing status`.

## Find the cause

1. Run a tool in Codex. In **Activity**, search by chat title or operation. Labels help distinguish shell commands, edits, polls, browser actions and searches.
2. Select the row. Expand **Show shell command** or the tool input to check what ran.
3. Under **Chat turn**, read the matching request. Check **Tools inside this call** for nested calls and **Failures in this turn** for the process exit. Expand **Failure output**.

![Chat turn with the original question, a nested shell call and the failing parse_request test](screens/turn.png "The failure excerpt names parse_request. The test expected a successful response.")

Tell-Tail reads matching local history on demand. Missing IDs or incomplete records can leave a request or child list unavailable. **Copy diagnostic summary** excludes chat titles, requests, commands and output.

To switch back to metadata only, use `tell-tail tracing upgrade --inspect-calls=false` and restart Codex. [Read the inspection limits](plugin-tracing.md#local-call-inspection).

[Explore past sessions →](history.md) [Check tool reliability →](desktop-activity.md#investigate-reliability)
{ .next }
