"""Run a full investigation with real Gemini and print the live timeline.

Run:
  uv run python scripts/try_investigation.py "Pay your traffic fine at https://fine-payment.example"
  uv run python scripts/try_investigation.py --image fixtures/synthetic_message.png
  uv run python scripts/try_investigation.py --agent "..."      (Investigator agent mode)
"""

import argparse
import asyncio
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.agents.orchestrator import investigate_stream


async def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("text", nargs="*")
    parser.add_argument("--image", type=Path)
    parser.add_argument("--agent", action="store_true", help="let the ADK agent pick the tools")
    args = parser.parse_args()
    text = " ".join(args.text)
    image = args.image.read_bytes() if args.image else None

    async for e in investigate_stream(text, image, mode="agent" if args.agent else "fast"):
        kind = e["type"]
        if kind == "step":
            print(f"[{e['step']}] {e['status']}")
        elif kind == "claims":
            c = e["claims"]
            print(
                f"  claims: service={c['service_query']!r} method={c['method']} "
                f"urls={c['urls']} lang={c['language']}"
            )
        elif kind == "tool":
            print(f"  {e['tool']}: {e['status']}")
        elif kind == "error":
            print(f"  ERROR at {e['step']}: {e['message']}")
        elif kind in {"notice", "clarification_needed"}:
            print(f"  ! {e.get('message') or e.get('question')}")
        elif kind == "verdict":
            v = e["verdict"]
            print(f"\nVERDICT: {v['label']}")
            for r in v["reasons"]:
                if r["severity"] in {"high", "blocking", "warning"}:
                    print(f"  - ({r['severity']}) {r['message']}")
        elif kind == "explanation":
            print(f"\n--- explanation ({e['source']}) ---\n{e['text']}")
        elif kind == "done" and e["result"]:
            Path("last_investigation.json").write_text(
                json.dumps(e["result"], ensure_ascii=False, indent=1), encoding="utf-8"
            )


asyncio.run(main())
