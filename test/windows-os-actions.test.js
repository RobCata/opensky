const { test } = require("node:test");
const assert = require("node:assert/strict");

// parseOSAction doesn't require koffi - it's just pattern matching
const { parseOSAction } = require("../app/windows-os-actions");

test("parseOSAction recognizes Italian close window commands", () => {
  const action = parseOSAction("chiudi chrome", "it");
  assert.deepEqual(action, { action: "close_window", target: "chrome" });

  const action2 = parseOSAction("chiudi la finestra di spotify", "it");
  assert.deepEqual(action2, { action: "close_window", target: "spotify" });
});

test("parseOSAction recognizes English close window commands", () => {
  const action = parseOSAction("close chrome", "en");
  assert.deepEqual(action, { action: "close_window", target: "chrome" });

  const action2 = parseOSAction("close the spotify window", "en");
  assert.deepEqual(action2, { action: "close_window", target: "spotify" });
});

test("parseOSAction recognizes Italian switch window commands", () => {
  const action = parseOSAction("passa a vscode", "it");
  assert.deepEqual(action, { action: "focus_window", target: "vscode" });

  const action2 = parseOSAction("vai a chrome", "it");
  assert.deepEqual(action2, { action: "focus_window", target: "chrome" });
});

test("parseOSAction recognizes English switch window commands", () => {
  const action = parseOSAction("switch to chrome", "en");
  assert.deepEqual(action, { action: "focus_window", target: "chrome" });

  const action2 = parseOSAction("go to spotify", "en");
  assert.deepEqual(action2, { action: "focus_window", target: "spotify" });
});

test("parseOSAction recognizes Italian volume commands", () => {
  assert.deepEqual(parseOSAction("alza il volume", "it"), {
    action: "volume_up",
  });
  assert.deepEqual(parseOSAction("abbassa il volume", "it"), {
    action: "volume_down",
  });
  assert.deepEqual(parseOSAction("muto", "it"), { action: "volume_mute" });
  assert.deepEqual(parseOSAction("silenzia", "it"), { action: "volume_mute" });
});

test("parseOSAction recognizes English volume commands", () => {
  assert.deepEqual(parseOSAction("volume up", "en"), { action: "volume_up" });
  assert.deepEqual(parseOSAction("volume down", "en"), {
    action: "volume_down",
  });
  assert.deepEqual(parseOSAction("mute", "en"), { action: "volume_mute" });
  assert.deepEqual(parseOSAction("louder", "en"), { action: "volume_up" });
  assert.deepEqual(parseOSAction("quieter", "en"), { action: "volume_down" });
});

test("parseOSAction recognizes Italian media commands", () => {
  assert.deepEqual(parseOSAction("play", "it"), { action: "media_play_pause" });
  assert.deepEqual(parseOSAction("pausa", "it"), {
    action: "media_play_pause",
  });
  assert.deepEqual(parseOSAction("prossima", "it"), { action: "media_next" });
  assert.deepEqual(parseOSAction("precedente", "it"), {
    action: "media_previous",
  });
  assert.deepEqual(parseOSAction("ferma la musica", "it"), {
    action: "media_stop",
  });
});

test("parseOSAction recognizes English media commands", () => {
  assert.deepEqual(parseOSAction("play", "en"), { action: "media_play_pause" });
  assert.deepEqual(parseOSAction("pause", "en"), {
    action: "media_play_pause",
  });
  assert.deepEqual(parseOSAction("next", "en"), { action: "media_next" });
  assert.deepEqual(parseOSAction("previous", "en"), {
    action: "media_previous",
  });
  assert.deepEqual(parseOSAction("stop music", "en"), { action: "media_stop" });
});

test("parseOSAction returns null for unrecognized commands", () => {
  // "open the browser" now matches focus_window (intentional)
  assert.equal(parseOSAction("what time is it", "en"), null);
  assert.equal(parseOSAction("hello world", "it"), null);
  assert.equal(parseOSAction("calculate 2+2", "en"), null);
  assert.equal(parseOSAction("che ore sono", "it"), null);
});

