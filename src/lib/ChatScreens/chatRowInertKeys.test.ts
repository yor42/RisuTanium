import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, test } from 'vitest'
import { INERT_SETTING_KEYS, LIVE_DISPLAY_KEYS, isChatRowInertKey, isChatRowLiveKey } from './chatRowInertKeys'

// Guards for the inert list: a key may sit in it only while nothing that runs when a chat row is created mentions
// it. The scan is a word-boundary text match over file text, comments and strings included, so an alias or a
// destructuring cannot hide a reader; an over-match only removes a key from the list. G1 scans the render path, G2 the
// whole source tree, G3 proves the scanners fail on synthetic violations, G4 pins the absence of dynamic db access.

const SRC = path.join(process.cwd(), 'src')

type Texts = ReadonlyMap<string, string>

const RENDER_DIRS: ReadonlyArray<{ dir: string, recursive: boolean }> = [
    { dir: 'lib/ChatScreens', recursive: false },
    { dir: 'lib/ChatShell', recursive: true },
    { dir: 'ts/parser', recursive: false },
    { dir: 'ts/chatShell', recursive: false },
    { dir: 'ts/gui', recursive: false },
    { dir: 'ts/themePack', recursive: false },
]
const RENDER_FILES = [
    'ts/process/scripts.ts', 'ts/process/displayParseOptions.ts', 'ts/process/chatOnScreen.svelte.ts',
    'ts/media/charImageLookups.ts', 'ts/translator/translator.ts', 'ts/storage/assetUrlGate.ts', 'ts/process/modules.ts',
    'ts/globalApi.svelte.ts', 'ts/stores.svelte.ts', 'ts/util.ts', 'ts/characters.ts', 'App.svelte', 'lib/UI/ownScheme.svelte.ts',
]
// Files that only run outside row creation.
const SAFE_READERS: readonly RegExp[] = [
    /^lib\/Setting\//, /^ts\/setting\//, /^ts\/settingsShell\//, /^ts\/drive\//, /^ts\/secretFields\.ts$/,
    /^ts\/connections\//, /^ts\/process\/request\//, /^ts\/process\/templates\//, /^ts\/process\/stPresetFormats\.ts$/,
    /^ts\/process\/models\//, /^ts\/model\//, /^ts\/usage\//, /^ts\/tokenizer\.ts$/, /^ts\/shareStrip\.ts$/,
    /^ts\/studio\/(edit|history)\//,
    // The approval judge route resolver reads connection and model keys when a judge call is made; it never runs in row creation (the render-path import check still guards it).
    /^ts\/process\/mcp\/approvalJudgeRoute\.ts$/,
    // The task preset connection and sampler editors and their format helpers read the global values as the starting point of a pin or sampler and when a task request is built; none runs in row creation (the render-path import check still guards them), and the same-named keys on a task preset are not the chat row's.
    /^lib\/Manager\/ManagerPreset(Connection|Samplers)\.svelte$/, /^ts\/process\/utility\/(presetConnection|taskPreset)\.ts$/,
    // The scheduled-run preparer reads claudeBatching once, when a due entry is prepared on the page, to refuse a schedule whose Anthropic request would be a batch request; it never runs in row creation (the render-path import check still guards it).
    /^ts\/process\/utility\/schedules\/schedulePrepare\.ts$/,
    // The bug-report settings export has a rule for every settings key and reads the values when its button is pressed; it never runs in row creation (the render-path import check still guards it).
    /^ts\/settingsReport\.ts$/,
    // Hybrid reads streamGeminiThoughts while a reply is sent, to judge whether it may be read aloud early; neither file runs in row creation (the render-path import check still guards them).
    /^ts\/process\/utility\/(typedThoughts|utilityConversation\.svelte)\.ts$/,
    // The streaming rule for replies with tools takes simplifiedToolUse as an argument when a Hybrid or Utility request is built; it never runs in row creation (the render-path import check still guards it).
    /^ts\/process\/utility\/turnScope\.ts$/,
    // Iris's settings suggestions and the settings read tool name reasoningEffort and verbosity when a tool call or a suggestion card is handled; none runs in row creation (the render-path import check still guards them).
    /^ts\/iris\/(irisOwnedKind|irisSettingText)\.ts$/, /^ts\/process\/mcp\/appdata\/appDataClient\.ts$/,
]
// Declarations, defaults, migrations and serialisation; the save-effect file is not exempt.
const DECLARATION_ONLY: readonly RegExp[] = [/^ts\/storage\/(?!.*dbChangeEffects)/]
const SELF = 'lib/ChatScreens/chatRowInertKeys.ts'
// The one handler-time exception: read only inside click handlers.
const HANDLER_TIME_KEY = 'clickToEdit'
const HANDLER_TIME_READERS = ['lib/ChatScreens/Chat.svelte', 'lib/ChatShell/ShellMessage.svelte']
const DISPLAY_KEYS = ['zoomsize', 'theme', 'iconsize', 'lineHeight', 'customQuotesData', 'guiHTML', 'language', 'customCSS', 'personas']
const RESOLVE_SUFFIXES = ['', '.ts', '.svelte.ts', '.svelte', '.js', '/index.ts', '/index.svelte.ts']

