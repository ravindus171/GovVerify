import { describe, it, expect } from "vitest";
import { demoResult, source } from "../src/api/fixtures";
import { mapSession } from "../src/api/http";
import { draftText, trustedSource, webUrl } from "../src/domain/safety";
import { mockApi } from "../src/api/mock";
import { cases } from "../src/api/fixtures";
import { reconcile } from "../src/features/investigation/reducer";
import {
  rectangle,
  position,
  decodeFile,
} from "../src/features/input/redaction";
import en from "../src/i18n/locales/en.json";
import si from "../src/i18n/locales/si.json";
import ta from "../src/i18n/locales/ta.json";
const signal = new AbortController().signal;
const create = () =>
  mockApi.create({ kind: "text", value: cases[0][1] }, "en", "traffic", signal);
describe("input boundaries", () => {
  it.each([
    "javascript:alert(1)",
    "data:text/html,hi",
    "ftp://desk.example",
    "https://u:p@desk.example",
    "//desk.example",
    "http://",
    "http://desk.example /x",
    "https://desk.example\\evil",
  ])("rejects %s", (v) => expect(webUrl(v)).toBeNull());
  it("admits only approved web sources", () => {
    const e = source();
    expect(trustedSource(e)).toBeUndefined();
    expect(trustedSource({ ...e, approval: "approved" })).toContain(
      "https://desk.example",
    );
    expect(
      trustedSource({
        ...e,
        approval: "approved",
        sourceUrl: "javascript:open()",
      }),
    ).toBeUndefined();
  });
  it("masks common identifiers from a draft", () =>
    expect(
      draftText("name@desk.example 0771234567 https://fine.example/test"),
    ).toBe("[email] [number] [link]"));
  it("maps CSS pixels to normalised image coordinates in either drag direction", () => {
    const bounds = { left: 10, top: 50, width: 200, height: 100 };
    expect(
      rectangle(position(210, 150, bounds), position(60, 75, bounds)),
    ).toEqual({ x: 0.25, y: 0.25, w: 0.75, h: 0.75 });
  });
  it("rejects an empty file", async () =>
    await expect(
      decodeFile(new Blob([], { type: "image/png" })),
    ).rejects.toThrow("invalidImage"));
});
describe("session snapshots", () => {
  it("rejects arbitrary input and mismatched fixtures", async () => {
    await expect(
      mockApi.create(
        { kind: "text", value: "different" },
        "ta",
        "traffic",
        signal,
      ),
    ).rejects.toThrow("unmatched");
  });
  it("maps the envelope and rejects unknown verdicts and missing terminal results", async () => {
    const s = await create();
    expect(mapSession({ session: s }).id).toBe(s.id);
    expect(() =>
      mapSession({ session: { ...s, status: "completed" } }),
    ).toThrow();
    expect(() =>
      mapSession({
        session: {
          ...s,
          status: "completed",
          result: { ...demoResult("traffic", []), verdict: "safe" },
        },
      }),
    ).toThrow();
  });
  it("ignores stale revisions, other IDs, regressions and duplicate event IDs", async () => {
    const s = await create();
    const next = reconcile(s, {
      ...s,
      revision: 1,
      status: "investigating",
      events: [...s.events, ...s.events],
    });
    expect(next.events).toHaveLength(1);
    expect(reconcile(next, s)).toBe(next);
    expect(reconcile(next, { ...s, id: "other", revision: 2 })).toBe(next);
    expect(reconcile(next, { ...s, revision: 2 })).toBe(next);
  });
  it("releases temporary sessions", async () => {
    const s = await create();
    mockApi.release(s.id);
    await expect(mockApi.read(s.id, signal)).rejects.toThrow("unknownSession");
  });
  it("preserves distinct evidence limitations", () => {
    expect(demoResult("staleCase", []).evidence[0].freshness).toBe("stale");
    expect(demoResult("conflictCase", []).evidence).toHaveLength(2);
    expect(demoResult("insufficient", []).evidence).toEqual([]);
  });
});
it.each([si, ta])(
  "covers every interface key and interpolation",
  (resource) => {
    expect(Object.keys(resource).sort()).toEqual(Object.keys(en).sort());
    for (const k of Object.keys(en) as (keyof typeof en)[])
      expect(resource[k].match(/{{\w+}}/g)?.sort()).toEqual(
        en[k].match(/{{\w+}}/g)?.sort(),
      );
  },
);
