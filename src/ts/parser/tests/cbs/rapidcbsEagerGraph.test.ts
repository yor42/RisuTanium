// The RapidCBS engine is in the main graph through one module, `parser/rapidcbs.ts`, and nothing else holds the
// SDK or can drop the live engine.
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import ts from 'typescript'
import { describe, expect, test } from 'vitest'
import { SRC, eagerGraph } from '../../../../lib/Utility/eagerGraphKit'

const SDK = '@panpka/rapidcbs'
const RAPIDCBS = 'ts/parser/rapidcbs.ts'

const rel = (file: string) => relative(SRC, file).split(sep).join('/')

// Non-test: not under a `tests` directory, and not a `*.test.*` or `*.test-helpers.ts` file.
function isTestFile(path: string): boolean {
    return path.split('/').includes('tests') || /\.test(-helpers)?\.|\.test\./.test(path.slice(path.lastIndexOf('/') + 1))
}

function sourceFiles(): { path: string, text: string }[] {
    const out: { path: string, text: string }[] = []
    for (const entry of readdirSync(SRC, { recursive: true, withFileTypes: true })) {
        if (!entry.isFile() || !/\.(ts|svelte)$/.test(entry.name)) continue
        const full = join(entry.parentPath, entry.name)
        const path = rel(full)
        if (isTestFile(path)) continue
        out.push({ path, text: readFileSync(full, 'utf8') })
    }
    return out
}

const NON_TEST = sourceFiles()

function parse(path: string, text: string): ts.SourceFile {
    return ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true)
}

function calleesNamed(file: ts.SourceFile, name: string): ts.CallExpression[] {
    const found: ts.CallExpression[] = []
    const visit = (node: ts.Node) => {
        if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === name) {
            found.push(node)
        }
        ts.forEachChild(node, visit)
    }
    visit(file)
    return found
}

function enclosingFunctionName(node: ts.Node): string | undefined {
    for (let parent = node.parent; parent; parent = parent.parent) {
        if (ts.isFunctionDeclaration(parent)) return parent.name?.text
    }
    return undefined
}

function identifiersNamed(file: ts.SourceFile, name: string): ts.Identifier[] {
    const found: ts.Identifier[] = []
    const visit = (node: ts.Node) => {
        if (ts.isIdentifier(node) && node.text === name) found.push(node)
        ts.forEachChild(node, visit)
    }
    visit(file)
    return found
}

describe('the engine in the eager graph', () => {
    test('the entry reaches rapidcbs.ts and the SDK', () => {
        const { files, packages } = eagerGraph()
        const reached = new Set([...files].map(rel))
        expect(reached.has(RAPIDCBS)).toBe(true)
        expect([...packages]).toContain(SDK)
    }, 60000)
})

describe('the engine is never dropped by a guard branch', () => {
    const rapid = NON_TEST.find((f) => f.path === RAPIDCBS)
    if (!rapid) throw new Error('rapidcbs.ts is missing')
    const file = parse(RAPIDCBS, rapid.text)

    test('imports from the SDK are named, unaliased, never namespace, default or dynamic', () => {
        const imports = file.statements.filter((s): s is ts.ImportDeclaration => ts.isImportDeclaration(s) && ts.isStringLiteral(s.moduleSpecifier) && s.moduleSpecifier.text === SDK)
        expect(imports.length).toBeGreaterThan(0)
        for (const declaration of imports) {
            const clause = declaration.importClause
            expect(clause?.name, 'default import').toBeUndefined()
            const bindings = clause?.namedBindings
            expect(bindings && ts.isNamedImports(bindings), 'namespace import').toBe(true)
            if (bindings && ts.isNamedImports(bindings)) {
                for (const element of bindings.elements) {
                    expect(element.propertyName, `alias of ${element.name.text}`).toBeUndefined()
                }
            }
        }
        const dynamicImports: ts.CallExpression[] = []
        const visit = (node: ts.Node) => {
            if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) dynamicImports.push(node)
            ts.forEachChild(node, visit)
        }
        visit(file)
        expect(dynamicImports).toHaveLength(0)
    })

    test('exactly one dropPanpkaRcbs call, inside resetRapidCBSForTesting, and no other use of the name', () => {
        const calls = calleesNamed(file, 'dropPanpkaRcbs')
        expect(calls).toHaveLength(1)
        expect(enclosingFunctionName(calls[0])).toBe('resetRapidCBSForTesting')
        // The import specifier and that call are the only identifiers: no alias, reference or re-export.
        expect(identifiersNamed(file, 'dropPanpkaRcbs')).toHaveLength(2)
        expect(calleesNamed(file, 'resetRapidCBSForTesting')).toHaveLength(0)
    })

    test('exactly one initPanpkaRcbs call, inside initRapidCBS, and no other use of the name', () => {
        const calls = calleesNamed(file, 'initPanpkaRcbs')
        expect(calls).toHaveLength(1)
        expect(enclosingFunctionName(calls[0])).toBe('initRapidCBS')
        expect(identifiersNamed(file, 'initPanpkaRcbs')).toHaveLength(2)
    })

    test('the SDK is imported only where the contract allows, and the test reset is called nowhere else', () => {
        const valueImporters: string[] = []
        const typeImporters: string[] = []
        for (const { path, text } of NON_TEST) {
            if (!text.includes(SDK)) continue
            if (path.endsWith('.svelte')) {
                valueImporters.push(path)
                continue
            }
            const source = parse(path, text)
            const visit = (node: ts.Node) => {
                if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier) && node.moduleSpecifier.text.startsWith(SDK)) {
                    ;(node.importClause?.isTypeOnly ? typeImporters : valueImporters).push(path)
                } else if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier) && node.moduleSpecifier.text.startsWith(SDK)) {
                    ;(node.isTypeOnly ? typeImporters : valueImporters).push(path)
                } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword && node.arguments.some((a) => ts.isStringLiteralLike(a) && a.text.startsWith(SDK))) {
                    valueImporters.push(path)
                }
                ts.forEachChild(node, visit)
            }
            visit(source)
        }
        expect([...new Set(valueImporters)].sort()).toEqual([RAPIDCBS])
        expect([...new Set(typeImporters)]).toEqual([])

        const resetters = NON_TEST.filter((f) => f.path !== RAPIDCBS && f.text.includes('resetRapidCBSForTesting')).map((f) => f.path)
        expect(resetters).toEqual([])
    })
})
