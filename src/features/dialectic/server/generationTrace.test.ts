import type OpenAI from "openai";
import { createGenerationTrace } from "./generationTrace";

function clientWith(response: ReturnType<typeof vi.fn>, chat = vi.fn()) {
  return { responses: { create: response }, chat: { completions: { create: chat } } } as unknown as OpenAI;
}

afterEach(() => vi.restoreAllMocks());

it("records stage durations, repairs and usage without retaining content", async () => {
  const log = vi.spyOn(console, "info").mockImplementation(() => {});
  const create = vi.fn().mockResolvedValue({ output_text: "PRIVATE output", usage: {
    input_tokens: 123, output_tokens: 45, input_tokens_details: { cached_tokens: 0 }
  } });
  const abort = new AbortController();
  const trace = createGenerationTrace("synthesis", "gpt-test", abort.signal);
  const options = { client: clientWith(create), input: "PRIVATE prompt", maxOutputTokens: 50 };
  await trace.generate("critic", options);
  trace.check("critic", false);
  await trace.generate("critic", options, true);
  trace.check("critic", true, true);
  trace.finish("success");
  trace.finish("failed");
  expect(log).toHaveBeenCalledOnce();
  const message = log.mock.calls[0][0] as string;
  const record = JSON.parse(message.slice("anicca.generation ".length));
  expect(record).toMatchObject({ endpoint: "synthesis", outcome: "success", modelCalls: 2, providerCalls: 2, repairCalls: 1, firstPassValid: false });
  expect(record.calls[1]).toMatchObject({ stage: "critic", repair: true, usage: { inputTokens: 123, outputTokens: 45, cachedInputTokens: 0 } });
  expect(record.elapsedMs).toBeGreaterThanOrEqual(0);
  expect(message).not.toContain("PRIVATE");
  expect(create.mock.calls[0][1]).toEqual({ signal: abort.signal });
});

it("requests one JSON object per DeepSeek synthesis stage, including contract and protocol repairs", async () => {
  const chat = vi.fn().mockResolvedValue({ choices: [{ message: { content: "{}" } }] });
  const trace = createGenerationTrace("synthesis", "deepseek-v4-flash", new AbortController().signal);
  const options = { client: clientWith(vi.fn(), chat), input: "只返回 JSON 对象", maxOutputTokens: 50 };
  for (const stage of ["draft", "critic", "audit", "final"] as const) await trace.generate(stage, options);
  await trace.generate("critic", { ...options, input: '补写时只返回 JSON {"addition":"追加段落"}' }, true, undefined, "contract");
  await trace.generate("audit", options, true, undefined, "reviewer_protocol");
  expect(chat).toHaveBeenCalledTimes(6);
  for (const [request] of chat.mock.calls) {
    expect(request).toMatchObject({ thinking: { type: "disabled" }, response_format: { type: "json_object" } });
  }
});

it("only requests a JSON object for the opted-in branch writer", async () => {
  const chat = vi.fn().mockResolvedValue({ choices: [{ message: { content: "{}" } }] });
  const trace = createGenerationTrace("branches", "deepseek-v4-flash", new AbortController().signal);
  const options = { client: clientWith(vi.fn(), chat), input: "只返回 JSON", maxOutputTokens: 40 };
  await trace.generate("branches", options);
  await trace.generate("branches", { ...options, deepSeekJsonObject: true }, true);
  expect(chat.mock.calls[0][0]).not.toHaveProperty("response_format");
  expect(chat.mock.calls[1][0]).toMatchObject({ response_format: { type: "json_object" } });
});

it("leaves other routes and explicit plain text free of synthesis response constraints", async () => {
  const chat = vi.fn().mockResolvedValue({ choices: [{ message: { content: "text" } }] });
  const signal = new AbortController().signal;
  const options = { client: clientWith(vi.fn(), chat), input: "讨论 JSON", maxOutputTokens: 50 };
  for (const endpoint of ["branches", "polarities", "inquiry"] as const) {
    await createGenerationTrace(endpoint, "deepseek-v4-flash", signal).generate("audit", options);
  }
  await createGenerationTrace("synthesis", "deepseek-v4-flash", signal)
    .generate("final", { ...options, input: "只补写一段纯文本", deepSeekJsonObject: false });
  expect(chat).toHaveBeenCalledTimes(4);
  for (const [request] of chat.mock.calls) expect(request).not.toHaveProperty("response_format");
});

it("counts transport fallback and preserves unknown usage", async () => {
  const log = vi.spyOn(console, "info").mockImplementation(() => {});
  const trace = createGenerationTrace("branches", "gpt-test", new AbortController().signal);
  await trace.generate("branches", { input: "secret", maxOutputTokens: 10,
    client: clientWith(vi.fn().mockRejectedValue(new Error("unsupported")), vi.fn().mockResolvedValue({ choices: [{ message: { content: "ok" } }] })) });
  trace.check("branches", true);
  trace.finish("success");
  const record = JSON.parse(String(log.mock.calls[0][0]).slice("anicca.generation ".length));
  expect(record).toMatchObject({ modelCalls: 1, providerCalls: 2, firstPassValid: true });
  expect(record.calls[0]).not.toHaveProperty("usage");
});

