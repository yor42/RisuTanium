// @vitest-environment jsdom
/**
 * Language-module loading inside the fence pass and the legacy placeholder pass, with
 * the REAL `ParseMarkdown`, `trimMarkdown` and highlight.js. The lua language module
 * is a stand-in whose load fails; rust and yaml are never loaded by anything else in
 * this file, so their first load happens inside the concurrent renders below.
 *
 * Sanitized-markup assertions run under jsdom with the real DOMPurify (MC-239).
 * Class legend: `reproducer` fails on the unfixed renderer for the stated defect;
 * `guard` passes before and after.
 */
import { beforeAll, describe, expect, test, vi } from 'vitest'
import { COLD_TRANSFORM_HOOK_MS } from '../../tests/coldTransform.test-helpers'

vi.mock('src/ts/stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    const state = { db: { characters: [], hideAllImages: false } as Record<string, unknown> }
    return {
        DBState: state,
        selIdState: { selId: -1 },
        selectedCharID: writable(-1),
        ReloadGUIPointer: writable(0),
        ReloadChatPointer: writable({}),
    }
})

vi.mock('src/ts/globalApi.svelte', () => ({
    aiWatermarkingLawApplies: () => false,
    getFileSrc: async () => '',
    readImage: vi.fn(),
    saveAsset: vi.fn(),
}))

vi.mock('src/ts/process/modules', () => ({
    getModuleAssets: () => [],
    getModuleRegexScripts: () => [],
    getModuleLorebooks: () => [],
    getModules: () => [],
    moduleUpdate: () => {},
}))

vi.mock('src/ts/process/files/inlays', () => ({ getInlayRender: vi.fn(async () => null) }))

// A language module that cannot be loaded: the dynamic import rejects.
vi.mock('highlight.js/lib/languages/lua', () => {
    throw new Error('language module unavailable')
})

let parser: typeof import('../parser.svelte')

// The parser's graph is slow to transform cold; this hook pays that before any test starts.
beforeAll(async () => {
    parser = await import('../parser.svelte')
}, COLD_TRANSFORM_HOOK_MS)

function fragment(html: string): DocumentFragment {
    const template = document.createElement('template')
    template.innerHTML = html
    return template.content
}

function host(html: string): HTMLElement {
    const element = document.createElement('div')
    element.innerHTML = html
    return element
}

async function render(source: string) {
    const notrim = await parser.ParseMarkdown(source, null, 'notrim')
    // The internal fence markers are consumed before the string is returned.
    expect(notrim).not.toContain('risu-fence-start:')
    expect(notrim).not.toContain('risu-fence-end:')
    return { notrim, sanitized: parser.trimMarkdown(notrim) }
}

describe('a language module that fails to load', () => {
    test('T-F1 reproducer: a lua fence with an img body shows escaped code, not the raw body', async () => {
        const rendered = await render('```lua\n<img src=https://a.invalid/f1>\n```\n')
        expect(fragment(rendered.notrim).querySelector('img'), 'notrim').toBeNull()
        expect(host(rendered.sanitized).querySelector('img'), 'sanitized').toBeNull()
        expect(host(rendered.sanitized).querySelector('pre code')?.textContent).toContain('<img src=https://a.invalid/f1>')
    })

    test('T-F2 reproducer: a typed lua placeholder with an img body renders the plain escaped block', async () => {
        const rendered = await render('<pre-hljs-placeholder lang="lua"><img src=https://a.invalid/f></pre-hljs-placeholder>')
        expect(rendered.notrim).toContain('<pre><code>&lt;img src=https://a.invalid/f&gt;</code></pre>')
        expect(fragment(rendered.notrim).querySelector('img'), 'notrim').toBeNull()
        expect(host(rendered.sanitized).querySelector('img'), 'sanitized').toBeNull()
    })
})

describe('concurrent renders', () => {
    test('T-K1 guard: two renders that load different languages each keep their own language and code', async () => {
        const [rust, yaml] = await Promise.all([
            render('```rust\nfn unique_rust_body() {}\n```\n'),
            render('```yaml\nunique_yaml_key: 1\n```\n'),
        ])
        expect(rust.notrim).toContain('x-hl-lang="rs"')
        expect(rust.notrim).not.toContain('x-hl-lang="yml"')
        expect(rust.notrim).toContain('unique_rust_body')
        expect(rust.notrim).not.toContain('unique_yaml_key')
        expect(yaml.notrim).toContain('x-hl-lang="yml"')
        expect(yaml.notrim).not.toContain('x-hl-lang="rs"')
        expect(yaml.notrim).toContain('unique_yaml_key')
        expect(yaml.notrim).not.toContain('unique_rust_body')
    })

    test('T-K2 guard: concurrent renders with several fences each keep their own codes in order', async () => {
        // Each render awaits a first-time language module load between its fences, so any
        // capture state shared across calls would be overwritten by the other render.
        const sourceA = [
            '```python\nunique_a_python = 1\n```',
            '```dart\nunique_a_dart() {}\n```',
            '```java\nunique_a_java();\n```',
        ].join('\n\ntext a\n\n') + '\n'
        const sourceB = [
            '```css\n.unique_b_css { color: red }\n```',
            '```typescript\nconst unique_b_ts = 2\n```',
            '```cpp\nint unique_b_cpp;\n```',
        ].join('\n\ntext b\n\n') + '\n'
        const [a, b] = await Promise.all([render(sourceA), render(sourceB)])
        const codesOf = (html: string) => Array.from(host(html).querySelectorAll('pre code')).map((el) => el.textContent ?? '')
        const codesA = codesOf(a.notrim)
        const codesB = codesOf(b.notrim)
        expect(codesA.length).toBe(3)
        expect(codesB.length).toBe(3)
        expect(codesA[0]).toContain('unique_a_python')
        expect(codesA[1]).toContain('unique_a_dart')
        expect(codesA[2]).toContain('unique_a_java')
        expect(codesB[0]).toContain('unique_b_css')
        expect(codesB[1]).toContain('unique_b_ts')
        expect(codesB[2]).toContain('unique_b_cpp')
        expect(a.notrim).not.toContain('unique_b_')
        expect(b.notrim).not.toContain('unique_a_')
        expect(a.notrim).toContain('x-hl-lang="py"')
        expect(b.notrim).toContain('x-hl-lang="ts"')
    })
})
