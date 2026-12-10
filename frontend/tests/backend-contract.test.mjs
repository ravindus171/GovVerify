import { after, afterEach, before, test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "vite";
import { readFile } from "node:fs/promises";

let server, api;
const originalFetch = globalThis.fetch;
before(async () => {
  server = await createServer({
    configFile: false,
    logLevel: "silent",
    server: { middlewareMode: true, hmr: false },
    appType: "custom",
  });
  ({ httpApi: api } = await server.ssrLoadModule("/src/api/http.ts"));
});
afterEach(() => {
  globalThis.fetch = originalFetch;
});
after(async () => server?.close());
const signal = () => new AbortController().signal;

test("text and a flattened image share one multipart request", async () => {
  globalThis.fetch = async (url, init) => {
    assert.equal(url, "/api/investigate");
    const form = init.body;
    assert.ok(form instanceof FormData);
    assert.equal(form.get("text"), "Sample message");
    assert.equal(form.get("image").type, "image/png");
    assert.equal(form.get("mode"), "agent");
    assert.equal(form.get("language"), "ta");
    assert.equal(form.get("service_hint"), "passport");
    assert.equal(form.get("citizen_note"), "already paid");
    return Response.json(
      { id: "example-id", status: "running" },
      { status: 202 },
    );
  };
  const s = await api.create(
    {
      kind: "text",
      value: "Sample message",
      file: new Blob(["test"], { type: "image/png" }),
      mode: "agent",
      serviceHint: "passport",
      citizenNote: "already paid",
    },
    "ta",
    null,
    signal(),
  );
  assert.equal(s.id, "example-id");
  assert.equal(s.result, null);
});
test("clarification reads server candidates and posts only the selected answer", async () => {
  globalThis.fetch = async () =>
    Response.json({
      id: "example-id",
      status: "needs_clarification",
      run: 1,
      clarification: {
        question: "Which service?",
        candidates: [{ name: "Passport", id: "passport" }],
      },
      result: null,
    });
  const s = await api.read("example-id", signal());
  assert.equal(s.status, "clarification");
  assert.deepEqual(s.question.candidates, ["Passport"]);
  globalThis.fetch = async (url, init) => {
    assert.equal(url, "/api/investigations/example-id/clarify");
    assert.deepEqual(JSON.parse(init.body), { answer: "Passport" });
    return Response.json({ id: "example-id" });
  };
  assert.equal(
    (
      await api.clarify(
        s.id,
        { answer: "Passport", questionId: "1", corrections: {} },
        "en",
        signal(),
      )
    ).status,
    "investigating",
  );
});
test("report recipients and subject come from the report endpoint", async () => {
  const recipients = [
    { name: "Test service", contact: "test@example.invalid" },
  ];
  globalThis.fetch = async (url, init) => {
    assert.equal(url, "/api/report-draft");
    assert.deepEqual(JSON.parse(init.body), { investigation_id: "example-id" });
    return Response.json({
      subject: "Fixture",
      body: "Draft text",
      note: "Review locally",
      recipients,
    });
  };
  const draft = await api.draft("example-id", "report", "en", signal());
  assert.equal(draft.subject, "Fixture");
  assert.deepEqual(draft.recipients, recipients);
});
test("error statuses remain distinguishable to callers", async () => {
  for (const [status, key] of [
    [404, "notFound"],
    [413, "tooLarge"],
    [415, "invalidImage"],
    [422, "invalidInput"],
    [429, "rateLimit"],
    [503, "networkFail"],
  ]) {
    globalThis.fetch = async () => new Response(null, { status });
    await assert.rejects(() => api.read("test", signal()), { key });
  }
});
test("invalid citizen input is rejected before a request is sent", async () => {
  globalThis.fetch = () => assert.fail("unexpected network request");
  for (const [input, key] of [
    [{ kind: "text", value: "  " }, "invalidInput"],
    [{ kind: "text", value: "a".repeat(5001) }, "invalidInput"],
    [
      { kind: "url", value: "example.invalid", serviceHint: "x".repeat(301) },
      "invalidInput",
    ],
    [
      { kind: "text", value: "hello", citizenNote: "x".repeat(1001) },
      "invalidInput",
    ],
    [
      { kind: "image", file: new Blob(["x"], { type: "application/pdf" }) },
      "invalidImage",
    ],
    [
      {
        kind: "image",
        file: new Blob([new Uint8Array(5 * 1024 * 1024 + 1)], {
          type: "image/png",
        }),
      },
      "tooLarge",
    ],
  ])
    await assert.rejects(api.create(input, "en", null, signal()), { key });
  await assert.rejects(api.follow("id", " ".repeat(2), "en", signal()), {
    key: "invalidInput",
  });
  await assert.rejects(
    api.clarify("id", { answer: "x".repeat(301) }, "en", signal()),
    { key: "clearQuestion" },
  );
});

const exampleState = () => ({
  id: "sample",
  status: "completed",
  run: 2,
  clarification: null,
  result: {
    claims: {
      institution_claimed: "",
      service_query: "",
      method: "other",
      amount_lkr: null,
      urls: ["https://sample.invalid/path"],
      summary: "Test",
      pressure_tactics: true,
      asks_for_secrets: false,
      language: "si",
      screenshot_text: "😀 Call now",
    },
    manipulation: [
      {
        source: "screenshot_text",
        quote: "Call",
        start: 2,
        end: 6,
        tactic: "urgency",
        label: { si: "ඉක්මන්" },
        explanation: { en: "A deadline", si: "කාල සීමාවක්" },
      },
    ],
    verdict: {
      outcome: "unverified",
      disclosures: [],
      reasons: [
        {
          code: "sample",
          tool: "lookup_service",
          severity: "blocking",
          message: "Incomplete coverage",
          evidence_ids: ["E1"],
        },
      ],
    },
    guidance: [],
    explanation: "Test explanation",
    explanation_source: "template_guarded",
    mode: "agent",
    review: { rounds: 1, searches_tried: ["passport"], question: null },
    tool_results: [],
  },
});

test("result retains verified spans, localized explanations, review provenance and bounded citations", async () => {
  const state = exampleState();
  const ref = {
    id: "E1",
    publisher: "Registry",
    url: "https://sample.invalid/path",
    last_verified_at: null,
    review_status: "approved",
    directly_fetched: false,
  };
  state.result.tool_results.push(
    {
      tool: "lookup_procedure",
      status: "documented",
      summary: "One rule",
      fees: [{ evidence: [ref] }],
      unrelated: { ...ref, id: "unrelated" },
    },
    {
      tool: "check_freshness",
      status: "stale_or_unverified",
      summary: "Pending",
      sources: [{ id: "E1", state: "never_verified" }],
    },
  );
  globalThis.fetch = async () => Response.json(state);
  const s = await api.read("sample", signal());
  const { trustedSource } = await server.ssrLoadModule("/src/domain/safety.ts");
  assert.equal(s.claims.messageLanguage, "si");
  assert.equal(s.result.review.rounds, 1);
  assert.equal(s.result.explanationSource, "template_guarded");
  assert.equal(s.result.findings[0].severity, "blocking");
  assert.equal(s.result.findings[1].descriptions.si, "කාල සීමාවක්");
  assert.deepEqual(
    s.result.evidence.map((e) => e.id),
    ["E1"],
  );
  assert.equal(s.result.evidence[0].freshness, "neverVerified");
  assert.equal(s.result.evidence[0].directlyFetched, false);
  assert.equal(trustedSource(s.result.evidence[0]), undefined);
  const { quoteParts } = await server.ssrLoadModule(
    "/src/features/investigation/highlights.ts",
  );
  assert.deepEqual(
    quoteParts(s.claims.screenshotText, "screenshot_text", s.result.spans)
      .filter((p) => p.highlighted)
      .map((p) => p.text),
    ["Call"],
  );
  assert.equal(
    quoteParts("😀 Call now", "message", s.result.spans).some(
      (p) => p.highlighted,
    ),
    false,
  );
  assert.equal(
    quoteParts("different", "screenshot_text", s.result.spans).some(
      (p) => p.highlighted,
    ),
    false,
  );
});

test("reopening a retained check replays its current run without another result request", async () => {
  const state = exampleState();
  globalThis.fetch = async () => Response.json(state);
  const snapshot = await api.read("sample", signal());
  const original = globalThis.EventSource;
  let last;
  const source = Object.assign(new EventTarget(), {
    readyState: 0,
    close() {},
  });
  globalThis.EventSource = function () {
    return source;
  };
  try {
    globalThis.fetch = () => assert.fail("unexpected extra request");
    const watched = api.watch(
      "sample",
      snapshot.revision,
      (s) => {
        last = s;
      },
      signal(),
      snapshot,
    );
    const emit = (type, run, seq, fields = {}) =>
      source.dispatchEvent(
        new MessageEvent(type, {
          data: JSON.stringify({ type, run, seq, ...fields }),
        }),
      );
    source.dispatchEvent(new Event("error")); // transient network error: EventSource reconnects
    emit("status", 1, 1);
    emit("step", 2, 2, {
      step: "investigate",
      status: "started",
      parallel: true,
    });
    emit("qr", 2, 3, { payloads: ["sample.invalid"] });
    emit("step", 2, 4, { step: "investigate", status: "done" });
    emit("tool", 2, 5, {
      tool: "verify_domain",
      status: "unknown_host",
      summary: "Unknown",
    });
    emit("tool", 2, 6, {
      tool: "check_web_risk",
      status: "future_status",
      summary: "Unknown",
    });
    emit("review", 2, 7, {
      round: 1,
      enough: false,
      reason: "More context",
      gaps: ["sender_missing"],
      requests: [{ check: "ask_citizen", value: "Who sent this?" }],
    });
    emit("status", 2, 8, { status: "completed" });
    await watched;
    assert.equal(last.status, "completed");
    assert.equal(last.events.length, 5);
    assert.equal(
      last.events.find((e) => e.tool === "verify_domain").status,
      "unavailable",
    );
    assert.equal(
      last.events.find((e) => e.tool === "check_web_risk").status,
      "unavailable",
    );
    assert.equal(last.events.find((e) => e.tool === "review").reviewRound, 1);
    assert.equal(
      last.events.find((e) => e.tool === "review").reviewEnough,
      false,
    );
    assert.equal(
      last.events.find((e) => e.tool === "investigate").parallel,
      true,
    );
    assert.equal(
      last.events.find((e) => e.tool === "qr").detail,
      "sample.invalid",
    );
  } finally {
    globalThis.EventSource = original;
  }
});

test("incomplete evidence stays unknown and an invalid verdict fails closed", async () => {
  const state = exampleState();
  globalThis.fetch = async () => Response.json(state);
  const s = await api.read("sample", signal());
  assert.deepEqual(s.result.evidence, []);
  assert.equal(s.result.urls[0].threat.status, "unavailable");
  delete state.result.tool_results;
  delete state.result.claims;
  const partial = await api.read("sample", signal());
  assert.equal(partial.status, "partial");
  assert.equal(partial.result.verdict, "unverified");
  assert.equal(partial.claims, null);
  state.result.verdict.outcome = "guaranteed";
  await assert.rejects(api.read("sample", signal()), { key: "badResponse" });
});

test("Web Risk threat, no-match, unavailable and not-applicable statuses stay distinct", async () => {
  const { webRiskLabelKey } = await server.ssrLoadModule("/src/features/investigation/webRiskPresentation.ts");
  const raw = exampleState();
  const url = raw.result.claims.urls[0];
  const cases = [
    ["threat_found", "known_threat"], ["no_threat_found", "no_match"],
    ["unavailable", "unavailable"], ["not_applicable", "skipped"],
  ];
  for (const [providerStatus, expected] of cases) {
    raw.result.tool_results = [{ tool: "check_web_risk", status: providerStatus, summary: "Test", url }];
    globalThis.fetch = async () => Response.json(raw);
    assert.equal((await api.read("sample", signal())).result.urls[0].threat.status, expected);
    const keys = { known_threat: "webRiskDetectedGeneric", no_match: "webRiskNoMatch", unavailable: "webRiskUnavailable", skipped: "webRiskNotApplicable" };
    assert.equal(webRiskLabelKey(expected), keys[expected]);
  }
  for (const lang of ["en", "si", "ta"]) {
    const labels = await server.ssrLoadModule(`/src/i18n/locales/${lang}.json`);
    for (const key of ["webRiskDetectedGeneric", "webRiskNoMatch", "webRiskUnavailable", "webRiskNotApplicable"])
      assert.ok(labels.default[key]);
  }
});

test("backend service findings are preserved when extracted claims have no service", async () => {
  const raw = exampleState();
  raw.result.claims.service_query = "";
  raw.result.tool_results = [
    {
      tool: "lookup_service",
      status: "matched",
      summary: "Backend match",
      service: { id: "govpay_general" },
    },
  ];
  raw.result.verdict.reasons = [
    {
      code: "channel_not_listed",
      severity: "blocking",
      tool: "verify_channel",
      message: "Backend channel finding",
      evidence_ids: [],
    },
  ];
  globalThis.fetch = async () => Response.json(raw);
  const mapped = await api.read("sample", signal());
  assert.equal(mapped.claims.service, null);
  assert.equal(mapped.result.serviceId, "govpay_general");
  assert.equal(
    mapped.result.findings[0].explanation,
    raw.result.verdict.reasons[0].message,
  );
  assert.equal(mapped.result.findings[0].status, "unresolved");
});

test("requests distinguish a timeout from an unavailable network", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  globalThis.fetch = (_url, options) =>
    new Promise((_resolve, reject) => {
      options.signal.addEventListener("abort", () =>
        reject(new DOMException("Aborted", "AbortError")),
      );
    });
  const pending = api.read("sample", signal());
  t.mock.timers.tick(20001);
  await assert.rejects(pending, { key: "timeout" });
  globalThis.fetch = async () => {
    throw new TypeError("Offline");
  };
  await assert.rejects(api.read("sample", signal()), { key: "networkFail" });
});
test("directory rules preserve zero fees, pending status, citations and unknown freshness", async () => {
  const ref = {
    id: "E1",
    publisher: "Department",
    url: "https://example.invalid/fees",
    review_status: "pending",
    last_verified_at: null,
  };
  globalThis.fetch = async () =>
    Response.json({
      id: "service",
      name: "Sample",
      institution: { name: "Department" },
      coverage: "partial",
      reference_url: null,
      review_status: "pending",
      procedure: {
        procedures: [],
        fees: [
          {
            claim: "No fee",
            conditions: "First issue",
            amount_lkr: 0,
            enabled: false,
            review_status: "pending",
            evidence: [ref],
          },
        ],
        unresolved: [],
        contradictions: [],
      },
    });
  const service = await api.service("service", "ta", signal());
  assert.match(service.rules[0].text, /LKR 0/);
  assert.deepEqual(service.rules[0].evidence, ["E1"]);
  assert.equal(service.rules[0].enabled, false);
  assert.equal(service.rules[0].review, "pending");
  assert.equal(service.evidence[0].freshness, "unknown");
  assert.equal(service.evidence[0].approval, "unreviewed");
  globalThis.fetch = async () =>
    Response.json({
      id: "service",
      name: "Sample",
      institution: { name: "Department" },
      coverage: "directory_only",
      reference_url: null,
      review_status: "approved",
    });
  assert.equal((await api.service("service", "en", signal())).covered, false);
});
test("health exposes only citizen-facing capability flags", async () => {
  globalThis.fetch = async () =>
    Response.json({
      status: "ok",
      gemini_key_set: false,
      web_risk_key_set: false,
      no_ai_fallback: true,
      admin_api_enabled: true,
      gemini_model: "internal",
    });
  assert.deepEqual(await api.health(signal()), {
    status: "ok",
    aiConfigured: false,
    riskConfigured: false,
    basicFallback: true,
  });
});

