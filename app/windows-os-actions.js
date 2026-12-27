// Direct Windows OS-level actions that bypass screenshot-based AI reasoning.
// These actions are fast, reliable, and work without vision model calls.

const { spawn, execSync } = require("node:child_process");

// Lazy-load koffi only on Windows
let ffi = null;
function getFfi() {
  if (process.platform !== "win32") return null;
  if (ffi === null) {
    ffi = require("koffi");
  }
  return ffi;
}

// Lazy-load Windows APIs
let user32, kernel32, ole32, shell32;
let enumWindows,
  getWindowText,
  getWindowThreadProcessId,
  showWindow,
  setForegroundWindow;
let isWindowVisible, getClassName, postMessage, sendMessage;
let keybd_event, getAsyncKeyState;
let enumWindowsProc;

function initWindowsAPIs() {
  const koffi = getFfi();
  if (!koffi || user32) return;

  user32 = koffi.load("user32.dll");
  kernel32 = koffi.load("kernel32.dll");
  // koffi.register needs a named proto pointer. A raw "(...)" type string
  // throws "Unexpected character '(' in type specifier".
  enumWindowsProc = koffi.proto(
    "int __stdcall SkyEnumWindowsProc(void *, intptr_t)",
  );

  enumWindows = user32.func("int EnumWindows(void *, intptr_t)");
  getWindowText = user32.func("int GetWindowTextW(void *, void *, int)");
  getWindowThreadProcessId = user32.func(
    "uint32_t GetWindowThreadProcessId(void *, _Out_ uint32_t *)",
  );
  showWindow = user32.func("int ShowWindow(void *, int)");
  setForegroundWindow = user32.func("int SetForegroundWindow(void *)");
  isWindowVisible = user32.func("int IsWindowVisible(void *)");
  getClassName = user32.func("int GetClassNameW(void *, void *, int)");
  postMessage = user32.func(
    "int PostMessageW(void *, uint32_t, uintptr_t, intptr_t)",
  );
  sendMessage = user32.func(
    "intptr_t SendMessageW(void *, uint32_t, uintptr_t, intptr_t)",
  );
  keybd_event = user32.func(
    "void keybd_event(uint8_t, uint8_t, uint32_t, uintptr_t)",
  );
  getAsyncKeyState = user32.func("int16_t GetAsyncKeyState(int)");
}

// Window info cache for fast lookups
const windowCache = { windows: [], lastUpdate: 0 };
const CACHE_TTL = 500; // ms

// Get list of open windows with their info
function listWindows() {
  if (process.platform !== "win32") return [];
  initWindowsAPIs();

  const now = Date.now();
  if (now - windowCache.lastUpdate < CACHE_TTL) {
    return windowCache.windows;
  }

  const koffi = getFfi();
  const windows = [];
  const callback = koffi.register((hwnd, _) => {
    if (!isWindowVisible(hwnd)) return 1;

    const titleBuf = Buffer.alloc(512);
    const titleLen = getWindowText(hwnd, titleBuf, 256);
    const title = titleBuf.toString("utf16le", 0, titleLen * 2);
    if (!title.trim()) return 1;

    const classBuf = Buffer.alloc(256);
    const classLen = getClassName(hwnd, classBuf, 128);
    const className = classBuf.toString("utf16le", 0, classLen * 2);

    // Skip system windows
    if (
      /^(Progman|WorkerW|Shell_TrayWnd|DV2ControlHost|Windows\.UI\.Core\.CoreWindow)$/.test(
        className,
      )
    )
      return 1;

    const pidBuf = Buffer.alloc(4);
    getWindowThreadProcessId(hwnd, pidBuf);
    const pid = pidBuf.readUInt32LE();

    windows.push({
      hwnd,
      title,
      className,
      pid,
    });
    return 1;
  }, koffi.pointer(enumWindowsProc));

  enumWindows(callback, 0);
  koffi.unregister(callback);

  windowCache.windows = windows;
  windowCache.lastUpdate = now;
  return windows;
}

// Find window by partial title match (case-insensitive)
function findWindow(query) {
  const windows = listWindows();
  const q = query.toLowerCase();

  // Exact match first
  let match = windows.find((w) => w.title.toLowerCase() === q);
  if (match) return match;

  // Partial match
  match = windows.find((w) => w.title.toLowerCase().includes(q));
  if (match) return match;

  // Match by app name in title
  const appNames = {
    chrome: "google chrome",
    firefox: "mozilla firefox",
    edge: "microsoft edge",
    vscode: "visual studio code",
    code: "visual studio code",
    spotify: "spotify",
    slack: "slack",
    discord: "discord",
    notepad: "notepad",
    explorer: "file explorer",
    teams: "microsoft teams",
    outlook: "outlook",
    word: "word",
    excel: "excel",
    powerpoint: "powerpoint",
  };
  const appName = appNames[q] || q;
  return windows.find((w) => w.title.toLowerCase().includes(appName));
}

