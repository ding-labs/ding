import type { GateState } from "./schema.js";

export const EXIT_APPROVED = 0;
export const EXIT_ERROR = 1;
export const EXIT_DENIED = 10;
export const EXIT_CUSTOM = 11;
export const EXIT_TIMEOUT = 124;
export const EXIT_CANCELED = 130;

export function exitCodeForGate(gate: Pick<GateState, "status" | "options" | "decision">): number {
  if (gate.status === "timed_out") return EXIT_TIMEOUT;
  if (gate.status === "canceled") return EXIT_CANCELED;
  if (gate.status !== "resolved" || !gate.decision) return EXIT_ERROR;

  const selected = gate.options.find((o) => o.id === gate.decision?.optionId);
  const outcome = gate.decision.outcome ?? selected?.outcome ?? "custom";
  if (outcome === "approve") return EXIT_APPROVED;
  if (outcome === "deny") return EXIT_DENIED;
  return EXIT_CUSTOM;
}