test("registry channels preserve their purpose and scope for presentation labels", async () => {
  globalThis.fetch = async () =>
    Response.json({
      id: "sample",
      name: "Sample",
      institution: { name: "Department" },
      coverage: "directory_only",
      reference_url: null,
      review_status: "approved",
      channels: [
        {
          kind: "published_web_reference",
          purpose: "discovery_only",
          destination: "https://example.invalid/",
          scope: "Not payment authorisation",
          evidence: [],
        },
      ],
    });
  const service = await api.service("sample", "en", signal());
  assert.equal(service.channels[0].kind, "published_web_reference");
  assert.equal(service.channels[0].purpose, "discovery_only");
  assert.equal(service.channels[0].scope, "Not payment authorisation");
  assert.equal(service.covered, false);
});
test("terminal states settle unfinished progress without claiming success", async () => {
  const { reconcile } = await server.ssrLoadModule(
    "/src/features/investigation/reducer.ts",
  );
  const { initial } = await server.ssrLoadModule("/src/api/investigation.ts");
  const previous = {
    ...initial("sample"),
    run: 1,
    events: [
      {
        id: "step-extract",
        tool: "extract",
        status: "running",
        detail: "started",
      },
      {
        id: "step-review",
        tool: "review",
        status: "running",
        detail: "started",
      },
    ],
  };
  const failed = reconcile(previous, {
    ...previous,
    revision: previous.revision + 1,
    status: "failed",
    failure: "providerQuota",
    events: [
      {
        id: "error",
        tool: "extract",
        status: "toolError",
        detail: "providerQuota",
      },
    ],
  });
  assert.strictEqual(
    reconcile(previous, {
      ...previous,
      run: 0,
      revision: previous.revision + 1,
    }),
    previous,
  );
  assert.equal(
    failed.events.some((e) => e.status === "running"),
    false,
  );
  assert.equal(
    failed.events.find((e) => e.id === "step-extract").status,
    "toolError",
  );
  assert.equal(
    failed.events.find((e) => e.id === "step-review").status,
    "skipped",
  );
  const complete = reconcile(previous, {
    ...previous,
    revision: previous.revision + 1,
    status: "completed",
    events: [],
  });
  assert.equal(
    complete.events.some((e) => e.status === "running"),
    false,
  );
  assert.equal(complete.events[0].status, "skipped");
  const clarification = reconcile(previous, {
    ...previous,
    revision: previous.revision + 1,
    status: "clarification",
    events: [],
  });
  assert.equal(clarification.events[0].status, "pending");
});
test("provider errors are classified without rendering provider exception strings", async () => {
  const { providerFailure } = await server.ssrLoadModule(
    "/src/api/investigation.ts",
  );
  for (const [error, key] of [
    ["GOOGLE_API_KEY is not set", "providerAuth"],
    ["429 RESOURCE_EXHAUSTED", "providerQuota"],
    ["404 NOT_FOUND model", "providerModel"],
    ["getaddrinfo failed", "providerNetwork"],
    ["Provider internal exception", "providerUnavailable"],
  ])
    assert.equal(providerFailure(error), key);
  globalThis.fetch = async () =>
    Response.json({
      id: "failed",
      status: "failed",
      run: 1,
      clarification: null,
      result: null,
      error: "429 quota exceeded with private provider details",
    });
  const state = await api.read("failed", signal());
  assert.equal(state.failure, "providerQuota");
  assert.equal(
    JSON.stringify(state).includes("private provider details"),
    false,
  );
});
test("approved campaign matches retain their actual matching indicators", async () => {
  const state = exampleState();
  state.result.tool_results = [
    {
      tool: "check_active_campaigns",
      status: "campaign_match",
      summary: "Test match",
      campaigns: [
        {
          id: "campaign",
          title: "Test warning",
          matched_on: ["host"],
          report_count: 3,
        },
      ],
    },
  ];
  globalThis.fetch = async () => Response.json(state);
  const session = await api.read("sample", signal());
  assert.deepEqual(session.result.campaigns, [
    {
      id: "campaign",
      title: "Test warning",
      matched_on: ["host"],
      report_count: 3,
    },
  ]);
});
test("structured tool findings and generated content language survive mapping", async () => {
  const state = exampleState();
  state.result.explanation_source = "gemini";
  state.result.tool_results = [
    {
      tool: "check_sender_identity",
      status: "sender_mismatch",
      summary: "Compare senders",
      identities: [
        {
          exact_sender_id: "ExampleSender",
          status: "documented",
          evidence: [],
        },
      ],
    },
    {
      tool: "lookup_procedure",
      status: "documented",
      summary: "Rules",
      fees: [
        {
          claim: "Published fee",
          amount_lkr: 0,
          enabled: false,
          review_status: "pending",
          evidence: [],
        },
      ],
    },
  ];
  globalThis.fetch = async () => Response.json(state);
  const session = await api.read("sample", signal());
  assert.equal(session.language, undefined);
  assert.ok(
    session.result.technical[0].details.some(
      (d) => d.value === "ExampleSender",
    ),
  );
  assert.ok(
    session.result.technical[1].details.some(
      (d) => d.label === "amount_lkr" && d.value === "0",
    ),
  );
  assert.ok(
    session.result.technical[1].details.some(
      (d) => d.label === "enabled" && d.value === "false",
    ),
  );
  globalThis.fetch = async (_url, init) => {
    assert.deepEqual(JSON.parse(init.body), {
      question: "Question",
      language: "ta",
    });
    return Response.json({ answer: "A response without language metadata" });
  };
  const response = await api.follow("sample", "Question", "ta", signal());
  assert.equal(response.language, undefined);
});
test("SSE pings renew the timeout and cancellation closes the stream", async () => {
  const originalSource = globalThis.EventSource;
  const originalTimeout = globalThis.setTimeout;
  let renewals = 0,
    closed = false;
  const source = Object.assign(new EventTarget(), {
    close() {
      closed = true;
    },
  });
  globalThis.EventSource = function () {
    return source;
  };
  globalThis.setTimeout = (...args) => {
    renewals++;
    return originalTimeout(...args);
  };
  const controller = new AbortController();
  try {
    globalThis.fetch = async () => Response.json(exampleState());
    const snapshot = await api.read("sample", signal());
    renewals = 0;
    const watched = api.watch(
      "sample",
      snapshot.revision,
      () => {},
      controller.signal,
      snapshot,
    );
    source.dispatchEvent(
      new MessageEvent("ping", {
        data: JSON.stringify({ type: "ping", seq: -1, run: snapshot.run }),
      }),
    );
    assert.equal(renewals, 2);
    controller.abort();
    await assert.rejects(watched, { name: "AbortError" });
    assert.equal(closed, true);
  } finally {
    globalThis.EventSource = originalSource;
    globalThis.setTimeout = originalTimeout;
  }
});
test("mock transport completes a synthetic case independently of HTTP", async () => {
  const { mockApi } = await server.ssrLoadModule("/src/api/mock.ts");
  const { cases } = await server.ssrLoadModule("/src/api/fixtures.ts");
  globalThis.fetch = () => assert.fail("mock transport must not call HTTP");
  const [fixture, message] = cases[0];
  const initial = await mockApi.create(
    { kind: "text", value: message },
    "en",
    fixture,
    signal(),
  );
  let latest = initial;
  await mockApi.watch(
    initial.id,
    initial.revision,
    (next) => {
      latest = next;
    },
    signal(),
  );
  assert.ok(["completed", "partial", "clarification"].includes(latest.status));
  assert.equal((await mockApi.read(initial.id, signal())).id, initial.id);
});
test("PDF export keeps sensitive appendices off and excludes raw failures", async () => {
  const { reportBlocks, canIncludeScreenshot, redactSecrets, generateReport } =
    await server.ssrLoadModule("/src/features/investigation/reportPdf.ts");
  const state = exampleState();
  globalThis.fetch = async () => Response.json(state);
  const session = await api.read("sample", signal());
  session.claims.context = "PRIVATE_EXTRACT";
  session.events = [
    {
      id: "error",
      tool: "extract",
      status: "toolError",
      detail: "PRIVATE_PROVIDER_ERROR",
    },
    { id: "qr", tool: "qr", status: "done", detail: "PRIVATE_QR" },
  ];
  const labels = (k) => k,
    date = new Date("2026-12-06T00:00:00Z");
  const safe = JSON.stringify(
    reportBlocks(
      session,
      { extracted: false, screenshot: false, activity: false },
      "en",
      labels,
      date,
    ),
  );
  assert.equal(safe.includes("PRIVATE_EXTRACT"), false);
  assert.equal(safe.includes("PRIVATE_PROVIDER_ERROR"), false);
  assert.equal(safe.includes("PRIVATE_QR"), false);
  const detailed = JSON.stringify(
    reportBlocks(
      session,
      { extracted: true, screenshot: false, activity: true },
      "en",
      labels,
      date,
    ),
  );
  assert.ok(detailed.includes("PRIVATE_EXTRACT"));
  assert.equal(detailed.includes("PRIVATE_PROVIDER_ERROR"), false);
  await assert.rejects(
    generateReport(
      session,
      { extracted: false, screenshot: true, activity: false },
      "en",
      labels,
      { kind: "image", file: new Blob(["x"], { type: "image/png" }) },
    ),
    { message: "pdfScreenshotUnavailable" },
  );
  assert.ok(detailed.includes(session.result.verdict));
  assert.equal(
    canIncludeScreenshot({
      kind: "image",
      file: new Blob(["x"], { type: "image/png" }),
    }),
    false,
  );
  assert.equal(
    canIncludeScreenshot({
      kind: "image",
      file: new Blob(["x"], { type: "image/png" }),
      screenshotRedacted: true,
    }),
    true,
  );
  assert.equal(
    redactSecrets("otp: 123456 password=secret 1234567890123456").includes(
      "secret",
    ),
    false,
  );
  assert.equal(redactSecrets("otp: 123456").includes("123456"), false);
  const partial = {
    ...session,
    status: "partial",
    claims: null,
    result: { ...session.result, evidence: [], findings: [], technical: [] },
  };
  assert.ok(
    reportBlocks(
      partial,
      { extracted: true, screenshot: false, activity: false },
      "ta",
      labels,
      date,
    ).some((b) => b.text.includes("pdfIncomplete")),
  );
  assert.throws(() =>
    reportBlocks(
      { ...session, status: "failed" },
      { extracted: false, screenshot: false, activity: false },
      "en",
      labels,
      date,
    ),
  );
});
test("PDF byte offsets are valid and wrapping preserves grapheme clusters", async () => {
  const { imagePdf, wrapText } = await server.ssrLoadModule(
    "/src/features/investigation/pdfWriter.ts",
  );
  const pdf = new Uint8Array(
    await imagePdf(
      [new Uint8Array([255, 216, 255, 217])],
      10,
      10,
    ).arrayBuffer(),
  );
  const ascii = new TextDecoder("latin1").decode(pdf);
  assert.ok(ascii.startsWith("%PDF-1.4"));
  assert.match(ascii, /\/MediaBox \[0 0 595.28 841.89\]/);
  const xref = Number(ascii.match(/startxref\n(\d+)/)[1]);
  assert.equal(ascii.slice(xref, xref + 4), "xref");
  const text = "தமிழ் සිංහල 😀";
  const lines = wrapText(text, (s) => Array.from(s).length, 5, "ta");
  assert.equal(lines.join("").replaceAll(" ", ""), text.replaceAll(" ", ""));
  assert.ok(lines.length > 1);
});
test("reviewer overview and decisions use refreshed bearer tokens", async () => {
  const { reviews, decide } = await server.ssrLoadModule(
    "/src/api/campaigns.ts",
  );
  const campaign = {
    id: "test",
    title: "Test",
    service_id: "passport",
    report_count: 1,
    warning: { en: "Test" },
    tactics: [],
    indicators: { hosts: ["example.invalid"], phones: [], senders: [] },
    approved_at: null,
    first_reported: "2026-12-06",
    status: "pending",
    review_note: "",
    reason: "Test",
    cases: [],
  };
  const token = crypto.randomUUID();
  globalThis.fetch = async (url, init) => {
    assert.equal(url, "/api/admin/campaigns");
    assert.equal(init.headers.Authorization, `Bearer ${token}`);
    assert.equal(init.credentials, "omit");
    return Response.json([campaign]);
  };
  assert.equal((await reviews(async () => token, undefined, signal())).length, 1);
  globalThis.fetch = async (url, init) => {
    assert.equal(url, "/api/admin/campaigns/test/approve");
    assert.equal(init.headers.Authorization, `Bearer ${token}`);
    assert.deepEqual(JSON.parse(init.body), { note: "Reviewed" });
    return Response.json({
      ...campaign,
      status: "approved",
      review_note: "Reviewed",
      approved_at: "2026-12-06",
    });
  };
  assert.equal(
    (await decide("test", "approve", async () => token, "Reviewed", signal())).status,
    "approved",
  );
  globalThis.fetch = async () => new Response(null, { status: 401 });
  await assert.rejects(reviews(async () => token, undefined, signal()), {
    key: "accessDenied",
  });
});

