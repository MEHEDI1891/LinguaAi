import io
import json
import logging
import os
import shutil
import threading
import time
import uuid
import wave
from dataclasses import dataclass
from pathlib import Path
from typing import Literal, Optional

import av

DATA_DIR = Path(os.getenv("VOICE_DATA_DIR", "/data"))
os.environ.setdefault("HF_HOME", str(DATA_DIR / "huggingface"))
AUDIO_TEMP_DIR = Path(os.getenv("AUDIO_TEMP_DIR", str(DATA_DIR / "transient-audio")))
AUDIO_MAX_BYTES = 25 * 1024 * 1024
AUDIO_TEMP_TTL_SECONDS = 15 * 60

import gradio as gr
from fastapi import FastAPI, File, HTTPException, Query, UploadFile
from fastapi.responses import RedirectResponse, Response
from faster_whisper import WhisperModel
from piper import PiperVoice
from pydantic import BaseModel, Field

logging.basicConfig(level=os.getenv("LOG_LEVEL", "INFO"))
logger = logging.getLogger("linguaai.voice")
WHISPER_MODEL_DIR = DATA_DIR / "whisper"
WHISPER_MODEL_NAME = os.getenv("WHISPER_MODEL", "tiny")
PARENT_ORIGIN = os.getenv("CLIENT_ORIGIN", "http://localhost:5173").rstrip("/")


@dataclass(frozen=True)
class VoiceSpeaker:
    id: str
    name: str
    language: str
    gender: Literal["male", "female"]
    model_stem: str


VOICE_SPEAKERS = (
    VoiceSpeaker("en_US-lessac-medium", "Lessac · male", "English", "male", "en/en_US/lessac/medium/en_US-lessac-medium"),
    VoiceSpeaker("en_US-amy-medium", "Amy · female", "English", "female", "en/en_US/amy/medium/en_US-amy-medium"),
    VoiceSpeaker("es_ES-sharvard-medium", "Sharvard · voice", "Spanish", "male", "es/es_ES/sharvard/medium/es_ES-sharvard-medium"),
    VoiceSpeaker("fr_FR-siwis-medium", "Siwis · voice", "French", "female", "fr/fr_FR/siwis/medium/fr_FR-siwis-medium"),
    VoiceSpeaker("de_DE-thorsten-medium", "Thorsten · male", "German", "male", "de/de_DE/thorsten/medium/de_DE-thorsten-medium"),
)
VOICE_BY_ID = {voice.id: voice for voice in VOICE_SPEAKERS}
SUPPORTED_LANGUAGES = {voice.language for voice in VOICE_SPEAKERS}

voice_model: Optional[PiperVoice] = None
loaded_voice_id: Optional[str] = None
voice_model_lock = threading.Lock()
synthesis_lock = threading.Lock()
whisper_model: Optional[WhisperModel] = None
whisper_model_lock = threading.Lock()


class SynthesisRequest(BaseModel):
    text: str = Field(min_length=1, max_length=3000)
    language: str
    voiceId: str


def voice_paths(voice: VoiceSpeaker) -> tuple[Path, Path]:
    model_path = DATA_DIR / f"{voice.model_stem}.onnx"
    config_path = DATA_DIR / f"{voice.model_stem}.onnx.json"
    return model_path, config_path


def load_voice(voice: VoiceSpeaker) -> PiperVoice:
    global voice_model, loaded_voice_id
    with voice_model_lock:
        if loaded_voice_id != voice.id or voice_model is None:
            model_path, config_path = voice_paths(voice)
            if not model_path.is_file() or not config_path.is_file():
                raise HTTPException(
                    status_code=503,
                    detail="The selected Piper voice is not installed. Restart the speech service with internet access to download configured voices.",
                )
            voice_model = PiperVoice.load(str(model_path))
            loaded_voice_id = voice.id
        return voice_model


def synthesize_audio(text: str, voice: VoiceSpeaker) -> bytes:
    try:
        buffer = io.BytesIO()
        # Serialize model switching and synthesis so only one Piper model is resident per request.
        with synthesis_lock:
            model = load_voice(voice)
            with wave.open(buffer, "wb") as wav_file:
                model.synthesize_wav(text, wav_file)
        return buffer.getvalue()
    except HTTPException:
        raise
    except Exception as error:
        logger.error("Local Piper synthesis failed for %s: %s", voice.id, type(error).__name__)
        raise HTTPException(status_code=503, detail="The selected local voice is unavailable.") from error


