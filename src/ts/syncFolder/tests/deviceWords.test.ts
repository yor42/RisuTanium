// @vitest-environment node
/**
 * The words the sync folder's texts use for a machine: the app's own machine is "this device" on a PC and a phone alike,
 * and "PC" stays only where only a PC acts. Read from the source of `en.ts`, so a branch that no sample argument reaches is
 * read too.
 */
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { describe, expect, test } from 'vitest'

const LANG = resolve(dirname(fileURLToPath(import.meta.url)), '../../../lang')

/** The texts that may say "PC": each is about what only a PC does, which is removing old files. */
const KEPT = [
    'clean.absence', 'clean.otherVersion', 'clean.record', 'clean.unreadable', 'clean.willMove', 'phone.oldFiles',
    'sweep.appUpdate', 'sweep.ownGap', 'sweep.unreadable',
]

/** The text of every string under `syncFolder`, by its dotted key; a message function answers all its branches. */
function syncFolderTexts(file: string): Map<string, string> {
    const source = ts.createSourceFile(file, readFileSync(resolve(LANG, file), 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
    const found = new Map<string, string>()
    const wordsOf = (node: ts.Node): string => {
        if (ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) {
            return node.text
        }
        const parts: string[] = []
        ts.forEachChild(node, child => { parts.push(wordsOf(child)) })
        return parts.filter(part => part !== '').join(' ')
    }
    const collect = (object: ts.ObjectLiteralExpression, prefix: string): void => {
        for (const property of object.properties) {
            if (!ts.isPropertyAssignment(property)) {
                throw new Error(`${file}: a member under syncFolder that is no plain property`)
            }
            const key = prefix + property.name.getText(source)
            if (ts.isObjectLiteralExpression(property.initializer)) {
                collect(property.initializer, `${key}.`)
            } else {
                found.set(key, wordsOf(property.initializer))
            }
        }
    }
    const visit = (node: ts.Node): void => {
        if (ts.isPropertyAssignment(node) && node.name.getText(source) === 'syncFolder'
            && ts.isObjectLiteralExpression(node.initializer)) {
            collect(node.initializer, '')
            return
        }
        ts.forEachChild(node, visit)
    }
    visit(source)
    return found
}

const saying = (texts: Map<string, string>, words: RegExp): string[] =>
    [...texts].filter(([, text]) => words.test(text)).map(([key]) => key).sort()

describe('T13: the English texts of the sync folder', () => {
    const texts = syncFolderTexts('en.ts')

    test('no text outside the kept keys says "PC"', () => {
        expect(texts.size).toBeGreaterThan(300)
        expect(saying(texts, /\bPCs?\b/i).filter(key => !KEPT.includes(key))).toEqual([])
    })

    test('every kept key still says it', () => {
        expect(saying(texts, /\bPCs?\b/i).filter(key => KEPT.includes(key))).toEqual(KEPT)
    })
})