test("reviewer visibility and demo endpoints retain source and progress information", async () => {
  const { reviews, setVisibility, demoStatus, demoAction } =
    await server.ssrLoadModule("/src/api/campaigns.ts");
  const token = "test-token-12345678";
  const record = {
    id: "synthetic-1",
    title: "Example",
    service_id: "passport",
    report_count: 2,
    warning: { en: "Example" },
    tactics: [],
    indicators: { hosts: [], phones: [], senders: [] },
    approved_at: null,
    first_reported: "2026-12-08",
    demo: true,
    status: "approved",
    hidden: true,
    review_note: "",
    reason: "",
    cases: [],
  };
  globalThis.fetch = async (url, init) => {
    assert.equal(init.headers.Authorization, `Bearer ${token}`);
    if (url === "/api/admin/campaigns") return Response.json([record]);
    assert.equal(url, "/api/admin/campaigns/synthetic-1/unhide");
    assert.equal(init.method, "POST");
    return Response.json({ ...record, hidden: false });
  };
  const list = await reviews(async () => token, undefined, signal());
  assert.equal(list[0].demo, true);
  assert.equal(list[0].hidden, true);
  assert.equal(
    (await setVisibility(record.id, false, async () => token, signal())).hidden,
    false,
  );
  const status = {
    run: { state: "running", total: 5, processed: 2 },
    store: { cases: 2, campaigns: 1 },
  };
  globalThis.fetch = async (url, init) => {
    assert.equal(init.headers.Authorization, `Bearer ${token}`);
    assert.ok(
      [
        "/api/admin/demo/status",
        "/api/admin/demo/seed",
        "/api/admin/demo/reset",
      ].includes(url),
    );
    assert.equal(init.method, url.endsWith("status") ? "GET" : "POST");
    return Response.json(status);
  };
  assert.equal((await demoStatus(async () => token, signal())).run.processed, 2);
  assert.equal(
    (await demoAction("seed", async () => token, signal())).run.state,
    "running",
  );
  assert.equal((await demoAction("reset", async () => token, signal())).store.cases, 2);
  globalThis.fetch = async () => new Response(null, { status: 429 });
  await assert.rejects(demoStatus(async () => token, signal()), { key: "rateLimit" });
});

