const { test } = require("node:test");
const assert = require("node:assert/strict");

// Test the routing logic without requiring Windows APIs
// These are the pure functions from three-lane-router.js

const VISUAL_QUESTION_PATTERNS = [
  /(?:cosa c'è|che cosa c'è|cosa vedi|che vedi|cosa mostra|leggi|descrivi|spiega cosa)/i,
  /(?:what(?:'s| is) on|what do you see|read this|describe|explain what|show me what)/i,
  /(?:wo ist|was siehst du|lies|beschreibe)/i,
  /(?:qu'est-ce que|que vois-tu|lis|décris)/i,
  /(?:qué hay|qué ves|lee|describe)/i,
];

const UI_ACTION_PATTERNS = [
  /(?:clicca|premi|apri|chiudi|seleziona|scegli|vai|passa|digita|scrivi)/i,
  /(?:click|press|open|close|select|choose|go to|switch|type|write|enter)/i,
  /(?:klick|drück|öffne|schließe|wähle|gehe zu)/i,
  /(?:clique|appuie|ouvre|ferme|sélectionne|va à)/i,
  /(?:haz clic|pulsa|abre|cierra|selecciona|ve a)/i,
];

const MIN_TARGETS_FOR_TEXT_ONLY = 3;

// Simplified routeRequest for testing
function routeRequest(text, context, language = "auto") {
  // Check if this is a visual question that needs screenshot
  if (VISUAL_QUESTION_PATTERNS.some((p) => p.test(text))) {
    return { lane: 3, reason: "visual_question" };
  }

  // Lane 2: If we have good UI targets and it looks like a UI action
  if (
    context?.hasTargets &&
    context.targets.length >= MIN_TARGETS_FOR_TEXT_ONLY
  ) {
    if (UI_ACTION_PATTERNS.some((p) => p.test(text))) {
      return { lane: 2, reason: "ui_action_with_targets", context };
    }
    if (text.length < 100) {
      return { lane: 2, reason: "short_command_with_targets", context };
    }
  }

  return {
    lane: 3,
    reason: context?.hasTargets ? "complex_request" : "no_ui_targets",
  };
}

test("routeRequest sends visual questions to Lane 3", () => {
  const context = { hasTargets: true, targets: [1, 2, 3, 4, 5] };

  // Italian visual questions
  assert.equal(
    routeRequest("cosa c'è sullo schermo?", context).lane,
    3,
    "Italian: cosa c'è",
  );
  assert.equal(
    routeRequest("cosa vedi?", context).lane,
    3,
    "Italian: cosa vedi",
  );
  assert.equal(
    routeRequest("leggi questo", context).lane,
    3,
    "Italian: leggi questo",
  );
  assert.equal(
    routeRequest("descrivi la finestra", context).lane,
    3,
    "Italian: descrivi",
  );

  // English visual questions
  assert.equal(
    routeRequest("what's on the screen?", context).lane,
    3,
    "English: what's on",
  );
  assert.equal(
    routeRequest("what do you see?", context).lane,
    3,
    "English: what do you see",
  );
  assert.equal(
    routeRequest("read this document", context).lane,
    3,
    "English: read this",
  );
  assert.equal(
    routeRequest("describe what you see", context).lane,
    3,
    "English: describe",
  );
});

test("routeRequest sends UI actions to Lane 2 when targets available", () => {
  const context = { hasTargets: true, targets: [1, 2, 3, 4, 5] };

  // Italian UI actions
  assert.equal(
    routeRequest("clicca su Salva", context).lane,
    2,
    "Italian: clicca",
  );
  assert.equal(routeRequest("premi Invio", context).lane, 2, "Italian: premi");
  assert.equal(
    routeRequest("seleziona il primo elemento", context).lane,
    2,
    "Italian: seleziona",
  );

  // English UI actions
  assert.equal(
    routeRequest("click the Save button", context).lane,
    2,
    "English: click",
  );
  assert.equal(routeRequest("press Enter", context).lane, 2, "English: press");
  assert.equal(
    routeRequest("select the first item", context).lane,
    2,
    "English: select",
  );
});

test("routeRequest sends to Lane 3 when no targets available", () => {
  const noContext = { hasTargets: false, targets: [] };
  const fewTargets = { hasTargets: true, targets: [1, 2] };

  assert.equal(routeRequest("click Save", noContext).lane, 3);
  assert.equal(routeRequest("click Save", fewTargets).lane, 3);
  // With few targets, the reason is "no_ui_targets" for empty or "complex_request" if hasTargets is true
  assert.ok(
    ["no_ui_targets", "complex_request"].includes(
      routeRequest("click Save", fewTargets).reason,
    ),
  );
});

test("routeRequest handles short commands with targets", () => {
  const context = { hasTargets: true, targets: [1, 2, 3, 4, 5] };

  // Short non-UI-action commands should still use Lane 2 if targets available
  assert.equal(routeRequest("Save", context).lane, 2);
  assert.equal(routeRequest("OK", context).lane, 2);
  assert.equal(routeRequest("Next", context).lane, 2);
});

test("routeRequest handles long complex requests", () => {
  const context = { hasTargets: true, targets: [1, 2, 3, 4, 5] };

  const longRequest =
    "I need you to find the settings menu, navigate to the privacy section, and then disable all tracking options while keeping the essential cookies enabled";
  assert.equal(routeRequest(longRequest, context).lane, 3);
  assert.equal(routeRequest(longRequest, context).reason, "complex_request");
});

// Test resolveTargetAction
test("resolveTargetAction converts target actions to coordinates", () => {
  const mockContext = {
    map: new Map([
      [
        1,
        {
          center: { x: 100, y: 200 },
          name: "Save",
          role: "button",
        },
      ],
      [
        2,
        {
          center: { x: 300, y: 400 },
          name: "Cancel",
          role: "button",
        },
      ],
    ]),
  };

  const resolveTargetAction = (action, context) => {
    if (!action) return null;
    const targetActions = [
      "click_target",
      "double_click_target",
      "type_target",
    ];
    if (targetActions.includes(action.action)) {
      const targetId = action.target || action.targetId || action.id;
      if (typeof targetId !== "number" || targetId < 1) return null;
      const target = context?.map?.get(targetId);
      if (!target) return null;
      const baseAction = action.action.replace("_target", "");
      return {
        action: baseAction === "type" ? "type" : baseAction,
        x: target.center.x,
        y: target.center.y,
        text: action.text,
        targetName: target.name,
        targetRole: target.role,
        resolved: true,
      };
    }
    if (action.action === "need_screenshot") {
      return { action: "need_screenshot" };
    }
    return action;
  };

  const result = resolveTargetAction(
    { action: "click_target", target: 1 },
    mockContext,
  );
  assert.deepEqual(result, {
    action: "click",
    x: 100,
    y: 200,
    text: undefined,
    targetName: "Save",
    targetRole: "button",
    resolved: true,
  });
});

test("resolveTargetAction handles need_screenshot", () => {
  const resolveTargetAction = (action) => {
    if (action.action === "need_screenshot") {
      return { action: "need_screenshot" };
    }
    return action;
  };

  const result = resolveTargetAction({ action: "need_screenshot" });
  assert.deepEqual(result, { action: "need_screenshot" });
});

test("resolveTargetAction returns null for unknown target", () => {
  const mockContext = { map: new Map() };

  const resolveTargetAction = (action, context) => {
    if (action.action === "click_target") {
      const target = context?.map?.get(action.target);
      if (!target) return null;
    }
    return action;
  };

  const result = resolveTargetAction(
    { action: "click_target", target: 999 },
    mockContext,
  );
  assert.equal(result, null);
});

// Test parseTargetAction
test("parseTargetAction extracts action from steps array", () => {
  const parseTargetAction = (response) => {
    if (!response || typeof response !== "object") return null;
    if (Array.isArray(response.steps) && response.steps.length > 0) {
      return response.steps[0];
    }
    if (response.action) return response;
    if (response.answer && typeof response.answer === "string") {
      return { action: "answer", text: response.answer };
    }
    return null;
  };

  const response = {
    steps: [{ action: "click_target", target: 3, effect: "none" }],
  };
  const result = parseTargetAction(response);
  assert.deepEqual(result, {
    action: "click_target",
    target: 3,
    effect: "none",
  });
});

test("parseTargetAction handles answer responses", () => {
  const parseTargetAction = (response) => {
    if (!response || typeof response !== "object") return null;
    if (Array.isArray(response.steps) && response.steps.length > 0) {
      return response.steps[0];
    }
    if (response.action) return response;
    if (response.answer && typeof response.answer === "string") {
      return { action: "answer", text: response.answer };
    }
    return null;
  };

  const response = { answer: "The document has 3 pages." };
  const result = parseTargetAction(response);
  assert.deepEqual(result, {
    action: "answer",
    text: "The document has 3 pages.",
  });
});

test("parseTargetAction returns null for invalid response", () => {
  const parseTargetAction = (response) => {
    if (!response || typeof response !== "object") return null;
    if (Array.isArray(response.steps) && response.steps.length > 0) {
      return response.steps[0];
    }
    return null;
  };

  assert.equal(parseTargetAction(null), null);
  assert.equal(parseTargetAction({}), null);
  assert.equal(parseTargetAction({ steps: [] }), null);
});

// Test multi-language UI action detection
test("UI action patterns work for multiple languages", () => {
  const isUIAction = (text) => UI_ACTION_PATTERNS.some((p) => p.test(text));

  // German
  assert.ok(isUIAction("klick auf Speichern"), "German: klick");
  assert.ok(isUIAction("öffne das Menü"), "German: öffne");

  // French
  assert.ok(isUIAction("clique sur Enregistrer"), "French: clique");
  assert.ok(isUIAction("ouvre le menu"), "French: ouvre");

  // Spanish
  assert.ok(isUIAction("haz clic en Guardar"), "Spanish: haz clic");
  assert.ok(isUIAction("abre el menú"), "Spanish: abre");
});

// Test multi-language visual question detection
test("Visual question patterns work for multiple languages", () => {
  const isVisualQuestion = (text) =>
    VISUAL_QUESTION_PATTERNS.some((p) => p.test(text));

  // German
  assert.ok(isVisualQuestion("was siehst du?"), "German: was siehst du");
  assert.ok(isVisualQuestion("beschreibe das Fenster"), "German: beschreibe");

  // French
  assert.ok(isVisualQuestion("que vois-tu?"), "French: que vois-tu");
  assert.ok(isVisualQuestion("décris l'écran"), "French: décris");

  // Spanish
  assert.ok(isVisualQuestion("qué ves?"), "Spanish: qué ves");
  assert.ok(isVisualQuestion("describe la ventana"), "Spanish: describe");
});
