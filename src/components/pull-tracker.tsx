/**
 * The pull tracker — the Batches panel of a recipe that dries to a target
 * weight loss.
 *
 * It answers the three questions a cook has at the drying box: what did
 * each piece weigh when it went up, what must the scale read to take it
 * down, and when will that be. `src/lib/pull-tracker.ts` reads the answers
 * out of the run's observations; this file only draws them.
 *
 * THE TABLE IS THE ROLES PATTERN FROM THE BATCH LOG, NOT A `<table>`. The
 * per-piece record on `/batch-logs/[log]` folds each row into a label over
 * a figure below `shell:`, and `display: flex` on a `<tr>` strips a real
 * table of its semantics. `batch-log-detail.tsx` states the reasoning at
 * length; this is the same construct with fixed columns.
 *
 * A Server Component. Nothing here moves, so nothing here needs the client.
 */

import Link from 'next/link';
import type { ReactNode } from 'react';

import { PROSE_LINK } from '@/components/f/button';
import { citationDate } from '@/components/f/citation';
import { Stat } from '@/components/f/stat';
import type { PieceRow, RunTracker } from '@/lib/pull-tracker';
import { cn } from '@/lib/utils';

const HEAD_RULE =
  '[border-style:solid] [border-width:0px_0px_1px_0px] border-b-hair';
const ROW_RULE =
  '[border-style:solid] [border-width:0px_0px_1px_0px] border-b-hair-2';

const HEAD_CELL = 'text-09 font-mono tracking-label uppercase text-ink-3';
const FIGURE =
  'text-12 font-mono tabular-nums whitespace-nowrap text-ink shell:text-13';

const NO_COL = 'w-6 shrink-0 shell:w-8';
const VALUE_COL = 'shell:w-16 shell:shrink-0 shell:text-right';
const PULL_COL = 'shell:w-24 shell:shrink-0 shell:text-right';
const STATUS_COL =
  'basis-full shell:basis-auto shell:min-w-0 shell:flex-1 shell:text-right';

export function PullTracker({
  run,
  href,
}: {
  run: RunTracker;
  /** The run's own batch log page. */
  href: string;
}) {
  const { settings, unit } = run;
  const hanging = run.rows.length - run.pulled;
  const hasPull = run.rows.some((row) => row.pullAt !== null);

  const target =
    settings.minLoss !== null
      ? settings.maxLoss !== null && settings.maxLoss !== settings.minLoss
        ? `${fmt(settings.minLoss)}–${fmt(settings.maxLoss)}%`
        : `${fmt(settings.minLoss)}%`
      : null;

  const next = run.rows
    .map((row) => row.estimate)
    .filter((date): date is string => date !== null)
    .sort()[0];

  return (
    <div className="flex w-full min-w-0 flex-col items-start gap-5">
      <div className="flex w-full flex-row flex-wrap items-start gap-x-6 gap-y-4">
        {run.hungTotal !== null ? (
          <Stat
            size="md"
            sizeNarrow="sm"
            label="Hung"
            value={mass(run.hungTotal, unit)}
          />
        ) : null}
        <Stat
          size="md"
          sizeNarrow="sm"
          label="Pulled"
          value={`${run.pulled} of ${run.rows.length}`}
        />
        {target ? (
          <Stat size="md" sizeNarrow="sm" label="Target" value={target} />
        ) : null}
        {run.meanPulledLoss !== null ? (
          <Stat
            size="md"
            sizeNarrow="sm"
            label="Mean loss"
            value={`${fmt(run.meanPulledLoss)}%`}
          />
        ) : null}
        {run.batchRate !== null ? (
          <Stat
            size="md"
            sizeNarrow="sm"
            label="Rate"
            value={`${fmt(run.batchRate)}%/d`}
          />
        ) : null}
        {hanging > 0 && next ? (
          <Stat
            size="md"
            sizeNarrow="sm"
            label="Next pull"
            value={`≈ ${shortDate(next)}`}
          />
        ) : null}
      </div>

      <div className="w-full">
        <div
          role="table"
          aria-label={`Pull record for ${run.title}`}
          data-pull-tracker={run.slug}
          className="flex w-full flex-col items-start gap-0"
        >
          <div role="rowgroup" className="flex w-full flex-col gap-0">
            <div
              role="row"
              className={cn(
                'hidden shell:flex shell:w-full shell:flex-row shell:items-end shell:gap-2 shell:pb-2.5',
                HEAD_RULE,
              )}
            >
              <span role="columnheader" className={cn(HEAD_CELL, NO_COL)}>
                No.
              </span>{' '}
              <span role="columnheader" className={cn(HEAD_CELL, VALUE_COL)}>
                Hung {unit}
              </span>{' '}
              <span role="columnheader" className={cn(HEAD_CELL, VALUE_COL)}>
                Latest {unit}
              </span>{' '}
              <span role="columnheader" className={cn(HEAD_CELL, VALUE_COL)}>
                Loss
              </span>{' '}
              {hasPull ? (
                <>
                  <span role="columnheader" className={cn(HEAD_CELL, PULL_COL)}>
                    Pull at {unit}
                  </span>{' '}
                </>
              ) : null}
              <span role="columnheader" className={cn(HEAD_CELL, STATUS_COL)}>
                Status
              </span>
            </div>
          </div>

          <div role="rowgroup" className="flex w-full flex-col gap-0">
            {run.rows.map((row) => (
              <PieceLine key={row.item} row={row} hasPull={hasPull} />
            ))}
          </div>
        </div>
      </div>

      <p className="m-0 w-full text-13 leading-150 font-serif text-ink-3 italic">
        {settings.hook !== null
          ? `Pull weights include the ${fmt(settings.hook)} ${unit} hook. Read them straight off the scale. `
          : 'Pull weights are net weights. '}
        {hasPull &&
        settings.maxLoss !== null &&
        settings.maxLoss !== settings.minLoss
          ? 'The first weight is the lowest target loss and the second is the highest. '
          : ''}
        An estimate uses the drying rate of the piece, or the median rate of the
        pieces already pulled. It is a guide. Trust the scale.{' '}
        <Link href={href} className={PROSE_LINK}>
          Full batch log
        </Link>
      </p>
    </div>
  );
}