test("reviewer requests obtain a fresh token on each operation", async () => {
  const { reviews } = await server.ssrLoadModule("/src/api/campaigns.ts");
  let version = 0;
  const provider = async () => `token-${++version}`;
  const sent = [];
  globalThis.fetch = async (_url, init) => {
    sent.push(init.headers.Authorization);
    return Response.json([]);
  };
  await reviews(provider, undefined, signal());
  await reviews(provider, undefined, signal());
  assert.deepEqual(sent, ["Bearer token-1", "Bearer token-2"]);
});

test("reviewer warning corrections retain private drafts and approve the exact revision", async () => {
  const { reviews, saveWarningDraft, approveWarningDraft } = await server.ssrLoadModule("/src/api/campaigns.ts");
  const draft = { en: "English", si: "සිංහල", ta: "தமிழ்" };
  const revision = "a".repeat(64);
  const record = {
    id: "warning-test", title: "Electricity", service_id: "electricity", report_count: 3,
    warning: { en: "Published", si: "පැරණි", ta: "பழைய" }, tactics: [],
    indicators: { hosts: [], phones: [], senders: [] }, approved_at: null,
    first_reported: "2026-12-06", status: "approved", hidden: false, review_note: "", reason: "", cases: [],
    translation_review_flags: ["si: unexpected Indic script"], pending_warning: draft,
    pending_warning_revision: revision,
  };
  const token = async () => "fresh-token";
  const requests = [];
  globalThis.fetch = async (url, init) => {
    requests.push({ url, init });
    return Response.json(init.method === "GET" ? [record] : record);
  };
  const [loaded] = await reviews(token, undefined, signal());
  assert.deepEqual(loaded.translation_review_flags, ["si: unexpected Indic script"]);
  assert.equal(loaded.warning.en, "Published");
  assert.deepEqual(loaded.pending_warning, draft);
  await saveWarningDraft(record.id, draft, token, signal());
  await approveWarningDraft(record.id, revision, token, signal());
  assert.equal(requests[1].url, "/api/admin/campaigns/warning-test/warning-draft");
  assert.deepEqual(JSON.parse(requests[1].init.body), draft);
  assert.equal(requests[2].url, "/api/admin/campaigns/warning-test/approve-warning");
  assert.deepEqual(JSON.parse(requests[2].init.body), { revision });
  assert.ok(requests.every(({ init }) => init.headers.Authorization === "Bearer fresh-token"));
});

