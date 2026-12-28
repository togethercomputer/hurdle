import { sameRecordedDefinition } from "./comparison-identity.mjs";
import { formatModel } from "./format-model.mjs";

function readString(value) {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function toolVersionsRecord(raw) {
  return raw && typeof raw === "object" ? raw : {};
}

function runnerOf(session) {
  return readString(toolVersionsRecord(session.toolVersions).runner) || "";
}

function modelKey(session) {
  return session.modelResolved || session.model || "";
}

function segmentKey(session) {
  return [session.agent, modelKey(session), runnerOf(session)].join("\x1f");
}

function pairKey(session) {
  return [segmentKey(session), session.task, session.configDir, session.run].join("\x1f");
}

function rowKey(session) {
  return [session.task, session.configDir].join("\x1f");
}

function isScoredResult(result) {
  return result === "pass" || result === "fail" || result === "incomplete";
}

export function emptyStats() {
  return { pass: 0, total: 0, durationTotal: 0, durationCount: 0, costTotal: 0, costCount: 0 };
}

export function addSide(stats, session) {
  if (!isScoredResult(session.result) || session.passed == null) return;
  stats.total += 1;
  if (session.passed) stats.pass += 1;
  if (session.durationSec > 0) {
    stats.durationTotal += session.durationSec;
    stats.durationCount += 1;
  }
  if (session.costUsd !== null && session.costUsd >= 0) {
    stats.costTotal += session.costUsd;
    stats.costCount += 1;
  }
}

export function pct(stats) {
  return stats.total > 0 ? Math.round((stats.pass / stats.total) * 100) : 0;
}

// Prompt differences are filtered before this check unless the user explicitly
// opts in. Rubric differences always remain excluded from score deltas.
export function isCountable(pair) {
  return pair.bothScored && !pair.definitionChanged;
}

function classifyRow(row) {
  if (row.pairs.length > 0 && row.pairs.every((pair) => pair.definitionChanged)) return "excluded";
  if (row.cur.total === 0 && row.base.total === 0) return "unscored";
  if (row.cur.total === 0 || row.base.total === 0) return "held";
  const delta = pct(row.cur) - pct(row.base);
  if (delta < 0) return "regressed";
  if (delta > 0) return "improved";
  return "held";
}

export function buildCompareModel(sessionsCur, sessionsBase, includePromptChanges) {
  // A key repeated on either side is ambiguous: exclude it symmetrically so
  // swapping versions keeps the same pairs.
  const seenCur = new Set();
  const byBase = new Map();
  const duplicateKeys = new Set();
  for (const session of sessionsCur) {
    const key = pairKey(session);
    if (seenCur.has(key)) duplicateKeys.add(key);
    else seenCur.add(key);
  }
  for (const session of sessionsBase) {
    const key = pairKey(session);
    if (byBase.has(key)) duplicateKeys.add(key);
    else byBase.set(key, session);
  }

  const seenBase = new Set();
  const pairs = [];
  let promptChanged = 0;
  let definitionChangedPairs = 0;
  let unpairedCur = 0;

  for (const cur of sessionsCur) {
    const key = pairKey(cur);
    if (duplicateKeys.has(key)) continue;
    const base = byBase.get(key);
    if (!base) {
      unpairedCur += 1;
      continue;
    }
    seenBase.add(key);
    const pair = {
      key,
      segmentKey: segmentKey(cur),
      rowKey: rowKey(cur),
      cur,
      base,
      promptChanged: (cur.prompt || "") !== (base.prompt || ""),
      definitionChanged: !sameRecordedDefinition(cur, base) || (cur.gradingCriteria || "") !== (base.gradingCriteria || ""),
      bothScored: isScoredResult(cur.result) && isScoredResult(base.result) && cur.passed != null && base.passed != null,
      unaudited: !cur.auditVerdict || !base.auditVerdict,
    };
    if (pair.promptChanged) promptChanged += 1;
    pairs.push(pair);
  }

  let unpairedBase = 0;
  for (const session of sessionsBase) {
    const key = pairKey(session);
    if (!duplicateKeys.has(key) && !seenBase.has(key)) unpairedBase += 1;
  }

  const comparablePairs = pairs.filter((pair) => includePromptChanges || !pair.promptChanged);
  definitionChangedPairs = comparablePairs.filter((pair) => pair.definitionChanged).length;
  const scoredPairs = comparablePairs.filter(isCountable);
  const unauditedPairs = comparablePairs.filter((pair) => pair.unaudited).length;
  const rowsBySegment = new Map();

  for (const pair of comparablePairs) {
    let rows = rowsBySegment.get(pair.segmentKey);
    if (!rows) {
      rows = new Map();
      rowsBySegment.set(pair.segmentKey, rows);
    }
    let row = rows.get(pair.rowKey);
    if (!row) {
      row = {
        key: `${pair.segmentKey}\x1f${pair.rowKey}`,
        task: pair.cur.task,
        taskName: pair.cur.taskName || pair.cur.task,
        configId: pair.cur.configDir,
        configLabel: pair.cur.configLabel || pair.cur.configId || pair.cur.configDir,
        cur: emptyStats(),
        base: emptyStats(),
        pairs: [],
        promptChanged: 0,
        definitionChanged: 0,
        unaudited: 0,
        unscored: 0,
        change: "held",
      };
      rows.set(pair.rowKey, row);
    }
    row.pairs.push(pair);
    if (pair.promptChanged) row.promptChanged += 1;
    if (pair.definitionChanged) row.definitionChanged += 1;
    if (pair.unaudited) row.unaudited += 1;
    if (!pair.bothScored) row.unscored += 1;
    if (isCountable(pair)) {
      addSide(row.cur, pair.cur);
      addSide(row.base, pair.base);
    }
  }

  const segments = [...rowsBySegment.entries()]
    .map(([key, rowMap]) => {
      const rows = [...rowMap.values()]
        .map((row) => ({ ...row, change: classifyRow(row) }))
        .sort((x, y) => x.task.localeCompare(y.task) || x.configId.localeCompare(y.configId));
      const sample = rows[0]?.pairs[0]?.cur;
      const agentName = sample ? sample.agentName || sample.agent : "unknown agent";
      const modelLabel = sample ? formatModel(sample.model, sample.modelResolved) || modelKey(sample) || "unknown" : "unknown";
      const runner = sample ? runnerOf(sample) : "";

      const configMap = new Map();
      for (const row of rows) if (!configMap.has(row.configId)) configMap.set(row.configId, row.configLabel);
      const configs = [...configMap.entries()]
        .map(([id, label]) => ({ id, label }))
        .sort((x, y) => x.id.localeCompare(y.id));

      const taskMap = new Map();
      for (const row of rows) {
        let entry = taskMap.get(row.task);
        if (!entry) {
          entry = { task: row.task, taskName: row.taskName, byConfig: new Map() };
          taskMap.set(row.task, entry);
        }
        entry.byConfig.set(row.configId, row);
      }

      return {
        key,
        label: `${agentName} · ${modelLabel} · ${runner ? `Runner ${runner}` : "Runner not recorded"}`,
        agentName,
        modelLabel,
        runner,
        rows,
        configs,
        tasks: [...taskMap.values()].sort((x, y) => x.task.localeCompare(y.task)),
      };
    })
    .sort((x, y) => x.label.localeCompare(y.label));

  const changes = [];
  let scoredCells = 0;
  let heldCells = 0;
  for (const segment of segments) {
    for (const row of segment.rows) {
      if (row.change === "regressed" || row.change === "improved") changes.push({ segment, row });
      if (row.change === "regressed" || row.change === "improved" || row.change === "held") {
        if (row.cur.total > 0 && row.base.total > 0) {
          scoredCells += 1;
          if (row.change === "held") heldCells += 1;
        }
      }
    }
  }
  changes.sort((x, y) => {
    if (x.row.change !== y.row.change) return x.row.change === "regressed" ? -1 : 1;
    return x.row.task.localeCompare(y.row.task) || x.row.configId.localeCompare(y.row.configId);
  });

  return {
    pairs: comparablePairs,
    matchedPairs: pairs.length,
    promptChanged,
    definitionChangedPairs,
    duplicateKeys: duplicateKeys.size,
    unpairedCur,
    unpairedBase,
    unauditedPairs,
    scoredPairs,
    segments,
    changes,
    scoredCells,
    heldCells,
    includePromptChanges,
  };
}

export function aggregatePairs(pairs, side) {
  const stats = emptyStats();
  for (const pair of pairs) addSide(stats, pair[side]);
  return stats;
}