// Focus/switch to a window
function focusWindow(query) {
  const win = findWindow(query);
  if (!win) return { success: false, error: `Window "${query}" not found` };

  initWindowsAPIs();
  // SW_RESTORE = 9, restores minimized window
  showWindow(win.hwnd, 9);
  setForegroundWindow(win.hwnd);

  return { success: true, window: win.title };
}

// Close a window
function closeWindow(query) {
  const win = findWindow(query);
  if (!win) return { success: false, error: `Window "${query}" not found` };

  initWindowsAPIs();
  // WM_CLOSE = 0x0010
  postMessage(win.hwnd, 0x0010, 0, 0);

  return { success: true, closed: win.title };
}

// Minimize a window
function minimizeWindow(query) {
  const win = findWindow(query);
  if (!win) return { success: false, error: `Window "${query}" not found` };

  initWindowsAPIs();
  // SW_MINIMIZE = 6
  showWindow(win.hwnd, 6);

  return { success: true, minimized: win.title };
}

// Maximize a window
function maximizeWindow(query) {
  const win = findWindow(query);
  if (!win) return { success: false, error: `Window "${query}" not found` };

  initWindowsAPIs();
  // SW_MAXIMIZE = 3
  showWindow(win.hwnd, 3);

  return { success: true, maximized: win.title };
}

// Volume control using keybd_event
const VK_VOLUME_MUTE = 0xad;
const VK_VOLUME_DOWN = 0xae;
const VK_VOLUME_UP = 0xaf;
const VK_MEDIA_NEXT_TRACK = 0xb0;
const VK_MEDIA_PREV_TRACK = 0xb1;
const VK_MEDIA_STOP = 0xb2;
const VK_MEDIA_PLAY_PAUSE = 0xb3;

function sendVirtualKey(vk) {
  if (process.platform !== "win32") return false;
  initWindowsAPIs();
  keybd_event(vk, 0, 0, 0); // Key down
  keybd_event(vk, 0, 2, 0); // Key up (KEYEVENTF_KEYUP = 2)
  return true;
}

function volumeUp(steps = 2) {
  for (let i = 0; i < steps; i++) sendVirtualKey(VK_VOLUME_UP);
  return { success: true, action: "volume_up", steps };
}

function volumeDown(steps = 2) {
  for (let i = 0; i < steps; i++) sendVirtualKey(VK_VOLUME_DOWN);
  return { success: true, action: "volume_down", steps };
}

function volumeMute() {
  sendVirtualKey(VK_VOLUME_MUTE);
  return { success: true, action: "volume_mute" };
}

// Media controls
function mediaPlayPause() {
  sendVirtualKey(VK_MEDIA_PLAY_PAUSE);
  return { success: true, action: "media_play_pause" };
}

function mediaNext() {
  sendVirtualKey(VK_MEDIA_NEXT_TRACK);
  return { success: true, action: "media_next" };
}

function mediaPrevious() {
  sendVirtualKey(VK_MEDIA_PREV_TRACK);
  return { success: true, action: "media_previous" };
}

function mediaStop() {
  sendVirtualKey(VK_MEDIA_STOP);
  return { success: true, action: "media_stop" };
}

// Get active window info (lightweight context)
function getActiveWindowInfo() {
  if (process.platform !== "win32") return null;
  initWindowsAPIs();

  const getForeground = user32.func("void *GetForegroundWindow()");
  const hwnd = getForeground();
  if (!hwnd) return null;

  const titleBuf = Buffer.alloc(512);
  const titleLen = getWindowText(hwnd, titleBuf, 256);
  const title = titleBuf.toString("utf16le", 0, titleLen * 2);

  const classBuf = Buffer.alloc(256);
  const classLen = getClassName(hwnd, classBuf, 128);
  const className = classBuf.toString("utf16le", 0, classLen * 2);

  const pidBuf = Buffer.alloc(4);
  getWindowThreadProcessId(hwnd, pidBuf);
  const pid = pidBuf.readUInt32LE();

  // Try to get process name
  let processName = "";
  try {
    const koffi = getFfi();
    const OpenProcess = kernel32.func(
      "void *OpenProcess(uint32_t, int, uint32_t)",
    );
    const CloseHandle = kernel32.func("int CloseHandle(void *)");
    const GetProcessImageFileName = koffi
      .load("psapi.dll")
      .func("uint32_t GetProcessImageFileNameW(void *, void *, uint32_t)");

    const hProcess = OpenProcess(0x1000, 0, pid); // PROCESS_QUERY_LIMITED_INFORMATION
    if (hProcess) {
      const nameBuf = Buffer.alloc(520);
      const nameLen = GetProcessImageFileName(hProcess, nameBuf, 260);
      if (nameLen > 0) {
        const fullPath = nameBuf.toString("utf16le", 0, nameLen * 2);
        processName = fullPath.split("\\").pop() || "";
      }
      CloseHandle(hProcess);
    }
  } catch {
    // Ignore errors getting process name
  }

  return {
    title,
    className,
    pid,
    processName,
  };
}

