export interface Laid<T> {
  item: T;
  /** Which column of its group the item takes, from 0. */
  lane: number;
  /** How many columns its group is split into. */
  of: number;
  /** True when its group also has items folded away, whose mark needs a little room beside it. */
  tight?: boolean;
}

/** Items that found no room to be drawn, and the minute of the first of them, where their mark stands. */
export interface Folded<T> {
  items: T[];
  minute: number;
}

/**
 * Posts that are close in time cannot be drawn on top of each other, so they
 * share the width of the day. Items closer than `span` minutes go side by
 * side; a run of such items forms a group that is split evenly.
 *
 * No more than `most` stand side by side. What finds no room is folded into
 * a mark, one for each stretch of `span` minutes. An item that `keep` names
 * takes its place first, so it is never the one folded away.
 */
export function layOutFolded<T>(items: readonly T[], minuteOf: (item: T) => number, keep: (item: T) => boolean = () => false, most = 2, span = 120): { laid: Laid<T>[]; folded: Folded<T>[] } {
  const ordered = items.map((item, index) => ({ item, index, minute: minuteOf(item), lane: -1 })).sort((a, b) => a.minute - b.minute || a.index - b.index);
  const laid: Laid<T>[] = [];
  const folded: Folded<T>[] = [];
  for (let from = 0, to = 1; from < ordered.length; from = to, to += 1) {
    while (to < ordered.length && (ordered[to]?.minute ?? 0) - (ordered[to - 1]?.minute ?? 0) < span) to += 1;
    const group = ordered.slice(from, to);
    const placed: typeof group = [];
    for (const entry of [...group.filter((one) => keep(one.item)), ...group.filter((one) => !keep(one.item))]) {
      const busy = new Set(placed.filter((other) => Math.abs(entry.minute - other.minute) < span).map((other) => other.lane));
      let lane = 0;
      while (busy.has(lane)) lane += 1;
      if (lane >= most) continue;
      entry.lane = lane;
      placed.push(entry);
    }
    const of = Math.max(1, ...placed.map((entry) => entry.lane + 1));
    const tight = placed.length < group.length;
    let mark: Folded<T> | undefined;
    for (const entry of group) {
      if (entry.lane >= 0) laid.push(tight ? { item: entry.item, lane: entry.lane, of, tight } : { item: entry.item, lane: entry.lane, of });
      else if (mark && entry.minute - mark.minute < span) mark.items.push(entry.item);
      else folded.push((mark = { items: [entry.item], minute: entry.minute }));
    }
  }
  return { laid, folded };
}

/** As `layOutFolded`, with every item drawn however many stand side by side. */
export function layOut<T>(items: readonly T[], minuteOf: (item: T) => number, span = 120): Laid<T>[] {
  return layOutFolded(items, minuteOf, undefined, Number.POSITIVE_INFINITY, span).laid;
}
