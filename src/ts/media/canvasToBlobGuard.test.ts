import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { describe, expect, test } from 'vitest'

// On the Android WebView a jpeg or png canvas.toBlob costs a fixed ~4 s whatever the image size, while toDataURL
// takes milliseconds (canvasEncode.ts). Only webp toBlob is cheap (0.1 to 0.6 s), so the one permitted caller is the
// portrait variant encoder and it must stay webp. Any other toBlob / convertToBlob must go through canvasEncode.ts.

const SRC = join(__dirname, '..', '..')
const ALLOWED = 'ts/media/portraitDisplay.ts'
const FORBIDDEN = /\b(toBlob|convertToBlob)\b/

function sourceFiles(dir: string): string[] {
    const out: string[] = []
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, entry.name)
        if (entry.isDirectory()) out.push(...sourceFiles(full))
        else if (/\.(ts|svelte|js)$/.test(entry.name) && !/\.test\.[tj]s$/.test(entry.name)) out.push(full)
    }
    return out
}

function stripComments(text: string): string {
    return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
}

function offenders(files: Map<string, string>): string[] {
    const found: string[] = []
    for (const [path, text] of files) {
        if (path === ALLOWED) continue
        if (FORBIDDEN.test(stripComments(text))) found.push(path)
    }
    return found
}

function load(): Map<string, string> {
    const files = new Map<string, string>()
    for (const file of sourceFiles(SRC)) {
        files.set(relative(SRC, file).split(sep).join('/'), readFileSync(file, 'utf8'))
    }
    return files
}

describe('toBlob / convertToBlob regression guard', () => {
    test('no source file outside the allowlist calls toBlob or convertToBlob', () => {
        const files = load()
        expect(files.has(ALLOWED)).toBe(true)
        expect(offenders(files)).toEqual([])
    })

    test('the guard flags a new caller, whatever the call shape', () => {
        for (const line of [
            "canvas.toBlob(resolve, 'image/jpeg', 0.8)",
            'canvas?.toBlob(cb)',
            "canvas['toBlob'](cb)",
            'await offscreen.convertToBlob({ type: type })',
        ]) {
            expect(offenders(new Map([['ts/x.ts', line]]))).toEqual(['ts/x.ts'])
        }
        expect(offenders(new Map([['lib/X.svelte', '<script>c.toBlob(cb)</script>']]))).toEqual(['lib/X.svelte'])
    })

    test('the guard ignores comments that merely name toBlob', () => {
        const text = '// toBlob is slow\n/* convertToBlob too */\nconst x = 1'
        expect(offenders(new Map([['ts/x.ts', text]]))).toEqual([])
    })

    test('the allowed encoder is only ever asked for webp', () => {
        const text = stripComments(load().get(ALLOWED) ?? '')
        const calls = [...text.matchAll(/\.encode\(\s*[\w.]+\s*,\s*([^,)]+)/g)].map((m) => m[1].trim())
        expect(calls.length).toBeGreaterThan(0)
        expect(calls.every((arg) => arg === "'image/webp'")).toBe(true)
        expect(text.match(/toBlob\(/g)?.length).toBe(2)
    })
})
