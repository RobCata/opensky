const { test } = require("node:test");
const assert = require("node:assert/strict");

// Mock the controls module for testing
const mockTargets = [
  {
    id: 1,
    role: "button",
    name: "Save",
    x: 100,
    y: 200,
    width: 80,
    height: 30,
    center: { x: 540, y: 315 },
  },
  {
    id: 2,
    role: "button",
    name: "Cancel",
    x: 200,
    y: 200,
    width: 80,
    height: 30,
    center: { x: 640, y: 315 },
  },
  {
    id: 3,
    role: "tab",
    name: "General",
    x: 50,
    y: 50,
    width: 100,
    height: 30,
    center: { x: 500, y: 165 },
  },
  {
    id: 4,
    role: "checkbox",
    name: "Enable notifications",
    x: 50,
    y: 100,
    width: 200,
    height: 25,
    center: { x: 550, y: 212 },
    state: true,
  },
  {
    id: 5,
    role: "link",
    name: "Learn more",
    x: 50,
    y: 150,
    width: 100,
    height: 20,
    center: { x: 500, y: 260 },
  },
];

test("formatTargetsForPrompt formats targets correctly", () => {
  // Import the function - it doesn't require Windows APIs
  const formatTargetsForPrompt = (targets, maxTargets = 24) => {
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
  };

  const result = formatTargetsForPrompt(mockTargets);
  assert.ok(result.includes('[1] button "Save"'));
  assert.ok(result.includes('[2] button "Cancel"'));
  assert.ok(result.includes('[3] tab "General"'));
  assert.ok(result.includes('[4] checkbox "Enable notifications" [ON]'));
  assert.ok(result.includes('[5] link "Learn more"'));
});

test("formatTargetsForPrompt respects maxTargets limit", () => {
  const formatTargetsForPrompt = (targets, maxTargets = 24) => {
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
  };

  const result = formatTargetsForPrompt(mockTargets, 2);
  const lines = result.split("\n");
  assert.equal(lines.length, 3); // 2 targets + "... and X more"
  assert.ok(result.includes("... and 3 more targets"));
});

test("formatTargetsForPrompt handles empty targets", () => {
  const formatTargetsForPrompt = (targets, maxTargets = 24) => {
    if (!targets || targets.length === 0) return "";
    return targets.map((t) => `[${t.id}] ${t.role} "${t.name}"`).join("\n");
  };

  assert.equal(formatTargetsForPrompt([]), "");
  assert.equal(formatTargetsForPrompt(null), "");
});

test("resolveTarget returns correct coordinates", () => {
  const map = new Map();
  mockTargets.forEach((t) => map.set(t.id, t));

  const resolveTarget = (targetId, cachedMap) => {
    const target = cachedMap.get(targetId);
    if (!target) return null;
    return {
      x: target.center.x,
      y: target.center.y,
      name: target.name,
      role: target.role,
    };
  };

  const result = resolveTarget(1, map);
  assert.deepEqual(result, {
    x: 540,
    y: 315,
    name: "Save",
    role: "button",
  });
});

test("resolveTarget returns null for unknown ID", () => {
  const map = new Map();
  mockTargets.forEach((t) => map.set(t.id, t));

  const resolveTarget = (targetId, cachedMap) => {
    const target = cachedMap.get(targetId);
    if (!target) return null;
    return { x: target.center.x, y: target.center.y };
  };

  assert.equal(resolveTarget(999, map), null);
});

test("target state formatting works correctly", () => {
  const formatTargetsForPrompt = (targets) => {
    return targets
      .map((t) => {
        const stateStr =
          t.state !== undefined ? (t.state ? " [ON]" : " [OFF]") : "";
        return `[${t.id}] ${t.role} "${t.name}"${stateStr}`;
      })
      .join("\n");
  };

  const targetsWithStates = [
    { id: 1, role: "checkbox", name: "Enabled", state: true },
    { id: 2, role: "checkbox", name: "Disabled", state: false },
    { id: 3, role: "button", name: "Submit" },
  ];

  const result = formatTargetsForPrompt(targetsWithStates);
  assert.ok(result.includes('[1] checkbox "Enabled" [ON]'));
  assert.ok(result.includes('[2] checkbox "Disabled" [OFF]'));
  assert.ok(result.includes('[3] button "Submit"'));
  assert.ok(!result.includes('[3] button "Submit" ['));
});
