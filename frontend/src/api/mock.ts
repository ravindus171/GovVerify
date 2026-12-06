import { ApiError, type InvestigationSession } from "../domain/models";
import { terminal } from "../domain/safety";
import { delay, type VerificationApi } from "./contract";
import {
  cases,
  demoResult,
  directory,
  exampleURL,
  source,
  type CaseId,
} from "./fixtures";
let active: { key: CaseId; s: InvestigationSession } | null = null;
function get(id: string) {
  if (!active || active.s.id !== id) throw new ApiError("unknownSession");
  return active;
}
function event(
  tool: string,
  status: InvestigationSession["events"][number]["status"],
  detail: string,
) {
  return { id: tool + "-" + status, tool, status, detail };
}
export const mockApi: VerificationApi = {
  async health(signal) {
    signal.throwIfAborted();
    return { status: "ok" };
  },
  async create(input, _language, fixture, signal) {
    signal.throwIfAborted();
    const row = cases.find(([id]) => id === fixture);
    if (
      !row ||
      (input.kind === "text" && input.value !== row[1]) ||
      (input.kind === "url" &&
        (input.value !== exampleURL || fixture !== "traffic"))
    )
      throw new ApiError("unmatched");
    const s: InvestigationSession = {
      id: "demo-" + crypto.randomUUID(),
      revision: 0,
      status: "extracting",
      language: "en",
      claims: null,
      question: null,
      events: [
        event(
          "Claim extraction",
          "running",
          "Reading the selected synthetic case.",
        ),
      ],
      result: null,
      capabilities: { clarify: true, followUp: true, draft: true },
    };
    active = { key: row[0], s };
    return s;
  },
  async read(id, signal) {
    signal.throwIfAborted();
    return get(id).s;
  },
  async watch(id, _revision, update, signal) {
    const a = get(id);
    while (!terminal(a.s.status) && a.s.status !== "clarification") {
      await delay(480, signal);
      const { s, key } = get(id);
      let next: Partial<InvestigationSession>;
      if (s.status === "extracting") {
        const row = cases.find(([k]) => k === key)!;
        const urls =
          row[1]
            .match(/https?:\/\/[\w./-]+/g)
            ?.map((u) => u.replace(/\.$/, "")) ?? [];
        next = {
          claims: {
            institution:
              key === "traffic"
                ? "Example Transport Desk"
                : "Example Civic Desk",
            service:
              key === "traffic"
                ? "Fictional traffic fines"
                : "Fictional appointments",
            sender: null,
            action:
              key === "traffic"
                ? "Pay the requested fine"
                : key === "procedure"
                  ? "Confirm a booking"
                  : null,
            amount: key === "traffic" ? "LKR 2,500" : null,
            urls,
            urgency: key === "traffic" ? "Today" : null,
            sensitive: null,
            context: "Explicitly selected synthetic example",
          },
          status: key === "clarifyCase" ? "clarification" : "investigating",
          question:
            key === "clarifyCase"
              ? {
                  id: "requested-service",
                  prompt: "Which service did the message refer to?",
                }
              : null,
          events: [
            ...s.events,
            event(
              "Claim extraction",
              "done",
              "Claims identified in the selected fixture.",
            ),
          ],
        };
      } else if (key === "interruptCase" || key === "expiryCase") {
        next = {
          status: key === "expiryCase" ? "expired" : "failed",
          events: [
            ...s.events,
            event(
              "Registry lookup",
              "toolError",
              "The simulated lookup was interrupted.",
            ),
          ],
        };
      } else if (!s.events.some((e) => e.tool === "Registry lookup")) {
        next = {
          events: [
            ...s.events,
            event(
              "Registry lookup",
              "done",
              "Compared the fictional institution, service and authorised channels.",
            ),
            event(
              "Procedure comparison",
              "done",
              "Checked the requested action against the example procedure.",
            ),
            event(
              "Lookalike detection",
              s.claims?.urls.length ? "done" : "skipped",
              "Checked applicable fixture hostnames.",
            ),
          ],
        };
      } else {
        next = {
          status: key === "partialCase" ? "partial" : "completed",
          result: demoResult(key, s.claims?.urls ?? []),
          events: [
            ...s.events,
            event("Web Risk", "unavailable", "No live threat lookup."),
            event("Scam advisories", "skipped", "No reviewed advisory feed."),
            event(
              "Freshness and reconciliation",
              "done",
              "Read freshness and conflicts from the fixture.",
            ),
            event(
              "Rule evaluation",
              "done",
              "Loaded the preassigned example outcome.",
            ),
          ],
        };
      }
      a.s = { ...s, ...next, revision: s.revision + 1 };
      update(a.s);
    }
  },
  async clarify(id, data, _language, signal) {
    signal.throwIfAborted();
    const a = get(id);
    if (
      a.s.status !== "clarification" ||
      data.questionId !== a.s.question?.id ||
      !a.s.claims
    )
      throw new ApiError("badResponse");
    a.s = {
      ...a.s,
      revision: a.s.revision + 1,
      status: "investigating",
      question: null,
      claims: { ...a.s.claims, context: data.answer, ...data.corrections },
    };
    return a.s;
  },
  async follow(id, q, _language, signal) {
    await delay(180, signal);
    const r = get(id).s.result;
    if (!r) throw new ApiError("unavailableFeature");
    const action = /next|do|step|කර|செய்/i.test(q);
    return {
      text: action
        ? r.actions.join(" ")
        : r.explanation + " " + r.limitations[0],
      references: r.evidence.map((e) => e.id),
      language: "en",
    };
  },
  async draft(id, kind, _language, signal) {
    await delay(120, signal);
    const r = get(id).s.result;
    if (!r) throw new ApiError("unavailableFeature");
    return {
      text:
        (kind === "family"
          ? "Family warning (fictional example)\nPlease pause before acting on a similar message."
          : "Report for review (fictional example)\nA message claimed to concern a government service.") +
        "\n" +
        r.explanation +
        "\n" +
        r.actions.join(" "),
      language: "en",
    };
  },
  async services(_lang, signal) {
    signal.throwIfAborted();
    return directory;
  },
  async service(id, _lang, signal) {
    signal.throwIfAborted();
    const s = directory.find((s) => s.id === id);
    if (!s) throw new ApiError("notFound");
    return s;
  },
  async guidance(scenario, _lang, signal) {
    signal.throwIfAborted();
    return {
      scenario,
      language: "en",
      steps: [
        "The fictional desk records a report through its service counter. This is a demonstration procedure.",
      ],
      sources: [
        {
          ...source(),
          title: "Fictional recovery guide",
          excerpt:
            "The demonstration desk accepts a copy of the message for review.",
          related: [],
        },
      ],
    };
  },
  release(id) {
    if (active?.s.id === id) active = null;
  },
};
