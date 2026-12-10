import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { DingClient, parseOptionsFlag } from "@ding-ing/core";
import { z } from "zod";
import { resolveRuntimeConfig } from "./config.js";
import { detectSourceMeta } from "./context.js";
import { CLI_VERSION } from "./version.js";

export async function runMcpServer(opts?: { url?: string; token?: string; agent?: string }): Promise<void> {
  const cfg = resolveRuntimeConfig(opts);
  if (!cfg.token) {
    process.stderr.write("ding mcp error: missing DING_TOKEN. Run `ding init` or set DING_TOKEN.\n");
    process.exit(1);
  }

  const client = new DingClient({ baseUrl: cfg.baseUrl, token: cfg.token });
  const agentName = opts?.agent || process.env.DING_AGENT || "mcp-agent";

  const server = new McpServer({
    name: "ding",
    version: CLI_VERSION,
  });

  server.registerTool(
    "ding_notify",
    {
      title: "Notify Human via Ding",
      description:
        "Send a fire-and-forget notification to the human's phone (iOS Web Push) and/or Slack when a long task finishes, hits an error, or reaches a milestone.",
      inputSchema: {
        title: z.string().min(1).max(140).describe("Short notification headline"),
        body: z.string().max(4096).optional().describe("Concise summary of what happened"),
        severity: z.enum(["info", "warn", "error"]).default("info").describe("Alert severity"),
        context: z.string().max(32768).optional().describe("Optional diff, command, or log snippet (secrets are scrubbed automatically)"),
        context_kind: z.enum(["diff", "command", "log", "json", "text"]).default("text"),
      },
    },
    async (args) => {
      const res = await client.notify({
        title: args.title,
        body: args.body,
        severity: args.severity,
        ...(args.context ? { context: { kind: args.context_kind, content: args.context } } : {}),
        source: detectSourceMeta("mcp", agentName),
      });
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(res, null, 2),
          },
        ],
      };
    },
  );

  server.registerTool(
    "ding_gate",
    {
      title: "Request Human Approval or Steering via Ding",
      description:
        "Pause and ask the human on their phone/Slack before a high-stakes action (deploy, migration, destructive change) or ambiguous architecture choice. Fail-closed on timeout.",
      inputSchema: {
        title: z.string().min(1).max(140).describe("Clear question or action requiring human approval"),
        body: z.string().max(4096).optional().describe("Why this needs human input and impact summary"),
        context: z.string().max(32768).optional().describe("Relevant git diff, command, SQL plan, or error output (scrubbed locally before upload)"),
        context_kind: z.enum(["diff", "command", "log", "json", "text"]).default("text"),
        context_label: z.string().max(120).optional().describe("Optional label for the context snippet"),
        options: z
          .string()
          .optional()
          .describe("Comma-separated button choices (2-4 options, e.g. 'Approve,Deny' or 'Postgres,SQLite,Abort')"),
        allow_reply: z.boolean().default(true).describe("Allow human to include a free-text steering reply"),
        timeout_seconds: z
          .number()
          .int()
          .min(10)
          .max(3600)
          .default(300)
          .describe("Max wait time in seconds before failing closed (default 300s)"),
      },
    },
    async (args, extra) => {
      const options = args.options ? parseOptionsFlag(args.options) : undefined;
      const progressToken = extra._meta?.progressToken;

      const result = await client.gate(
        {
          title: args.title,
          body: args.body,
          ...(args.context
            ? {
                context: {
                  kind: args.context_kind,
                  ...(args.context_label ? { label: args.context_label } : {}),
                  content: args.context,
                },
              }
            : {}),
          options,
          allowReply: args.allow_reply,
          timeoutSeconds: args.timeout_seconds,
          onTimeout: "deny",
          source: detectSourceMeta("mcp", agentName),
        },
        {
          signal: extra.signal,
          onProgress: (elapsed) => {
            if (progressToken !== undefined) {
              void extra
                .sendNotification({
                  method: "notifications/progress",
                  params: {
                    progressToken,
                    progress: elapsed,
                    total: args.timeout_seconds,
                    message: `Waiting for human response via ding.ing (${elapsed}s / ${args.timeout_seconds}s)`,
                  },
                })
                .catch(() => {});
            }
          },
        },
      );

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              {
                gateId: result.id,
                status: result.status,
                decision: result.decision ?? null,
              },
              null,
              2,
            ),
          },
        ],
      };
    },
  );

  const transport = new StdioServerTransport();
  await server.connect(transport);
}
