/**
 * Vitest config for the Hybrid recall bench. Mirrors Agents/Tools/ltm-eval/vitest.ltm.config.ts (same plugin, alias,
 * setupFiles) with `root` pinned to the repo root and `include` narrowed to this folder's harness. `pnpm test` never
 * collects `*.harness.ts`.
 *
 *   node node_modules/vitest/vitest.mjs run --config Agents/Tools/hybrid-recall-bench/vitest.hybrid.config.ts Agents/Tools/hybrid-recall-bench/bench.harness.ts
 */
import { fileURLToPath } from 'node:url'
import { svelte } from '@sveltejs/vite-plugin-svelte'
import { defineConfig } from 'vitest/config'

// Agents/Tools/hybrid-recall-bench/vitest.hybrid.config.ts -> repo root is three levels up.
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
        environment: 'node',
        setupFiles: ['vitest.setup.ts'],
        include: ['Agents/Tools/hybrid-recall-bench/*.harness.ts'],
        testTimeout: 3_600_000,
        hookTimeout: 600_000,
    },
})
