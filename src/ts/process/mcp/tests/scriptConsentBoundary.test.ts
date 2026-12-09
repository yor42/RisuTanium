// @vitest-environment node
/**
 * The script Worker's module closure never reaches the approvals store, the app store or any `consent/` key, and the
 * approvals store imports nothing from the script folder and loads the app store only inside calls. Sources are read through
 * `fs`; no module under test is imported, so the first test runs against any build.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'

const MCP = fileURLToPath(new URL('..', import.meta.url))
const ROOT = fileURLToPath(new URL('../../../../../', import.meta.url))
const WORKER = join(MCP, 'script', 'script.worker.ts')

function strip(text: string): string {
    return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
}

/** The value (not type-only) import specifiers of one source, static and dynamic. */
function valueImports(text: string): string[] {
    const found: string[] = []
    for (const match of strip(text).matchAll(/\b(import|export)\s+(type\s+)?(?:[^'";]*?\bfrom\s+)?['"]([^'"]+)['"]/g)) {
        if (match[2] === undefined) {
            found.push(match[3])
        }
    }
    for (const match of strip(text).matchAll(/\b(?:import|require)\s*\(\s*['"`]([^'"`]+)['"`]/g)) {
        found.push(match[1])
    }
    return found
}

/** A repository source a specifier names, or null for a package or an asset query. */
function resolve(from: string, specifier: string): string | null {
    let base: string
    if (specifier.startsWith('.')) {
        base = join(dirname(from), specifier)
    } else if (specifier.startsWith('src/')) {
        base = join(ROOT, specifier)
    } else {
        return null
    }
    for (const candidate of [`${base}.ts`, base, join(base, 'index.ts')]) {
        if (candidate.endsWith('.ts') && existsSync(candidate)) {
            return candidate
        }
    }
    return null
}

function closureOf(entry: string): Map<string, string> {
    const reached = new Map<string, string>()
    const queue = [entry]
    while (queue.length > 0) {
        const file = queue.pop()!
        if (reached.has(file)) {
            continue
        }
        const text = readFileSync(file, 'utf8')
        reached.set(file, text)
        for (const specifier of valueImports(text)) {
            const next = resolve(file, specifier)
            if (next !== null) {
                queue.push(next)
            }
        }
    }
    return reached
}

/** The modules a script's module closure must never reach: consent, approvals, keys, the database and the app stores. */
const BANNED = [
    'scriptApprovals.ts', 'scriptRecords.ts', 'toolGrants.ts', 'stdioApproval.ts', 'folderConsent.ts', 'appStore.ts',
    'scriptTool.ts', 'runScriptTools.ts', 'keyAccess.ts', 'keyVaultStore.svelte.ts', 'database.svelte.ts', 'stores.svelte.ts',
]

describe('the script Worker closure', () => {
    test('reaches no consent store, no app store, no record reader and no `consent/` key', () => {
        const reached = closureOf(WORKER)
        const names = [...reached.keys()].map(file => relative(ROOT, file).replace(/\\/g, '/'))
        expect(names).toContain('src/ts/process/mcp/script/scriptSandbox.ts')
        for (const banned of BANNED) {
            expect(names.filter(name => name.endsWith(`/${banned}`)), banned).toEqual([])
        }
        for (const [file, text] of reached) {
            expect(text, relative(ROOT, file)).not.toContain('consent/')
        }
    })

    test('every source of the script folder has a closure with none of the banned modules and no `consent/` text', () => {
        const folder = join(MCP, 'script')
        const files = readdirSync(folder).filter(name => name.endsWith('.ts') && !/\.test\./.test(name))
        expect(files).toContain('scriptHost.ts')
        expect(files).toContain('scriptSandbox.ts')
        for (const name of files) {
            const reached = closureOf(join(folder, name))
            const names = [...reached.keys()].map(file => relative(ROOT, file).replace(/\\/g, '/'))
            for (const banned of BANNED) {
                expect(names.filter(reachedName => reachedName.endsWith(`/${banned}`)), `${name} reaches ${banned}`).toEqual([])
            }
            for (const [file, text] of reached) {
                expect(text, `${name} reaches ${relative(ROOT, file)}`).not.toContain('consent/')
            }
        }
    })
})

describe('the script approvals store', () => {
    const source = (): string => readFileSync(join(MCP, 'scriptApprovals.ts'), 'utf8')

    test('has no static value import of the app store and imports nothing from the script folder', () => {
        const text = source()
        const staticValueImports = [...strip(text).matchAll(/^import\s+(?!type\b)[^'"]*?from\s+['"]([^'"]+)['"]/gm)].map(match => match[1])
        expect(staticValueImports.filter(specifier => /storage\/store\/appStore/.test(specifier))).toEqual([])
        expect(valueImports(text).filter(specifier => /(^|\/)script\//.test(specifier))).toEqual([])
        expect(strip(text)).toMatch(/import\('src\/ts\/storage\/store\/appStore'\)/)
    })
})