test("reviewer session restoration requires backend authorization and cannot survive sign-out", async () => {
  const { watchReviewerSession } = await server.ssrLoadModule("/src/reviewer/session.ts");
  let emit, resolveLoad, stopped = false;
  const events = [];
  const cleanup = watchReviewerSession(
    (callback) => { emit = callback; return () => { stopped = true; }; },
    () => new Promise((resolve) => { resolveLoad = resolve; }),
    {
      loading: () => events.push("loading"),
      signedOut: () => events.push("signed-out"),
      authorized: (_token, records) => events.push(records),
      failed: () => events.push("failed"),
    },
  );
  const user = { getIdToken: async () => "current-token" };
  emit(user);
  assert.deepEqual(events, ["loading"]);
  emit(null);
  resolveLoad(["stale records"]);
  await Promise.resolve();
  assert.deepEqual(events, ["loading", "signed-out"]);
  emit(user);
  resolveLoad(["reviewed records"]);
  await Promise.resolve();
  assert.deepEqual(events.at(-1), ["reviewed records"]);
  cleanup();
  assert.equal(stopped, true);
});

test("Firebase sign-in errors distinguish credentials, service and configuration failures", async () => {
  const { reviewerSignInError } = await server.ssrLoadModule("/src/reviewer/authErrors.ts");
  const cases = {
    "auth/invalid-credential": "reviewCredentialsFailed",
    "auth/wrong-password": "reviewCredentialsFailed",
    "auth/user-not-found": "reviewCredentialsFailed",
    "auth/network-request-failed": "reviewAuthNetwork",
    "auth/too-many-requests": "reviewAuthRateLimit",
    "auth/invalid-api-key": "reviewAuthConfig",
    "auth/operation-not-allowed": "reviewAuthConfig",
    "auth/user-disabled": "reviewUserDisabled",
  };
  for (const [code, expected] of Object.entries(cases))
    assert.equal(reviewerSignInError({ code }), expected);
  assert.equal(reviewerSignInError(new Error("private provider details")), "reviewSignInFailed");
  for (const lang of ["en", "si", "ta"]) {
    const { default: labels } = await server.ssrLoadModule(`/src/i18n/locales/${lang}.json`);
    for (const key of new Set([...Object.values(cases), "reviewSignInFailed"]))
      assert.ok(labels[key], `${lang} missing ${key}`);
  }
});

