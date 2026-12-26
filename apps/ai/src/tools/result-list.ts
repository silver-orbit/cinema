/** Enough for a whole day of the chain, small enough for the model to read. */
const MAX_RESULTS = 50;

type ResultListOptions<T> = {
  noun: string;
  /** What to count the matches by, such as their cinema. */
  groupsOf: (item: T) => string[];
};

/** The model counts badly, so the note does it. */
export function toResultList<T>(found: T[], { noun, groupsOf }: ResultListOptions<T>) {
  const items = found.slice(0, MAX_RESULTS);
  const total = `Total ${noun}: ${found.length} (${countGroups(found.flatMap(groupsOf))}).`;
  const isCut = items.length < found.length;
  return {
    items,
    note: isCut
      ? `${total} Only the first ${MAX_RESULTS} are listed, so say that and suggest a narrower question.`
      : total,
  };
}

function countGroups(groups: string[]): string {
  const counts = new Map<string, number>();
  for (const group of groups) counts.set(group, (counts.get(group) ?? 0) + 1);
  return [...counts]
    .sort(([, a], [, b]) => b - a)
    .map(([group, count]) => `${group} ${count}`)
    .join(', ');
}
