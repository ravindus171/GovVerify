"""App settings, read from .env."""

from pathlib import Path

from dotenv import load_dotenv
from pydantic_settings import BaseSettings, SettingsConfigDict

BASE_DIR = Path(__file__).resolve().parent.parent
# Also put .env values in os.environ: the Gemini client reads GOOGLE_API_KEY from there.
load_dotenv(BASE_DIR / ".env")


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=BASE_DIR / ".env", extra="ignore")

    google_api_key: str = ""
    gemini_model: str = "gemini-2.5-flash"
    gemini_fallback_model: str = "gemini-3.5-flash-lite"  # used if the main model fails
    gemini_retry_attempts: int = 3
    # false = Gemini errors are shown (for testing); true = regex/template backup is used
    allow_no_ai_fallback: bool = False
    # Gemini pacing: stay under the key's per-minute limit (free tier flash = 5). 0 = off.
    gemini_requests_per_minute: int = 5
    gemini_max_wait_seconds: float = 65.0  # one full minute window, so a queued call can wait
    # Per-device limits on endpoints that use Gemini. 0 = off.
    rate_limit_per_minute: int = 10
    rate_limit_per_hour: int = 60
    trust_proxy_headers: bool = False  # true on Cloud Run (use X-Forwarded-For)
    dev_page: bool = True  # /dev manual test page; set DEV_PAGE=false in production
    cors_origins: list[str] = ["http://localhost:5173", "http://localhost:5174"]
    web_risk_api_key: str = ""
    data_dir: Path = BASE_DIR / "data"
    dev_use_pending_records: bool = True
    evidence_max_age_days: int = 180  # older reviews count as stale
    web_risk_timeout_seconds: float = 5.0
    # Evidence Reviewer: at most this many re-check rounds per investigation.
    review_max_rounds: int = 2
    # Scam Campaign Radar (background agent across investigations).
    radar_enabled: bool = True
    radar_store_path: str = "runtime/radar.json"  # anonymised cases + campaigns; "" = memory
    radar_min_cases: int = 3  # similar reports needed before a campaign can be proposed
    radar_window_hours: int = 48
    radar_keep_days: int = 30
    # Demo Radar: synthetic reports in a separate store, seeded through the real workflow
    # (POST /api/admin/demo/seed). Approved demo campaigns are listed publicly, labelled
    # "Demo / Synthetic", only while RADAR_DEMO_ENABLED=true. "" store path = memory only.
    radar_demo_enabled: bool = False
    radar_demo_store_path: str = "runtime/radar_demo.json"
    radar_demo_fixtures: str = "demo/radar_synthetic_reports.json"
    # Admin API (campaign approval). Empty = admin endpoints are switched off.
    firebase_project_id: str = ""
    firebase_reviewer_uids: list[str] = []
    firebase_service_account_json: str = ""  # optional; otherwise use application default credentials

    @property
    def radar_path(self) -> Path | None:
        if not self.radar_store_path:
            return None
        p = Path(self.radar_store_path)
        return p if p.is_absolute() else BASE_DIR / p

    @property
    def radar_demo_path(self) -> Path | None:
        if not self.radar_demo_store_path:
            return None
        p = Path(self.radar_demo_store_path)
        return p if p.is_absolute() else BASE_DIR / p

    @property
    def data_path(self) -> Path:
        return self.data_dir if self.data_dir.is_absolute() else BASE_DIR / self.data_dir


settings = Settings()
