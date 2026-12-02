// Run from frontend with Node 22 and the backend's locked Python environment.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const backend = new URL("../../Backend/", import.meta.url);
const fixtures = new URL("fixtures/", backend);
const python = process.env.GOVVERIFY_TEST_PYTHON || "python";
assert.equal(typeof EventSource, "function", "Run node --experimental-eventsource tests/fastapi.integration.mjs");
const child = spawn(python, ["-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", "0", "--no-access-log"], {
  cwd: fileURLToPath(backend), windowsHide: true, stdio: ["ignore", "ignore", "pipe"],
  env: { ...process.env, GOOGLE_API_KEY: "", WEB_RISK_API_KEY: "", ALLOW_NO_AI_FALLBACK: "true", DEV_USE_PENDING_RECORDS: "true", RATE_LIMIT_PER_MINUTE:"50", RATE_LIMIT_PER_HOUR:"60" }
});
let vite;
try {
  const base = await new Promise((resolve,reject)=>{
    const timeout = setTimeout(()=>reject(Error("FastAPI startup timed out")),90000);
    child.once("error",e=>{clearTimeout(timeout);reject(e)});
    child.once("exit",code=>{clearTimeout(timeout);reject(Error("FastAPI exited with code "+code))});
    child.stderr.on("data",chunk=>{
      const url=String(chunk).match(/Uvicorn running on (http:\/\/127\.0\.0\.1:\d+)/);
      if(url){clearTimeout(timeout);resolve(url[1])}
    });
  });
  vite=await createServer({server:{middlewareMode:true,hmr:false},appType:"custom",logLevel:"error",
    define:{"import.meta.env.VITE_API_BASE_URL":JSON.stringify(base),"import.meta.env.VITE_API_SSE":JSON.stringify("true"),"import.meta.env.VITE_API_MODE":JSON.stringify("real")}});
  const {api,demo}=await vite.ssrLoadModule("/src/api/index.ts");
  const {sessionSchema}=await vite.ssrLoadModule("/src/domain/models.ts");
  const signal=AbortSignal.timeout(120000);
  assert.equal(demo,false);
  const health=await api.health(signal);
  assert.deepEqual(health,{status:"ok",aiAvailable:false,offlineChecks:true});
  async function watch(initial){
    let latest=initial;
    await api.watch(initial,s=>{sessionSchema.parse(s); latest=s},signal);
    return latest;
  }
  async function submit(input){
    return watch(await api.create(input,"en",null,signal));
  }
  const statePath=id=>base+"/api/investigations/"+id+"/result";
  const rawState=async id=>(await fetch(statePath(id),{signal})).json();
  const services=await api.services("en",signal);
  assert.ok(services.length>0);
  for(const item of services){
    const detail=await api.service(item.id,"si",signal);
    assert.equal(detail.title,item.title);
    assert.ok(detail.coverage);
  }
  for(const scenario of ["paid","clicked","personal","bank","received","urgent_cyber_incident","suspicious_govpay_message"]){
    const g=await api.guidance(scenario,"ta",signal);
    assert.ok(g.steps.length);
  }
  console.log("Directory, all service details and guidance passed");
  let s=await submit({kind:"text",value:"zzzzq"});
  assert.equal(s.status,"clarification");
  assert.equal(s.result,null);
  assert.ok(s.events.length>0);
  s=await watch(await api.clarify(s,{answer:"traffic fine",questionId:s.question.id,corrections:{}},"en",signal));
  assert.equal(s.status,"completed");
  assert.equal(s.run,2);
  assert.equal(s.result.serviceId,"traffic");
  const raw=await rawState(s.id);
  assert.equal(raw.result.mode,"agent");
  assert.equal(raw.result.explanation_source,"template");
  assert.equal(s.result.verdict,raw.result.verdict.outcome);
  assert.deepEqual(s.result.limitations,raw.result.verdict.disclosures);
  const replay=await watch(await api.read(s.id,signal));
  assert.deepEqual(replay.events.map(e=>e.id),s.events.map(e=>e.id));
  assert.equal(s.sequence+1,s.events.length);
  assert.equal(new Set(s.events.map(e=>e.id)).size,s.events.length);
  assert.ok(s.events.some(e=>e.run===1)&&s.events.some(e=>e.run===2));
  const draft=await api.draft(s.id,"report","en",signal);
  assert.ok(draft.text && draft.note && Array.isArray(draft.recipients));
  await assert.rejects(api.follow(s.id,"What should I do?","en",signal),{key:"aiUnavailable"});
  console.log("Multipart message, clarification, both SSE runs, authoritative result, report and unavailable helper passed");
  const u=await submit({kind:"url",value:"https://g0vpay.example/test"});
  assert.ok(u.claims.urls.includes("https://g0vpay.example/test"));
  const image=async name=>new Blob([await readFile(new URL(name,fixtures))],{type:"image/png"});
  const qr=await submit({kind:"image",file:await image("synthetic_qr.png")});
  assert.ok(qr.events.some(e=>e.tool==="qr")&&qr.claims.urls.length);
  const unreadable=await submit({kind:"image",file:await image("synthetic_message.png")});
  assert.equal(unreadable.status,"failed");
  assert.equal(unreadable.result,null);
  await assert.rejects(api.read("expired-test-id",signal),{key:"expired"});
  await assert.rejects(api.service("missing-test-id","en",signal),{key:"notFound"});
  await assert.rejects(api.create({kind:"image",file:new Blob(["invalid"],{type:"image/png"})},"en",null,signal),{key:"invalidImage"});
  await assert.rejects(api.create({kind:"text",value:"x".repeat(5001)},"en",null,signal),{key:"badText"});
  await assert.rejects(api.create({kind:"image",file:new Blob([new Uint8Array(5*1024*1024+1)],{type:"image/png"})},"en",null,signal),{key:"inputTooLarge"});
  const NativeEventSource=globalThis.EventSource;
  try {
    globalThis.EventSource=undefined;
    const polled=await submit({kind:"text",value:"traffic fine"});
    assert.equal(polled.status,"completed");
    assert.equal(polled.events.length,0);
    assert.equal(polled.result.verdict,(await rawState(polled.id)).result.verdict.outcome);
  } finally {globalThis.EventSource=NativeEventSource}
  console.log("URL, QR and unreadable images, validation, missing records and polling passed");
} finally {
  child.kill();
  await vite?.close();
}