it("discards late provider output after cancellation and never starts another stage", async () => {
  const log = vi.spyOn(console, "info").mockImplementation(() => {});
  const abort = new AbortController();
  const create = vi.fn().mockImplementation(async () => { abort.abort(); return { output_text: "late" }; });
  const trace = createGenerationTrace("synthesis", "gpt-test", abort.signal);
  const options = { client: clientWith(create), input: "private", maxOutputTokens: 10 };
  await expect(trace.generate("draft", options)).rejects.toMatchObject({ name: "AbortError" });
  await expect(trace.generate("critic", options)).rejects.toMatchObject({ name: "AbortError" });
  trace.finish("failed");
  const record = JSON.parse(String(log.mock.calls[0][0]).slice("anicca.generation ".length));
  expect(record).toMatchObject({ outcome: "cancelled", modelCalls: 1, firstPassValid: null });
  expect(create).toHaveBeenCalledOnce();
});

it("does not leak provider errors or turn a logging failure into a generation failure", async () => {
  const log = vi.spyOn(console, "info").mockImplementation(() => { throw new Error("logger unavailable"); });
  const trace = createGenerationTrace("branches", "gpt-test", new AbortController().signal);
  await expect(trace.generate("branches", { client: clientWith(vi.fn().mockRejectedValue(new Error("PRIVATE token"))), input: "PRIVATE input", maxOutputTokens: 10 })).rejects.toThrow("PRIVATE token");
  expect(() => trace.finish("failed")).not.toThrow();
  expect(JSON.stringify(log.mock.calls)).not.toContain("PRIVATE");
});

it("records allowlisted contract and review issue codes without accepting arbitrary strings", () => {
  const log = vi.spyOn(console, "info").mockImplementation(() => {});
  const trace = createGenerationTrace("synthesis", "gpt-test", new AbortController().signal);
  trace.check("final", false, false, undefined, { contractIssues: ["synthesis_text_underlength", "PRIVATE" as never] });
  trace.check("audit", false, true, "reviewer_protocol_error", { reviewIssues: [
    { code: "wrong_evidence_owner", field: "useA" }, { code: "invalid_json", field: "PRIVATE" as never }, { code: "PRIVATE" as never }
  ] });
  trace.finish("reviewer_protocol_error");
  const message = String(log.mock.calls[0][0]);
  const recorded = JSON.parse(message.slice("anicca.generation ".length));
  expect(message).not.toContain("PRIVATE");
  expect(recorded.checks).toEqual([
    { stage: "final", valid: false, repair: false, contractIssues: ["synthesis_text_underlength"] },
    { stage: "audit", valid: false, repair: true, reason: "reviewer_protocol_error", reviewIssues: [
      { code: "wrong_evidence_owner", field: "useA" }, { code: "invalid_json" }
    ] }
  ]);
});

it("keeps the bounded second correction after an independently audited single-pass reading", async () => {
  const trace = createGenerationTrace("synthesis", "gpt-test", new AbortController().signal);
  const options = { client: clientWith(vi.fn().mockResolvedValue({ output_text: "ok" })), input: "test", maxOutputTokens: 40 };
  for (const stage of ["draft", "audit", "critic"] as const) await trace.generate(stage, options);
  expect(trace.canRewriteReading()).toBe(false);
  await trace.generate("audit", options);
  expect(trace.canRewriteReading()).toBe(true);
});

it("reserves a count correction only for a quick first revision", async () => {
  const clock = vi.spyOn(performance, "now").mockReturnValue(10);
  const trace = createGenerationTrace("synthesis", "gpt-test", new AbortController().signal);
  const options = { client: clientWith(vi.fn().mockResolvedValue({ output_text: "ok" })), input: "test", maxOutputTokens: 40 };
  for (const stage of ["draft", "audit"] as const) await trace.generate(stage, options);
  expect(trace.canRetryReadingCount()).toBe(false);
  await trace.generate("critic", options, true, undefined, "prose");
  expect(trace.canRetryReadingCount()).toBe(true);
  clock.mockReturnValue(9010);
  expect(trace.canRetryReadingCount()).toBe(false);
});

it("counts a local block only after a prose repair and inside the original time budget", async () => {
  const clock = vi.spyOn(performance, "now").mockReturnValue(10);
  try {
    const trace = createGenerationTrace("synthesis", "gpt-test", new AbortController().signal);
    const options = { client: clientWith(vi.fn().mockResolvedValue({ output_text: "ok" })), input: "test", maxOutputTokens: 40 };
    await trace.generate("draft", options);
    await trace.generate("audit", options);
    await trace.generate("critic", options, true, 12000, "prose");
    expect(trace.canRewriteReading()).toBe(false);
    trace.check("critic", false, true, undefined, { contractIssues: ["synthesis_grounding"] });
    expect(trace.canRewriteReading()).toBe(true);
    clock.mockReturnValue(12010);
    expect(trace.canRewriteReading()).toBe(false);
  } finally {
    clock.mockRestore();
  }
});
