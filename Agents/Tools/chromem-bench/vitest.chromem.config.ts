/**
 * Vitest config for the chromem-bench harnesses.
 *
 * It mirrors Agents/Tools/ltm-eval/vitest.ltm.config.ts (same plugin, alias, setupFiles) with `root` pinned to the
 * repo root so the `src` modules resolve, and `include` narrowed to the chromem-bench harness files.
 * `pnpm test` never collects `*.harness.ts`. `silent` and `onConsoleLog` discard worker output; each harness writes its
 * own report to CHROMEM_OUT only.
 *
 * Run one harness file at a time from the repo root:
 *   node node_modules/vitest/vitest.mjs run --config Agents/Tools/chromem-bench/vitest.chromem.config.ts Agents/Tools/chromem-bench/bench.harness.ts
 */
import { fileURLToPath } from 'node:url'
import { svelte } from '@sveltejs/vite-plugin-svelte'
import { defineConfig } from 'vitest/config'

// Agents/Tools/chromem-bench/vitest.chromem.config.ts -> repo root is three levels up.
const REPO_ROOT = fileURLToPath(new URL('../../../', import.meta.url))

export default defineConfig({
    root: REPO_ROOT,
    plugins: [svelte()],
    resolve: {
        alias: {
            src: '/src',
        },
        conditions: ['browser'],
    },
    test: {
        environment: 'happy-dom',
        setupFiles: ['vitest.setup.ts'],
        include: ['Agents/Tools/chromem-bench/*.harness.ts'],
        silent: true,
        onConsoleLog: () => false,
    },
})
