"""Setup check only: a tiny ADK agent with one tool, to confirm Gemini + ADK work.

Try it:  uv run adk web playground   (then pick hello_agent in the browser)
   or:   uv run python scripts/check_gemini.py
"""

import os

from dotenv import load_dotenv
from google.adk.agents import Agent

load_dotenv()


def get_official_site(service: str) -> dict:
    """Return the official website for a Sri Lankan government service (demo data)."""
    sites = {"traffic": "https://govpay.lk/en/spot-fine"}
    url = next((u for key, u in sites.items() if key in service.lower()), None)
    return {"found": bool(url), "url": url}


root_agent = Agent(
    name="hello_agent",
    model=os.getenv("GEMINI_MODEL", "gemini-2.5-flash"),
    description="Setup test agent.",
    instruction=(
        "You are a setup test. If the user asks about a government service website, "
        "call get_official_site. Reply in one short sentence."
    ),
    tools=[get_official_site],
)
