import { z } from "zod";
import { ApiError, verdictSchema, type EvidenceSource, type ExtractedClaims, type GovernmentService, type InvestigationSession, type VerificationFinding } from "../domain/models";

export const sessionId = z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/);
export const serverStatus = z.enum(["running", "needs_clarification", "completed", "failed"]);
const strings = z.array(z.string());
const nullableText = z.string().nullable();
const evidence = z.object({
  id: z.string(), publisher: z.string(), url: z.string(), review_status: z.string(),
  last_verified_at: nullableText, directly_fetched: z.boolean(),
});
const evidenceList = z.array(evidence);
const freshness = z.object({ id: z.string(), state: z.enum(["fresh", "stale", "missing", "never_verified"]) });
const guidanceItem = z.object({
  id: z.string(), scenario: z.string(), action: z.string(), url: nullableText, phone: nullableText, email: nullableText,
});
const rule = z.object({
  claim: z.string(), conditions: nullableText, amount_lkr: z.number().nullable(),
  review_status: z.string(), enabled: z.boolean(), evidence: evidenceList,
});
const channel = z.object({kind: z.string(), purpose: z.string(), scope: nullableText, destination: nullableText, evidence: evidenceList});
const advisory = z.object({summary: z.string(), evidence: evidenceList});
export const serviceSummary = z.object({
  id: z.string(), name: z.string(), institution: z.object({id:z.string(),name:nullableText}),
  coverage: z.string(), review_status: z.string(), reference_url: nullableText,
});
export const serviceDetail = serviceSummary.extend({
  evidence: evidenceList, procedure: z.object({
    procedures:z.array(rule), fees:z.array(rule), contradictions:z.array(rule), unresolved:z.array(rule),
  }), channels:z.array(channel), advisories:z.array(advisory),
});
export const guidanceDTO = z.discriminatedUnion("status", [
  z.object({tool:z.literal("get_guidance"),status:z.literal("found"), guidance:z.array(guidanceItem.extend({review_status:z.string(),evidence:evidenceList}))}),
  z.object({tool:z.literal("get_guidance"),status:z.literal("not_found"), summary:z.string()}),
]);
export const claimsDTO = z.object({
  language:z.enum(["en","si","ta","mixed"]),service_query:z.string(),institution_claimed:z.string(),
  method:z.string(),urls:strings,amount_lkr:z.number().nullable(),pressure_tactics:z.boolean(),
  asks_for_secrets:z.boolean(),sender:z.string(),summary:z.string(),
});
const check = z.object({tool:z.string(),status:z.string(),summary:z.string()});
const tool = check.extend({
  url:z.string().optional(),host:z.string().optional(),registered_domain:z.string().optional(),
  service:z.object({id:z.string()}).optional(),sources:z.array(freshness).optional(),
}).passthrough();
export const verdictDTO = z.object({
  outcome:verdictSchema,label:z.string(), reasons:z.array(z.object({
    code:z.string(),severity:z.enum(["high","blocking","warning","supporting","info"]),
    message:z.string(),tool:z.string(),evidence_ids:strings,
  })),disclosures:strings,dev_mode:z.boolean(),
});
export const resultDTO = z.object({
  claims:claimsDTO,verdict:verdictDTO,guidance:z.array(guidanceItem),explanation:z.string(),
  explanation_source:z.enum(["gemini","template","template_guarded"]),tool_results:z.array(tool),mode:z.enum(["agent","fast"]),
});
export const clarificationDTO = z.object({question:z.string(),candidates:z.array(z.object({id:z.string(),name:z.string()}))});
export const stateDTO = z.object({
  id:sessionId,status:serverStatus,run:z.number().int().nonnegative(),error:nullableText,
  clarification:clarificationDTO.nullable(),result:resultDTO.nullable(),
}).superRefine((s,ctx)=>{
  if ((s.status==="completed" && !s.result) || (s.status==="needs_clarification" && !s.clarification)) {
    ctx.addIssue({code:"custom",message:"Missing investigation outcome"});
  }
});
export const createdDTO = z.object({id:sessionId,status:serverStatus,events_url:z.string(),result_url:z.string(),result:resultDTO.nullable()});
export const healthDTO = z.object({status:z.literal("ok"),gemini_key_set:z.boolean(),no_ai_fallback:z.boolean(),web_risk_key_set:z.boolean()});
export const draftDTO = z.object({
  recipients:z.array(z.object({name:z.string(),type:z.string(),contact:z.string()})),
  subject:z.string(),body:z.string(),note:z.string(),
});

export const humanize = (s:string) => s.replaceAll("_"," ");
export function parse<T>(schema:z.ZodType<T>, value:unknown):T {
  const parsed = schema.safeParse(value);
  if(!parsed.success) throw new ApiError("badResponse");
  return parsed.data;
}

