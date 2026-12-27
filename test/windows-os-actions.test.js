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
  assert.equal(parseOSAction("open the browser", "en"), null);
  assert.equal(parseOSAction("what time is it", "en"), null);
  assert.equal(parseOSAction("hello world", "it"), null);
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
