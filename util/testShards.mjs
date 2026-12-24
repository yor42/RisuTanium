// The split of test files across CI shards. Every shard job computes the whole split from the same file list and the same
// timing list and takes its own part, so it must depend on nothing but those two inputs.

// Seconds a file costs beyond its test time (import, environment and setup). A file the timing list does not name weighs
// only this, so a new or renamed file needs no entry.
export const FILE_OVERHEAD_SECONDS = 1.5

// Code-unit order, the same on every machine and locale.
const byCodeUnit = (a, b) => (a < b ? -1 : a > b ? 1 : 0)

/**
 * Longest first, each into the lightest shard so far. Every path lands in exactly one of the returned shards.
 * @param {string[]} paths repository-relative, forward slashes, no duplicates
 * @param {number} count
 * @param {Record<string, number>} timings test seconds by path
 * @returns {string[][]}
 */
export function splitIntoShards(paths, count, timings) {
  const weight = (path) => FILE_OVERHEAD_SECONDS + (Object.hasOwn(timings, path) ? timings[path] : 0)
  const shards = Array.from({ length: count }, () => [])
  const load = new Array(count).fill(0)
  for (const path of [...paths].sort((a, b) => weight(b) - weight(a) || byCodeUnit(a, b))) {
    const lightest = load.indexOf(Math.min(...load))
    shards[lightest].push(path)
    load[lightest] += weight(path)
  }
  return shards
}
