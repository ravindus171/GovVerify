import { z } from "zod";
import { ApiError, type InvestigationSession } from "../domain/models";
import { charLimit, imageMB, webUrl } from "../domain/safety";
import { createdDTO, draftDTO, guidanceDTO, healthDTO, mapClaims, mapGuidance, mapResult, mapService, parse, serviceDetail, serviceSummary, stateDTO } from "./backend";
import { applyEvent, listen } from "./events";
import { delay, type VerificationApi } from "./contract";

const base = (import.meta.env.VITE_API_BASE_URL ?? "").replace(/\/$/, "");
const path = (id:string, suffix:string) => "/api/investigations/"+encodeURIComponent(id)+"/"+suffix;
const watchLimit = 15 * 60_000;
// UI snapshot ordering is independent of the server's replay cursor and run number.
let revision = 0;
async function request<T>(url:string, schema:z.ZodType<T>,signal:AbortSignal,body?:FormData|object,timeout=30_000):Promise<T>{
  signal.throwIfAborted();
  const controller=new AbortController();
  const abort=()=>controller.abort();
  signal.addEventListener("abort",abort,{once:true});
  const timer=setTimeout(abort,timeout);
  try {
    const multipart=body instanceof FormData;
    const response=await fetch(base+url,{
      method:body===undefined?"GET":"POST",credentials:"omit",cache:"no-store",redirect:"error",
      headers:{"Accept":"application/json",...(body!==undefined&&!multipart?{"Content-Type":"application/json"}:{})},
      body:multipart?body:body===undefined?undefined:JSON.stringify(body),signal:controller.signal,
    });
    if(!response.ok){
      const codes:Record<number,string>={400:"invalidRequest",404:url.startsWith("/api/investigations/")?"expired":"notFound",409:"notReady",410:"expired",413:"inputTooLarge",415:"invalidImage",422:"invalidRequest",429:"rateLimited",501:"unavailableFeature",503:"aiUnavailable",504:"timeout"};
      throw new ApiError(codes[response.status]??"networkFail");
    }
    const value:unknown=await response.json();
    return parse(schema,value);
  }catch(err){
    if(signal.aborted)throw err;
    if(controller.signal.aborted)throw new ApiError("timeout");
    if(err instanceof ApiError)throw err;
    throw new ApiError(err instanceof SyntaxError||err instanceof z.ZodError?"badResponse":"networkFail");
  }finally{clearTimeout(timer);signal.removeEventListener("abort",abort)}
}

function snapshot(id:string):InvestigationSession {
  return {id,revision:++revision,run:0,sequence:-1,status:"investigating",language:"en",claims:null,result:null,question:null,events:[],
    capabilities:{clarify:false,followUp:false,draft:false}};
}
async function read(id:string,signal:AbortSignal):Promise<InvestigationSession> {
  const state=await request(path(id,"result"),stateDTO,signal);
  if(state.id!==id) throw new ApiError("badResponse");
  const s=snapshot(id);
  s.run=state.run;
  s.status=state.status==="running"?"investigating":state.status==="needs_clarification"?"clarification":state.status;
  if(state.status==="failed") s.failureKey=state.error?.startsWith("Gemini failed")?"aiUnavailable":"investigationFailed";
  if(state.status==="needs_clarification" && state.clarification){
    s.question={id:String(state.run),prompt:state.clarification.question,candidates:state.clarification.candidates.map(c=>c.name)};
    s.capabilities.clarify=true;
  }
  // A clarification run can still carry the previous result while the task starts.
  if(state.status!=="running" && state.result){
    const r=state.result;
    s.claims=mapClaims(r.claims);
    if(r.explanation_source==="gemini" && r.claims.language!=="mixed")s.language=r.claims.language;
    if(state.status==="completed"){
      s.result=mapResult(r);
      s.capabilities.followUp=s.capabilities.draft=true;
    }
  }
  return s;
}

