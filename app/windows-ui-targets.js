// Windows UI Automation target extraction with numbered IDs [1], [2], [3]...
// Provides fast text-only context for LLM prompts without screenshots.

const { createKeys } = require("./controls/windows");
const { controlMap, cleanName } = require("./controls/map");

// Singleton persistent helper for fast lookups (~20-50ms instead of cold start)
let keysHelper = null;
let targetCache = { targets: [], map: new Map(), window: null, timestamp: 0 };
const CACHE_TTL = 300; // ms - short TTL since UI can change quickly

// Get or create the persistent keys helper
function getKeysHelper() {
  if (process.platform !== "win32") return null;
  if (!keysHelper) {
    keysHelper = createKeys();
  }
  return keysHelper;
}

// Warm up the helper process (call during app init)
async function warmUIHelper() {
  const helper = getKeysHelper();
  if (!helper) return false;
  try {
    await helper.warm();
    return true;
  } catch {
    return false;
  }
}

// Get the bounds of the current display for coordinate normalization
async function getDisplayBounds(signal) {
  const helper = getKeysHelper();
  if (!helper) return null;
  try {
    const focus = await helper.focus({ signal });
    if (!focus?.frame) return null;
    return focus.frame;
  } catch {
    return null;
  }
}

// Extract interactive UI targets from the active window
// Returns: { targets: [...], window: string, truncated: boolean }
async function extractUITargets(signal) {
  const helper = getKeysHelper();
  if (!helper) return { targets: [], window: null, truncated: false };

  const now = Date.now();
  if (
    now - targetCache.timestamp < CACHE_TTL &&
    targetCache.targets.length > 0
  ) {
    return {
      targets: targetCache.targets,
      window: targetCache.window,
      map: targetCache.map,
      truncated: targetCache.truncated,
      cached: true,
    };
  }

  try {
    const snapshot = await helper.snapshot(signal);
    if (!snapshot || signal?.aborted) {
      return { targets: [], window: null, truncated: false };
    }

    const focus = await helper.focus({ signal });
    if (!focus?.frame || signal?.aborted) {
      return { targets: [], window: null, truncated: false };
    }

    const bounds = focus.frame;
    const items = controlMap(snapshot, bounds, true);

    // Sort by visual reading order: top-to-bottom, left-to-right
    items.sort((a, b) => {
      const rowDiff = Math.floor(a.top / 50) - Math.floor(b.top / 50);
      if (rowDiff !== 0) return rowDiff;
      return a.left - b.left;
    });

    // Assign numbered IDs and build the target map
    const targets = [];
    const map = new Map();

    for (let i = 0; i < items.length && i < 48; i++) {
      const item = items[i];
      const id = i + 1;
      const target = {
        id,
        role: item.role,
        name: item.name,
        x: Math.round(item.x),
        y: Math.round(item.y),
        width: Math.round(item.w),
        height: Math.round(item.h),
        center: {
          x: Math.round(
            bounds.x + ((item.left + item.w / 2) * bounds.width) / 1000,
          ),
          y: Math.round(
            bounds.y + ((item.top + item.h / 2) * bounds.height) / 1000,
          ),
        },
        internal: item.target,
      };
      targets.push(target);
      map.set(id, target);
    }

    targetCache = {
      targets,
      map,
      window: snapshot.window,
      truncated: snapshot.truncated || items.length > 48,
      timestamp: now,
    };

    return {
      targets,
      window: snapshot.window,
      map,
      truncated: targetCache.truncated,
      cached: false,
    };
  } catch {
    return { targets: [], window: null, truncated: false };
  }
}

