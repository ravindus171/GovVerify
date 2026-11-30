"""Checks that the Gemini key works and the ADK agent can call a tool.

Run: uv run python scripts/check_gemini.py
"""

import asyncio
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from dotenv import load_dotenv

load_dotenv(Path(__file__).resolve().parent.parent / ".env")

if not os.getenv("GOOGLE_API_KEY"):
    sys.exit("GOOGLE_API_KEY is empty. Add it to Backend/.env first.")

from google.adk.runners import InMemoryRunner
from google.genai import types

from playground.hello_agent.agent import root_agent


async def main() -> None:
    runner = InMemoryRunner(agent=root_agent, app_name="setup_check")
    session = await runner.session_service.create_session(app_name="setup_check", user_id="dev")
    question = "What is the official website for paying a traffic fine?"
    print(f"Q: {question}")
    message = types.Content(role="user", parts=[types.Part(text=question)])
    async for event in runner.run_async(user_id="dev", session_id=session.id, new_message=message):
        for call in event.get_function_calls():
            print(f"  tool called: {call.name}({call.args})")
        if event.is_final_response() and event.content and event.content.parts:
            print(f"A: {event.content.parts[0].text}")
    print("Gemini + ADK setup OK")


asyncio.run(main())