test("public campaigns retain synthetic warnings and distinguish empty data from API failure", async () => {
  const { campaigns } = await server.ssrLoadModule("/src/api/campaigns.ts");
  const synthetic = {
    id: "contract-synthetic",
    title: "Synthetic contract fixture",
    service_id: "traffic",
    report_count: 3,
    warning: { en: "Synthetic test warning" },
    tactics: [],
    indicators: { hosts: ["test.example"], phones: [], senders: [] },
    approved_at: "2026-12-09",
    first_reported: "2026-12-09",
    demo: true,
  };
  globalThis.fetch = async (url) => {
    assert.equal(url, "/api/campaigns");
    return Response.json([synthetic]);
  };
  assert.deepEqual(await campaigns(signal()), [synthetic]);
  globalThis.fetch = async () => Response.json([]);
  assert.deepEqual(await campaigns(signal()), []);
  globalThis.fetch = async () => new Response(null, { status: 503 });
  await assert.rejects(campaigns(signal()), { key: "networkFail" });
  globalThis.fetch = async () => Response.json({ campaigns: [] });
  await assert.rejects(campaigns(signal()), { key: "badResponse" });
});

test("resource recovery is bounded and excludes authentication and invalid data", async () => {
  const { resourceRetryDelay } = await server.ssrLoadModule(
    "/src/app/resourceRecovery.ts",
  );
  assert.deepEqual(
    [0, 1, 2, 3].map((attempt) => resourceRetryDelay("networkFail", attempt)),
    [1000, 3000, 10000, undefined],
  );
  for (const error of ["timeout", "offline"])
    assert.equal(resourceRetryDelay(error, 0), 1000);
  for (const error of [
    "badResponse",
    "accessDenied",
    "rateLimit",
    "notFound",
    "invalidInput",
  ])
    assert.equal(resourceRetryDelay(error, 0), undefined);
});

