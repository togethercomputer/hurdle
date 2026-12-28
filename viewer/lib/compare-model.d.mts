export type CompareSession = {
  id: string;
  version: string;
  run: string;
  agent: string;
  agentName: string;
  model: string;
  modelResolved: string | null;
  configId: string;
  configLabel: string;
  configDir: string;
  task: string;
  taskName: string;
  durationSec: number;
  passed: boolean | null;
  result: string | null;
  rawResult?: string | null;
  auditVerdict: string | null;
  costUsd: number | null;
  costSource?: "reported" | "estimated" | "unavailable";
  mcpCalls: number;
  mcpMethods: string[];
  toolVersions?: unknown;
  prompt: string;
  gradingCriteria: string | null;
  snapshotFingerprint?: string;
};

// Direction is fixed: `base` is the older version (left), `cur` is the newer
// (right). Every delta on this page is cur − base, colored by better/worse.
export type ComparePair = {
  key: string;
  segmentKey: string;
  rowKey: string;
  cur: CompareSession;
  base: CompareSession;
  promptChanged: boolean;
  definitionChanged: boolean;
  bothScored: boolean;
  unaudited: boolean;
};

export type SideStats = {
  pass: number;
  total: number;
  durationTotal: number;
  durationCount: number;
  costTotal: number;
  costCount: number;
};

export type RowChange = "regressed" | "improved" | "held" | "unscored" | "excluded";

export type RowStats = {
  key: string;
  task: string;
  taskName: string;
  configId: string;
  configLabel: string;
  cur: SideStats;
  base: SideStats;
  pairs: ComparePair[];
  promptChanged: number;
  definitionChanged: number;
  unaudited: number;
  unscored: number;
  change: RowChange;
};

export type Segment = {
  key: string;
  label: string;
  agentName: string;
  modelLabel: string;
  runner: string;
  rows: RowStats[];
  configs: { id: string; label: string }[];
  tasks: { task: string; taskName: string; byConfig: Map<string, RowStats> }[];
};

export type CompareModel = {
  pairs: ComparePair[];
  matchedPairs: number;
  promptChanged: number;
  definitionChangedPairs: number;
  duplicateKeys: number;
  unpairedCur: number;
  unpairedBase: number;
  unauditedPairs: number;
  scoredPairs: ComparePair[];
  segments: Segment[];
  changes: { segment: Segment; row: RowStats }[];
  scoredCells: number;
  heldCells: number;
  includePromptChanges: boolean;
};

export function emptyStats(): SideStats;
export function addSide(stats: SideStats, session: CompareSession): void;
export function pct(stats: SideStats): number;
export function isCountable(pair: ComparePair): boolean;
export function buildCompareModel(
  sessionsCur: CompareSession[],
  sessionsBase: CompareSession[],
  includePromptChanges: boolean,
): CompareModel;
export function aggregatePairs(pairs: ComparePair[], side: "cur" | "base"): SideStats;
