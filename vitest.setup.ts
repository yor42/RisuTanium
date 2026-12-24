import { vi } from 'vitest'

// Suppress warning
vi.mock(import('katex'), () => ({}))

// The app hands wasmoon its bundled glue.wasm URL. Under Vitest that URL is a
// dev-server path, which wasmoon's Node loader would read as a filesystem path,
// so point it at the installed file instead.
vi.mock('wasmoon/dist/glue.wasm?url', async () => {
  const { fileURLToPath } = await import('node:url')
  return { default: fileURLToPath(import.meta.resolve('wasmoon/dist/glue.wasm')) }
})

// A bundled built-in archive's URL is a dev-server path (`/src/...`) under Vitest, which no Node fetch can read. Read those
// from the checkout; any other URL (a `data:` URL a test supplies) goes to the real reader.
vi.mock('./src/ts/themePack/bundledArchive', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./src/ts/themePack/bundledArchive')>()
  return {
    ...actual,
    readBundledArchive: async (url: string): Promise<Uint8Array | null> => {
      if (!url.startsWith('/src/')) {
        return actual.readBundledArchive(url)
      }
      const { readFile } = await import('node:fs/promises')
      const { fileURLToPath } = await import('node:url')
      const { dirname, resolve } = await import('node:path')
      try {
        return new Uint8Array(await readFile(resolve(dirname(fileURLToPath(import.meta.url)), `.${url}`)))
      } catch {
        return null
      }
    },
  }
})

// Boot starts the engine with no source, which fetches the app's own wasm asset; under Vitest that fetch fails and logs after the
// test file's environment closes. A call with no source resolves false without a fetch (every parse renders with the legacy
// parser); a test that passes wasm bytes gets the real init.
vi.mock('./src/ts/parser/rapidcbs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./src/ts/parser/rapidcbs')>()
  return {
    ...actual,
    initRapidCBS: (source?: Parameters<typeof actual.initRapidCBS>[0]) => source === undefined ? Promise.resolve(false) : actual.initRapidCBS(source),
  }
})

// Tests that mount Svelte transitions rely on `Element.prototype.animate` being
// absent: components feature-detect it and collapse their transition to zero
// duration, which finishes synchronously. happy-dom's own Animation never
// completes outros on the test clock, so an element with an outro would stay in
// the DOM and cancelled animations surface as unhandled rejections. Removing it
// keeps the WAAPI-less environment that those components and tests assume.
// Svelte's own transition runtime still calls `element.animate` for a zero-duration outro, so it alone is given a
// completed no-op animation: the property reads as absent to every other caller, and a call with a non-zero duration
// fails as it does without the API. A test that assigns or deletes the property replaces this accessor.
if (typeof Element !== 'undefined') {
  const svelteCaller = /svelte\/src\/internal\/client\/dom\/elements\/transitions/
  const zeroDurationAnimate = (_keyframes: unknown, options?: { duration?: number }) => {
    if (options?.duration !== 0) {
      throw new TypeError('element.animate is not a function')
    }
    return { cancel() {}, finish() {}, onfinish: null, playState: 'finished' }
  }
  Object.defineProperty(Element.prototype, 'animate', {
    configurable: true,
    get() {
      return svelteCaller.test(new Error().stack ?? '') ? zeroDurationAnimate : undefined
    },
    set(value: unknown) {
      Object.defineProperty(Element.prototype, 'animate', { configurable: true, writable: true, value })
    },
  })
}

// jsdom has no matchMedia (happy-dom does), and platform.ts calls it at import
// time. The sanitizer test files run under jsdom, so give them the same
// "nothing matches" answer happy-dom returns.
if (typeof window !== 'undefined' && typeof window.matchMedia !== 'function') {
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  })) as typeof window.matchMedia
}

// Node 25+ ships its own `localStorage` global. Without `--localstorage-file` it reads as undefined (with a warning), and
// that getter shadows the one happy-dom would install, so modules that read `localStorage` at import time throw. Give the
// test page happy-dom's own storage whenever the host leaves the global empty; a host that provides one is left alone.
if (typeof globalThis.localStorage === 'undefined') {
  const { Window } = await import('happy-dom')
  Object.defineProperty(globalThis, 'localStorage', { value: new Window().localStorage, configurable: true, writable: true })
}

vi.stubGlobal('safeStructuredClone', (v: unknown) => JSON.parse(JSON.stringify(v)))

// Locale tables are lazy chunks in the app; tests call the synchronous `changeLanguage`, so every table is loaded
// up front. Tests of the loader itself reset modules and import `src/lang` fresh.
const { loadLocale } = await import('./src/lang')
await Promise.all(['cn', 'de', 'ko', 'vi', 'zh-Hant', 'es', 'ja'].map((code) => loadLocale(code)))