function PieceLine({ row, hasPull }: { row: PieceRow; hasPull: boolean }) {
  return (
    <div
      role="row"
      data-piece={row.item}
      data-status={row.status}
      className={cn(
        'flex w-full shrink-0 flex-row flex-wrap items-center gap-x-3 gap-y-2 pt-3 pb-3.5',
        'shell:flex-nowrap shell:gap-x-2 shell:gap-y-0 shell:py-2.5',
        ROW_RULE,
      )}
    >
      <span
        role="cell"
        className={cn('text-12 font-mono tabular-nums text-ink-3', NO_COL)}
      >
        {row.item}
      </span>{' '}
      <div className="flex min-w-0 flex-1 flex-row flex-wrap items-start gap-3 bg-desk px-3 py-2.5 shell:contents">
        <Cell label="Hung" className={VALUE_COL}>
          {row.hung !== null ? round(row.hung) : '—'}
        </Cell>{' '}
        <Cell label="Latest" className={VALUE_COL}>
          {row.latest !== null ? round(row.latest) : '—'}
        </Cell>{' '}
        <Cell label="Loss" className={VALUE_COL}>
          {row.lossPercent !== null ? `${fmt(row.lossPercent)}%` : '—'}
        </Cell>{' '}
        {hasPull ? (
          <>
            <Cell label="Pull at" className={PULL_COL}>
              {row.pullAt
                ? row.pullAt.max !== null
                  ? `${row.pullAt.min} → ${row.pullAt.max}`
                  : String(row.pullAt.min)
                : '—'}
            </Cell>{' '}
          </>
        ) : null}
        <Cell label="Status" className={STATUS_COL} wrap>
          <StatusText row={row} />
        </Cell>
      </div>
    </div>
  );
}

function Cell({
  label,
  className,
  wrap = false,
  children,
}: {
  label: string;
  className: string;
  /** The status is a phrase, not a figure, and may wrap on a phone. */
  wrap?: boolean;
  children: ReactNode;
}) {
  return (
    <span
      role="cell"
      className={cn(
        'flex min-w-0 flex-1 flex-col items-start gap-1',
        'shell:block shell:flex-none shell:grow-0',
        className,
      )}
    >
      <span aria-hidden="true" className={cn(HEAD_CELL, 'shell:hidden')}>
        {label}
      </span>{' '}
      <span className={cn(FIGURE, wrap ? 'whitespace-normal' : undefined)}>
        {children}
      </span>
    </span>
  );
}

function StatusText({ row }: { row: PieceRow }) {
  if (row.status === 'pulled') {
    return (
      <span className="text-ink-3">
        Pulled
        {row.days !== null ? ` · day ${row.days}` : ''}
        {row.latestAt ? ` · ${shortDate(row.latestAt)}` : ''}
      </span>
    );
  }
  if (row.status === 'ready') {
    return <span className="text-accent">Ready to pull</span>;
  }
  if (row.estimate) {
    return (
      <span>
        Hanging · ≈ {shortDate(row.estimate)}
        {row.estimateBasis === 'batch' ? ' (batch rate)' : ''}
      </span>
    );
  }
  return <span>Hanging</span>;
}

/* ── Formatting ────────────────────────────────────────────────────────── */

function fmt(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

function round(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

function mass(value: number, unit: string): string {
  if (unit === 'g' && value >= 1000) return `${(value / 1000).toFixed(2)} kg`;
  return unit ? `${round(value)} ${unit}` : round(value);
}

/** `2026-11-29` becomes `29 NOV`. The year is the run's, and it is above. */
function shortDate(value: string): string {
  return citationDate(value).split(' ').slice(0, 2).join(' ');
}