test("parseOSAction handles auto language detection", () => {
  // Italian patterns should work in auto mode
  assert.deepEqual(parseOSAction("chiudi chrome", "auto"), {
    action: "close_window",
    target: "chrome",
  });
  // English patterns should also work
  assert.deepEqual(parseOSAction("close chrome", "auto"), {
    action: "close_window",
    target: "chrome",
  });
});

test("parseOSAction recognizes minimize and maximize commands", () => {
  assert.deepEqual(parseOSAction("minimize chrome", "en"), {
    action: "minimize_window",
    target: "chrome",
  });
  assert.deepEqual(parseOSAction("maximize chrome", "en"), {
    action: "maximize_window",
    target: "chrome",
  });
  assert.deepEqual(parseOSAction("minimizza chrome", "it"), {
    action: "minimize_window",
    target: "chrome",
  });
  assert.deepEqual(parseOSAction("massimizza chrome", "it"), {
    action: "maximize_window",
    target: "chrome",
  });
});

// Whisper often adds trailing punctuation - parseOSAction should strip it
test("parseOSAction handles trailing punctuation from Whisper", () => {
  // Italian with periods
  assert.deepEqual(parseOSAction("Chiudi Chrome.", "it"), {
    action: "close_window",
    target: "chrome",
  });
  assert.deepEqual(parseOSAction("Alza il volume.", "it"), {
    action: "volume_up",
  });
  assert.deepEqual(parseOSAction("Passa a Spotify.", "it"), {
    action: "focus_window",
    target: "spotify",
  });

  // Italian with exclamation marks
  assert.deepEqual(parseOSAction("Alza il volume!", "it"), {
    action: "volume_up",
  });
  assert.deepEqual(parseOSAction("Chiudi Firefox!", "it"), {
    action: "close_window",
    target: "firefox",
  });

  // Italian with question marks (sometimes Whisper adds these)
  assert.deepEqual(parseOSAction("Chiudi Chrome?", "it"), {
    action: "close_window",
    target: "chrome",
  });

  // English with punctuation
  assert.deepEqual(parseOSAction("Close Chrome.", "en"), {
    action: "close_window",
    target: "chrome",
  });
  assert.deepEqual(parseOSAction("Volume up!", "en"), { action: "volume_up" });
  assert.deepEqual(parseOSAction("Switch to Spotify.", "en"), {
    action: "focus_window",
    target: "spotify",
  });
});

// Test polite/natural speech patterns (Italian)
test("parseOSAction handles natural Italian speech patterns", () => {
  // "Puoi chiudere per favore Chrome?"
  assert.deepEqual(parseOSAction("puoi chiudere per favore Chrome?", "it"), {
    action: "close_window",
    target: "chrome",
  });

  // "Chiudi Chrome per favore"
  assert.deepEqual(parseOSAction("chiudi Chrome per favore", "it"), {
    action: "close_window",
    target: "chrome",
  });

  // "Puoi chiudere Chrome per favore?"
  assert.deepEqual(parseOSAction("puoi chiudere Chrome per favore?", "it"), {
    action: "close_window",
    target: "chrome",
  });

  // "Passa all'app Spotify"
  assert.deepEqual(parseOSAction("passa all'app Spotify", "it"), {
    action: "focus_window",
    target: "spotify",
  });
});

// Test arbitrary app names (not in hardcoded list)
test("parseOSAction handles arbitrary app names", () => {
  assert.deepEqual(parseOSAction("chiudi Visual Studio Code", "it"), {
    action: "close_window",
    target: "visual studio code",
  });
  assert.deepEqual(parseOSAction("close Microsoft Edge.", "en"), {
    action: "close_window",
    target: "microsoft edge",
  });
  assert.deepEqual(parseOSAction("passa a WhatsApp", "it"), {
    action: "focus_window",
    target: "whatsapp",
  });
  assert.deepEqual(parseOSAction("switch to Windows Terminal", "en"), {
    action: "focus_window",
    target: "windows terminal",
  });
});

test("Windows window listing registers a koffi EnumWindows callback", () => {
  if (process.platform !== "win32") return;
  const {
    listWindows,
    getLightweightContext,
  } = require("../app/windows-os-actions");
  assert.doesNotThrow(() => listWindows());
  assert.equal(Array.isArray(listWindows()), true);
  assert.doesNotThrow(() => getLightweightContext());
  assert.equal(typeof getLightweightContext(), "string");
});
