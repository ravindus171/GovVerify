"""Live-provider QA with in-memory Radar stores; never alters campaign records."""
import asyncio
import hashlib
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from app.config import settings
# Before importing orchestration/store users, isolate persistence for this process only.
settings.radar_enabled = False
settings.radar_store_path = ''
settings.radar_demo_store_path = ''
settings.allow_no_ai_fallback = False
from app.agents.orchestrator import investigate_stream

CASES = [
 ('high_risk', 'Pay your traffic fine by entering your card details directly at https://www.govpay.lk/', 'traffic fine payments'),
 ('consistent', 'I opened my bank app independently and selected GovPay traffic fines using my ticket. I am not using any message link.', 'traffic fine payments'),
 ('unverified', 'Can I use the temporary police clearance application process?', 'police clearance certificate'),
]

def hashes():
 return {p.name:hashlib.sha256(p.read_bytes()).hexdigest() for p in (ROOT/'runtime').glob('radar*.json')}

async def main():
 before=hashes()
 report={'campaign_hashes_before':before,'cases':[]}
 for expected,text,hint in CASES:
  events=[e async for e in investigate_stream(text,service_hint=hint,mode='fast',language='en')]
  result=next((e.get('result') for e in reversed(events) if e['type']=='done'),None)
  case={'expected':expected,'input':text,'errors':[e for e in events if e['type']=='error'],'clarification':[e for e in events if e['type']=='clarification_needed'],'result':result}
  case['passed']=bool(result and result['verdict']['outcome']==expected and result['explanation_source']=='gemini' and not case['errors'])
  report['cases'].append(case)
  (ROOT.parent/'frontend/docs/live-verdict-qa.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf8')
  print(json.dumps({'expected':expected,'outcome':result['verdict']['outcome'] if result else None,'source':result.get('explanation_source') if result else None,'passed':case['passed'],'errors':case['errors']},ensure_ascii=True),flush=True)
 report['campaign_hashes_after']=hashes()
 report['campaign_records_unchanged']=before==report['campaign_hashes_after']
 (ROOT.parent/'frontend/docs/live-verdict-qa.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
 print('Campaign records unchanged:',report['campaign_records_unchanged'],flush=True)

if __name__=='__main__': asyncio.run(main())