export const httpApi:VerificationApi={
  async health(signal){
    const h=await request("/api/health",healthDTO,signal);
    return {status:h.status,aiAvailable:h.gemini_key_set,offlineChecks:h.no_ai_fallback};
  },
  async create(input,_language,_fixture,signal){
    const body=new FormData();
    body.set("mode","agent");
    if(input.kind==="image"){
      if(input.file.size>imageMB*1024*1024)throw new ApiError("inputTooLarge");
      if(!["image/png","image/jpeg","image/webp"].includes(input.file.type))throw new ApiError("invalidImage");
      body.set("image",input.file,"reviewed."+input.file.type.split("/")[1]);
    }else{
      if(!input.value.trim()||input.value.length>charLimit)throw new ApiError("badText");
      if(input.kind==="url"&&!webUrl(input.value))throw new ApiError("badUrl");
      body.set("text",input.value);
    }
    const created=await request("/api/investigate",createdDTO,signal,body);
    if(created.events_url!==path(created.id,"events")||created.result_url!==path(created.id,"result"))throw new ApiError("badResponse");
    return created.status==="running"?snapshot(created.id):read(created.id,signal);
  },
  read,
  async watch(initial,update,signal){
    let current=initial;
    const deadline=Date.now()+watchLimit;
    const poll=async ()=>{
      for(let retry=0;;retry++){
        try { return await read(current.id,signal); }
        catch(err){
          if(signal.aborted || retry>=2 || Date.now()>=deadline || !(err instanceof ApiError) || !["networkFail","timeout"].includes(err.key)) throw err;
          await delay(500*(retry+1),signal);
        }
      }
    };
    const refresh=async ()=>{
      const state=await poll();
      current={...state,events:current.events,sequence:current.sequence};
      update(current);
      return current.status!=="investigating";
    };
    if(import.meta.env.VITE_API_SSE==="true" && typeof EventSource!=="undefined"){
      for(let attempt=0;attempt<3 && Date.now()<deadline;attempt++){
        let terminalRun=0;
        const ended=await listen(base+path(current.id,"events")+"?after="+(current.sequence??-1),signal,e=>{
          const sequence=current.sequence??-1;
          if(e.seq<=sequence)return false;
          if(e.seq!==sequence+1)throw new ApiError("badResponse");
          current={...applyEvent(current,e),revision:++revision};
          update(current);
          if(e.type==="status" && e.status!=="running" && e.run===current.run){
            terminalRun=e.run;
            return true;
          }
          return false;
        },deadline);
        if(ended){
          const finished=await refresh();
          if(finished && current.run===terminalRun)return;
        }
        if(attempt<2)await delay(500*(attempt+1),signal);
      }
    }
    while(Date.now()<deadline){
      if(await refresh())return;
      await delay(1500,signal);
    }
    throw new ApiError("timeout");
  },
  async clarify(session,data,_language,signal){
    const answer=data.answer?.trim();
    if(!answer||answer.length>300||data.questionId!==session.question?.id)throw new ApiError("invalidRequest");
    const created=await request(path(session.id,"clarify"),createdDTO,signal,{answer});
    if(created.id!==session.id)throw new ApiError("badResponse");
    // The acknowledgement has no run number. Wait for the server to assign the new run.
    for(let i=0;i<20;i++){
      const state=await read(session.id,signal);
      if((state.run??0)>(session.run??0))return {...state,events:session.events,sequence:session.sequence};
      await delay(150,signal);
    }
    throw new ApiError("timeout");
  },
  async follow(id,question,_language,signal){
    if(!question.trim()||question.length>1000)throw new ApiError("invalidRequest");
    const response=await request(path(id,"follow-up"),z.object({answer:z.string()}),signal,{question},watchLimit);
    return {text:response.answer,references:[]};
  },
  async draft(id,kind,_language,signal){
    if(kind!=="report")throw new ApiError("unavailableFeature");
    const d=await request("/api/report-draft",draftDTO,signal,{investigation_id:id});
    return {text:d.subject+"\n\n"+d.body,language:"en",recipients:d.recipients,note:d.note};
  },
  async services(_language,signal){
    const list=await request("/api/services",z.array(serviceSummary),signal);
    return list.map(s=>mapService(s));
  },
  async service(id,_language,signal){
    const s=await request("/api/services/"+encodeURIComponent(id),serviceDetail,signal);
    if(s.id!==id)throw new ApiError("badResponse");
    return mapService(s,s);
  },
  async guidance(scenario,_language,signal){
    const names:Record<string,string>={paid:"already_paid",bank:"already_paid",clicked:"unsolicited_link",personal:"financial_or_social_media_scam",received:"unsolicited_link"};
    const key=names[scenario]??scenario;
    const g=await request("/api/guidance?scenario="+encodeURIComponent(key),guidanceDTO,signal);
    return mapGuidance(key,g);
  },
  release(){ /* FastAPI owns the temporary in-memory investigation. */ },
};
