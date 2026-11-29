/**
 * Vitest config for the group-eval harness: the same plugin, alias and setup file as the chromem-bench config, with
 * `root` pinned to the repository root so the `src` modules resolve. Run one harness file at a time from the root:
 *   node node_modules/vitest/vitest.mjs run --config Agents/Tools/group-eval/vitest.group.config.ts Agents/Tools/group-eval/group.harness.ts
 */
import { fileURLToPath } from 'node:url'
import { svelte } from '@sveltejs/vite-plugin-svelte'
import { defineConfig } from 'vitest/config'

const REPO_ROOT = fileURLToPath(new URL('../../../', import.meta.url))

export default defineConfig({
    root: REPO_ROOT,
    plugins: [svelte()],
    resolve: { alias: { src: '/src' }, conditions: ['browser'] },
    test: {
        environment: 'happy-dom',
        setupFiles: ['vitest.setup.ts'],
        include: ['Agents/Tools/group-eval/*.harness.ts'],
        silent: true,
        onConsoleLog: () => false,
    },
})
