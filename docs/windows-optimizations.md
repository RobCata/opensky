# Windows + Ollama Optimizations for Fast Local Voice Control

This document describes the optimizations made to Opensky for fast, reliable voice control on Windows with local Ollama models.

## Overview

These changes significantly improve the experience when using Opensky with:

- Local Ollama models (like `gemma4:12b`, `qwen3-vl:2b-instruct`)
- Italian voice commands
- Windows desktop control

## Three-Lane Architecture

Opensky uses a three-lane execution architecture to minimize latency:

### Lane 1: Direct OS Actions (~20ms, Zero LLM)

Many common voice commands execute directly at the OS level without requiring any AI processing:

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

### Lane 2: Text-Only LLM with UI Automation (~300-500ms)

For UI interactions, Opensky extracts interactive elements using Windows UI Automation and sends a **text-only** request to the LLM (no screenshot):

**How it works:**

1. UI Automation extracts buttons, tabs, links, checkboxes, etc. from the active window
2. Each element gets a numeric ID: `[1]`, `[2]`, `[3]`, etc.
3. The LLM receives a compact text list with element info and coordinates
4. The LLM picks a target ID, and Opensky clicks at the exact center

**Example prompt to LLM:**

```
Interactive targets in current window:
[1] button "Save" (234, 456)
[2] button "Cancel" (334, 456)
[3] tab "General" (100, 50)
[4] checkbox "Enable notifications" [ON] (100, 100)
```

**Benefits:**

- No screenshot encoding overhead (~50-100ms saved)
- No vision model inference (~500ms-2s saved)
- Pixel-accurate clicking (no coordinate guessing)
- Works with `think: false` / `reasoning_effort: "none"` for maximum speed

### Lane 3: Vision Fallback (Compressed Screenshot)

Falls back to vision when:

- UI Automation yields too few elements (games, canvas apps, Electron without accessibility)
- The model explicitly requests `need_screenshot`
- The user asks a visual question ("cosa c'è sullo schermo?")

**Optimizations:**

- Resized/JPEG-compressed screenshots for faster encoding
- Compact target context overlaid when available

## Parallel Pre-Capture

Opensky pre-captures UI context **while the user is speaking**:

1. When voice recording starts, UI Automation begins extracting targets in parallel
2. By the time Whisper finishes transcribing, the target map is ready (~0ms overhead)
3. The warm target cache is used for the LLM request

## Ollama Optimizations

### Keep Model Warm in VRAM

Opensky sends `keep_alive: "30m"` with requests to keep the model loaded in VRAM:

- Eliminates cold-start latency (~5-10s for large models)
- Works with both native Ollama API and OpenAI-compatible endpoint (`/v1`)

### Disable Thinking Mode

For models that support it (like `gemma4:12b`), Opensky sends:

- `think: false` for native Ollama API
- Minimal `reasoning_effort` for OpenAI-compatible endpoints

This prevents the model from spending tokens on internal reasoning, significantly reducing latency.

## Performance Expectations

| Command Type | Expected Latency |
| --- | --- |
| OS-level actions (close, switch, volume, media) | 10-50ms |
| Text-only UI actions (Lane 2) | 300-500ms |
| Local scroll shortcuts | 100-300ms |
| Vision-based pointing (2B model) | 1-2s |
| Vision-based pointing (12B model) | 2-5s |

## Usage

### Supported Apps for Window Commands

The following apps can be managed by name:

- Chrome, Firefox, Edge, Safari
- Spotify, Slack, Discord
- VS Code, Notepad, Word, Excel, PowerPoint
- Teams, Outlook

### Language Support

Commands work in English, Italian, German, French, and Spanish. Set your language in **Settings → Voice → Language** or leave it on "Automatic".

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

## Technical Details

### New Files (Phase 2)

- `app/windows-ui-targets.js` - UI Automation target extraction with numbered IDs
- `app/three-lane-router.js` - Three-lane execution routing logic
- `test/windows-ui-targets.test.js` - Unit tests for target extraction
- `test/three-lane-router.test.js` - Unit tests for routing logic

### Modified Files

- `app/local-vision.js` - Integration of three-lane architecture
- `app/chat-completions.js` - OS actions integration (from Phase 1)
- `app/commands.js` - Local command parsing for OS actions (from Phase 1)
- `app/local-services.js` - Vocabulary hints for Whisper (from Phase 1)
- `app/windows-os-actions.js` - Windows FFI bindings (from Phase 1)

### How the Three-Lane Architecture Works

1. **Voice input** is transcribed by local Whisper
2. **Lane 1 check:** Transcript is matched against OS action patterns
   - If matched, executes directly via Windows APIs (~20ms)
3. **Lane 2 check:** If good UI targets available and not a visual question:
   - Sends text-only prompt with numbered targets to LLM
   - LLM returns target ID, Opensky clicks at exact center
   - If LLM returns `need_screenshot`, falls through to Lane 3
4. **Lane 3 fallback:** Takes screenshot, encodes, sends to vision model

### Pre-Capture Timing

```
User starts speaking  ──┬── Audio capture begins
                        │
                        ├── UI Automation extraction starts (parallel)
                        │
User stops speaking   ──┼── Whisper transcription begins
                        │
                        ├── UI targets ready (cached)
                        │
Transcription done    ──┴── Lane routing with pre-captured context
```

## Testing on Windows

### Run Unit Tests

```sh
npm test -- test/windows-os-actions.test.js
npm test -- test/windows-ui-targets.test.js
npm test -- test/three-lane-router.test.js
```

### Manual Testing

1. **Lane 1 (OS actions):** Say "alza il volume" - should respond in ~20ms
2. **Lane 2 (text-only):** Open Settings, say "clicca su [button name]"
3. **Lane 3 (vision):** Say "cosa c'è sullo schermo?" - should take screenshot

### Check Pre-Capture

The UI targets should be ready by the time you finish speaking:

1. Enable verbose logging (if available)
2. Watch for "Pre-capture complete" messages
3. Lane 2 requests should show "Using cached targets"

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

When adding new features:

1. Respect the three-lane architecture - new fast paths should be Lane 1 or 2
2. Add tests in the appropriate test file
3. Update this documentation
4. Run `npm run check` before submitting
