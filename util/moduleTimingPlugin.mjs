// Measurement-build-only bundler plugin: brackets every module's top-level body with User Timing entries so a
// profile or trace reads a per-module top-level time. Enabled by the same flag as the boot marks
// (`VITE_RISU_MEASURE=1`) and only for `vite build`; a normal or release build never loads it.
//
// The start mark is prepended and the measure appended to the module's own code, so the bundler keeps the module's
// statements in their original order: import hoisting, side-effect order and top-level await are untouched (an await
// between the two simply counts as wall-clock time of that module). Marked modules count as side-effecting, so a
// measurement bundle may retain modules a normal build tree-shakes; compare per-module times, not bundle size.

export const MODULE_TIMING_PREFIX = 'risu:mod:'

/** True only for a build with the measurement flag, the exact condition `MEASURE` folds on in a production bundle. */
export function moduleTimingEnabled(command, env) {
  return command === 'build' && env.VITE_RISU_MEASURE === '1'
}

const CODE_ID = /\.(?:[cm]?[jt]s|svelte)$/

export function moduleTimingPlugin(root) {
  const base = root.replaceAll('\\', '/').replace(/\/+$/, '') + '/'
  return {
    name: 'risu-module-timing',
    enforce: 'post',
    transform(code, id) {
      if (id.includes('\0') || id.includes('?') || !CODE_ID.test(id)) return null
      const normalized = id.replaceAll('\\', '/')
      const packageAt = normalized.lastIndexOf('/node_modules/')
      const short = packageAt >= 0 ? normalized.slice(packageAt + 1) : normalized.startsWith(base) ? normalized.slice(base.length) : normalized
      const label = JSON.stringify(short)
      const start = JSON.stringify(MODULE_TIMING_PREFIX + 'start:')
      const name = JSON.stringify(MODULE_TIMING_PREFIX)
      return {
        code: `performance.mark(${start}+${label});\n${code}\n;performance.measure(${name}+${label},${start}+${label});\n`,
        map: null,
      }
    },
  }
}
