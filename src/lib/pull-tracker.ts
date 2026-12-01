/**
 * The pull tracker — what a run that dries to a target weight loss looks
 * like while it is still hanging.
 *
 * A run already records everything this needs as observations. This module
 * only reads them; it adds no column and no table. The metric names are the
 * contract, and `log_experiment` states them to the agent that writes them:
 *
 *   hung weight    `net_weight`, else `initial_weight`, else `gross_weight`
 *                  less the hook. One per piece.
 *   reading        `weight` (a weighing while the piece still hangs) and
 *                  `final_weight` (the weighing when it came down). Each
 *                  carries `recordedAt`. Every weight is NET of the hook.
 *   days           `days_to_cut`, else the days from the run's `startedAt`
 *                  to the reading's `recordedAt`.
 *   settings       `target_loss_min_percent`, `target_loss_max_percent`
 *                  (or one `target_loss_percent`) and `hook_weight`. An
 *                  observation with no item sets the value for the whole
 *                  run; one on an item overrides it for that piece.
 *
 * A pull weight is what the scale reads with the piece on its hook:
 * `net × (1 − loss) + hook`. A cook reads it straight off the scale, which
 * is the reason the hook is part of the number and not a step for the cook.
 *
 * An estimate is a projection and is labelled as one everywhere it is
 * drawn. It uses the piece's own drying rate when the piece has a reading
 * while it hangs, else the median rate of the pieces already pulled. It is
 * a DATE and never "in N days": the page is cached for a day, and a count of
 * days would be wrong by the evening. It rounds up, because drying slows as
 * it goes and a straight line from the rate so far is always early.
 */

import type { ExperimentView } from '@/lib/queries/read';

/** The run-level settings. Never drawn as a row of the per-piece record. */
export const PULL_SETTING_METRICS = [
  'target_loss_percent',
  'target_loss_min_percent',
  'target_loss_max_percent',
  'hook_weight',
] as const;

const HUNG_METRICS = ['net_weight', 'initial_weight'] as const;
const READING_METRICS = ['weight', 'current_weight', 'final_weight'] as const;

type Observation = ExperimentView['observations'][number];

export type PullSettings = {
  minLoss: number | null;
  maxLoss: number | null;
  hook: number | null;
};

export type PieceStatus = 'pulled' | 'ready' | 'hanging';

export type PieceRow = {
  item: string;
  unit: string;
  hung: number | null;
  latest: number | null;
  latestAt: string | null;
  lossPercent: number | null;
  status: PieceStatus;
  days: number | null;
  /** Percent of the hung weight lost each day, when it can be stated. */
  ratePerDay: number | null;
  /** The scale reading to pull at, hook included when the run has one. */
  pullAt: { min: number; max: number | null } | null;
  /** ISO date. Only for a piece that still hangs. */
  estimate: string | null;
  estimateBasis: 'piece' | 'batch' | null;
};

export type RunTracker = {
  slug: string;
  title: string;
  startedAt: string | null;
  settings: PullSettings;
  rows: PieceRow[];
  unit: string;
  hungTotal: number | null;
  pulled: number;
  meanPulledLoss: number | null;
  /** Median rate of the pieces already pulled. */
  batchRate: number | null;
};

/**
 * Build the tracker for one run, or `null` when the run recorded no hung
 * weight for any piece. A run without per-piece weights has nothing to
 * track, and a table of dashes is not a tracker.
 */
export function buildRunTracker(run: ExperimentView): RunTracker | null {
  const runLevel = run.observations.filter((o) => o.item === null);
  const base = settingsFrom(runLevel, {
    minLoss: null,
    maxLoss: null,
    hook: null,
  });

  const byItem = new Map<string, Observation[]>();
  for (const o of run.observations) {
    if (o.item === null) continue;
    const list = byItem.get(o.item) ?? [];
    list.push(o);
    byItem.set(o.item, list);
  }

  /* The pieces in the order the run lists them. An observation on an item
     the run does not list still gets a row, at the end. */
  const order = [
    ...run.items.map((i) => i.label),
    ...[...byItem.keys()].filter((k) => !run.items.some((i) => i.label === k)),
  ];

  const drafts = order.map((item) =>
    draftRow(item, byItem.get(item) ?? [], base, run.startedAt),
  );
  if (!drafts.some((row) => row.hung !== null)) return null;

  const pulledRates = drafts
    .filter((row) => row.status === 'pulled' && row.ratePerDay !== null)
    .map((row) => row.ratePerDay as number);
  const batchRate = median(pulledRates);

  const rows = drafts.map((row) => estimate(row, batchRate, run.startedAt));

  const units = new Set(rows.filter((r) => r.hung !== null).map((r) => r.unit));
  const unit = units.size === 1 ? ([...units][0] ?? 'g') : '';
  const hungTotal =
    units.size === 1
      ? rows.reduce((sum, row) => sum + (row.hung ?? 0), 0)
      : null;

  const pulledLosses = rows
    .filter((row) => row.status === 'pulled' && row.lossPercent !== null)
    .map((row) => row.lossPercent as number);

  return {
    slug: run.slug,
    title: run.title,
    startedAt: run.startedAt,
    settings: base,
    rows,
    unit,
    hungTotal,
    pulled: rows.filter((row) => row.status === 'pulled').length,
    meanPulledLoss:
      pulledLosses.length > 0
        ? pulledLosses.reduce((a, b) => a + b, 0) / pulledLosses.length
        : null,
    batchRate,
  };
}