// Tool-specific records can nest evidence under a rule, advisory or channel.
function references(value:unknown): z.infer<typeof evidence>[] {
  if(Array.isArray(value)) return value.flatMap(references);
  if(value===null || typeof value!=="object") return [];
  return Object.entries(value).flatMap(([key,child])=>key==="evidence" ? parse(evidenceList,child) : references(child));
}
function sources(value:unknown, checks:z.infer<typeof freshness>[]=[]) : EvidenceSource[] {
  const states=new Map(checks.map(s=>[s.id,s.state]));
  const refs=new Map(references(value).map(e=>[e.id,e]));
  return [...refs.values()].map(e=>{
    const state=states.get(e.id);
    return {id:e.id,title:e.publisher,publisher:e.publisher,sourceUrl:e.url,excerpt:"",
      published:null,reviewed:e.last_verified_at,version:null,related:[],
      freshness:state==="fresh"?"current":state==="stale"?"stale":state==="missing"||state==="never_verified"?"missing":"unknown",
      approval:e.review_status==="approved"?"approved":"unreviewed"};
  });
}
export function describeGuidance(g:z.infer<typeof guidanceItem>) {
  return [g.action,g.url,g.phone,g.email].filter(Boolean).join(" · ");
}
export function mapGuidance(scenario:string,g:z.infer<typeof guidanceDTO>) {
  return {scenario,language:"en" as const,steps:g.status==="found"?g.guidance.map(item=>[describeGuidance(item),humanize(item.review_status)].join(" · ")):[g.summary],sources:sources(g)};
}
const categories:Record<string,GovernmentService["category"]>={
  traffic:"transport",revenue:"transport",clearance:"police",passport:"identity",
  govpay_general:"payments",cmc_rates:"payments",water_bill:"payments",electricity:"payments",
};
export function mapService(s:z.infer<typeof serviceSummary>,detail?:z.infer<typeof serviceDetail>):GovernmentService {
  const wording=(r:z.infer<typeof rule>)=>[r.claim,r.conditions,humanize(r.review_status)].filter(Boolean).join(" · ");
  return {id:s.id,title:s.name,institution:s.institution.name??s.institution.id,category:categories[s.id]??"otherServices",
    covered:s.review_status==="approved",reviewed:s.review_status==="approved",coverage:humanize(s.coverage),
    description:s.reference_url??"",requirements:[],language:"en",
    steps:detail?.procedure.procedures.map(r=>({text:wording(r)}))??[],
    fees:detail?.procedure.fees.map(wording).join("\n")||null,
    advisories:detail?.advisories.map(a=>a.summary)??[],
    limitations:detail?[...detail.procedure.contradictions,...detail.procedure.unresolved].map(wording):[],
    channels:detail?.channels.map(c=>({name:[humanize(c.purpose),humanize(c.kind),c.destination,c.scope].filter(Boolean).join(" · "),sourceId:c.evidence[0]?.id??null}))??[],
    evidence:sources(detail),
  };
}
export function mapClaims(c:z.infer<typeof claimsDTO>):ExtractedClaims {
  return {institution:c.institution_claimed||null,service:c.service_query||null,sender:c.sender||null,
    action:humanize(c.method),amount:c.amount_lkr===null?null:"LKR "+c.amount_lkr,urls:c.urls,
    urgency:c.pressure_tactics?"Pressure tactics detected":null,sensitive:c.asks_for_secrets?"Requests sensitive information":null,context:c.summary};
}
const severity = {high:"riskFinding",warning:"cautionFinding",blocking:"unresolved",supporting:"supported",info:"informational"} as const;
export function mapResult(r:z.infer<typeof resultDTO>):NonNullable<InvestigationSession["result"]> {
  const tools=r.tool_results;
  const findings:VerificationFinding[]=r.verdict.reasons.map((v,i)=>({
    id:v.code+"-"+i,group:humanize(v.tool),title:humanize(v.code),explanation:v.message,
    claim:null,status:severity[v.severity],evidence:v.evidence_ids,limitations:"",
  }));
  return {verdict:r.verdict.outcome,explanation:r.explanation,findings,
    evidence:sources(tools,tools.flatMap(t=>t.tool==="check_freshness"?t.sources??[]:[])),
    limitations:r.verdict.disclosures,actions:r.guidance.map(describeGuidance),
    serviceId:tools.find(t=>t.tool==="lookup_service"&&t.status==="matched")?.service?.id??null,
    urls:[...new Set(r.claims.urls)].map(original=>{
      const checks=tools.filter(t=>t.url===original);
      const domain=checks.find(t=>t.tool==="verify_domain");
      const threat=checks.find(t=>t.tool==="check_web_risk");
      return {original,hostname:domain?.host??"",domain:domain?.registered_domain??"",
        channel:checks.find(t=>t.tool==="verify_channel")?.summary??"",
        lookalike:checks.find(t=>t.tool==="detect_lookalike")?.summary??"",
        threat:{status:threat?.status==="threat_found"?"known_threat":threat?.status==="no_threat_found"?"no_match":"unavailable",detail:threat?.summary??""},
        evidence:[...new Set(references(checks).map(e=>e.id))]};
    }),
  };
}
