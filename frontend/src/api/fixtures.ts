import type {
  EvidenceSource,
  GovernmentService,
  InvestigationSession,
  VerificationVerdict,
} from "../domain/models";
export const cases = [
  [
    "traffic",
    "Demo traffic notice: pay LKR 2,500 today at https://fine-desk.example/pay to avoid a penalty.",
  ],
  [
    "procedure",
    "Demo booking reminder: review your appointment at https://desk.example/book. No payment is required.",
  ],
  [
    "insufficient",
    "Demo message: a processing payment is due. Contact the desk for details.",
  ],
  [
    "officialChannel",
    "Demo request: send a payment through https://desk.example/community to release your appointment.",
  ],
  [
    "multiple",
    "Demo notice: review https://desk.example/book then pay at https://other-desk.example/pay.",
  ],
  [
    "lookalikeCase",
    "Demo notice: confirm your booking at https://de5k.example/book.",
  ],
  [
    "staleCase",
    "Demo notice: follow the archived booking instructions at https://desk.example/archive.",
  ],
  [
    "conflictCase",
    "Demo notice: different appointment desks list different payment procedures.",
  ],
  [
    "threatCase",
    "Demo notice: check your record at https://unknown-desk.example/status.",
  ],
  ["sinhalaCase", "ආදර්ශ පණිවිඩය: ඔබගේ හමුවීම පිළිබඳ තොරතුරු තහවුරු කරන්න."],
  ["tamilCase", "மாதிரி செய்தி: உங்கள் சந்திப்பு விவரங்களை உறுதிசெய்யவும்."],
  ["mixedCase", "Demo පණිවිඩය: appointment එක confirm කරන්න."],
  [
    "clarifyCase",
    "Demo reminder: your service appointment needs confirmation. Which service did you request?",
  ],
  [
    "interruptCase",
    "Demo notice: simulate a connection interruption during a check.",
  ],
  ["expiryCase", "Demo notice: simulate an expired temporary session."],
  [
    "partialCase",
    "Demo notice: one of the required evidence sources is temporarily unavailable.",
  ],
] as const;
export type CaseId = (typeof cases)[number][0];
export const exampleURL = "https://fine-desk.example/pay";
export function source(
  id = "E1",
  freshness: EvidenceSource["freshness"] = "current",
): EvidenceSource {
  return {
    id,
    title:
      id === "E2"
        ? "Fictional counter notice"
        : "Fictional appointment handbook",
    publisher: "Example Civic Desk",
    sourceUrl: "https://desk.example/handbook",
    excerpt:
      id === "E2"
        ? "Counter staff may request an appointment deposit."
        : "Appointments use the booking desk. The booking procedure does not request payment by message.",
    published: null,
    reviewed: "2026-10-01",
    freshness,
    version: "demo-1",
    approval: "synthetic",
    related: ["procedure"],
  };
}
function trafficSource(): EvidenceSource {
  return {
    ...source(),
    title: "Fictional traffic-fine channel register",
    publisher: "Example Transport Desk",
    excerpt:
      "The example desk reviews notices at its counter. Its register lists no SMS payment channel.",
    related: ["procedure", "channel"],
  };
}
const entries = [
  ["traffic-fines", "Traffic fines", "Example Transport Desk", "transport"],
  ["govpay", "Other GovPay services", "Coverage candidate", "payments"],
  ["police-clearance", "Police clearance", "Coverage candidate", "police"],
  ["passports", "Passport applications", "Coverage candidate", "identity"],
  [
    "revenue-licence",
    "Revenue licence renewal",
    "Coverage candidate",
    "transport",
  ],
  ["appointments", "Fictional appointments", "Example Civic Desk", "identity"],
] as const;
export const directory: GovernmentService[] = entries.map(
  ([id, title, institution, category]) => {
    const covered = id === "traffic-fines" || id === "appointments";
    return {
      id,
      title,
      institution,
      category,
      covered,
      description: covered
        ? "A fictional service guide for exploring how procedure evidence is presented."
        : "A candidate for future collection. Official coverage has not been established.",
      requirements: covered
        ? ["A fictional reference from the example service desk."]
        : [],
      steps: covered
        ? [
            { text: "Find the service through the fictional desk handbook." },
            { text: "Compare the requested action with the listed procedure." },
          ]
        : [],
      channels: covered
        ? [{ name: "Example service desk (synthetic)", sourceId: "E1" }]
        : [],
      fees: null,
      advisories: [],
      limitations: [
        "Demo content only. No current official procedure, channel or fee is established here.",
      ],
      evidence: covered
        ? [id === "traffic-fines" ? trafficSource() : source()]
        : [],
      language: "en",
    };
  },
);
export function demoResult(
  key: CaseId,
  urls: string[],
): NonNullable<InvestigationSession["result"]> {
  const high = [
      "traffic",
      "multiple",
      "lookalikeCase",
      "officialChannel",
    ].includes(key),
    clear = key === "procedure";
  const verdict: VerificationVerdict = high
    ? "high_risk"
    : clear
      ? "consistent"
      : "unverified";
  const stale = key === "staleCase",
    conflict = key === "conflictCase";
  const evidence =
    key === "insufficient"
      ? []
      : [
          source("E1", stale ? "stale" : conflict ? "conflicting" : "current"),
          ...(conflict ? [source("E2", "conflicting")] : []),
        ];
  if (key === "traffic") evidence[0] = trafficSource();
  const explanation = high
    ? "The requested destination or payment contradicts the fictional service procedure."
    : clear
      ? "The example booking destination and requested action match the fictional handbook."
      : conflict
        ? "Two fictional sources disagree about the required payment."
        : stale
          ? "Only an outdated fictional source covers this procedure."
          : "Available fictional records do not establish that this request is authorised.";
  const limitations = [
    "This result describes a synthetic scenario. It cannot establish the authenticity of a real message.",
  ];
  const refs = evidence.map((e) => e.id);
  return {
    verdict,
    explanation,
    limitations,
    serviceId: key === "traffic" ? "traffic-fines" : "appointments",
    actions: [
      high
        ? "Pause before paying or responding."
        : "Confirm the request independently before acting.",
      "Use contact details obtained separately from the message.",
    ],
    evidence,
    findings: [
      {
        id: "procedure",
        group: "Procedure and payment",
        title: "Requested procedure",
        explanation,
        claim: clear ? "Confirm a booking" : "Act on a service notice",
        status: high
          ? "contradictory"
          : clear
            ? "supported"
            : conflict
              ? "conflicting"
              : "unresolved",
        evidence: refs,
        limitations: stale
          ? "The source is stale."
          : "This handbook is fictional.",
      },
      {
        id: "identity",
        group: "Institution and service",
        title: "Claimed service desk",
        explanation:
          "The sender identity cannot be authenticated from this sample.",
        claim: "Example Civic Desk",
        status: "unresolved",
        evidence: [],
        limitations: "A sender name alone does not identify the sender.",
      },
      {
        id: "channel",
        group: "Domain and authorised channel",
        title: "Service-specific destination",
        explanation: urls.length
          ? clear
            ? "The fixture lists this destination for bookings."
            : high
              ? "At least one destination is outside the fictional procedure."
              : "The fixture does not establish service-specific authorisation."
          : "No destination was provided in this example.",
        claim: urls.join(", ") || null,
        status: clear ? "supported" : high ? "contradictory" : "unresolved",
        evidence: refs,
        limitations:
          "A hostname match alone cannot confirm that the action is authorised.",
      },
      {
        id: "pressure",
        group: "Urgency and sensitive-data requests",
        title: "Pressure to act",
        explanation:
          key === "traffic"
            ? "The example requests payment today. The time limit has no independent support."
            : "No independently documented deadline or sensitive-data requirement is available.",
        claim: key === "traffic" ? "Pay today" : null,
        status: "unresolved",
        evidence: [],
        limitations: "Urgent wording alone does not establish a verdict.",
      },
      {
        id: "threat",
        group: "Threat intelligence and advisory",
        title: "Threat and advisory coverage",
        explanation:
          "There is no live threat-intelligence or advisory lookup in this demo.",
        claim: null,
        status: "unavailable",
        evidence: [],
        limitations: "No conclusion about a live threat can be drawn.",
      },
    ],
    urls: urls.map((original) => {
      const hostname = new URL(original).hostname;
      return {
        original,
        hostname,
        domain:
          hostname === "desk.example"
            ? "Matches fictional registry"
            : "No match in fictional registry",
        channel:
          original === "https://desk.example/book"
            ? "Listed for example bookings"
            : "Not listed for this action",
        lookalike:
          hostname === "de5k.example"
            ? "Digit substitution resembles the example desk"
            : "No indicator in this fixture",
        threat: {
          status: "unavailable",
          detail: "Live lookup unavailable in this demo.",
        },
        evidence: refs,
      };
    }),
  };
}
