import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { httpApi } from "../src/api/http";
import type { InvestigationSession } from "../src/domain/models";
class FakeStream {
  static connections: FakeStream[] = [];
  onmessage: ((event: MessageEvent<string>) => void) | null = null;
  onerror: (() => void) | null = null;
  close = vi.fn();
  constructor(readonly url: string) {
    FakeStream.connections.push(this);
  }
  send(session: InvestigationSession) {
    this.onmessage?.(
      new MessageEvent("message", { data: JSON.stringify({ session }) }),
    );
  }
}
const snapshot: InvestigationSession = {
  id: "owned",
  revision: 1,
  status: "extracting",
  language: "en",
  claims: null,
  question: null,
  events: [],
  result: null,
  capabilities: { clarify: false, draft: false, followUp: false },
};
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubEnv("VITE_API_SSE", "true");
  vi.stubGlobal("EventSource", FakeStream);
  FakeStream.connections = [];
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
it("reconnects with a cursor, skips stale data and closes on terminal state", async () => {
  const update = vi.fn();
  const promise = httpApi.watch(
    "owned",
    0,
    update,
    new AbortController().signal,
  );
  const first = FakeStream.connections[0];
  first.send(snapshot);
  first.send(snapshot);
  first.onerror?.();
  await vi.advanceTimersByTimeAsync(600);
  const second = FakeStream.connections[1];
  expect(second.url).toMatch(/after=1$/);
  second.send({ ...snapshot, revision: 2, status: "failed" });
  await promise;
  expect(update).toHaveBeenCalledTimes(2);
  expect(first.close).toHaveBeenCalled();
  expect(second.close).toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(0);
});
it("bounds reconnection attempts", async () => {
  const stopped = expect(
    httpApi.watch("owned", 0, vi.fn(), new AbortController().signal),
  ).rejects.toThrow("networkFail");
  for (const wait of [600, 1200]) {
    FakeStream.connections.at(-1)!.onerror?.();
    await vi.advanceTimersByTimeAsync(wait);
  }
  FakeStream.connections.at(-1)!.onerror?.();
  await stopped;
  expect(FakeStream.connections).toHaveLength(3);
  expect(vi.getTimerCount()).toBe(0);
});
it("cancels pending reconnects when leaving the route", async () => {
  const controller = new AbortController();
  const stopped = expect(
    httpApi.watch("owned", 0, vi.fn(), controller.signal),
  ).rejects.toThrow("Aborted");
  FakeStream.connections[0].onerror?.();
  controller.abort();
  await stopped;
  await vi.advanceTimersByTimeAsync(1200);
  expect(FakeStream.connections).toHaveLength(1);
  expect(vi.getTimerCount()).toBe(0);
});
it("rejects another session delivered to this stream", async () => {
  const update = vi.fn();
  const stopped = expect(
    httpApi.watch("owned", 0, update, new AbortController().signal),
  ).rejects.toThrow("badResponse");
  FakeStream.connections[0].send({ ...snapshot, id: "different" });
  await stopped;
  expect(update).not.toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(0);
});