def get_whisper_model() -> WhisperModel:
    global whisper_model
    with whisper_model_lock:
        if whisper_model is None:
            whisper_model = WhisperModel(
                WHISPER_MODEL_NAME,
                device="cpu",
                compute_type="int8",
                download_root=str(WHISPER_MODEL_DIR),
                cpu_threads=max(1, min(2, os.cpu_count() or 1)),
                num_workers=1,
            )
        return whisper_model


def cleanup_staged_recordings() -> None:
    AUDIO_TEMP_DIR.mkdir(parents=True, exist_ok=True)
    cutoff = time.time() - AUDIO_TEMP_TTL_SECONDS
    for candidate in AUDIO_TEMP_DIR.iterdir():
        try:
            if candidate.is_file() and candidate.stat().st_mtime < cutoff:
                candidate.unlink(missing_ok=True)
        except OSError:
            logger.warning("Could not clean staged recording %s", candidate.name)


def stage_recording(audio_path: str) -> Path:
    source = Path(audio_path)
    if not source.is_file() or source.stat().st_size > AUDIO_MAX_BYTES:
        raise gr.Error("The recording is missing or too large. Record a shorter message.")

    cleanup_staged_recordings()
    suffix = source.suffix.lower() or ".audio"
    staged = AUDIO_TEMP_DIR / f"{uuid.uuid4().hex}{suffix}"
    try:
        shutil.copyfile(source, staged)
    except OSError as error:
        logger.error("Could not stage uploaded recording: %s", type(error).__name__)
        raise gr.Error("The recording could not be saved. Please record it again.") from error
    return staged


def recording_duration_seconds(recording: Path) -> float:
    try:
        with av.open(str(recording)) as container:
            audio_stream = next((stream for stream in container.streams if stream.type == "audio"), None)
            if audio_stream is None:
                raise ValueError("recording has no audio stream")
            if audio_stream.duration is not None and audio_stream.time_base is not None:
                return float(audio_stream.duration * audio_stream.time_base)
            if container.duration is not None:
                return float(container.duration / av.time_base)
    except Exception as error:
        logger.info("Could not inspect recording duration: %s", type(error).__name__)
        raise gr.Error("The recording has an invalid audio format. Try recording again.") from error
    raise gr.Error("The recording has an invalid audio duration. Try recording again.")


ASR_LANGUAGES = {
    "Auto-detect": None,
    "Bengali / Banglish": "bn",
    "English": "en",
    "Spanish": "es",
    "French": "fr",
    "German": "de",
    "Japanese": "ja",
}


def recognize_speech(audio_path: Optional[str], language_label: str) -> str:
    if not audio_path:
        raise gr.Error("Record a message before selecting ASR.")
    recording: Optional[Path] = None
    try:
        # Gradio owns the upload path and may clean it after the callback. Keep a
        # private bounded copy for the whole transcription operation instead.
        recording = stage_recording(audio_path)
        duration_seconds = recording_duration_seconds(recording)
        if duration_seconds <= 0 or duration_seconds > 60:
            raise gr.Error("Recordings must be between 1 second and 60 seconds.")
        model = get_whisper_model()
        language = ASR_LANGUAGES.get(language_label)
        segments, _ = model.transcribe(str(recording), language=language, beam_size=3, vad_filter=True)
        recognized_text = "".join(segment.text for segment in segments).strip()
        if not recognized_text:
            raise gr.Error("No speech was recognized. Try again or type your message.")
        if len(recognized_text) > 5000:
            raise gr.Error("The recognized speech is too long. Record a shorter message.")
        return recognized_text
    except gr.Error:
        raise
    except Exception as error:
        logger.error("Local speech recognition failed: %s", type(error).__name__)
        raise gr.Error("Local speech recognition is unavailable. Please try again or type your message.") from error
    finally:
        if recording is not None:
            recording.unlink(missing_ok=True)


