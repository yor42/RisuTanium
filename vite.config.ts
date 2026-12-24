import { defineConfig } from "vite";
import { svelte, vitePreprocess } from "@sveltejs/vite-plugin-svelte";
import wasm from "vite-plugin-wasm";
import strip from '@rollup/plugin-strip';
import tailwindcss from '@tailwindcss/vite'
import { svelteProxyPatch } from './patches/svelte-5.61.1/plugin.mjs'
import { nodeDevPlugin } from './util/devServerNode.mjs'
import { moduleTimingEnabled, moduleTimingPlugin } from './util/moduleTimingPlugin.mjs'
import { thirdPartyNoticesPlugin } from './util/thirdPartyNoticesPlugin.mjs'
// https://vitejs.dev/config/
export default defineConfig(({command, mode}) => {
  return {
    plugins: [
      svelteProxyPatch(),
      svelte({
        preprocess: vitePreprocess(),
        onwarn: (warning, handler) => {
          // disable a11y warnings
          if (warning.code.startsWith("a11y-")) return;
          handler(warning);
        },
        compilerOptions: {
          experimental: {
            // On, as upstream: vitest matches so tests run the shipped scheduler.
            async: true
          }
        }
      }),
      tailwindcss(),
      wasm(),
      // Emits THIRD_PARTY_NOTICES.md and RAPIDCBS-LICENSE.txt to the dist root; the build fails when a source file is missing.
      thirdPartyNoticesPlugin(),
      // Set only by `pnpm dev:server` (util/devServer.mjs); plain `pnpm dev`, which Tauri runs, is unchanged.
      process.env.RISU_DEV_NODE_TARGET ? nodeDevPlugin(process.env.RISU_DEV_NODE_TARGET) : null,
      // Per-module top-level timing, measurement build only (Agents/Tools/module-timing-measure.md).
      moduleTimingEnabled(command, process.env) ? moduleTimingPlugin(process.cwd()) : null,
      command === 'build' ? strip({
        include: '**/*.(mjs|js|svelte|ts)'
      }) : null
    ],

    // Vite options tailored for Tauri development and only applied in `tauri dev` or `tauri build`
    // prevent vite from obscuring rust errors
    clearScreen: false,
    // tauri expects a fixed port, fail if that port is not available
    server: {
      host: '0.0.0.0', // listen on all addresses
      port: 5174,
      strictPort: true,
      // hmr: false,
    },
    // to make use of `TAURI_ENV_DEBUG` and other env variables
    // https://v2.tauri.app/reference/environment-variables/
    envPrefix: ["VITE_", "TAURI_"],
    build: {
      target:'baseline-widely-available',
      // don't minify for debug builds
      minify: process.env.TAURI_ENV_DEBUG === 'true' ? false : 'oxc',
      // produce sourcemaps for debug builds
      sourcemap: process.env.TAURI_ENV_DEBUG === 'true',
      chunkSizeWarningLimit: 2000,
    },
    
    optimizeDeps:{
      // 'svelte' stays out of the dev prebundle so the patched client runtime (patches/svelte-5.61.1) is the one served.
      exclude: [
        "@browsermt/bergamot-translator",
        "svelte"
      ],
      needsInterop:[
        "@mlc-ai/web-tokenizers"
      ]
    },

    resolve:{
      alias:{
        'src':'/src',
      }
    },
    worker: {
      format: 'es',
      // The tokenizer worker loads @dqbd/tiktoken, whose bundler build imports its wasm.
      plugins: () => [wasm()]
    }
}
});