// Format targets as a compact text list for LLM prompts
// Format: [1] button "Save" (234, 456)
function formatTargetsForPrompt(targets, maxTargets = 24) {
  if (!targets || targets.length === 0) return "";

  const lines = [];
  const count = Math.min(targets.length, maxTargets);

  for (let i = 0; i < count; i++) {
    const t = targets[i];
    const stateStr =
      t.state !== undefined ? (t.state ? " [ON]" : " [OFF]") : "";
    lines.push(`[${t.id}] ${t.role} "${t.name}"${stateStr} (${t.x}, ${t.y})`);
  }

  if (targets.length > maxTargets) {
    lines.push(`... and ${targets.length - maxTargets} more targets`);
  }

  return lines.join("\n");
}

// Build a complete text-only context for the LLM
async function buildTextOnlyContext(signal) {
  if (process.platform !== "win32") return null;

  const osActions = require("./windows-os-actions");
  const activeWindow = osActions.getActiveWindowInfo();
  const windowList = osActions.listWindows().slice(0, 8);
  const { targets, window, truncated } = await extractUITargets(signal);

  if (!activeWindow) return null;

  const context = {
    activeWindow: {
      title: activeWindow.title,
      process: activeWindow.processName || activeWindow.className,
    },
    openWindows: windowList.map((w) => w.title),
    targets,
    targetText: formatTargetsForPrompt(targets),
    hasTargets: targets.length > 0,
    truncated,
    windowToken: window,
  };

  return context;
}

// Resolve a target ID to its screen coordinates
function resolveTarget(targetId, cachedMap) {
  const map = cachedMap || targetCache.map;
  const target = map.get(targetId);
  if (!target) return null;
  return {
    x: target.center.x,
    y: target.center.y,
    name: target.name,
    role: target.role,
  };
}

// Generate the system prompt addition for text-only mode
function getTextOnlySystemPrompt(context) {
  if (!context || !context.hasTargets) return "";

  return `
Current window: "${context.activeWindow.title}" (${context.activeWindow.process})
Open windows: ${context.openWindows.join(", ")}

Interactive targets in current window (use target ID for precise clicking):
${context.targetText}

Available actions:
- click_target N: Click the target with ID N (e.g., click_target 3)
- double_click_target N: Double-click target N
- type_target N "text": Focus target N and type text
- scroll: Scroll up/down (use dy parameter)
- press "key": Press a keyboard shortcut
- open "app": Open an application
- need_screenshot: Request a screenshot if targets are insufficient
- OS actions: volume_up, volume_down, volume_mute, media_play_pause, media_next, media_previous, close_window, focus_window, minimize_window, maximize_window

Prefer click_target with a target ID over coordinate-based clicking when a matching target exists.
Only request need_screenshot if the UI targets don't cover what you need to interact with.
`;
}

// Invalidate the target cache (call when window changes or after actions)
function invalidateCache() {
  targetCache = { targets: [], map: new Map(), window: null, timestamp: 0 };
}

// Pre-capture context (call during voice recording for parallel capture)
let preCapturePromise = null;
let preCaptureResult = null;

function startPreCapture() {
  if (process.platform !== "win32") return;
  if (preCapturePromise) return; // Already running

  const controller = new AbortController();
  preCapturePromise = buildTextOnlyContext(controller.signal)
    .then((result) => {
      preCaptureResult = result;
      return result;
    })
    .catch(() => {
      preCaptureResult = null;
      return null;
    })
    .finally(() => {
      preCapturePromise = null;
    });
}

function getPreCapturedContext() {
  const result = preCaptureResult;
  preCaptureResult = null;
  return result;
}

function cancelPreCapture() {
  preCaptureResult = null;
}

// Close the helper when done
function closeHelper() {
  if (keysHelper) {
    keysHelper.dispose();
    keysHelper = null;
  }
  invalidateCache();
}

module.exports = {
  warmUIHelper,
  extractUITargets,
  formatTargetsForPrompt,
  buildTextOnlyContext,
  resolveTarget,
  getTextOnlySystemPrompt,
  invalidateCache,
  startPreCapture,
  getPreCapturedContext,
  cancelPreCapture,
  closeHelper,
  getKeysHelper,
};
