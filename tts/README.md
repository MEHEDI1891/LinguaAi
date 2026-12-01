# Local speech service

- STT: faster-whisper, CPU INT8, `WHISPER_MODEL=tiny` by default.
- TTS: Piper TTS, CPU ONNX inference.
- Voice assets are downloaded at first container start into `/data` and persisted in the `linguaai_voice_data` volume.
- If Hugging Face is unreachable, the API remains available for STT; `/voices` only returns models already installed.
- Bengali/Japanese TTS is not enabled in this starter catalogue. Bengali/Banglish ASR remains available.

The Piper runtime is GPL-3.0. Individual voice models have their own licenses and attribution requirements. Review the model card/license for each voice before redistributing or using it commercially. Voice files are downloaded at runtime and are not included in this source archive.
