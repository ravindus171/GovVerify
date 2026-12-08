"""Evidence registry access.

`Repository` is the interface the tools use. `JSONRepository` reads the dataset files now;
a Firestore or SQLite version can replace it later with the same methods.

Only approved records are returned, and procedure rules only when enabled. When
`include_pending=True` (the DEV_USE_PENDING_RECORDS flag) pending records are returned too,
so the backend can be built before the human review is finished. Disabled rules are never
returned. Pending records can help identify a service, but the rule engine never lets them (or
evidence that is not freshly verified) support a definitive result.
"""

import json
from abc import ABC, abstractmethod
from functools import lru_cache
from pathlib import Path
from typing import TypeVar

import tldextract
from pydantic import BaseModel

from app.config import settings
from app.data.models import (
    AuthorisedChannel,
    EvidenceLinked,
    EvidenceSource,
    Guidance,
    Institution,
    ProcedureRule,
    Record,
    ScamAdvisory,
    SenderIdentity,
    Service,
    TestCase,
    Translation,
)

M = TypeVar("M", bound=BaseModel)


class DataIntegrityError(ValueError):
    """The dataset has a broken link or duplicate ID."""


_tld = tldextract.TLDExtract(suffix_list_urls=())  # offline public-suffix list


def _is_public_suffix(host: str) -> bool:
    return _tld(host).domain == ""


def normalise_host(host: str) -> str:
    host = host.strip().lower().rstrip(".")
    return host.removeprefix("www.")


class Repository(ABC):
    @abstractmethod
    def get_institution(self, institution_id: str) -> Institution | None: ...

    @abstractmethod
    def list_institutions(self) -> list[Institution]: ...

    @abstractmethod
    def find_institution_by_name(self, name: str) -> Institution | None: ...

    @abstractmethod
    def find_institution_by_host(self, host: str) -> Institution | None: ...

    @abstractmethod
    def get_service(self, service_id: str) -> Service | None: ...

    @abstractmethod
    def list_services(self, institution_id: str | None = None) -> list[Service]: ...

    @abstractmethod
    def rules_for_service(self, service_id: str) -> list[ProcedureRule]: ...

    @abstractmethod
    def channels_for_service(self, service_id: str) -> list[AuthorisedChannel]: ...

    @abstractmethod
    def advisories_for_service(self, service_id: str) -> list[ScamAdvisory]: ...

    @abstractmethod
    def list_advisories(self) -> list[ScamAdvisory]: ...

    @abstractmethod
    def sender_identities_for_service(self, service_id: str) -> list[SenderIdentity]: ...

    @abstractmethod
    def list_guidance(self, scenario: str | None = None) -> list[Guidance]: ...

    @abstractmethod
    def get_evidence(self, evidence_id: str) -> EvidenceSource | None: ...

    @abstractmethod
    def evidence_for(self, record: EvidenceLinked) -> list[EvidenceSource]: ...

    @abstractmethod
    def translate(self, key: str, lang: str = "en") -> str | None: ...


