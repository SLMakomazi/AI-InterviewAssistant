# Interview Assistant

Interview Assistant is a local-first Electron desktop overlay for interview preparation and live assistance. It is designed to stay discreet, run without paid cloud services, and integrate with free/open-source tools when they are installed locally.

## Features

- Transparent always-on-top overlay with opacity controls.
- Screen-capture protection via Electron `setContentProtection(true)` where supported by the OS and meeting application.
- Global hotkeys for recording, screenshot capture, opacity toggle, and click-through mode.
- Session setup with resume/CV and job description upload or skip.
- Local encrypted storage for session context, transcripts, answers, screenshots, notes, and analytics.
- Audio recording using browser media APIs, with local Whisper CLI integration when available.
- Local answer generation through llama.cpp-compatible CLI when configured, with a built-in offline answer drafter fallback.
- Screenshot capture that temporarily hides/protects the overlay, then runs Tesseract OCR if available.
- Quick and Detailed STAR answer modes.
- Practice mode with simulated questions and feedback.
- AI-powered notes and discreet cheat sheet overlay.
- Export transcript to a text file.
- Auto-delete session data option.

## Local AI Tooling

The app works out of the box with deterministic local fallback logic, but richer results come from installing free local tools:

- Speech to text: `whisper`, `whisper-cli`, or `whisper.cpp`
- OCR: `tesseract`
- Answer generation: `llama-cli`, `llama`, or set `LLAMA_CPP_BIN`

Optional environment variables:

```powershell
$env:LLAMA_CPP_BIN="C:\path\to\llama-cli.exe"
$env:LLAMA_MODEL="C:\models\model.gguf"
$env:WHISPER_BIN="C:\path\to\whisper-cli.exe"
$env:TESSERACT_BIN="C:\Program Files\Tesseract-OCR\tesseract.exe"
```

## Run

```powershell
npm install
npm start
```

## Verify

```powershell
npm run check
```

## Privacy Notes

Uploaded files and generated session data are encrypted locally with AES-256-GCM. The encryption key is created on first run and stored in the OS user data directory with restrictive permissions where available. The overlay uses OS capture protection, but no desktop framework can guarantee invisibility in every screen-sharing stack; the app also hides itself before screenshots it captures.
