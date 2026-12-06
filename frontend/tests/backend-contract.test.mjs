import { after, afterEach, before, test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "vite";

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
  const source = Object.assign(new EventTarget(), { close() {} });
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
    emit("status", 1, 1);
    emit("step", 2, 2, {
      step: "investigate",
      status: "started",
      parallel: true,
    });
    emit("qr", 2, 3, { payloads: ["sample.invalid"] });
    emit("step", 2, 4, { step: "investigate", status: "done" });
    emit("review", 2, 5, {
      round: 1,
      enough: false,
      reason: "More context",
      gaps: ["sender_missing"],
      requests: [{ check: "ask_citizen", value: "Who sent this?" }],
    });
    emit("status", 2, 6, { status: "completed" });
    await watched;
    assert.equal(last.status, "completed");
    assert.equal(last.events.length, 3);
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
  assert.equal(session.language, "si");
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
  globalThis.fetch = async () =>
    Response.json({ answer: "A response without language metadata" });
  const response = await api.follow("sample", "Question", "ta", signal());
  assert.equal(response.language, undefined);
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
test("reviewer overview and decisions preserve the backend token contract", async () => {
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
    assert.equal(init.headers["X-Admin-Token"], token);
    assert.equal(init.credentials, "omit");
    return Response.json([campaign]);
  };
  assert.equal((await reviews(token, undefined, signal())).length, 1);
  globalThis.fetch = async (url, init) => {
    assert.equal(url, "/api/admin/campaigns/test/approve");
    assert.equal(init.headers["X-Admin-Token"], token);
    assert.deepEqual(JSON.parse(init.body), { note: "Reviewed" });
    return Response.json({
      ...campaign,
      status: "approved",
      review_note: "Reviewed",
      approved_at: "2026-12-06",
    });
  };
  assert.equal(
    (await decide("test", "approve", token, "Reviewed", signal())).status,
    "approved",
  );
  globalThis.fetch = async () => new Response(null, { status: 401 });
  await assert.rejects(reviews(token, undefined, signal()), {
    key: "accessDenied",
  });
});