test("reviewer cancellation and deadline also bound a stalled token refresh", async (t) => {
  const { request } = await server.ssrLoadModule("/src/api/transport.ts");
  const { z } = await server.ssrLoadModule("zod");
  globalThis.fetch = () =>
    assert.fail("no HTTP request before token refresh completes");
  const c = new AbortController();
  const pending = request(
    "/api/admin/campaigns",
    z.unknown(),
    c.signal,
    undefined,
    () => new Promise(() => {}),
  );
  c.abort();
  await assert.rejects(pending, { name: "AbortError" });
  t.mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const timed = request(
      "/api/admin/campaigns",
      z.unknown(),
      signal(),
      undefined,
      () => new Promise(() => {}),
    );
    const rejected = assert.rejects(timed, (error) => error.key === "timeout");
    t.mock.timers.tick(20000);
    await rejected;
  } finally {
    t.mock.timers.reset();
  }
});

test("a newer investigation run discards old activity and ignores late older-run events", async () => {
  globalThis.fetch = async () => Response.json({ id: "sample", status: "running", run: 1, result: null, clarification: null });
  const snapshot = await api.read("sample", signal());
  const original = globalThis.EventSource;
  const source = Object.assign(new EventTarget(), { readyState: 0, close() {} });
  globalThis.EventSource = function () { return source; };
  const controller = new AbortController();
  let latest;
  try {
    const pending = api.watch("sample", snapshot.revision, (next) => { latest = next; }, controller.signal, snapshot);
    const rejection = assert.rejects(pending, { name: "AbortError" });
    const emit = (run, seq, tool) => source.dispatchEvent(new MessageEvent("tool", {
      data: JSON.stringify({ type: "tool", run, seq, tool, status: "found", summary: tool }),
    }));
    emit(1, 1, "old-run");
    emit(2, 2, "new-run");
    assert.equal(latest.run, 2);
    assert.deepEqual(latest.events.map((event) => event.tool), ["new-run"]);
    emit(1, 3, "late-old-run");
    assert.equal(latest.run, 2);
    assert.deepEqual(latest.events.map((event) => event.tool), ["new-run"]);
    controller.abort();
    await rejection;
  } finally {
    controller.abort();
    globalThis.EventSource = original;
  }
});

test("alert search includes rendered service and translated tactic labels", async () => {
  const { matchesCampaignQuery } = await server.ssrLoadModule('/src/features/campaigns/search.ts');
  const item = { title: 'Electricity notice', service_id: 'electricity', warning: { en: 'Check independently', si: '', ta: '' }, tactics: ['threat'], indicators: { hosts: ['notice.example'], senders: [], phones: [] } };
  assert.equal(matchesCampaignQuery(item, 'CEB', 'en', ['CEB electricity bill payment', 'Threat']), true);
  assert.equal(matchesCampaignQuery(item, 'அச்சுறுத்தல்', 'ta', ['அச்சுறுத்தல்']), true);
  assert.equal(matchesCampaignQuery(item, 'NOTICE.EXAMPLE', 'en', []), true);
  assert.equal(matchesCampaignQuery(item, 'unrelated', 'en', []), false);
});

