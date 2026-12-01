"""Download a small, configurable starter set of Piper voice models."""
import logging
import os
from pathlib import Path

from huggingface_hub import hf_hub_download

logging.basicConfig(level=os.getenv("LOG_LEVEL", "INFO"))
logger = logging.getLogger("linguaai.voice-download")
DATA_DIR = Path(os.getenv("VOICE_DATA_DIR", "/data"))
REPO_ID = os.getenv("PIPER_VOICE_REPO", "rhasspy/piper-voices")

# Model files are deliberately limited to a small starter catalogue.
# Each model has its own license; review it before redistribution.
VOICE_FILES = {
    "en_US-lessac-medium": "en/en_US/lessac/medium/en_US-lessac-medium",
    "en_US-amy-medium": "en/en_US/amy/medium/en_US-amy-medium",
    "es_ES-sharvard-medium": "es/es_ES/sharvard/medium/es_ES-sharvard-medium",
    "fr_FR-siwis-medium": "fr/fr_FR/siwis/medium/fr_FR-siwis-medium",
    "de_DE-thorsten-medium": "de/de_DE/thorsten/medium/de_DE-thorsten-medium",
}


def main() -> None:
    for voice_id, relative_stem in VOICE_FILES.items():
        for suffix in (".onnx", ".onnx.json"):
            filename = f"{relative_stem}{suffix}"
            destination = DATA_DIR / filename
            if destination.is_file() and destination.stat().st_size > 0:
                continue
            try:
                hf_hub_download(
                    repo_id=REPO_ID,
                    filename=filename,
                    local_dir=str(DATA_DIR),
                )
                logger.info("Downloaded Piper voice asset: %s", filename)
            except Exception as error:  # Keep STT/text service available if a voice download fails.
                logger.warning("Could not download %s (%s)", filename, type(error).__name__)


if __name__ == "__main__":
    main()