async def recognize_uploaded_speech(audio: UploadFile, language_label: str) -> str:
    recording: Optional[Path] = None
    try:
        cleanup_staged_recordings()
        suffix = Path(audio.filename or "recording.webm").suffix.lower() or ".audio"
        recording = AUDIO_TEMP_DIR / f"{uuid.uuid4().hex}{suffix}"
        size = 0
        with recording.open("wb") as destination:
            while chunk := await audio.read(1024 * 1024):
                size += len(chunk)
                if size > AUDIO_MAX_BYTES:
                    raise gr.Error("The recording is missing or too large. Record a shorter message.")
                destination.write(chunk)
        if size == 0:
            raise gr.Error("Record a message before selecting ASR.")
        duration_seconds = recording_duration_seconds(recording)
        if duration_seconds <= 0 or duration_seconds > 60:
            raise gr.Error("Recordings must be between 1 second and 60 seconds.")
        model = get_whisper_model()
        language = ASR_LANGUAGES.get(language_label)
        segments, _ = model.transcribe(str(recording), language=language, beam_size=3, vad_filter=True)
        recognized_text = "".join(segment.text for segment in segments).strip()
        if not recognized_text:
            raise gr.Error("No speech was recognized. Try again or type your message.")
        if len(recognized_text) > 5000:
            raise gr.Error("The recognized speech is too long. Record a shorter message.")
        return recognized_text
    finally:
        await audio.close()
        if recording is not None:
            recording.unlink(missing_ok=True)


app = FastAPI(title="LinguaAI Local Voice Service")
MICROPHONE_PATH = "/gradio"


@app.get("/", include_in_schema=False)
def microphone_home() -> RedirectResponse:
    return RedirectResponse(url=f"{MICROPHONE_PATH}/", status_code=307)


@app.get(MICROPHONE_PATH, include_in_schema=False)
def microphone_trailing_slash() -> RedirectResponse:
    return RedirectResponse(url=f"{MICROPHONE_PATH}/", status_code=307)


@app.get("/info")
def info() -> dict[str, str]:
    return {"status": "ok", "tts": "piper", "stt": "faster-whisper", "whisper_model": WHISPER_MODEL_NAME}


@app.post("/asr/recognize")
async def recognize_uploaded_audio(audio: UploadFile = File(...), language: str = Query("Auto-detect")) -> dict[str, str]:
    if language not in ASR_LANGUAGES:
        raise HTTPException(status_code=400, detail="Choose a supported spoken language.")
    try:
        return {"text": await recognize_uploaded_speech(audio, language)}
    except gr.Error as error:
        raise HTTPException(status_code=400, detail=str(error)) from error
    except Exception as error:
        logger.error("Uploaded ASR failed: %s", type(error).__name__)
        raise HTTPException(status_code=503, detail="Local ASR is unavailable. Please try again.") from error


@app.get("/voices")
def voices(language: str = Query(...)) -> dict[str, list[dict[str, str]]]:
    if language not in SUPPORTED_LANGUAGES:
        return {"voices": []}
    available = []
    for voice in VOICE_SPEAKERS:
        if voice.language != language:
            continue
        model_path, config_path = voice_paths(voice)
        if model_path.is_file() and config_path.is_file():
            available.append({"id": voice.id, "language": language, "name": voice.name, "gender": voice.gender})
    return {"voices": available}


@app.post("/synthesize")
def synthesize(request: SynthesisRequest) -> Response:
    voice = VOICE_BY_ID.get(request.voiceId)
    if voice is None or voice.language != request.language:
        raise HTTPException(status_code=400, detail="The selected local voice is not supported for this language.")
    return Response(content=synthesize_audio(request.text.strip(), voice), media_type="audio/wav")


with gr.Blocks(title="LinguaAI microphone", analytics_enabled=False) as microphone_demo:
    gr.Markdown("## Speak to LinguaAI\nRecord a short message. Automatic speech recognition runs locally and sends the result to your open practice chat.")
    audio_input = gr.Audio(sources=["microphone"], type="filepath", format="wav", label="ASR microphone recording")
    language_input = gr.Dropdown(choices=list(ASR_LANGUAGES), value="Auto-detect", label="Spoken language")
    asr_button = gr.Button("Recognize speech and send to chat", variant="primary", interactive=False)
    transcript_output = gr.Textbox(visible=False, interactive=False)
    audio_input.change(
        fn=lambda audio_path: gr.update(interactive=bool(audio_path)),
        inputs=audio_input,
        outputs=asr_button,
        show_progress="hidden",
    )
    asr_event = asr_button.click(
        fn=recognize_speech,
        inputs=[audio_input, language_input],
        outputs=transcript_output,
        api_name="asr",
    )
    asr_event.then(
        fn=None,
        inputs=transcript_output,
        outputs=[],
        js=f"""(text) => {{
          if (typeof text === "string" && text.trim()) {{
            window.parent.postMessage(
              {{ type: "linguaai:transcript", text: text.trim() }},
              {json.dumps(PARENT_ORIGIN)}
            );
          }}
          return [];
        }}""",
    )

microphone_demo.queue(default_concurrency_limit=1)
app = gr.mount_gradio_app(app, microphone_demo, path=MICROPHONE_PATH)
