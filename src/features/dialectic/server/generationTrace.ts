import { randomUUID } from "node:crypto";
import { generateText, type GenerateTextOptions, type TokenUsage } from "@/lib/openai/generateText";
import { DIALECTIC_POLICY_CARD_VERSION, type DialecticPolicyCard } from "./policyCards";

export const DIALECTIC_PROMPT_VERSION = "seed-flow-2026-12-27-clarity";

const synthesisContractIssues = [
  "synthesis_json", "synthesis_truncated", "synthesis_root_keys", "synthesis_keys", "synthesis_revision_mismatch", "synthesis_field_types", "synthesis_text_empty",
  "synthesis_text_underlength", "synthesis_text_overlength", "synthesis_summary", "synthesis_label", "synthesis_change",
  "synthesis_unsupported_quantity", "synthesis_grounding", "synthesis_deferred", "synthesis_applicable_cards", "synthesis_semantic_audit", "synthesis_expansion"
] as const;
export type SynthesisContractIssueCode = typeof synthesisContractIssues[number];

const reviewProtocolCodes = [
  "output_truncated", "empty_json", "invalid_json_root", "duplicate_json_key", "invalid_json", "invalid_verdict", "missing_evidence", "invalid_evidence",
  "evidence_too_short", "evidence_too_long", "wrong_evidence_owner", "unmatched_evidence",
  "unknown_evidence_unit", "invalid_evidence_range"
] as const;
const reviewEvidenceFields = ["sourceA", "sourceB", "useA", "useB", "consequence", "gap", "opening", "thesis", "target", "premise"] as const;
export type ReviewEvidenceField = typeof reviewEvidenceFields[number];
export type ReviewProtocolIssue = { code: typeof reviewProtocolCodes[number]; field?: ReviewEvidenceField };

type CheckDetails = {
  contractIssues?: readonly SynthesisContractIssueCode[];
  reviewIssues?: readonly ReviewProtocolIssue[];
  recovered?: boolean;
};
type Stage = "branches" | "polarities" | "draft" | "critic" | "audit" | "final";
type Outcome = "success" | "invalid_output" | "reviewer_protocol_error" | "failed" | "cancelled";
type Call = {
  stage: Stage;
  repair: boolean;
  repairKind?: "contract" | "reviewer_protocol" | "prose";
  elapsedMs: number;
  outcome: "success" | "failed" | "cancelled";
  transport?: string;
  providerCalls: number;
  usage?: TokenUsage;
};

