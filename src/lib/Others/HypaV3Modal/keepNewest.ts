import type { SerializableSummary } from "src/ts/process/memory/hypav3";

/** What "keep the newest N plus starred" would do to a summary list (oldest first, as stored). */
export interface KeepNewestPlan {
  /** Summaries that stay, in stored order. */
  keep: SerializableSummary[];
  removedCount: number;
  /** Starred summaries kept although they are older than the newest N. */
  starredOutsideNewest: number;
}

/** The summaries must be in stored order, oldest first; the newest N are the last N. */
export function planKeepNewest(
  summaries: readonly SerializableSummary[],
  newestCount: number
): KeepNewestPlan {
  const firstNewest = Math.max(0, summaries.length - newestCount);
  const keep: SerializableSummary[] = [];
  let starredOutsideNewest = 0;

  summaries.forEach((summary, index) => {
    if (index >= firstNewest) {
      keep.push(summary);
    } else if (summary.isImportant) {
      keep.push(summary);
      starredOutsideNewest++;
    }
  });

  return {
    keep,
    removedCount: summaries.length - keep.length,
    starredOutsideNewest,
  };
}

/** `null` when the text is not a whole number of at least 1. */
export function parseKeepCount(text: string): number | null {
  const trimmed = text.trim();

  if (!/^\d{1,9}$/.test(trimmed)) return null;

  const count = Number(trimmed);

  return count >= 1 ? count : null;
}

interface SummaryHolder {
  summaries: SerializableSummary[];
}

/** What one keep-newest run changed; it offers Undo only while nothing else has changed the list. */
export interface KeepNewestRecord {
  holder: SummaryHolder;
  before: SerializableSummary[];
  after: SerializableSummary[];
}

/** Replaces the list with the plan's keep set. Returns `null` when the plan removes nothing. */
export function applyKeepNewest(
  holder: SummaryHolder,
  plan: KeepNewestPlan
): KeepNewestRecord | null {
  if (plan.removedCount === 0) return null;

  const before = [...holder.summaries];
  holder.summaries = [...plan.keep];

  return { holder, before, after: [...holder.summaries] };
}

/**
 * Puts the removed summaries back. Refuses (returns false) when the list is no longer exactly what the run
 * left: any later add, delete, reorder or replacement of the data object makes the old positions untrustworthy.
 */
export function undoKeepNewest(
  record: KeepNewestRecord,
  currentHolder: SummaryHolder | null
): boolean {
  if (currentHolder !== record.holder) return false;

  const current = currentHolder.summaries;

  if (
    current.length !== record.after.length ||
    current.some((summary, index) => summary !== record.after[index])
  ) {
    return false;
  }

  currentHolder.summaries = [...record.before];

  return true;
}
