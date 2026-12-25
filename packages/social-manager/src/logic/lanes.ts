export interface Laid<T> {
  item: T;
  /** Which column of its group the item takes, from 0. */
  lane: number;
  /** How many columns its group is split into. */
  of: number;
}

/**
 * Posts that are close in time cannot be drawn on top of each other, so they
 * share the width of the day. Items closer than `span` minutes go side by
 * side; a run of such items forms a group that is split evenly.
 */
export function layOut<T>(items: readonly T[], minuteOf: (item: T) => number, span = 120): Laid<T>[] {
  const ordered = items.map((item, index) => ({ item, index, minute: minuteOf(item) })).sort((a, b) => a.minute - b.minute || a.index - b.index);
  const result: Laid<T>[] = [];
  let group: { laid: Laid<T>; minute: number }[] = [];
  let groupEnd = Number.NEGATIVE_INFINITY;
  const close = () => {
    const of = Math.max(1, ...group.map((entry) => entry.laid.lane + 1));
    for (const entry of group) entry.laid.of = of;
    group = [];
  };
  for (const { item, minute } of ordered) {
    if (group.length > 0 && minute >= groupEnd) close();
    const busy = new Set(group.filter((entry) => minute - entry.minute < span).map((entry) => entry.laid.lane));
    let lane = 0;
    while (busy.has(lane)) lane += 1;
    const laid: Laid<T> = { item, lane, of: 1 };
    group.push({ laid, minute });
    result.push(laid);
    groupEnd = Math.max(groupEnd, minute + span);
  }
  close();
  return result;
}
