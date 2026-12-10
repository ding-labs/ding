import { z } from "zod";

export const GateOptionSchema = z.object({
  id: z
    .string()
    .min(1)
    .max(32)
    .regex(/^[a-z0-9][a-z0-9_-]*$/, "Option id must be lowercase alphanumeric/dash/underscore"),
  label: z.string().min(1).max(32),
  style: z.enum(["primary", "danger", "default"]).default("default"),
  outcome: z.enum(["approve", "deny", "custom"]).default("custom"),
});

export type GateOption = z.infer<typeof GateOptionSchema>;

export const DEFAULT_GATE_OPTIONS: readonly GateOption[] = [
  { id: "approve", label: "Approve", style: "primary", outcome: "approve" },
  { id: "deny", label: "Deny", style: "danger", outcome: "deny" },
];

export const ContextBlockSchema = z.object({
  kind: z.enum(["diff", "command", "log", "json", "text"]).default("text"),
  label: z.string().min(1).max(120).optional(),
  content: z.string().max(65_536),
  scrubbedCount: z.number().int().nonnegative().optional(),
  truncated: z.boolean().optional(),
});

export type ContextBlock = z.infer<typeof ContextBlockSchema>;

export const SourceMetaSchema = z.object({
  kind: z.enum(["mcp", "cli", "github-action", "http"]).default("http"),
  agent: z.string().min(1).max(64).optional(),
  repo: z.string().min(1).max(160).optional(),
  ref: z.string().min(1).max(120).optional(),
  runUrl: z.string().url().max(512).optional(),
});

export type SourceMeta = z.infer<typeof SourceMetaSchema>;

export const NotifyRequestSchema = z.object({
  title: z.string().trim().min(1).max(140),
  body: z.string().max(4_096).optional(),
  severity: z.enum(["info", "warn", "error"]).default("info"),
  context: ContextBlockSchema.optional(),
  idempotencyKey: z.string().min(1).max(128).optional(),
  source: SourceMetaSchema.optional(),
});

export type NotifyRequest = z.input<typeof NotifyRequestSchema>;
export type ParsedNotifyRequest = z.infer<typeof NotifyRequestSchema>;

export const GateRequestSchema = z.object({
  title: z.string().trim().min(1).max(140),
  body: z.string().max(4_096).optional(),
  context: ContextBlockSchema.optional(),
  options: z
    .array(GateOptionSchema)
    .min(2)
    .max(4)
    .refine((opts) => new Set(opts.map((o) => o.id)).size === opts.length, {
      message: "Option ids must be unique",
    })
    .optional(),
  allowReply: z.boolean().default(true),
  timeoutSeconds: z.number().int().min(10).max(86_400).default(600),
  onTimeout: z.enum(["deny", "expire"]).default("deny"),
  idempotencyKey: z.string().min(1).max(128).optional(),
  source: SourceMetaSchema.optional(),
});

export type GateRequest = z.input<typeof GateRequestSchema>;
export type ParsedGateRequest = z.infer<typeof GateRequestSchema>;

export const DecideRequestSchema = z.object({
  optionId: z.string().min(1).max(32),
  reply: z.string().max(2_000).optional(),
});

export type DecideRequest = z.infer<typeof DecideRequestSchema>;

export const GateStatusSchema = z.enum(["pending", "resolved", "timed_out", "canceled"]);
export type GateStatus = z.infer<typeof GateStatusSchema>;

export const DecidedViaSchema = z.enum(["web_push_card", "slack", "api", "timeout", "cancel"]);
export type DecidedVia = z.infer<typeof DecidedViaSchema>;

export const DecisionReceiptSchema = z.object({
  status: z.enum(["resolved", "timed_out", "canceled"]),
  optionId: z.string().optional(),
  optionLabel: z.string().optional(),
  outcome: z.enum(["approve", "deny", "custom"]).optional(),
  reply: z.string().optional(),
  decidedBy: z.string().optional(),
  decidedVia: DecidedViaSchema,
  decidedAt: z.string(),
  decisionHash: z.string(),
});

export type DecisionReceipt = z.infer<typeof DecisionReceiptSchema>;

