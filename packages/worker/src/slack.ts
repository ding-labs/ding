import {
  hmacSha256Hex,
  timingSafeEqualStrings,
  type GateState,
  type ParsedNotifyRequest,
} from "@ding-ing/core";

const SLACK_REPLAY_WINDOW_SECONDS = 300;

export async function verifySlackSignature(
  signingSecret: string,
  timestampHeader: string | null,
  signatureHeader: string | null,
  rawBody: string,
  nowSeconds = Math.floor(Date.now() / 1000),
): Promise<boolean> {
  if (!timestampHeader || !signatureHeader) return false;
  const ts = Number(timestampHeader);
  if (!Number.isFinite(ts) || Math.abs(nowSeconds - ts) > SLACK_REPLAY_WINDOW_SECONDS) {
    return false;
  }
  const expected = `v0=${await hmacSha256Hex(signingSecret, `v0:${timestampHeader}:${rawBody}`)}`;
  return timingSafeEqualStrings(expected, signatureHeader);
}

function formatSourceLine(source?: { kind?: string; agent?: string; repo?: string; ref?: string }): string {
  const parts: string[] = [];
  if (source?.agent) parts.push(source.agent);
  else if (source?.kind) parts.push(source.kind);
  if (source?.repo) parts.push(source.repo);
  if (source?.ref) parts.push(source.ref);
  return parts.length > 0 ? parts.join(" · ") : "ding.ing";
}

function truncateSlackBlock(text: string, maxLen: number): string {
  if (text.length <= maxLen) return text;
  return `${text.slice(0, maxLen - 16)}\n... [truncated]`;
}

export function buildSlackGateBlocks(gate: GateState, cardUrl?: string): unknown[] {
  const blocks: unknown[] = [
    {
      type: "header",
      text: {
        type: "plain_text",
        text: truncateSlackBlock(gate.title, 150),
        emoji: true,
      },
    },
    {
      type: "context",
      elements: [
        {
          type: "mrkdwn",
          text: `*${formatSourceLine(gate.source)}*  |  Gate \`${gate.id}\`${
            gate.context?.scrubbedCount ? `  |  Scrubbed ${gate.context.scrubbedCount} secret(s)` : ""
          }`,
        },
      ],
    },
  ];

  if (gate.body) {
    blocks.push({
      type: "section",
      text: { type: "mrkdwn", text: truncateSlackBlock(gate.body, 2_500) },
    });
  }

  if (gate.context?.content) {
    const label = gate.context.label ? `*${gate.context.label}*\n` : "";
    const code = truncateSlackBlock(gate.context.content.replace(/```/g, "` ` `"), 2_000);
    blocks.push({
      type: "section",
      text: { type: "mrkdwn", text: `${label}\`\`\`\n${code}\n\`\`\`` },
    });
  }

  if (gate.status === "pending") {
    const elements: unknown[] = gate.options.map((opt, idx) => ({
      type: "button",
      text: { type: "plain_text", text: opt.label, emoji: true },
      action_id: `ding_decide_${idx}`,
      value: JSON.stringify({ w: gate.workspaceId, g: gate.id, o: opt.id }),
      ...(opt.style === "primary" ? { style: "primary" } : opt.style === "danger" ? { style: "danger" } : {}),
    }));

    if (cardUrl) {
      elements.push({
        type: "button",
        text: { type: "plain_text", text: "Diff & Reply", emoji: true },
        url: cardUrl,
        action_id: "ding_open_card",
      });
    }

    blocks.push({ type: "actions", elements });
  } else {
    let statusLine = `Status: *${gate.status}*`;
    if (gate.status === "resolved" && gate.decision) {
      const who = gate.decision.decidedBy ? ` by ${gate.decision.decidedBy}` : "";
      statusLine = `*${gate.decision.optionLabel ?? gate.decision.optionId}*${who} via \`${gate.decision.decidedVia}\``;
      if (gate.decision.reply) {
        statusLine += `\n> ${truncateSlackBlock(gate.decision.reply, 500)}`;
      }
    } else if (gate.status === "timed_out") {
      statusLine = `Timed out (${gate.onTimeout === "deny" ? "fail-closed: denied" : "expired"})`;
    } else if (gate.status === "canceled") {
      statusLine = "Canceled by caller";
    }

    const receiptSuffix = gate.decision?.decisionHash
      ? `\nReceipt \`${gate.decision.decisionHash.slice(0, 16)}\``
      : "";

    blocks.push({
      type: "section",
      text: { type: "mrkdwn", text: `${statusLine}${receiptSuffix}` },
    });
  }

  return blocks;
}

export async function postSlackGate(
  botToken: string,
  channelId: string,
  gate: GateState,
  cardUrl: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: boolean; channel?: string; ts?: string; error?: string }> {
  try {
    const res = await fetchImpl("https://slack.com/api/chat.postMessage", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${botToken}`,
        "Content-Type": "application/json; charset=utf-8",
      },
      body: JSON.stringify({
        channel: channelId,
        text: `Ding Gate: ${gate.title}`,
        blocks: buildSlackGateBlocks(gate, cardUrl),
      }),
    });
    const json = (await res.json()) as { ok?: boolean; channel?: string; ts?: string; error?: string };
    return {
      ok: Boolean(json.ok),
      channel: json.channel,
      ts: json.ts,
      error: json.error,
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function postSlackNotify(
  botToken: string,
  channelId: string,
  id: string,
  input: ParsedNotifyRequest,
  inboxUrl: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: boolean; error?: string }> {
  const badge = input.severity === "error" ? "[ERROR]" : input.severity === "warn" ? "[WARN]" : "[INFO]";
  const blocks: unknown[] = [
    {
      type: "section",
      text: {
        type: "mrkdwn",
        text: `*${badge} ${truncateSlackBlock(input.title, 150)}*${
          input.body ? `\n${truncateSlackBlock(input.body, 2_000)}` : ""
        }`,
      },
    },
    {
      type: "context",
      elements: [
        {
          type: "mrkdwn",
          text: `${formatSourceLine(input.source)}  |  \`${id}\`  |  <${inboxUrl}|Open Inbox>`,
        },
      ],
    },
  ];

  if (input.context?.content) {
    const code = truncateSlackBlock(input.context.content.replace(/```/g, "` ` `"), 1_800);
    blocks.splice(1, 0, {
      type: "section",
      text: { type: "mrkdwn", text: `\`\`\`\n${code}\n\`\`\`` },
    });
  }

  try {
    const res = await fetchImpl("https://slack.com/api/chat.postMessage", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${botToken}`,
        "Content-Type": "application/json; charset=utf-8",
      },
      body: JSON.stringify({
        channel: channelId,
        text: `${badge} ${input.title}`,
        blocks,
      }),
    });
    const json = (await res.json()) as { ok?: boolean; error?: string };
    return { ok: Boolean(json.ok), error: json.error };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function updateSlackGateMessage(
  botToken: string,
  channelId: string,
  ts: string,
  gate: GateState,
  fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  try {
    const res = await fetchImpl("https://slack.com/api/chat.update", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${botToken}`,
        "Content-Type": "application/json; charset=utf-8",
      },
      body: JSON.stringify({
        channel: channelId,
        ts,
        text: `Ding Gate (${gate.status}): ${gate.title}`,
        blocks: buildSlackGateBlocks(gate),
      }),
    });
    const json = (await res.json()) as { ok?: boolean };
    return Boolean(json.ok);
  } catch {
    return false;
  }
}