// Strip trailing punctuation that Whisper often adds
function normalizeForMatching(text) {
  return text
    .toLowerCase()
    .trim()
    .replace(/[.!?。！？،؟]+$/u, "") // Strip trailing punctuation
    .replace(/\s+/g, " ")
    .trim();
}

// Extract app/window name from match, cleaning up common patterns
function cleanTarget(target) {
  return (
    target
      .trim()
      // Remove leading articles and phrases
      .replace(
        /^(?:la finestra (?:di )?|the |l'app |l'applicazione |per favore |please )/i,
        "",
      )
      // Remove trailing suffixes
      .replace(/(?: app| window| finestra|,? per favore|,? please)$/i, "")
      .trim()
      .toLowerCase()
  );
}

// Parse OS action commands from text
function parseOSAction(text, language = "auto") {
  const t = normalizeForMatching(text);

  // Italian commands - ordered from most specific to least specific
  const itPatterns = [
    // Volume (most specific first)
    [/^alza (?:il |un po' (?:il )?)?volume$/i, () => ({ action: "volume_up" })],
    [
      /^abbassa (?:il |un po' (?:il )?)?volume$/i,
      () => ({ action: "volume_down" }),
    ],
    [/^(?:muto|silenzia|togli l'audio)$/i, () => ({ action: "volume_mute" })],
    [/^volume (?:su|più alto)$/i, () => ({ action: "volume_up" })],
    [/^volume (?:giù|più basso)$/i, () => ({ action: "volume_down" })],

    // Media
    [
      /^(?:play|pausa|riproduci|metti in pausa|avvia|ferma)$/i,
      () => ({ action: "media_play_pause" }),
    ],
    [
      /^(?:prossima|successiva|avanti|salta)(?: traccia| canzone)?$/i,
      () => ({ action: "media_next" }),
    ],
    [
      /^(?:precedente|indietro|torna)(?: traccia| canzone)?$/i,
      () => ({ action: "media_previous" }),
    ],
    [/^(?:ferma|stop)(?: la)? musica$/i, () => ({ action: "media_stop" })],
    [/^stop(?: musica)?$/i, () => ({ action: "media_stop" })],

    // Window management - with arbitrary app names
    [
      /^chiudi (?:la finestra (?:di )?|l'app |l'applicazione )?(.+)$/i,
      (m) => ({ action: "close_window", target: cleanTarget(m[1]) }),
    ],
    [
      /^(?:puoi )?(?:per favore )?chiudere (?:la finestra (?:di )?|l'app |l'applicazione )?(.+?)(?:,? per favore)?$/i,
      (m) => ({ action: "close_window", target: cleanTarget(m[1]) }),
    ],
    [
      /^passa a(?:ll(?:'app |'applicazione )?| )?(.+)$/i,
      (m) => ({ action: "focus_window", target: cleanTarget(m[1]) }),
    ],
    [
      /^vai (?:a|su) (.+)$/i,
      (m) => ({ action: "focus_window", target: cleanTarget(m[1]) }),
    ],
    [
      /^(?:apri|mostra) (.+)$/i,
      (m) => ({ action: "focus_window", target: cleanTarget(m[1]) }),
    ],
    [
      /^minimizza (.+)$/i,
      (m) => ({ action: "minimize_window", target: cleanTarget(m[1]) }),
    ],
    [
      /^massimizza (.+)$/i,
      (m) => ({ action: "maximize_window", target: cleanTarget(m[1]) }),
    ],
  ];

  // English commands
  const enPatterns = [
    // Volume
    [
      /^(?:turn up|increase)(?: the)? volume$/i,
      () => ({ action: "volume_up" }),
    ],
    [
      /^(?:turn down|decrease|lower)(?: the)? volume$/i,
      () => ({ action: "volume_down" }),
    ],
    [/^volume up$/i, () => ({ action: "volume_up" })],
    [/^volume down$/i, () => ({ action: "volume_down" })],
    [/^(?:mute|unmute)$/i, () => ({ action: "volume_mute" })],
    [/^louder$/i, () => ({ action: "volume_up" })],
    [/^quieter$/i, () => ({ action: "volume_down" })],

    // Media
    [/^(?:play|pause)$/i, () => ({ action: "media_play_pause" })],
    [/^play[/ ]pause$/i, () => ({ action: "media_play_pause" })],
    [/^(?:next|skip)(?: track| song)?$/i, () => ({ action: "media_next" })],
    [
      /^(?:previous|back|last)(?: track| song)?$/i,
      () => ({ action: "media_previous" }),
    ],
    [/^stop(?: the)?(?: music| playback)?$/i, () => ({ action: "media_stop" })],

    // Window management - with arbitrary app names
    [
      /^close(?: the)? (.+?)(?: window| app)?$/i,
      (m) => ({ action: "close_window", target: cleanTarget(m[1]) }),
    ],
    [
      /^(?:can you )?(?:please )?close(?: the)? (.+?)(?:,? please)?$/i,
      (m) => ({ action: "close_window", target: cleanTarget(m[1]) }),
    ],
    [
      /^switch to (.+)$/i,
      (m) => ({ action: "focus_window", target: cleanTarget(m[1]) }),
    ],
    [
      /^go to (.+)$/i,
      (m) => ({ action: "focus_window", target: cleanTarget(m[1]) }),
    ],
    [
      /^(?:focus|show)(?: on)? (.+)$/i,
      (m) => ({ action: "focus_window", target: cleanTarget(m[1]) }),
    ],
    [
      /^(?:open|bring up) (.+)$/i,
      (m) => ({ action: "focus_window", target: cleanTarget(m[1]) }),
    ],
    [
      /^minimize (.+)$/i,
      (m) => ({ action: "minimize_window", target: cleanTarget(m[1]) }),
    ],
    [
      /^maximize (.+)$/i,
      (m) => ({ action: "maximize_window", target: cleanTarget(m[1]) }),
    ],
  ];

  // Reject suspicious targets: paths, URLs, executables, arguments, chained commands, etc.
  const isSuspiciousTarget = (target) =>
    !target ||
    /[/\\:!]|\.exe$|^__|and (?:type|press|click|scroll|then)/i.test(target);

  const validateResult = (result) => {
    if (!result) return null;
    if (result.target && isSuspiciousTarget(result.target)) return null;
    return result;
  };

  // Try Italian patterns first if language is Italian or auto
  if (language === "auto" || language === "it") {
    for (const [pattern, handler] of itPatterns) {
      const match = t.match(pattern);
      if (match) {
        const result = validateResult(handler(match));
        if (result) return result;
      }
    }
  }

  // Try English patterns
  for (const [pattern, handler] of enPatterns) {
    const match = t.match(pattern);
    if (match) {
      const result = validateResult(handler(match));
      if (result) return result;
    }
  }

  return null;
}

// Execute an OS action
function executeOSAction(action) {
  if (process.platform !== "win32") {
    return { success: false, error: "OS actions only supported on Windows" };
  }

  switch (action.action) {
    case "close_window":
      return closeWindow(action.target);
    case "focus_window":
      return focusWindow(action.target);
    case "minimize_window":
      return minimizeWindow(action.target);
    case "maximize_window":
      return maximizeWindow(action.target);
    case "volume_up":
      return volumeUp(action.steps || 2);
    case "volume_down":
      return volumeDown(action.steps || 2);
    case "volume_mute":
      return volumeMute();
    case "media_play_pause":
      return mediaPlayPause();
    case "media_next":
      return mediaNext();
    case "media_previous":
      return mediaPrevious();
    case "media_stop":
      return mediaStop();
    case "list_windows":
      return { success: true, windows: listWindows().map((w) => w.title) };
    default:
      return { success: false, error: `Unknown action: ${action.action}` };
  }
}

// Generate lightweight context string for prompt (no screenshot needed)
function getLightweightContext() {
  const activeWindow = getActiveWindowInfo();
  if (!activeWindow) return "";

  const windows = listWindows().slice(0, 10); // Top 10 windows
  const windowList = windows.map((w) => `  - ${w.title}`).join("\n");

  return `Current context (no screenshot):
Active window: "${activeWindow.title}" (${activeWindow.processName || activeWindow.className})
Open windows:
${windowList}

For simple commands like "close Chrome", "switch to Spotify", "volume up", "play/pause", execute directly without screenshot.`;
}

module.exports = {
  listWindows,
  findWindow,
  focusWindow,
  closeWindow,
  minimizeWindow,
  maximizeWindow,
  volumeUp,
  volumeDown,
  volumeMute,
  mediaPlayPause,
  mediaNext,
  mediaPrevious,
  mediaStop,
  getActiveWindowInfo,
  parseOSAction,
  executeOSAction,
  getLightweightContext,
};