export const GateStateSchema = z.object({
  id: z.string(),
  workspaceId: z.string(),
  mode: z.enum(["notify", "gate"]),
  title: z.string(),
  body: z.string().optional(),
  severity: z.enum(["info", "warn", "error"]).optional(),
  context: ContextBlockSchema.optional(),
  options: z.array(GateOptionSchema),
  allowReply: z.boolean(),
  onTimeout: z.enum(["deny", "expire"]),
  status: GateStatusSchema,
  createdAt: z.string(),
  timeoutAt: z.string(),
  source: SourceMetaSchema.optional(),
  decision: DecisionReceiptSchema.optional(),
});

export type GateState = z.infer<typeof GateStateSchema>;

export const WebPushSubscriptionSchema = z.object({
  endpoint: z.string().url().max(2_048),
  keys: z.object({
    p256dh: z.string().min(16).max(256),
    auth: z.string().min(8).max(128),
  }),
  deviceLabel: z.string().min(1).max(80).optional(),
});

export type WebPushSubscription = z.infer<typeof WebPushSubscriptionSchema>;

export const SlackChannelConfigSchema = z.object({
  botToken: z.string().min(10).max(256),
  signingSecret: z.string().min(10).max(128),
  channelId: z.string().min(2).max(64),
});

export type SlackChannelConfig = z.infer<typeof SlackChannelConfigSchema>;

export const PairCompleteSchema = z.object({
  subscription: WebPushSubscriptionSchema.optional(),
  deviceLabel: z.string().min(1).max(80).optional(),
});

export type PairCompleteRequest = z.infer<typeof PairCompleteSchema>;

export const CreateKeyRequestSchema = z.object({
  label: z.string().trim().min(1).max(64),
  scope: z.enum(["all", "gate", "notify"]).default("all"),
});

export type CreateKeyRequest = z.infer<typeof CreateKeyRequestSchema>;

export interface CreateGateResponse {
  gate: GateState;
  cardUrl: string;
  waitUrl: string;
  waitToken: string;
  replayed?: boolean;
}

export interface NotifyResponse {
  id: string;
  delivered: boolean;
  replayed?: boolean;
  channels: {
    webPush: { sent: number; failed: number };
    slack: { sent: boolean; error?: string };
  };
}

export const StoredKeySummarySchema = z.object({
  id: z.string(),
  label: z.string(),
  scope: z.enum(["all", "gate", "notify"]),
  createdAt: z.string(),
  revokedAt: z.string().nullable(),
});

export type StoredKeySummary = z.infer<typeof StoredKeySummarySchema>;

export const InboxItemSummarySchema = z.object({
  id: z.string(),
  mode: z.enum(["notify", "gate"]),
  title: z.string(),
  body: z.string().nullable().optional(),
  severity: z.string().nullable(),
  status: z.union([GateStatusSchema, z.literal("notified")]),
  source: SourceMetaSchema.nullable(),
  decision: DecisionReceiptSchema.nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export type InboxItemSummary = z.infer<typeof InboxItemSummarySchema>;

export const InboxSummarySchema = z.object({
  items: z.array(InboxItemSummarySchema),
  pushCount: z.number().int().nonnegative(),
  slackConfigured: z.boolean(),
  slackChannelId: z.string().nullable(),
  keys: z.array(StoredKeySummarySchema),
});

export type InboxSummary = z.infer<typeof InboxSummarySchema>;

export function parseOptionsFlag(raw: string): GateOption[] {
  const parts = raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (parts.length < 2 || parts.length > 4) {
    throw new Error("Options must contain between 2 and 4 comma-separated choices");
  }
  return parts.map((label, idx) => {
    const id = label
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 32);
    if (!id) {
      throw new Error(`Invalid option label: ${label}`);
    }
    const lower = label.toLowerCase();
    const isDeny =
      lower === "deny" ||
      lower === "reject" ||
      lower === "abort" ||
      lower === "no" ||
      lower === "cancel" ||
      lower === "stop";
    const isApprove =
      idx === 0 &&
      (lower === "approve" ||
        lower === "ship" ||
        lower === "deploy" ||
        lower === "yes" ||
        lower === "proceed" ||
        lower === "confirm" ||
        lower === "merge" ||
        lower === "allow");
    return {
      id,
      label: label.slice(0, 32),
      style: isApprove ? "primary" : isDeny ? "danger" : idx === 0 ? "primary" : "default",
      outcome: isApprove ? "approve" : isDeny ? "deny" : "custom",
    };
  });
}
