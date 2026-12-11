// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

// vite.config.ts is evaluated by every build, including the Docker image build whose context is cut by .dockerignore.
// A ./util file the config imports must therefore be re-included there, or that build cannot resolve it.

const root = resolve(__dirname, '..')

function dockerIgnored(path: string, rules: string[]): boolean {
    let ignored = false
    for (const rule of rules) {
        const negated = rule.startsWith('!')
        const pattern = negated ? rule.slice(1) : rule
        const hit = path === pattern || path.startsWith(pattern + '/')
        if (hit) ignored = !negated
    }
    return ignored
}

describe('vite.config.ts imports in the Docker build context', () => {
    const rules = readFileSync(resolve(root, '.dockerignore'), 'utf8').split(/\r?\n/).map(line => line.trim()).filter(line => line && !line.startsWith('#'))
    const config = readFileSync(resolve(root, 'vite.config.ts'), 'utf8')
    const imported = [...config.matchAll(/from\s+['"]\.\/([^'"]+)['"]/g)].map(match => match[1])

    it('finds the util imports it checks', () => {
        expect(imported).toContain('util/moduleTimingPlugin.mjs')
    })

    it('keeps every relative import of the config in the context', () => {
        expect(imported.filter(file => dockerIgnored(file, rules))).toEqual([])
    })
})