class JSONRepository(Repository):
    def __init__(self, data_dir: Path, include_pending: bool = False) -> None:
        self.data_dir = Path(data_dir)
        self.include_pending = include_pending

        self._institutions = self._load("institutions", Institution)
        self._services = self._load("services", Service)
        self._rules = self._load("procedure_rules", ProcedureRule)
        self._channels = self._load("authorised_channels", AuthorisedChannel)
        self._evidence = self._load("evidence_sources", EvidenceSource)
        self._advisories = self._load("scam_advisories", ScamAdvisory)
        self._guidance = self._load("guidance", Guidance)
        self._senders = self._load("sender_identities", SenderIdentity)
        self._translations = self._load("translations", Translation)
        self._check_links()

    # ---------- loading ----------

    def _load(self, name: str, model: type[M]) -> dict[str, M]:
        path = self.data_dir / f"{name}.json"
        rows = json.loads(path.read_text(encoding="utf-8"))
        records: dict[str, M] = {}
        for row in rows:
            record = model.model_validate(row)
            if record.id in records:
                raise DataIntegrityError(f"{name}: duplicate id {record.id}")
            records[record.id] = record
        return records

    def _check_links(self) -> None:
        def need(collection: dict, ref: str, where: str) -> None:
            if ref not in collection:
                raise DataIntegrityError(f"{where} points to missing id {ref}")

        for s in self._services.values():
            need(self._institutions, s.institution_id, f"service {s.id}")
        for r in [*self._rules.values(), *self._channels.values(), *self._senders.values()]:
            need(self._services, r.service_id, f"record {r.id}")
        for a in self._advisories.values():
            for sid in a.service_ids:
                need(self._services, sid, f"advisory {a.id}")
        linked: list[EvidenceLinked] = [
            *self._institutions.values(),
            *self._services.values(),
            *self._rules.values(),
            *self._channels.values(),
            *self._advisories.values(),
            *self._guidance.values(),
            *self._senders.values(),
        ]
        for rec in linked:
            for eid in rec.evidence_ids:
                need(self._evidence, eid, f"record {rec.id}")

    # ---------- approval filter ----------

    def _usable(self, record: Record) -> bool:
        if isinstance(record, ProcedureRule) and not record.enabled:
            return False  # a disabled rule never runs, not even in development mode
        return self.include_pending or record.is_approved

    def _filter(self, records) -> list:
        return [r for r in records if self._usable(r)]

    def _one(self, collection: dict, key: str):
        record = collection.get(key)
        return record if record is not None and self._usable(record) else None

    # ---------- institutions ----------

    def get_institution(self, institution_id: str) -> Institution | None:
        return self._one(self._institutions, institution_id)

    def list_institutions(self) -> list[Institution]:
        return self._filter(self._institutions.values())

    def find_institution_by_name(self, name: str) -> Institution | None:
        wanted = name.strip().casefold()
        for inst in self.list_institutions():
            names = [inst.id, inst.name, *inst.aliases]
            if wanted in (n.casefold() for n in names):
                return inst
        return None

    def find_institution_by_host(self, host: str) -> Institution | None:
        """Exact host match, or a subdomain of an observed host (eservices.police.lk).

        A match only says the host was seen in an official source. It is not proof
        that a specific page or link is authorised for a service.
        """
        wanted = normalise_host(host)
        for inst in self.list_institutions():
            for observed in map(normalise_host, inst.observed_hosts):
                if wanted == observed:
                    return inst
                # Subdomains only count under a real registrable domain (police.lk),
                # never under a public suffix such as gov.lk (that would trust all of *.gov.lk).
                if wanted.endswith("." + observed) and not _is_public_suffix(observed):
                    return inst
        return None

    # ---------- services ----------

    def get_service(self, service_id: str) -> Service | None:
        return self._one(self._services, service_id)

    def list_services(self, institution_id: str | None = None) -> list[Service]:
        services = self._filter(self._services.values())
        if institution_id:
            services = [s for s in services if s.institution_id == institution_id]
        return services

    def rules_for_service(self, service_id: str) -> list[ProcedureRule]:
        return self._filter(r for r in self._rules.values() if r.service_id == service_id)

    def channels_for_service(self, service_id: str) -> list[AuthorisedChannel]:
        return self._filter(c for c in self._channels.values() if c.service_id == service_id)

    def advisories_for_service(self, service_id: str) -> list[ScamAdvisory]:
        return self._filter(a for a in self._advisories.values() if service_id in a.service_ids)

    def list_advisories(self) -> list[ScamAdvisory]:
        return self._filter(self._advisories.values())

    def sender_identities_for_service(self, service_id: str) -> list[SenderIdentity]:
        return self._filter(s for s in self._senders.values() if s.service_id == service_id)

    # ---------- guidance, evidence, translations ----------

    def list_guidance(self, scenario: str | None = None) -> list[Guidance]:
        items = self._filter(self._guidance.values())
        return [g for g in items if g.scenario == scenario] if scenario else items

    def get_evidence(self, evidence_id: str) -> EvidenceSource | None:
        return self._one(self._evidence, evidence_id)

    def evidence_for(self, record: EvidenceLinked) -> list[EvidenceSource]:
        found = (self.get_evidence(eid) for eid in record.evidence_ids)
        return [e for e in found if e is not None]

    def translate(self, key: str, lang: str = "en") -> str | None:
        for t in self._filter(self._translations.values()):
            if t.key == key:
                return getattr(t, lang, None)
        return None


def load_test_cases(data_dir: Path | None = None) -> list[TestCase]:
    """Synthetic cases for tests and evaluation. Kept apart from the registry."""
    path = Path(data_dir or settings.data_path) / "test_cases.json"
    return [TestCase.model_validate(r) for r in json.loads(path.read_text(encoding="utf-8"))]


@lru_cache
def get_repository() -> Repository:
    """Shared repository for the app, built from .env settings."""
    return JSONRepository(settings.data_path, include_pending=settings.dev_use_pending_records)
