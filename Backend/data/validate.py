import json
from pathlib import Path
p=Path(__file__).parent
d={f.stem:json.loads(f.read_text(encoding="utf-8")) for f in p.glob("*.json")}
for k,v in d.items():
 assert isinstance(v,list),k
 assert len({x["id"] for x in v})==len(v),k
e={x["id"] for x in d["evidence_sources"]}; s={x["id"] for x in d["services"]}; i={x["id"] for x in d["institutions"]}
for k,v in d.items():
 for x in v:
  assert set(x.get("evidence_ids",[]))<=e,(k,x["id"])
  if "service_id" in x: assert x["service_id"] in s
  if "institution_id" in x: assert x["institution_id"] in i
  assert set(x.get("service_ids",[]))<=s
  if k=="procedure_rules" and x["review_status"]!="approved": assert not x["enabled"]
print("Structural checks passed; factual approval not tested.")

for x in d['test_cases']:
 assert x['synthetic'] is True
 if 'fixture' in x: assert (p.parent/x['fixture']).is_file()
assert {x['id'] for x in d['coverage']}=={f'DS{i:02}' for i in range(1,20)}
print('Fixture references and coverage IDs passed.')