/* ── One piece ─────────────────────────────────────────────────────────── */

function draftRow(
  item: string,
  observations: Observation[],
  base: PullSettings,
  startedAt: string | null,
): PieceRow & { settings: PullSettings } {
  const settings = settingsFrom(observations, base);

  const hungReading = first(observations, HUNG_METRICS);
  let hung = hungReading?.value ?? null;
  let unit = hungReading?.unit ?? 'g';
  if (hung === null) {
    const gross = first(observations, ['gross_weight']);
    if (gross?.value != null) {
      hung = gross.value - (settings.hook ?? 0);
      unit = gross.unit ?? 'g';
    }
  }

  const final = latest(observations, ['final_weight']);
  const reading = final ?? latest(observations, READING_METRICS);
  const value = reading?.value ?? null;

  const lossPercent =
    hung !== null && hung > 0 && value !== null
      ? ((hung - value) / hung) * 100
      : null;

  const recordedDays = first(observations, ['days_to_cut'])?.value ?? null;
  const days =
    final && recordedDays !== null
      ? recordedDays
      : daysBetween(startedAt, reading?.recordedAt ?? null);

  const ratePerDay =
    lossPercent !== null && days !== null && days > 0
      ? lossPercent / days
      : null;

  const status: PieceStatus = final
    ? 'pulled'
    : lossPercent !== null &&
        settings.minLoss !== null &&
        lossPercent >= settings.minLoss
      ? 'ready'
      : 'hanging';

  return {
    item,
    unit,
    hung,
    latest: value,
    latestAt: reading?.recordedAt ?? null,
    lossPercent,
    status,
    days,
    ratePerDay,
    pullAt: pullAt(hung, settings),
    estimate: null,
    estimateBasis: null,
    settings,
  };
}

function estimate(
  draft: PieceRow & { settings: PullSettings },
  batchRate: number | null,
  startedAt: string | null,
): PieceRow {
  const { settings, ...row } = draft;
  if (row.status !== 'hanging' || settings.minLoss === null || !startedAt) {
    return row;
  }

  /* The piece's own rate needs a reading taken while it hangs. A piece with
     only its hung weight has no rate of its own and borrows the batch's. */
  const own = row.latest !== null && row.latestAt ? row.ratePerDay : null;
  const rate = own ?? batchRate;
  if (rate === null || rate <= 0) return row;

  /* Rounded UP, and never on or before the last reading. Meat dries
     fastest at the start and slows as the surface sets, so a straight line
     from the rate so far is early, never late. */
  let days = Math.ceil(settings.minLoss / rate);
  const readingDay =
    row.latestAt !== null ? daysBetween(startedAt, row.latestAt) : null;
  if (readingDay !== null && days <= readingDay) days = readingDay + 1;

  return {
    ...row,
    estimate: addDays(startedAt, days),
    estimateBasis: own !== null ? 'piece' : 'batch',
  };
}

function pullAt(
  hung: number | null,
  settings: PullSettings,
): PieceRow['pullAt'] {
  if (hung === null || settings.minLoss === null) return null;
  const hook = settings.hook ?? 0;
  const at = (loss: number) => Math.round(hung * (1 - loss / 100) + hook);
  return {
    min: at(settings.minLoss),
    max:
      settings.maxLoss !== null && settings.maxLoss !== settings.minLoss
        ? at(settings.maxLoss)
        : null,
  };
}

/* ── Settings ──────────────────────────────────────────────────────────── */

function settingsFrom(
  observations: Observation[],
  fallback: PullSettings,
): PullSettings {
  const value = (metric: string) =>
    latest(observations, [metric])?.value ?? null;

  const single = value('target_loss_percent');
  const min = value('target_loss_min_percent') ?? single;
  const max = value('target_loss_max_percent') ?? single;

  return {
    minLoss: min ?? fallback.minLoss,
    maxLoss: max ?? (min !== null ? min : fallback.maxLoss),
    hook: value('hook_weight') ?? fallback.hook,
  };
}

/* ── Small helpers ─────────────────────────────────────────────────────── */

function first(
  observations: Observation[],
  metrics: readonly string[],
): Observation | null {
  for (const metric of metrics) {
    const found = observations.find(
      (o) => o.metric === metric && o.value !== null,
    );
    if (found) return found;
  }
  return null;
}

/** The newest reading across these metrics, by `recordedAt`. */
function latest(
  observations: Observation[],
  metrics: readonly string[],
): Observation | null {
  let best: Observation | null = null;
  for (const o of observations) {
    if (!metrics.includes(o.metric) || o.value === null) continue;
    if (best === null || (o.recordedAt ?? '') >= (best.recordedAt ?? '')) {
      best = o;
    }
  }
  return best;
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? (sorted[mid] as number)
    : ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2;
}

const DAY = 86_400_000;

function parseDate(value: string): number | null {
  const time = Date.parse(`${value.slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(time) ? null : time;
}

function daysBetween(from: string | null, to: string | null): number | null {
  if (!from || !to) return null;
  const a = parseDate(from);
  const b = parseDate(to);
  if (a === null || b === null) return null;
  return Math.round((b - a) / DAY);
}

function addDays(from: string, days: number): string | null {
  const start = parseDate(from);
  if (start === null) return null;
  return new Date(start + days * DAY).toISOString().slice(0, 10);
}
