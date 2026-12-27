// Three-lane execution router for fast Windows + Ollama voice control
//
// Lane 1 (~20ms, zero LLM): Direct OS actions (volume, media, window management)
// Lane 2 (~300-500ms, text-only LLM): UI Automation targets + text prompt
// Lane 3 (vision fallback): Compressed screenshot when UI targets insufficient

const osActions =
  process.platform === "win32"
    ? require("./windows-os-actions")
    : {
        parseOSAction: () => null,
        executeOSAction: () => ({ success: false }),
      };

const uiTargets =
  process.platform === "win32"
    ? require("./windows-ui-targets")
    : {
        buildTextOnlyContext: async () => null,
        resolveTarget: () => null,
        getTextOnlySystemPrompt: () => "",
        invalidateCache: () => {},
        startPreCapture: () => {},
        getPreCapturedContext: () => null,
      };

// Minimum targets to consider text-only mode viable
const MIN_TARGETS_FOR_TEXT_ONLY = 3;

// Patterns that suggest the user wants to see the screen (need vision)
const VISUAL_QUESTION_PATTERNS = [
  /(?:cosa c'è|che cosa c'è|cosa vedi|che vedi|cosa mostra|leggi|descrivi|spiega cosa)/i, // Italian
  /(?:what(?:'s| is) on|what do you see|read this|describe|explain what|show me what)/i, // English
  /(?:wo ist|was siehst du|lies|beschreibe)/i, // German
  /(?:qu'est-ce que|que vois-tu|lis|décris)/i, // French
  /(?:qué hay|qué ves|lee|describe)/i, // Spanish
];

// Patterns that suggest simple UI interaction (prefer text-only)
const UI_ACTION_PATTERNS = [
  /(?:clicca|premi|apri|chiudi|seleziona|scegli|vai|passa|digita|scrivi)/i, // Italian
  /(?:click|press|open|close|select|choose|go to|switch|type|write|enter)/i, // English
  /(?:klick|drück|öffne|schließe|wähle|gehe zu)/i, // German
  /(?:clique|appuie|ouvre|ferme|sélectionne|va à)/i, // French
  /(?:haz clic|pulsa|abre|cierra|selecciona|ve a)/i, // Spanish
];

// Determine which lane should handle this request
// Returns: { lane: 1|2|3, reason: string }
function routeRequest(text, context, language = "auto") {
  // Lane 1: Check for direct OS actions first (fastest path)
  const osAction = osActions.parseOSAction(text, language);
  if (osAction) {
    return {
      lane: 1,
      reason: "direct_os_action",
      action: osAction,
    };
  }

  // Check if this is a visual question that needs screenshot
  if (VISUAL_QUESTION_PATTERNS.some((p) => p.test(text))) {
    return {
      lane: 3,
      reason: "visual_question",
    };
  }

  // Lane 2: If we have good UI targets and it looks like a UI action
  if (
    context?.hasTargets &&
    context.targets.length >= MIN_TARGETS_FOR_TEXT_ONLY
  ) {
    // Check if it's likely a UI action request
    if (UI_ACTION_PATTERNS.some((p) => p.test(text))) {
      return {
        lane: 2,
        reason: "ui_action_with_targets",
        context,
      };
    }

    // Even without explicit UI action words, if we have targets and it's short,
    // try text-only first (the model can request screenshot if needed)
    if (text.length < 100) {
      return {
        lane: 2,
        reason: "short_command_with_targets",
        context,
      };
    }
  }

  // Lane 3: Fall back to vision
  return {
    lane: 3,
    reason: context?.hasTargets ? "complex_request" : "no_ui_targets",
  };
}

// Execute Lane 1: Direct OS action
function executeLane1(action) {
  const result = osActions.executeOSAction(action);
  return {
    success: result.success,
    message: formatOSResult(action, result),
    lane: 1,
  };
}

// Format OS action result for display
function formatOSResult(action, result) {
  if (!result.success) return result.error || "Action failed";

  switch (action.action) {
    case "volume_up":
      return "Volume up";
    case "volume_down":
      return "Volume down";
    case "volume_mute":
      return "Muted";
    case "media_play_pause":
      return "Play/Pause";
    case "media_next":
      return "Next track";
    case "media_previous":
      return "Previous track";
    case "media_stop":
      return "Stopped";
    case "close_window":
      return result.closed ? `Closed ${result.closed}` : "Window closed";
    case "focus_window":
      return result.window ? `Switched to ${result.window}` : "Window focused";
    case "minimize_window":
      return result.minimized
        ? `Minimized ${result.minimized}`
        : "Window minimized";
    case "maximize_window":
      return result.maximized
        ? `Maximized ${result.maximized}`
        : "Window maximized";
    default:
      return "Done";
  }
}

// Parse model response for target-based actions
// Returns: { action: string, targetId?: number, text?: string, ... } or null
function parseTargetAction(response) {
  if (!response || typeof response !== "object") return null;

  // Handle structured response with steps array
  if (Array.isArray(response.steps) && response.steps.length > 0) {
    const step = response.steps[0];
    return step;
  }

  // Handle direct action object
  if (response.action) {
    return response;
  }

  // Handle answer-only response
  if (response.answer && typeof response.answer === "string") {
    return { action: "answer", text: response.answer };
  }

  return null;
}

// Resolve a target-based action to screen coordinates
function resolveTargetAction(action, context) {
  if (!action) return null;

  const targetActions = [
    "click_target",
    "double_click_target",
    "type_target",
    "right_click_target",
  ];

  if (targetActions.includes(action.action)) {
    const targetId = action.target || action.targetId || action.id;
    if (typeof targetId !== "number" || targetId < 1) return null;

    const target = uiTargets.resolveTarget(targetId, context?.map);
    if (!target) return null;

    // Convert to standard action format
    const baseAction = action.action.replace("_target", "");
    return {
      action: baseAction === "type" ? "type" : baseAction,
      x: target.x,
      y: target.y,
      text: action.text,
      targetName: target.name,
      targetRole: target.role,
      resolved: true,
    };
  }

  // Check if model requested a screenshot
  if (action.action === "need_screenshot" || action.needScreenshot) {
    return { action: "need_screenshot" };
  }

  // Pass through other actions unchanged
  return action;
}

// Build the payload for text-only Lane 2 request
function buildTextOnlyPayload(text, context, model, options = {}) {
  const systemPrompt = uiTargets.getTextOnlySystemPrompt(context);

  const messages = [
    {
      role: "system",
      content: `You are Opensky, a desktop voice assistant. You can interact with the user's screen through UI controls.
${systemPrompt}
Reply with JSON only: {"steps":[...]} for actions, or {"answer":"..."} for questions.
For target-based clicks use: {"steps":[{"action":"click_target","target":N,"effect":"none"}]}
If you need to see the screen, use: {"steps":[{"action":"need_screenshot","effect":"none"}]}`,
    },
    {
      role: "user",
      content: text,
    },
  ];

  const payload = {
    model,
    messages,
    stream: false,
    format: {
      type: "object",
      properties: {
        answer: { type: "string" },
        steps: {
          type: "array",
          items: {
            type: "object",
            properties: {
              action: { type: "string" },
              target: { type: "integer" },
              text: { type: "string" },
              dy: { type: "integer" },
              effect: { type: "string" },
            },
          },
        },
      },
    },
    // Disable thinking for faster responses
    think: false,
    options: {
      temperature: 0,
      num_predict: 256,
      // Keep model warm in VRAM
      ...(options.keepAlive && { keep_alive: options.keepAlive }),
    },
  };

  return payload;
}

// Build payload for OpenAI-compatible endpoints (like Ollama at /v1)
function buildTextOnlyPayloadOpenAI(text, context, model, options = {}) {
  const systemPrompt = uiTargets.getTextOnlySystemPrompt(context);

  const messages = [
    {
      role: "system",
      content: `You are Opensky, a desktop voice assistant. You can interact with the user's screen through UI controls.
${systemPrompt}
Reply with JSON only: {"steps":[...]} for actions, or {"answer":"..."} for questions.
For target-based clicks use: {"steps":[{"action":"click_target","target":N,"effect":"none"}]}
If you need to see the screen, use: {"steps":[{"action":"need_screenshot","effect":"none"}]}`,
    },
    {
      role: "user",
      content: text,
    },
  ];

  const payload = {
    model,
    messages,
    stream: false,
    temperature: 0,
    max_tokens: 256,
    response_format: { type: "json_object" },
  };

  // Add keep_alive for Ollama endpoints
  if (options.keepAlive) {
    payload.keep_alive = options.keepAlive;
  }

  return payload;
}

// Start pre-capture when voice recording begins
function onVoiceStart() {
  uiTargets.startPreCapture();
}

// Get pre-captured context (or capture fresh if not available)
async function getContext(signal) {
  // Try to get pre-captured context first
  const preCaptured = uiTargets.getPreCapturedContext();
  if (preCaptured && preCaptured.hasTargets) {
    return preCaptured;
  }

  // Otherwise capture fresh
  return await uiTargets.buildTextOnlyContext(signal);
}

// Invalidate cache after actions that change the UI
function invalidateAfterAction() {
  uiTargets.invalidateCache();
}

module.exports = {
  routeRequest,
  executeLane1,
  parseTargetAction,
  resolveTargetAction,
  buildTextOnlyPayload,
  buildTextOnlyPayloadOpenAI,
  onVoiceStart,
  getContext,
  invalidateAfterAction,
  MIN_TARGETS_FOR_TEXT_ONLY,
};