/** Request-local metadata only: never accepts prompts, output, or error messages as log fields. */
export function createGenerationTrace(endpoint: "branches" | "synthesis" | "polarities" | "inquiry", model: string, signal: AbortSignal) {
  const started = performance.now();
  const traceId = randomUUID();
  const calls: Call[] = [];
  const checks: ({ stage: Stage; repair: boolean; valid: boolean; reason?: "reviewer_protocol_error" } & CheckDetails)[] = [];
  let finished = false;
  let policyCards: { candidateIds: string[]; applicableIds?: string[] } | undefined;
  return {
    async generate(stage: Stage, options: Omit<GenerateTextOptions, "model" | "signal" | "onProviderCall">, repair = false, timeoutMs?: number, repairKind?: Call["repairKind"]) {
      signal.throwIfAborted();
      const bounded = timeoutMs ? new AbortController() : null;
      const abort = () => bounded?.abort(signal.reason);
      signal.addEventListener("abort", abort, { once: true });
      const timer = timeoutMs ? setTimeout(() => bounded?.abort(new DOMException("Review timed out", "TimeoutError")), timeoutMs) : null;
      const callSignal = bounded?.signal || signal;
      const call: Call = { stage, repair, ...(repairKind ? { repairKind } : {}), elapsedMs: 0, outcome: "failed", providerCalls: 0 };
      calls.push(call);
      const callStarted = performance.now();
      try {
        // Synthesis repairs also return objects, including expansion's { addition }.
        // Select by contract, never by keywords in the user's material.
        const deepSeekJsonObject = endpoint === "branches" && stage === "branches"
          ? options.deepSeekJsonObject === true
          : endpoint === "synthesis" && ["draft", "critic", "audit", "final"].includes(stage) && options.deepSeekJsonObject !== false;
        const result = await generateText({
          ...options, model, signal: callSignal, deepSeekJsonObject,
          onProviderCall() { call.providerCalls += 1; }
        });
        callSignal.throwIfAborted();
        signal.throwIfAborted();
        call.outcome = "success";
        call.transport = result.transport;
        call.usage = result.usage;
        return result;
      } catch (error) {
        call.outcome = callSignal.aborted ? "cancelled" : "failed";
        callSignal.throwIfAborted();
        throw error;
      } finally {
        if (timer) clearTimeout(timer);
        signal.removeEventListener("abort", abort);
        call.elapsedMs = Math.round(performance.now() - callStarted);
      }
    },
    // Borrow the unused draft repair only if the sole correction left a
    // complete but short decision. Never extend a slow or retried draft.
    canCompleteDecision() {
      return endpoint === "synthesis" && calls.length === 3 && calls[0].stage === "draft" &&
        calls[1].stage === "critic" && !calls[1].repair && calls[2].stage === "critic" &&
        calls[2].repairKind === "contract" && calls.every(call => call.providerCalls <= 1) &&
        performance.now() - started < 9000;
    },
    // A count-only failure can spend the unspent format slot, with
    // room for a new audit. Do not extend a slow or retried chain.
    canRetryReadingCount() {
      const latest = calls[calls.length - 1];
      return endpoint === "synthesis" && calls.length <= 4 && latest?.stage === "critic" &&
        latest.repairKind === "prose" && calls.every(call => call.providerCalls <= 1) &&
        performance.now() - started < 9000;
    },
    // A fresh reading and its mandatory audit can only use the two
    // unspent repair calls. No extension after a slow or retried request.
    canRewriteReading() {
      const stages = calls.map(call => call.stage).join(",");
      // A local grounding failure replaces an audit call. A rejected
      // revision still counts as reviewed when the first rejection came
      // from the model, or when both checks were local.
      const last = checks[checks.length - 1];
      const blockedRevision = calls[calls.length - 1]?.repairKind === "prose" &&
        last?.stage === "critic" && last.repair && !last.valid && last.contractIssues?.includes("synthesis_grounding") &&
        (stages === "draft,audit,critic" || stages === "draft,critic");
      const combinedReading = endpoint === "synthesis" && (stages === "draft,audit,critic,audit" ||
        (stages === "draft,critic,audit" && calls[1].repairKind === "prose") || !!blockedRevision);
      return (calls.length === 5 || combinedReading) && calls.every(call => call.providerCalls <= 1) && performance.now() - started < 12000;
    },
    recordPolicyCards(candidates: DialecticPolicyCard[], applicable?: DialecticPolicyCard[]) {
      policyCards = {
        candidateIds: candidates.map(card => card.id),
        ...(applicable ? { applicableIds: applicable.map(card => card.id) } : {})
      };
    },
    check(stage: Stage, valid: boolean, repair = false, reason?: "reviewer_protocol_error", details?: CheckDetails) {
      const contractIssues = details?.contractIssues?.filter(code => synthesisContractIssues.includes(code));
      const reviewIssues = details?.reviewIssues?.flatMap(({ code, field }) =>
        reviewProtocolCodes.includes(code) ? [{ code, ...(field && reviewEvidenceFields.includes(field) ? { field } : {}) }] : []);
      checks.push({ stage, repair, valid, ...(reason ? { reason } : {}),
        ...(details?.recovered === true ? { recovered: true } : {}),
        ...(contractIssues?.length ? { contractIssues } : {}), ...(reviewIssues?.length ? { reviewIssues } : {}) });
    },
    finish(outcome: Outcome) {
      if (finished) return;
      finished = true;
      // Model is an operator-configured identifier; redact arbitrary submitted strings.
      const modelId = /^[a-zA-Z0-9_.:/-]{1,100}$/.test(model) ? model : "unrecognized";
      const record = {
        schemaVersion: 1, traceId, endpoint, model: modelId,
        promptVersion: DIALECTIC_PROMPT_VERSION, policyVersion: DIALECTIC_POLICY_CARD_VERSION,
        outcome: signal.aborted ? "cancelled" : outcome,
        elapsedMs: Math.round(performance.now() - started),
        modelCalls: calls.length, repairCalls: calls.filter(call => call.repair).length,
        providerCalls: calls.reduce((sum, call) => sum + call.providerCalls, 0),
        firstPassValid: (outcome === "success" || outcome === "invalid_output") && !signal.aborted && checks.length
          ? checks.every(check => check.valid && !check.repair) : null,
        calls, checks, policyCards
      };
      // Logging must never change generation or its error behavior.
      try { console.info(`anicca.generation ${JSON.stringify(record)}`); } catch { /* best effort */ }
    }
  };
}

export type GenerationTrace = ReturnType<typeof createGenerationTrace>;
