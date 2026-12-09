"""In-memory investigation store: runs investigations in the background and keeps their events.

Enough for the hackathon (one server process). Swap for Firestore later if needed.
Nothing here is written to disk, so citizen messages are not persisted. The text kept in memory
is already masked (OTPs, card and NIC numbers removed) by the API.
"""

import asyncio
import logging
import time
import uuid
from collections import OrderedDict
from dataclasses import dataclass, field
from typing import Any, Literal

from app.agents import orchestrator
from app.radar import service as radar

log = logging.getLogger(__name__)
Status = Literal["running", "needs_clarification", "completed", "failed"]
MAX_INVESTIGATIONS = 200  # oldest are dropped first


@dataclass
class Investigation:
    id: str
    text: str
    image: bytes | None
    mime_type: str
    mode: str
    citizen_note: str = ""
    service_hint: str = ""
    language: str = ""  # requested explanation language (en/si/ta); "" = the message's
    masked: list[str] = field(default_factory=list)  # kinds of numbers masked on arrival
    hidden_characters: bool = False  # hidden characters were removed on arrival
    source_key: str = ""  # hash of client + message: the Radar counts a resubmission once
    reporter_key: str = ""  # ephemeral pseudonym, shared client addresses are not identities
    status: Status = "running"
    events: list[dict[str, Any]] = field(default_factory=list)
    result: dict[str, Any] | None = None
    error: str | None = None
    created_at: float = field(default_factory=time.time)
    run: int = 0  # increases on each (re)run, e.g. after a clarification
    radar_case: str | None = None  # anonymised case given to the Campaign Radar (once)
    _changed: asyncio.Event = field(default_factory=asyncio.Event, repr=False)
    _task: asyncio.Task | None = field(default=None, repr=False)

    def add_event(self, event: dict[str, Any]) -> None:
        self.events.append({**event, "seq": len(self.events), "run": self.run})
        self._changed.set()

    async def wait_for_events(self, count: int, timeout: float) -> bool:
        """Wait until there are at least `count` events or the run ends. False on timeout."""
        while len(self.events) < count and not self.finished:
            self._changed.clear()
            try:
                await asyncio.wait_for(self._changed.wait(), timeout)
            except TimeoutError:
                return False
        return True

    @property
    def finished(self) -> bool:
        return self.status != "running"


class InvestigationStore:
    def __init__(self) -> None:
        self._items: OrderedDict[str, Investigation] = OrderedDict()

    def get(self, investigation_id: str) -> Investigation | None:
        return self._items.get(investigation_id)

    def create(self, **kwargs: Any) -> Investigation:
        inv = Investigation(id=uuid.uuid4().hex, **kwargs)
        self._items[inv.id] = inv
        while len(self._items) > MAX_INVESTIGATIONS:
            self._items.popitem(last=False)
        return inv

    def start(self, inv: Investigation) -> asyncio.Task:
        inv._task = asyncio.create_task(self.execute(inv))
        return inv._task

    async def execute(self, inv: Investigation) -> None:
        inv.status, inv.result, inv.error = "running", None, None
        inv.run += 1
        try:
            async for event in orchestrator.investigate_stream(
                inv.text,
                inv.image,
                inv.mime_type,
                service_hint=inv.service_hint,
                citizen_note=inv.citizen_note,
                mode=inv.mode,
                language=inv.language,
                masked=inv.masked,
                hidden_characters=inv.hidden_characters,
            ):
                if event["type"] == "error":
                    inv.error = event["message"]
                if event["type"] == "done":
                    inv.result = event["result"]
                inv.add_event(event)
        except Exception:  # never leave a run stuck in "running"
            log.exception("investigation %s failed", inv.id)
            inv.error = "The check could not be completed because of a server error."
            inv.add_event({"type": "error", "step": "server", "message": inv.error})
            inv.add_event({"type": "done", "result": None})

        if inv.result is None:
            inv.status = "failed"
        elif any(e["type"] == "clarification_needed" and e["run"] == inv.run for e in inv.events):
            inv.status = "needs_clarification"
        else:
            inv.status = "completed"
        inv.add_event({"type": "status", "status": inv.status})
        if inv.status == "completed" and inv.radar_case is None:
            try:
                case = radar.schedule_case(
                    inv.result, source_key=inv.source_key, reporter_key=inv.reporter_key
                )
                inv.radar_case = case.id if case else ""
            except Exception:
                log.exception("could not schedule radar for investigation %s", inv.id)


store = InvestigationStore()
