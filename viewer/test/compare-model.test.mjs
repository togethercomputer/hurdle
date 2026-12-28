import assert from "node:assert/strict";
import test from "node:test";
import { aggregatePairs, buildCompareModel, pct } from "../lib/compare-model.mjs";

const DEFINITION = `sha256:${"a".repeat(64)}`;
let nextId = 0;

function session(task, result, overrides = {}) {
  return {
    id: `record-${++nextId}`,
    version: "A",
    run: "run1",
    agent: "CDX",
    agentName: "Codex",
    model: "gpt-5.5",
    modelResolved: "gpt-5.5",
    configId: "default",
    configLabel: "Default",
    configDir: "default",
    task,
    taskName: task,
    durationSec: 1,
    passed: result === "pass" ? true : result === "fail" ? false : null,
    result,
    rawResult: null,
    auditVerdict: "pass",
    costUsd: 0,
    costSource: "reported",
    mcpCalls: 0,
    mcpMethods: [],
    toolVersions: { runner: "local" },
    prompt: `Solve ${task}`,
    gradingCriteria: "rubric",
    snapshotFingerprint: DEFINITION,
    ...overrides,
  };
}

function passRate(model, side) {
  return pct(aggregatePairs(model.scoredPairs, side));
}

test("duplicate pairing keys are excluded identically in both swap directions", () => {
  const versionA = [
    session("X", "fail"),
    session("X", "fail"),
    session("Y", "pass"),
    session("Z", "pass"),
  ];
  const versionB = [
    session("X", "pass"),
    session("Y", "fail"),
    session("Y", "fail"),
    session("Z", "pass"),
  ];

  const forward = buildCompareModel(versionA, versionB, false);
  const reverse = buildCompareModel(versionB, versionA, false);

  for (const model of [forward, reverse]) {
    assert.equal(model.matchedPairs, 1);
    assert.deepEqual(model.pairs.map((pair) => pair.cur.task), ["Z"]);
    assert.equal(model.duplicateKeys, 2);
    assert.equal(model.unpairedCur, 0);
    assert.equal(model.unpairedBase, 0);
    assert.equal(model.scoredPairs.length, 1);
    assert.equal(passRate(model, "cur"), 100);
    assert.equal(passRate(model, "base"), 100);
    assert.deepEqual(model.segments.flatMap((segment) => segment.rows.map((row) => row.task)), ["Z"]);
  }

  assert.deepEqual(
    forward.pairs.map((pair) => [pair.cur.task, pair.cur.id, pair.base.id]),
    reverse.pairs.map((pair) => [pair.cur.task, pair.base.id, pair.cur.id]),
  );
});

test("distinct repeat ordinals still pair separately", () => {
  const current = [
    session("X", "pass", { run: "run1" }),
    session("X", "fail", { run: "run2" }),
  ];
  const baseline = [
    session("X", "pass", { run: "run1" }),
    session("X", "pass", { run: "run2" }),
  ];

  const model = buildCompareModel(current, baseline, false);

  assert.equal(model.matchedPairs, 2);
  assert.equal(model.duplicateKeys, 0);
  assert.equal(model.unpairedCur, 0);
  assert.equal(model.unpairedBase, 0);
  assert.deepEqual(model.pairs.map((pair) => pair.cur.run), ["run1", "run2"]);
  assert.equal(passRate(model, "cur"), 50);
  assert.equal(passRate(model, "base"), 100);
});

test("duplicates only affect their own key and unmatched unique records stay unpaired", () => {
  const current = [session("X", "fail"), session("X", "fail"), session("Y", "pass")];
  const baseline = [session("X", "pass"), session("Z", "pass")];

  const model = buildCompareModel(current, baseline, false);

  assert.equal(model.matchedPairs, 0);
  assert.equal(model.duplicateKeys, 1);
  assert.equal(model.unpairedCur, 1);
  assert.equal(model.unpairedBase, 1);
});
