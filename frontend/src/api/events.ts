import { z } from "zod";
import { ApiError, type InvestigationEvent, type InvestigationSession } from "../domain/models";
import { claimsDTO, clarificationDTO, humanize, mapClaims, parse, resultDTO, serverStatus, verdictDTO } from "./backend";

const bodies = z.discriminatedUnion("type", [
  z.object({type:z.literal("step"),step:z.string(),status:z.enum(["started","done"])}),
  z.object({type:z.literal("qr"),payloads:z.array(z.string())}),
  z.object({type:z.literal("claims"),claims:claimsDTO}),
  z.object({type:z.literal("tool"),tool:z.string(),status:z.string(),summary:z.string()}),
  z.object({type:z.literal("notice"),message:z.string()}),
  z.object({type:z.literal("error"),step:z.string(),message:z.string()}),
  clarificationDTO.extend({type:z.literal("clarification_needed")}),
  z.object({type:z.literal("verdict"),verdict:verdictDTO}),
  z.object({type:z.literal("explanation"),text:z.string(),source:z.string()}),
  z.object({type:z.literal("done"),result:resultDTO.nullable()}),
  z.object({type:z.literal("status"),status:serverStatus}),
]);
const eventDTO = z.intersection(bodies,z.object({seq:z.number().int().nonnegative(),run:z.number().int().positive()}));
export type ServerEvent = z.infer<typeof eventDTO>;
function activity(e:ServerEvent):InvestigationEvent {
  let tool:string=humanize(e.type), detail="";
  let status:InvestigationEvent["status"]="observed";
  switch(e.type){
    case "step": tool=humanize(e.step); detail=e.status; status=e.status==="started"?"running":"done"; break;
    case "qr": detail=e.payloads.join("\n"); break;
    case "tool": tool=humanize(e.tool); detail=humanize(e.status)+" · "+e.summary; status=e.status==="unavailable"?"unavailable":"done"; break;
    case "notice": detail=e.message; break;
    case "error": tool=humanize(e.step); status="toolError"; break;
    case "claims": detail=e.claims.summary; break;
    case "clarification_needed": detail=e.question; break;
    case "verdict": detail=e.verdict.label; break;
    case "explanation": detail=e.text; break;
    case "done": status=e.result?"done":"unavailable"; break;
    case "status": detail=humanize(e.status); break;
  }
  return {id:e.run+":"+e.seq,run:e.run,tool,status,detail};
}
export function applyEvent(s:InvestigationSession,e:ServerEvent):InvestigationSession {
  const terminal = s.status==="completed"||s.status==="failed"||s.status==="clarification";
  return {...s,run:Math.max(s.run??0,e.run),sequence:e.seq,
    claims:e.type==="claims"&&!terminal&&e.run>=(s.run??0)?mapClaims(e.claims):s.claims,
    events:[...s.events,activity(e)]};
}

// A transport error or idle connection can be resumed from the last accepted sequence.
// A server-named "error" is a MessageEvent and is part of the investigation history.
export function listen(url:string,signal:AbortSignal,accept:(e:ServerEvent)=>boolean,deadline:number):Promise<boolean> {
  return new Promise((resolve,reject)=>{
    signal.throwIfAborted();
    const source=new EventSource(url);
    let timer:ReturnType<typeof setTimeout>;
    const close=()=>{clearTimeout(timer);source.close();signal.removeEventListener("abort",abort)};
    const abort=()=>{close();reject(new DOMException("Aborted","AbortError"))};
    const finish=(complete:boolean)=>{close();resolve(complete)};
    const arm=()=>{clearTimeout(timer);timer=setTimeout(()=>finish(false),Math.min(75_000,deadline-Date.now()))};
    const receive=(raw:Event)=>{
      if(!(raw instanceof MessageEvent)){finish(false);return}
      try {
        const event=parse(eventDTO,JSON.parse(raw.data));
        if(event.type!==raw.type || String(event.seq)!==raw.lastEventId) throw new ApiError("badResponse");
        if(accept(event)) finish(true); else arm();
      } catch {close();reject(new ApiError("badResponse"))}
    };
    for(const body of bodies.options) source.addEventListener(body.shape.type.value,receive);
    signal.addEventListener("abort",abort,{once:true});
    arm();
  });
}
