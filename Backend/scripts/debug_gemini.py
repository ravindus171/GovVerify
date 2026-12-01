"""Quick Gemini probe. Run: uv run python scripts/debug_gemini.py [model ...]"""

import os
import sys
import time
from pathlib import Path

from dotenv import load_dotenv
from google import genai
from google.genai import types

load_dotenv(Path(__file__).resolve().parent.parent / ".env")
client = genai.Client(http_options=types.HttpOptions(timeout=30_000))

MODELS = sys.argv[1:] or [os.getenv("GEMINI_MODEL", "gemini-2.5-flash")]
for model in MODELS:
    start = time.time()
    try:
        r = client.models.generate_content(model=model, contents="Say OK")
        print(f"{model}: OK in {time.time() - start:.1f}s -> {r.text!r}")
    except Exception as e:  # noqa: BLE001
        print(f"{model}: FAILED after {time.time() - start:.1f}s -> {type(e).__name__}: {e}")