const isSource = (name: string) => /\.(ts|svelte|js)$/.test(name) && !/\.test\.|test-helpers|Harness|Stub|\.d\.ts$/.test(name)

function listFiles(root: string, dir: string, recursive: boolean, out: string[]): void {
    for (const entry of readdirSync(path.join(root, dir), { withFileTypes: true })) {
        const rel = dir + '/' + entry.name
        if (entry.isDirectory()) {
            if (recursive && entry.name !== 'tests' && entry.name !== '__tests__' && entry.name !== 'node_modules') {
                listFiles(root, rel, recursive, out)
            }
        }
        else if (isSource(entry.name)) {
            out.push(rel)
        }
    }
}

function loadSourceTexts(): Map<string, string> {
    const files: string[] = []
    const walk = (dir: string) => {
        for (const entry of readdirSync(path.join(SRC, dir), { withFileTypes: true })) {
            const rel = dir === '' ? entry.name : dir + '/' + entry.name
            if (entry.isDirectory()) {
                if (entry.name !== 'node_modules' && entry.name !== 'tests' && entry.name !== '__tests__' && rel !== 'lang') {
                    walk(rel)
                }
            }
            else if (isSource(entry.name)) {
                files.push(rel)
            }
        }
    }
    walk('')
    const texts = new Map<string, string>()
    for (const rel of files) {
        if (statSync(path.join(SRC, rel)).isFile()) {
            texts.set(rel, readFileSync(path.join(SRC, rel), 'utf8'))
        }
    }
    return texts
}

function renderSetOf(): string[] {
    const files: string[] = []
    for (const { dir, recursive } of RENDER_DIRS) {
        listFiles(SRC, dir, recursive, files)
    }
    return [...new Set([...files, ...RENDER_FILES])].filter((file) => file !== SELF)
}

const wordIn = (key: string, text: string) => new RegExp('\\b' + key + '\\b').test(text)

/** Render-path files that mention an inert key. `clickToEdit` may appear exactly once in each handler-time reader. */
export function renderPathViolations(keys: readonly string[], texts: Texts, render: readonly string[]): string[] {
    const found: string[] = []
    for (const key of keys) {
        for (const file of render) {
            const text = texts.get(file) ?? ''
            if (key === HANDLER_TIME_KEY && HANDLER_TIME_READERS.includes(file)) {
                const count = text.match(new RegExp('\\b' + key + '\\b', 'g'))?.length ?? 0
                if (count !== 1) {
                    found.push(key + '@' + file + ' x' + String(count))
                }
                continue
            }
            if (wordIn(key, text)) {
                found.push(key + '@' + file)
            }
        }
    }
    return found
}

