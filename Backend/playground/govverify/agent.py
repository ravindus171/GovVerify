"""The real GovVerify multi-agent workflow in the ADK web UI (shows the agent graph).

Run:  uv run adk web playground   then pick "govverify" and paste a message (or attach a
screenshot). Each step and the agents inside it appear in the trace.
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))  # so `app` imports from adk web

from app.agents.workflow import govverify_workflow

root_agent = govverify_workflow