test("image validation rejects unsupported, oversized and unreadable files and releases decode URLs", async () => {
  const { decodeFile } = await server.ssrLoadModule('/src/features/input/redaction.ts');
  const originalImage = globalThis.Image;
  const originalCreate = URL.createObjectURL;
  const originalRevoke = URL.revokeObjectURL;
  let created = 0;
  const revoked = [];
  globalThis.Image = class {
    width = 240;
    height = 120;
    async decode() { throw new Error('Unreadable image'); }
  };
  URL.createObjectURL = () => `blob:qa-${++created}`;
  URL.revokeObjectURL = (url) => revoked.push(url);
  try {
    const rejected = (blob) => assert.rejects(decodeFile(blob), (error) => error.key === 'invalidImage');
    await rejected(new Blob(['<svg/>'], { type: 'image/svg+xml' }));
    await rejected(new Blob([new Uint8Array(5 * 1024 * 1024 + 1)], { type: 'image/png' }));
    await rejected(new Blob([], { type: 'image/png' }));
    await rejected(new Blob(['not a png'], { type: 'image/png' }));
    assert.equal(created, 0, 'size and signature checks must precede decoding');
    await rejected(new Blob([new Uint8Array([137,80,78,71,13,10,26,10]), 'corrupt'], { type: 'image/png' }));
    assert.equal(created, 1);
    assert.deepEqual(revoked, ['blob:qa-1']);
  } finally {
    globalThis.Image = originalImage;
    URL.createObjectURL = originalCreate;
    URL.revokeObjectURL = originalRevoke;
  }
});

test("AI Markdown renders formatting while keeping HTML, images and all URLs inert", async () => {
  const { SafeMarkdown } = await server.ssrLoadModule('/src/components/SafeMarkdown.tsx');
  const { createElement } = await import('react');
  const { renderToStaticMarkup } = await import('react-dom/server');
  const markdown = '# Heading\n\n**bold** and *italic* with `code`\n\n- First\n- Second\n\n1. One\n2. Two\n\n[scam](https://untrusted.example) <https://untrusted.example>\n\n[unsafe](javascript:alert)\n\n![image](https://untrusted.example/image)\n\n<script>alert(1)</script>\n<img src=x onerror=alert(1)>\n\nPartial **bold';
  const html = renderToStaticMarkup(createElement(SafeMarkdown, { children: markdown }));
  for (const element of ['h3', 'strong', 'em', 'code', 'ul', 'ol', 'li']) assert.ok(html.includes(`<${element}>`), element);
  assert.doesNotMatch(html, /<(?:a|img|script)\b|href=|onerror=/i);
  assert.match(html, /Partial \*\*bold/);
  assert.match(html, /scam/);
});

test("a loading shared button is disabled and exposes its busy state", async () => {
  const { Button } = await server.ssrLoadModule('/src/components/ui/button.tsx');
  const { createElement } = await import('react');
  const { renderToStaticMarkup } = await import('react-dom/server');
  const html = renderToStaticMarkup(createElement(Button, { loading: true }, 'Working'));
  assert.match(html, /aria-busy="true"/);
  assert.match(html, /disabled=""/);
});

test("report presentation corrects only the generated attachment sentence and classifies actual contacts", async () => {
  const { prepareReportText, reportContactKind } = await server.ssrLoadModule('/src/features/investigation/reportPresentation.ts');
  const sentence = 'I have attached a screenshot of the original message.';
  const text = `GovVerify check result:\n${sentence}\nQuoted: ${sentence}\nSuspicious: https://untrusted.example`;
  assert.equal(prepareReportText(text, 'I will attach relevant screenshots.'), `GovVerify check result:\nI will attach relevant screenshots.\nQuoted: ${sentence}\nSuspicious: https://untrusted.example`);
  assert.equal(reportContactKind('report@example.test'), 'reportContactEmail');
  assert.equal(reportContactKind('https://example.test/report'), 'reportContactWeb');
  assert.equal(reportContactKind('+94 11 000 0000'), 'reportContactPhone');
  assert.equal(reportContactKind('javascript:alert(1)'), 'reportContactOther');
});

test("all refined interface strings exist in every locale with lowercase product branding", async () => {
  const changedKeys = ['attach', 'chooseFile', 'uploadHelper', 'reportIntro', 'reportDisclaimer', 'reporting', 'draftPreview', 'copy', 'share', 'indicators', 'indicatorHelp', 'indicatorSafety', 'indicatorDomain', 'indicatorUrl', 'indicatorSender', 'indicatorPhone', 'reportContactEmail', 'reportContactWeb', 'reportContactPhone', 'reportContactOther', 'reportAttachmentPending'];
  const locales = await Promise.all(['en', 'si', 'ta'].map(async (lang) => JSON.parse(await readFile(new URL(`../src/i18n/locales/${lang}.json`, import.meta.url), 'utf8'))));
  for (const dictionary of locales) {
    assert.deepEqual(Object.keys(dictionary).sort(), Object.keys(locales[0]).sort());
    for (const key of changedKeys) assert.ok(dictionary[key]?.trim(), key);
    for (const value of Object.values(dictionary)) assert.doesNotMatch(value, /\b(?:GovVerify|Sentriq|SENTRIQ)\b/);
  }
  for (const dictionary of locales.slice(1)) for (const key of changedKeys) assert.notEqual(dictionary[key], locales[0][key], key);
  const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(html, /<title>sentriq/);
  assert.doesNotMatch(html, /\b(?:GovVerify|Sentriq|SENTRIQ)\b/);
});
