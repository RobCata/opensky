# Windows + Ollama Optimizations for Fast Local Voice Control

This document describes the optimizations made to Opensky for fast, reliable voice control on Windows with local Ollama models.

## Overview

These changes significantly improve the experience when using Opensky with:

- Local Ollama models (like `gemma4:12b`, `qwen3-vl:2b-instruct`)
- Italian voice commands
- Windows desktop control

## Key Improvements

### 1. Fast OS-Level Actions (No Screenshot Required)

Many common voice commands now execute directly at the OS level without requiring a screenshot or AI reasoning:

**Window Management:**

- `chiudi chrome` / `close chrome` - Close a window
- `passa a spotify` / `switch to spotify` - Switch to a window
- `minimizza vscode` / `minimize vscode` - Minimize a window
- `massimizza excel` / `maximize excel` - Maximize a window

**Volume Control:**

- `alza il volume` / `volume up` / `louder` - Increase volume
- `abbassa il volume` / `volume down` / `quieter` - Decrease volume
- `muto` / `mute` - Toggle mute

**Media Control:**

- `play` / `pausa` / `pause` - Play/Pause media
- `prossima` / `next` - Next track
- `precedente` / `previous` - Previous track
- `ferma la musica` / `stop music` - Stop playback

These commands execute in ~10-50ms instead of 1-2+ seconds with screenshot-based AI reasoning.

### 2. Improved Italian Voice Recognition

- Added Italian vocabulary hints for Whisper to improve transcription accuracy
- Added German, French, and Spanish vocabulary as well
- Commands like "chiudi Chrome", "alza il volume", "passa a Spotify" now transcribe reliably

### 3. Ollama Thinking Mode Disabled

The `think: false` parameter is passed to Ollama to disable verbose reasoning mode on models like `gemma4:12b`. This prevents the model from spending tokens on internal reasoning, significantly reducing latency.

### 4. JSON Schema Format for Tool Calls

Instead of using native OpenAI-style tool calls (which Ollama may not support well), Opensky uses a JSON schema `format` parameter that constrains the model to output valid structured responses.

## Usage

### Supported Apps for Window Commands

The following apps can be managed by name:

- Chrome, Firefox, Edge, Safari
- Spotify, Slack, Discord
- VS Code, Notepad, Word, Excel, PowerPoint
- Teams, Outlook

### Language Support

Commands work in both English and Italian. Set your language in **Settings → Voice → Language** or leave it on "Automatic".

### Recommended Ollama Models

For best results on the target hardware (Ryzen 7 9800X3D, AMD RX 9070 XT 16GB VRAM, 32GB RAM):

1. **For fast commands:** `qwen3-vl:2b-instruct` - Fastest response, good accuracy
2. **For complex tasks:** `gemma4:12b` - Better reasoning, slightly slower
3. **For vision tasks:** `qwen3-vl:4b-instruct` or `qwen3-vl:8b-instruct`

### Configuration

Connect to Ollama:

1. Start Ollama: `ollama serve`
2. Pull a model: `ollama pull qwen3-vl:2b-instruct`
3. In Opensky: **Settings → Your AI → Connect your own server**
4. Enter: `http://localhost:11434/v1`
5. Select your model and press **Continue**

## Performance Expectations

| Command Type                                    | Expected Latency |
| ----------------------------------------------- | ---------------- |
| OS-level actions (close, switch, volume, media) | 10-50ms          |
| Local scroll shortcuts                          | 100-300ms        |
| Vision-based pointing (2B model)                | 1-2s             |
| Vision-based pointing (12B model)               | 2-5s             |

## Technical Details

### New Files

- `app/windows-os-actions.js` - Windows FFI bindings for fast OS control
- `test/windows-os-actions.test.js` - Unit tests for OS action parsing

### Modified Files

- `app/local-vision.js` - Integration of OS actions in the voice pipeline
- `app/commands.js` - Local command parsing for OS actions
- `app/local-services.js` - Added Italian vocabulary for Whisper

### How OS Actions Work

1. Voice input is transcribed by Whisper
2. Transcript is matched against OS action patterns (before screenshot)
3. If matched, the action executes directly via Windows APIs (koffi FFI)
4. If not matched, falls back to screenshot-based AI reasoning

This avoids the overhead of:

- Taking a screenshot (~50-100ms)
- Encoding the image for the model (~50-100ms)
- Model inference for simple commands (500ms-5s)
- Parsing and validating the response (~10-50ms)

## Building on Windows

```sh
# Install dependencies
npm ci --ignore-scripts

# Download Whisper and llama servers
npm run servers

# Start the app
npm start

# Build installers
npm run dist
```

## Contributing

When adding new OS-level commands:

1. Add the pattern to `parseOSAction()` in `app/windows-os-actions.js`
2. Add the execution logic to `executeOSAction()`
3. Add patterns to `local()` in `app/commands.js` for `os_*` actions
4. Add tests in `test/windows-os-actions.test.js`
5. Update this documentation
