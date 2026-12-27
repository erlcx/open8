/** What calls in Liberty County are usually about, in the words dispatch uses. */
export const CALL_TYPES = [
  "Traffic stop",
  "Vehicle pursuit",
  "Foot pursuit",
  "Shots fired",
  "Person with a gun",
  "Robbery in progress",
  "Bank robbery",
  "Jewelry store robbery",
  "Burglary",
  "Assault",
  "Fight",
  "Stabbing",
  "Carjacking",
  "Stolen vehicle",
  "Hostage situation",
  "Officer needs help",
  "Domestic disturbance",
  "Suspicious person",
  "Suspicious vehicle",
  "Trespassing",
  "Noise complaint",
  "Reckless driver",
  "Collision",
  "Collision with injuries",
  "Hit and run",
  "Broken down vehicle",
  "Road blocked",
  "Escort",
  "Welfare check",
  "Medical emergency",
  "Unconscious person",
  "Structure fire",
  "Vehicle fire",
  "Brush fire",
  "Gas leak"
];

/** Types that fit what was typed, the ones already on the board first. */
export function suggestCallTypes(typed: string, inUse: string[], limit = 7): string[] {
  const query = typed.trim().toLowerCase();
  if (!query) return [];
  const byName = new Map<string, string>();
  for (const type of [...inUse, ...CALL_TYPES]) {
    const key = type.toLowerCase();
    if (!byName.has(key)) byName.set(key, type);
  }
  if (byName.has(query)) byName.delete(query);
  const rank = (name: string) =>
    name.startsWith(query) ? 0 : name.includes(` ${query}`) ? 1 : name.includes(query) ? 2 : 3;
  return [...byName]
    .map(([name, type]) => ({ type, rank: rank(name) }))
    .filter((entry) => entry.rank < 3)
    .sort((a, b) => a.rank - b.rank)
    .slice(0, limit)
    .map((entry) => entry.type);
}
