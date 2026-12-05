/**
 * Vitest config for the local-model runner only (`run.harness.ts`). Same alias and plugin as the repo config so the real
 * `src/ts/...` modules import; `root` is pinned to the repo root; the environment is `node` so `fetch` is Node's own
 * (happy-dom's fetch enforces browser CORS and would not reach a loopback server). The `.harness.ts` suffix keeps the
 * file out of `pnpm test`'s default glob; see Agents/Tools/README.md.
 *   npx vitest run --config Agents/Tools/local-model/vitest.config.ts
 */
import { fileURLToPath } from 'node:url'
import { svelte } from '@sveltejs/vite-plugin-svelte'
import { defineConfig } from 'vitest/config'

const REPO_ROOT = fileURLToPath(new URL('../../../', import.meta.url))

export default defineConfig({
    root: REPO_ROOT,
    plugins: [svelte()],
    resolve: {
        alias: { src: '/src' },
        conditions: ['browser'],
    },
    test: {
        environment: 'happy-dom',
        setupFiles: ['vitest.setup.ts'],
        include: ['Agents/Tools/local-model/run.harness.ts'],
        testTimeout: 600000,
        hookTimeout: 60000,
    },
})
