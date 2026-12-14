import { liveGenerationMonitor } from "./thought-flow.mjs";

function response(status, data) {
  return {
    fetch: async () => ({ status: () => status, json: async () => data }),
    fulfill: vi.fn()
  };
}

it("reports a rejected synthesis even before the workspace wait starts", async () => {
  const monitor = liveGenerationMonitor();
  const call = { endpoint: "/api/synthesis" };
  const body = { error: "invalid_model_output", details: "synthesis prose could not be verified" };
  const route = response(502, body);
  await monitor.forward(route, call);
  expect(route.fulfill).toHaveBeenCalledOnce();
  expect(call).toMatchObject({ status: 502, response: body, elapsedMs: expect.any(Number) });
  await expect(monitor.wait(new Promise(() => {}))).rejects.toThrow("/api/synthesis HTTP 502: invalid_model_output – synthesis prose could not be verified");
});

it("interrupts an existing wait on network failure and aborts the route", async () => {
  const monitor = liveGenerationMonitor();
  const pending = monitor.wait(new Promise(() => {}));
  const route = { fetch: async () => { throw new Error("timeout"); }, abort: vi.fn(async () => {}) };
  await monitor.forward(route, { endpoint: "/api/branches" });
  await expect(pending).rejects.toThrow("/api/branches: timeout");
  expect(route.abort).toHaveBeenCalledOnce();
});

it("keeps waiting for persistence after a successful deferred response", async () => {
  const monitor = liveGenerationMonitor();
  await monitor.forward(response(200, { outcome: "deferred" }), { endpoint: "/api/synthesis" });
  await expect(monitor.wait(Promise.resolve("saved"))).resolves.toBe("saved");
  await expect(monitor.wait(Promise.reject(new Error("workspace timeout")))).rejects.toThrow("workspace timeout");
});
