"""Run the playground tools agent on one message and print every tool call.

Run: uv run python scripts/try_tools.py "Pay your traffic fine at https://fine-payment.example"
"""

import asyncio
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from google.adk.runners import InMemoryRunner
from google.genai import types

from playground.tools_agent.agent import root_agent

DEFAULT = "Pay your traffic fine at https://fine-payment.example"


async def main(text: str) -> None:
    runner = InMemoryRunner(agent=root_agent, app_name="try_tools")
    session = await runner.session_service.create_session(app_name="try_tools", user_id="dev")
    print(f"Message: {text}\n")
    message = types.Content(role="user", parts=[types.Part(text=f"Investigate: {text}")])
    async for event in runner.run_async(user_id="dev", session_id=session.id, new_message=message):
        for call in event.get_function_calls():
            print(f"  -> {call.name}({call.args})")
        for resp in event.get_function_responses():
            print(f"  <- {resp.name}: {resp.response.get('status')}")
        if event.is_final_response() and event.content and event.content.parts:
            print("\n" + (event.content.parts[0].text or ""))


asyncio.run(main(" ".join(sys.argv[1:]) or DEFAULT))
