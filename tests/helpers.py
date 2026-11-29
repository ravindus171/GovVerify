"""Shared test helpers."""

import json
import shutil

from app.config import settings

# Records a reviewer would approve for the traffic demo (see the dataset README).
APPROVE = {
    "institutions": {"police", "govpay"},
    "services": {"traffic", "govpay_general"},
    "procedure_rules": {"R01", "R02", "R03", "R04"},
    "authorised_channels": {"C01"},
    "scam_advisories": {"A01"},
    "guidance": {"G03", "G04", "G05"},
    "sender_identities": {"S01"},
    "evidence_sources": {"E01", "E02", "E03", "E05", "E15", "E20", "E21", "E22"},
}


def make_approved_dataset(path, verified_on="2026-11-20"):
    shutil.copytree(settings.data_path, path, dirs_exist_ok=True)
    for name, ids in APPROVE.items():
        file = path / f"{name}.json"
        rows = json.loads(file.read_text(encoding="utf-8"))
        for row in rows:
            if row["id"] in ids:
                row["review_status"] = "approved"
                if name == "procedure_rules":
                    row["enabled"] = True
                if name == "evidence_sources":
                    row["last_verified_at"] = verified_on
        file.write_text(json.dumps(rows, ensure_ascii=False), encoding="utf-8")
    return path