/** The source files the render files import directly (depth one), resolved inside `texts`. */
export function directImports(render: readonly string[], texts: Texts): Set<string> {
    const imported = new Set<string>()
    const importRe = /(?:from\s*|import\s*\(\s*)['"]((?:\.|src\/)[^'"]+)['"]/g
    for (const file of render) {
        const text = texts.get(file)
        if (text === undefined) {
            continue
        }
        let match: RegExpExecArray | null
        importRe.lastIndex = 0
        while ((match = importRe.exec(text)) !== null) {
            const specifier = match[1]
            // The project's only alias maps `src/` to the source root that texts is keyed from.
            const base = specifier.startsWith('src/')
                ? path.posix.normalize(specifier.slice('src/'.length))
                : path.posix.normalize(path.posix.join(path.posix.dirname(file), specifier))
            const hit = RESOLVE_SUFFIXES.map((suffix) => base + suffix).find((candidate) => texts.has(candidate))
            if (hit !== undefined) {
                imported.add(hit)
            }
        }
    }
    return imported
}

/** Files that mention an inert key but are neither declaration-only nor a safe reader, or that the render path imports. */
export function readerViolations(keys: readonly string[], texts: Texts, render: readonly string[]): string[] {
    const renderSet = new Set(render)
    const imported = directImports(render, texts)
    const found: string[] = []
    for (const key of keys) {
        if (key === HANDLER_TIME_KEY) {
            continue
        }
        for (const [file, text] of texts) {
            if (file === SELF || !wordIn(key, text) || DECLARATION_ONLY.some((rule) => rule.test(file))) {
                continue
            }
            if (!SAFE_READERS.some((rule) => rule.test(file)) || renderSet.has(file) || imported.has(file)) {
                found.push(key + '@' + file)
            }
        }
    }
    return found
}

const ALL_KEYS: readonly string[] = INERT_SETTING_KEYS
const sourceTexts = loadSourceTexts()
const render = renderSetOf()

describe('the inert key list', () => {
    test('G0 the list holds unique keys, the 77 derived ones plus the handler-time clickToEdit, and answers by name', () => {
        expect(new Set(ALL_KEYS).size).toBe(ALL_KEYS.length)
        expect(ALL_KEYS.length).toBe(78)
        expect(isChatRowInertKey('ollamaModelName')).toBe(true)
        expect(isChatRowInertKey(HANDLER_TIME_KEY)).toBe(true)
        expect(isChatRowInertKey('zoomsize')).toBe(false)
        expect(isChatRowInertKey('notAKeyAtAll')).toBe(false)
    })

    test('G1 no inert key is mentioned in the render path (clickToEdit once in each click-handler reader)', () => {
        expect(render.length).toBeGreaterThanOrEqual(200)
        for (const required of ['lib/ChatScreens/Chat.svelte', 'lib/ChatScreens/ChatBody.svelte', 'lib/ChatScreens/Chats.svelte',
            'lib/ChatScreens/DefaultChatScreen.svelte', 'ts/parser/parser.svelte.ts', 'lib/ChatShell/ShellMessage.svelte']) {
            expect(render, required).toContain(required)
            expect(sourceTexts.has(required), required).toBe(true)
        }
        expect(renderPathViolations(ALL_KEYS, sourceTexts, render)).toEqual([])
    })

    test('G1b known display keys are not inert and every inert key is a Database key', () => {
        for (const key of DISPLAY_KEYS) {
            expect(isChatRowInertKey(key), key).toBe(false)
        }
        const databaseText = sourceTexts.get('ts/storage/database.svelte.ts') ?? ''
        const body = databaseText.slice(databaseText.indexOf('export interface Database'))
        for (const key of ALL_KEYS) {
            expect(new RegExp('\\b' + key + '\\??\\s*:').test(body), key).toBe(true)
        }
    })

    test('G2 every reader of an inert key outside the render path is a safe reader, not imported by it', () => {
        expect(sourceTexts.size).toBeGreaterThan(1000)
        expect(readerViolations(ALL_KEYS, sourceTexts, render)).toEqual([])
    })

    test('G3 the scanners fail on synthetic violations and pass on safe ones', () => {
        const base = new Map<string, string>([
            ['lib/ChatScreens/Chat.svelte', "import { helper } from '../../ts/process/foo'\nconst a = 1"],
            ['lib/ChatShell/ShellMessage.svelte', 'const b = 1'],
            ['ts/process/foo.ts', 'export const helper = 1'],
            ['ts/process/request/safe.ts', 'const k = db.ollamaModelName'],
            ['ts/storage/database.svelte.ts', 'ollamaModelName: string'],
        ])
        const renderFiles = ['lib/ChatScreens/Chat.svelte', 'lib/ChatShell/ShellMessage.svelte']
        const keys = ['ollamaModelName']
        expect(renderPathViolations(keys, base, renderFiles)).toEqual([])
        expect(readerViolations(keys, base, renderFiles)).toEqual([])

        // A render file that mentions the key, even in a comment, is a violation.
        const commented = new Map(base).set('lib/ChatShell/ShellMessage.svelte', '// ollamaModelName')
        expect(renderPathViolations(keys, commented, renderFiles)).toEqual(['ollamaModelName@lib/ChatShell/ShellMessage.svelte'])
        // A display key put on the list fails the render scan.
        const display = new Map(base).set('lib/ChatScreens/Chat.svelte', 'const z = db.zoomsize')
        expect(renderPathViolations(['zoomsize'], display, renderFiles)).toEqual(['zoomsize@lib/ChatScreens/Chat.svelte'])
        // A new reader outside the safe sets fails the reader scan.
        const stray = new Map(base).set('ts/process/other.ts', 'const q = db.ollamaModelName')
        expect(readerViolations(keys, stray, renderFiles)).toEqual(['ollamaModelName@ts/process/other.ts'])
        // A safe reader that the render path imports fails it too.
        const imported = new Map(base).set('lib/ChatScreens/Chat.svelte', "import { s } from '../../ts/process/request/safe'")
        expect(readerViolations(keys, imported, renderFiles)).toEqual(['ollamaModelName@ts/process/request/safe.ts'])
        // The same holds when the import goes through the `src/` alias.
        const aliased = new Map(base).set('lib/ChatScreens/Chat.svelte', "import { s } from 'src/ts/process/request/safe'")
        expect(readerViolations(keys, aliased, renderFiles)).toEqual(['ollamaModelName@ts/process/request/safe.ts'])
        // clickToEdit must appear exactly once in a handler-time reader.
        const once = new Map(base).set('lib/ChatScreens/Chat.svelte', 'onclick = () => db.clickToEdit').set('lib/ChatShell/ShellMessage.svelte', 'onclick = () => db.clickToEdit')
        expect(renderPathViolations([HANDLER_TIME_KEY], once, renderFiles)).toEqual([])
        const twice = new Map(once).set('lib/ChatScreens/Chat.svelte', 'const a = db.clickToEdit; const b = db.clickToEdit')
        expect(renderPathViolations([HANDLER_TIME_KEY], twice, renderFiles)).toEqual(['clickToEdit@lib/ChatScreens/Chat.svelte x2'])
    })

    test('G4 the render path has no dynamic db access that a key-name scan cannot see', () => {
        const patterns = [
            /\bdb\[(?!\s*['"`])/,
            /Object\.(keys|entries|assign|values)\(\s*(DBState\.)?db\s*[,)]/,
            /\.\.\.\s*(DBState\.)?db\b(?!\.)/,
            /\bin\s+(DBState\.)?db\s*\)/,
        ]
        const found: string[] = []
        for (const file of render) {
            const text = sourceTexts.get(file) ?? ''
            for (const pattern of patterns) {
                if (pattern.test(text)) {
                    found.push(file + ' ' + String(pattern))
                }
            }
        }
        expect(found).toEqual([])
    })
})

describe('the live display keys', () => {
    const LIVE_READERS = ['lib/ChatScreens/Chat.svelte', 'lib/ChatScreens/PartialEditController.svelte', 'lib/ChatShell/ShellMessage.svelte']

    // A db read of the key (theme packs name CSS line-height values after the word, which is not the setting).
    const readsKey = (key: string, line: string) => new RegExp(String.raw`\bdb\??\.${key}\b|['"]${key}['"]`).test(line)

    /** Render-path lines that read a live key outside a reactive font-size or line-height style binding. */
    function liveViolations(keys: readonly string[], texts: Texts, files: readonly string[]): string[] {
        const found: string[] = []
        for (const key of keys) {
            for (const file of files) {
                const lines = (texts.get(file) ?? '').split('\n').filter((line) => readsKey(key, line))
                for (const line of lines) {
                    if (!LIVE_READERS.includes(file) || !/style:(font-size|line-height)=/.test(line)) {
                        found.push(key + '@' + file)
                    }
                }
            }
        }
        return found
    }

    test('L0 the live keys answer by name and stay out of the inert list', () => {
        expect(isChatRowLiveKey('zoomsize', false)).toBe(true)
        expect(isChatRowLiveKey('zoomsize', true)).toBe(true)
        expect(isChatRowLiveKey('lineHeight', false)).toBe(true)
        expect(isChatRowLiveKey('lineHeight', true)).toBe(false)
        expect(isChatRowLiveKey('theme', false)).toBe(false)
        for (const key of LIVE_DISPLAY_KEYS) {
            expect(isChatRowInertKey(key), key).toBe(false)
        }
    })

    test('L1 the render path reads each live key only in a reactive style binding of the three row files', () => {
        expect(liveViolations(LIVE_DISPLAY_KEYS, sourceTexts, render)).toEqual([])
        for (const file of LIVE_READERS) {
            expect(render, file).toContain(file)
            expect(wordIn('zoomsize', sourceTexts.get(file) ?? ''), file).toBe(true)
        }
    })

    test('L2 the scan fails on a parser read and on a non-style read of a row file', () => {
        const base = new Map<string, string>([
            ['lib/ChatScreens/Chat.svelte', 'style:font-size="{DBState.db.zoomsize}rem"'],
            ['ts/parser/parser.svelte.ts', 'const a = 1'],
        ])
        const files = ['lib/ChatScreens/Chat.svelte', 'ts/parser/parser.svelte.ts']
        expect(liveViolations(['zoomsize'], base, files)).toEqual([])
        expect(liveViolations(['zoomsize'], new Map(base).set('ts/parser/parser.svelte.ts', 'db.zoomsize'), files))
            .toEqual(['zoomsize@ts/parser/parser.svelte.ts'])
        expect(liveViolations(['zoomsize'], new Map(base).set('lib/ChatScreens/Chat.svelte', 'const z = db.zoomsize'), files))
            .toEqual(['zoomsize@lib/ChatScreens/Chat.svelte'])
    })

    test('L3 only the registered plugin display handlers hold a plugin-readable live key back', () => {
        const plugins = sourceTexts.get('ts/plugins/plugins.svelte.ts') ?? ''
        const allowed = plugins.slice(plugins.indexOf('export const allowedDbKeys'), plugins.indexOf(']', plugins.indexOf('export const allowedDbKeys')))
        for (const key of LIVE_DISPLAY_KEYS) {
            const readable = new RegExp("'" + key + "'").test(allowed)
            expect(isChatRowLiveKey(key, true), key).toBe(!readable)
        }
    })
})
