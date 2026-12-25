// @vitest-environment node
// The runtime dark base, recomputed from src/styles, against what the judge reads (L-J2c-1). Every custom-property name the value
// rules accept in an area (the "domain") lands in exactly one bucket, and the constants in darkBase.ts must equal what the model
// derives:
//   USER          set inline from the user's scheme or settings (MC-5118); a pack value may not read it
//   USER-DERIVED  the runtime value follows a user setting, but no judged value reads it (five motion durations, pinned)
//   SAME          the painted value is the judged value
//   OVERLAY       painted differs from judged and the declarations differ: DARK_BASE_TOKENS
//   BENIGN        painted differs from judged with no rule reading the difference (pinned with reasons, never an overlay entry)
//   DOCS-ONLY     no runtime declaration: DOCS_ONLY_NAMES, refused unless the sheet sets it (MC-5220, MC-5222)
// The model fails closed: a block that declares a domain name is evaluated against the document root (selector grammar,
// specificity, Tailwind layer order, !important, document order) or must be in ALLOW with a reason, and a conditional or
// element-scoped block that declares a colour needs a reason starting COLOUR. A pinned import list, a stale pinned entry and a
// stale ALLOW key fail too. [data-own-scheme] islands are outside the root model by design (MC-5114): pack parts inside an
// island are judged at the island's own scheme, which is a separate survey.
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { strFromU8, unzipSync } from 'fflate'
import { expect, it } from 'vitest'
import { effective, resolve, CHAT_REGISTRY, type RegistryInput } from './engine'
import { judgeAreaSheet, type JudgedArea } from './index'
import { COLOUR_AREA_SPECS } from './colourAreas'
import { shapeOnlySheet, shapeTokenNames } from './shapeMode'
import { parseConcrete } from './colour'
import { HOME_REGISTRY } from './registries/home'
import { STUDIO_REGISTRY } from './registries/studio'
import { SETTINGS_LINT_REGISTRY } from './registries/settings5b'
import { POPUPS_REGISTRY } from './registries/popups'
import { MANAGER_REGISTRY } from './registries/manager'
import { DARK_BASE_TOKENS, DOCS_ONLY_NAMES } from './darkBase'
import { readAppValues } from './valueRules'
import { APP_TOKEN_FILES, isUserSettingReadName } from './appThemeNames'
import { isTokenReference } from './tokenReference.test-helpers'

const ROOT = fileURLToPath(new URL('../../../', import.meta.url))
const BS = String.fromCharCode(92)
const read = (rel: string): string => readFileSync(ROOT + rel, 'utf8').split('\r\n').join('\n')

// ---------- the pinned import lists (fail closed on a new, dropped or reordered import) ----------
const GLOBAL_FILES = ['src/styles/nexus-tokens.css', 'src/styles/nexus.css', 'src/styles/pattern-tokens.css', 'src/styles/own-scheme.css', 'src/styles.css', 'src/styles/overlay-roles.css', 'src/styles/overlay-pack-base.css']
const SHELLS: Record<string, [string, string[]]> = {
    chat: ['src/lib/ChatShell/ChatShell.svelte', ['chat-tokens.css', 'chat-pack-base.css', 'chat-light-base.css']],
    home: ['src/lib/UI/Home/HomeShell.svelte', ['home-tokens.css', 'home-roles.css', 'home-pack-base.css', 'home-light-base.css']],
    settings: ['src/lib/SettingsShell/SettingsShell.svelte', ['settings-tokens.css', 'settings-roles.css', 'settings-pack-base.css', 'settings-light-base.css']],
    studio: ['src/lib/Studio/StudioScreen.svelte', ['studio-tokens.css', 'studio-roles.css', 'studio-pack-base.css', 'studio-light-base.css']],
    popups: ['', []],
    manager: ['src/lib/Manager/ManagerScreen.svelte', []],
}
const STYLES_IMPORTS = ['tailwindcss', './styles/nexus.css', './styles/pattern-tokens.css', './styles/own-scheme.css']
const APP_IMPORTS = ['./styles/overlay-roles.css', './styles/overlay-pack-base.css']
const ALLOW: Record<string, string> = {
    'src/lib/ChatScreens/PlainChatView.svelte | [data-part="plain-chat"]': 'COLOUR plain chat view: gives the reused message editor the chat field colour and sizes on its own root, where no chat stylesheet is loaded; a pack chat sheet applies only while the chat surface is declared, which this view does not do',
    'src/lib/Nexus/boot/nexus-boot.css | .nexus-boot-scheme': 'COLOUR boot screen subtree: pins the Default scheme on its own root element, never the document root; no pack part sits inside it',
    'src/styles/nexus-tokens.css | @media (prefers-reduced-motion: reduce) > :root:not(.rm-off), :root:not(.rm-off) [data-own-scheme]': 'motion names only (reduced motion)',
    'src/styles/nexus-tokens.css | :root.rm, :root.rm [data-own-scheme]': 'motion names only (app reduced-motion class)',
    'src/styles/home-tokens.css | :root:lang(ko), :root:lang(ko) [data-own-scheme]': 'Korean typography sizes only',
    'src/styles/home-tokens.css | .home-root[data-layout="mid"]': 'layout sizes only',
    'src/styles/home-tokens.css | .home-root[data-layout="phone"]': 'layout sizes only',
    'src/styles/home-tokens.css | .home-root[data-layout="wide"]': 'layout sizes only',
    'src/styles/studio-tokens.css | html.rm, html.nexus-low-power, html.rm [data-own-scheme], html.nexus-low-power [data-own-scheme]': 'motion durations only',
    'src/styles/studio-tokens.css | html.rm, html.rm [data-own-scheme]': 'motion durations only',
    'src/styles/studio-tokens.css | html.nexus-low-power, html.nexus-low-power [data-own-scheme]': 'motion durations only',
    'src/styles/studio-tokens.css | @media (prefers-reduced-motion: reduce) > :root:not(.rm-off), :root:not(.rm-off) [data-own-scheme]': 'motion durations only',
    'src/styles/settings-pack-base.css | :root:where([data-theme-pack-base][data-theme-pack-area="settings"]) [data-part="settings-shell"] :is([data-settings-scheme-host],[data-part': 'COLOUR scheme-host islands inside the Settings shell (MC-5114): they keep the user scheme by design; a pack part inside one is a separate survey, not the root model',
    'src/styles/pattern-tokens.css | html[data-input="hover"], html[data-input="hover"] [data-own-scheme]': 'input-specific length (40px on hover input); the docs declare the same pair',
}

// ---------- parser: every block, with its wrappers ----------
interface Decl { name: string, value: string, important: boolean }
interface Block { file: string, order: number, wrappers: string[], prelude: string, decls: Decl[] }
const stripComments = (s: string): string => s.replace(/\/\*[\s\S]*?\*\//g, '')
function splitBody(body: string): { decls: string[], nested: [string, string][] } {
    const decls: string[] = [], nested: [string, string][] = []
    let acc = '', depth = 0, quote = ''
    for (let i = 0; i < body.length; i++) {
        const c = body[i]
        if (quote) { acc += c; if (c === quote && body[i - 1] !== BS) quote = ''; continue }
        if (c === '"' || c === "'") { quote = c; acc += c; continue }
        if (c === '(') depth++
        if (c === ')') depth--
        if (depth === 0 && c === '{') {
            let d = 1, j = i + 1
            for (; j < body.length && d; j++) { if (body[j] === '{') d++; else if (body[j] === '}') d-- }
            nested.push([acc.trim(), body.slice(i + 1, j - 1)]); acc = ''; i = j - 1; continue
        }
        if (depth === 0 && c === ';') { if (acc.trim()) decls.push(acc.trim()); acc = ''; continue }
        acc += c
    }
    if (acc.trim()) decls.push(acc.trim())
    return { decls, nested }
}
const norm = (s: string): string => s.replace(/\s+/g, ' ').trim()
function parseSheet(file: string, text: string, start: number): Block[] {
    const out: Block[] = []
    let order = start
    const walk = (prelude: string, body: string, wrappers: string[]): void => {
        const { decls, nested } = splitBody(body)
        const custom = decls.filter((d) => /^--[\w-]+\s*:/.test(d)).map((d) => {
            const m = /^(--[\w-]+)\s*:\s*([\s\S]*)$/.exec(d)!
            const important = /!important\s*$/i.test(m[2])
            return { name: m[1].toLowerCase(), value: norm(m[2].replace(/!important\s*$/i, '')), important }
        })
        if (custom.length) out.push({ file, order: order++, wrappers, prelude: norm(prelude), decls: custom })
        const inner = prelude ? [...wrappers, norm(prelude)] : wrappers
        for (const [p, b] of nested) walk(p, b, inner)
    }
    walk('', stripComments(text), [])
    return out
}

// ---------- selector evaluation at the document root ----------
type Spec = [number, number, number]
const ROOT_ATTRS = new Set(['data-theme-pack-base', 'data-theme-pack-area', 'data-own-scheme'])
type Eval = { kind: 'unrec', why: string } | { kind: 'ok', match: boolean, spec: Spec }
const topSplit = (s: string, sep: string): string[] => {
    const out: string[] = []; let acc = '', d = 0
    for (const c of s) { if (c === '(' || c === '[') d++; if (c === ')' || c === ']') d--; if (d === 0 && c === sep) { out.push(acc); acc = '' } else acc += c }
    out.push(acc); return out.map((x) => x.trim())
}
const add = (a: Spec, b: Spec): Spec => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
const max = (a: Spec, b: Spec): Spec => (a[0] - b[0] || a[1] - b[1] || a[2] - b[2]) >= 0 ? a : b
function evalList(list: string, root: Record<string, string>): Eval {
    let match = false, spec: Spec = [0, 0, 0]
    for (const sel of topSplit(list, ',')) {
        const e = evalCompound(sel, root)
        if (e.kind === 'unrec') return e
        if (e.match) { match = true; spec = max(spec, e.spec) }
    }
    return { kind: 'ok', match, spec }
}
function evalCompound(sel: string, root: Record<string, string>): Eval {
    let rest = sel, match = true, spec: Spec = [0, 0, 0]
    while (rest.length) {
        let m: RegExpExecArray | null
        if ((m = /^:root/.exec(rest))) { spec = add(spec, [0, 1, 0]) }
        else if ((m = /^html(?![\w-])/.exec(rest))) { spec = add(spec, [0, 0, 1]) }
        else if ((m = /^\[([\w-]+)(?:="([^"]*)")?\]/.exec(rest))) {
            if (!ROOT_ATTRS.has(m[1])) return { kind: 'unrec', why: `attribute ${m[1]}` }
            spec = add(spec, [0, 1, 0])
            if (!(m[1] in root) || (m[2] !== undefined && root[m[1]] !== m[2])) match = false
        } else if ((m = /^:(where|is)\(/.exec(rest))) {
            let d = 1, j = m[0].length
            for (; j < rest.length && d; j++) { if (rest[j] === '(') d++; else if (rest[j] === ')') d-- }
            const inner = evalList(rest.slice(m[0].length, j - 1), root)
            if (inner.kind === 'unrec') return inner
            if (!inner.match) match = false
            if (m[1] === 'is') spec = add(spec, inner.spec)
            rest = rest.slice(j); continue
        } else return { kind: 'unrec', why: `token ${rest.slice(0, 24)}` }
        rest = rest.slice(m[0].length)
    }
    return { kind: 'ok', match, spec }
}
const LAYERS = ['theme', 'base', 'components', 'utilities']

// ---------- judged maps ----------
const REGS: Record<JudgedArea, RegistryInput> = { chat: CHAT_REGISTRY, home: HOME_REGISTRY, studio: STUDIO_REGISTRY, settings: SETTINGS_LINT_REGISTRY, popups: POPUPS_REGISTRY, manager: MANAGER_REGISTRY }
const AREAS: readonly JudgedArea[] = ['chat', 'home', 'studio', 'settings', 'popups', 'manager']
const TRIPLE = /^\s*(\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?)\s*$/
const kind = (v: string): string | null => {
    const t = TRIPLE.exec(v); if (t) return 't:' + t.slice(1, 4).map((x) => Math.round(+x)).join(' ')
    try { const c = parseConcrete(v); if (c) return `c:${c.slice(0, 3).map((x) => Math.round(x)).join(',')}/${c[3].toFixed(3)}` } catch { /* not a colour */ }
    return null
}
const rt = (v: string, T: Map<string, string>, depth = 0): string => depth > 14 ? 'DEEP' : v.replace(/var\(\s*(--[\w-]+)\s*(?:,\s*((?:[^()]|\([^()]*\))*))?\)/g, (_m, n: string, fb?: string) => {
    if (isUserSettingReadName(n)) return 'USER'
    if (T.has(n)) return rt(T.get(n)!, T, depth + 1)
    if (fb !== undefined) return rt(fb, T, depth + 1)
    return 'UNDEF'
})

// ---------- one bucket per domain name, whatever its type ----------
// names whose runtime value follows a user setting but which no judged value reads: motion durations only
const USER_DERIVED: readonly string[] = ['--chat-dur-fast', '--chat-dur-base', '--chat-dur-slow', '--studio-dur-quick', '--studio-dur-base']
// a judged value that differs from the painted one without any colour, contrast, focus or geometry rule reading the difference
const BENIGN: Record<string, string> = {
    '--nexus-animate-enter': 'animation shorthand; effects and keyframes admit no var() (effects.ts), so no judged value reads it',
    '--nexus-animate-breathe': 'animation shorthand; same reason',
    '--focus-ring-offset-inset': 'calc(2px * -1) against -2px: the same length written two ways',
    '--icon-mask-users': 'an svg data-URL mask; the judge tokeniser cuts it at the first semicolon; no colour rule reads a mask',
}

it('the dark base model puts every name of every area in exactly one bucket', () => {
    const fails: string[] = []
    const imports = (t: string, re: RegExp): string[] => [...t.matchAll(re)].map((m) => m[1])
    const styles = read('src/styles.css'), nexus = read('src/styles/nexus.css'), app = read('src/App.svelte')
    const si = imports(styles, /@import\s+["']([^"']+)["']/g), ni = imports(nexus, /@import\s+["']([^"']+)["']/g), ai = imports(app, /import\s+'(\.\/styles\/[^']+\.css)'/g)
    if (JSON.stringify(si) !== JSON.stringify(STYLES_IMPORTS)) fails.push('styles.css import list changed: ' + si)
    if (JSON.stringify(ni) !== JSON.stringify(['tailwindcss', './nexus-tokens.css'])) fails.push('nexus.css import list changed: ' + ni)
    if (JSON.stringify(ai) !== JSON.stringify(APP_IMPORTS)) fails.push('App.svelte css imports changed: ' + ai)
    for (const [area, [shell, list]] of Object.entries(SHELLS)) if (shell) {
        const got = imports(read(shell), /import\s+'[./]*\/styles\/([^']+\.css)'/g)
        if (JSON.stringify(got) !== JSON.stringify(list)) fails.push(`${area} shell css imports changed: ${got.join(',')}`)
    }
    // the name domain: every name the value rules accept (env.app), per area; the judged map must be inside it
    const env: Record<string, Map<string, string[]>> = {}, judged: Record<string, Map<string, string>> = {}
    const domain = new Set<string>()
    for (const a of AREAS) {
        env[a] = readAppValues(APP_TOKEN_FILES[a])
        judged[a] = effective(REGS[a]).app as Map<string, string>
        for (const k of env[a].keys()) domain.add(k)
        for (const k of judged[a].keys()) if (!env[a].has(k)) fails.push(`[${a}] judged name outside the value-rules domain: ${k}`)
    }
    const colourOf = (n: string): boolean => AREAS.some((a) => { const m = new Map([...[...env[a]].map(([k, v]) => [k, v[v.length - 1]] as [string, string]), ...judged[a]]); return m.has(n) && !!kind(resolve(`var(${n})`, m)) })
    const all: string[] = []
    const walk = (d: string): void => { for (const n of readdirSync(ROOT + d)) { const p = `${d}/${n}`; if (statSync(ROOT + p).isDirectory()) { if (!['tests', 'node_modules'].includes(n)) walk(p) } else if (/\.(css|svelte|ts)$/.test(n) && !/\.test\./.test(n) && !isTokenReference(p)) all.push(p) } }
    walk('src')
    const areaFiles = new Set(Object.values(SHELLS).flatMap(([, l]) => l.map((f) => `src/styles/${f}`)))
    const modelled = new Set([...GLOBAL_FILES, ...areaFiles])
    let scanned = 0
    const unrecSeen = new Map<string, string>()
    const colourBlocks = new Set<string>()
    for (const f of all) {
        if (modelled.has(f)) continue
        const raw = read(f)
        // Script and inline sets of a domain name. Scope: a literal custom-property name written through setProperty(, .cssText or setAttribute('style' (the name read from the call and the 240 characters after it, so a template literal
        // is seen), style:--x or style="--x:. A name held in a variable is not visible to a text scan; the writers of such names are element-level and are not domain names today.
        if (/\.(ts|svelte)$/.test(f)) {
            const windows = [...raw.matchAll(/setProperty\(|\.cssText\b|setAttribute\(\s*['"]style['"]/g)].flatMap((m) => [...raw.slice(m.index, m.index + 240).matchAll(/--[a-z][\w-]*/gi)].map((x) => x[0]))
            const sets = [...windows, ...[...raw.matchAll(/style:(--[\w-]+)/g)].map((m) => m[1]), ...[...raw.matchAll(/style="[^"]*?(--[\w-]+)\s*:/g)].map((m) => m[1])].map((n) => n.toLowerCase())
            for (const n of sets) if (domain.has(n) && !isUserSettingReadName(n)) {
                const key = `${f} | sets ${n}`
                unrecSeen.set(key, 'script or inline set of a domain name')
                if (colourOf(n)) colourBlocks.add(key)
            }
        }
        if (f.endsWith('.ts')) continue
        scanned++
        const text = f.endsWith('.svelte') ? [...raw.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join('\n') : raw
        for (const b of parseSheet(f, text, 0)) {
            const names = b.decls.map((d) => d.name).filter((n) => domain.has(n))
            if (!names.length) continue
            const key = `${f} | ${[...b.wrappers, b.prelude].join(' > ').slice(0, 140)}`
            let rootish = false, unrec = b.wrappers.length > 0 || b.prelude.startsWith('@')
            if (!unrec) for (const a of ['chat', 'home', 'settings', 'studio']) { const e = evalList(b.prelude, { 'data-theme-pack-base': '', 'data-theme-pack-area': a }); if (e.kind === 'unrec') unrec = true; else if (e.match) rootish = true }
            if (rootish) fails.push(`unmodelled sheet ${f} declares domain names on the root: ${names.slice(0, 4).join(',')}`)
            else if (unrec) { if (names.some(colourOf)) colourBlocks.add(key); unrecSeen.set(key, `unmodelled sheet, element-scoped or conditional | declares ${names.slice(0, 4).join(',')}${names.length > 4 ? `,... (${names.length})` : ''}`) }
        }
    }
    const runtime = (area: string, files: string[], at: string, rootAttrs?: Record<string, string>): Map<string, string> => {
        const root: Record<string, string> = rootAttrs ?? { 'data-theme-pack-base': '', 'data-theme-pack-area': at }
        let order = 0
        const won = new Map<string, { key: number[], value: string }>()
        for (const f of files) for (const b of parseSheet(f, read(f), order)) {
            order = b.order + 1
            const decls = b.decls.filter((d) => env[area].has(d.name))
            if (!decls.length) continue
            let layer = 99, bad = ''
            for (const w of b.wrappers) {
                const l = /^@layer\s+([\w-]+)$/.exec(w)
                if (l && LAYERS.includes(l[1])) layer = Math.min(layer, LAYERS.indexOf(l[1]))
                else bad = `wrapper ${w.slice(0, 50)}`
            }
            let ev: Eval = { kind: 'unrec', why: 'at-rule prelude' }
            if (!b.prelude.startsWith('@')) ev = evalList(b.prelude, root)
            if (bad || ev.kind === 'unrec') {
                const key = `${f} | ${[...b.wrappers, b.prelude].join(' > ').slice(0, 140)}`
                if (decls.some((d) => colourOf(d.name))) colourBlocks.add(key)
                unrecSeen.set(key, (bad || (ev.kind === 'unrec' ? ev.why : '')) + ` | declares ${decls.map((d) => d.name).slice(0, 4).join(',')}${decls.length > 4 ? `,... (${decls.length})` : ''}`)
                continue
            }
            if (!ev.match) continue
            for (const d of decls) {
                const key = [d.important ? 1 : 0, d.important ? -layer : layer, ...ev.spec, b.order]
                const prev = won.get(d.name)
                let beats = !prev
                if (prev) for (let i = 0; i < key.length; i++) { if (key[i] !== prev.key[i]) { beats = key[i] > prev.key[i]; break } }
                if (beats) won.set(d.name, { key, value: d.value })
            }
        }
        return new Map([...won].map(([n, v]) => [n, v.value]))
    }
    const reads = (v: string): string => [...new Set([...v.matchAll(/var\(\s*(--[\w-]+)/g)].map((m) => m[1]))].sort().join(',')
    const same = (j: string, r: string): boolean => norm(j.toLowerCase()) === norm(r.toLowerCase()) || (!!kind(j) && kind(j) === kind(r))
    const usedBenign = new Set<string>(), usedDerived = new Set<string>()
    for (const area of AREAS) {
        const G = (a: string): string[] => SHELLS[a][1].map((f) => `src/styles/${f}`)
        const HEAD = GLOBAL_FILES.slice(0, 5), OVERLAY = GLOBAL_FILES.slice(5)
        const o1 = [...HEAD, ...OVERLAY, ...G('chat'), ...G('home'), ...G('settings')], o2 = [...HEAD, ...G('settings'), ...G('home'), ...G('chat'), ...OVERLAY]
        const variants: [string, string[], string][] = area === 'popups'
            ? ['chat', 'home', 'settings', 'studio'].flatMap((a) => [[`o1+studio@${a}`, [...o1, ...G('studio')], a], [`o2+studio@${a}`, [...o2, ...G('studio')], a]] as [string, string[], string][])
            : area === 'studio' ? [['o1+studio', [...o1, ...G('studio')], area], ['o2+studio', [...o2, ...G('studio')], area]]
            : [['o1', o1, area], ['o2', o2, area], ['o1+studio', [...o1, ...G('studio')], area]]
        // the judge's reading of a name: the judged map first, then the value-rules env (its last value)
        const T = new Map<string, string>([...[...env[area]].map(([k, v]) => [k, v[v.length - 1]] as [string, string]), ...judged[area]])
        const results = variants.map(([v, files, at]) => {
            const R = runtime(area, files, at)
            const b = new Map<string, string>()   // name -> bucket
            const put = (n: string, bucket: string): void => { if (b.has(n)) fails.push(`[${area}/${v}] ${n} in two buckets: ${b.get(n)} and ${bucket}`); b.set(n, bucket) }
            const diff: [string, string][] = []
            for (const name of env[area].keys()) {
                if (isUserSettingReadName(name)) { put(name, 'USER'); continue }
                if (!R.has(name)) { put(name, 'DOCS-ONLY'); continue }
                const rv = rt(R.get(name)!, R)
                if (/USER/.test(rv)) { if (USER_DERIVED.includes(name)) { usedDerived.add(name); put(name, 'USER-DERIVED') } else fails.push(`[${area}/${v}] ${name}: runtime value follows a user setting (${rv.slice(0, 60)})`); continue }
                if (/UNDEF|DEEP/.test(rv)) { fails.push(`[${area}/${v}] ${name}: runtime value has no model (${rv.slice(0, 60)})`); continue }
                // a name the docs declare more than once (an input or layout variant) is the same when the painted value is one of them
                // the same value is not enough: a declaration that reads other names paints the same today but follows them when a pack sets them
                const sameReads = (x: string): boolean => reads(x) === reads(R.get(name)!)
                if ((same(resolve(`var(${name})`, T), rv) && sameReads(T.get(name) ?? '')) || (!judged[area].has(name) && env[area].get(name)!.some((x) => same(resolve(x, T), rv) && sameReads(x)))) continue
                if (name in BENIGN) { usedBenign.add(name); put(name, 'BENIGN'); continue }
                diff.push([name, R.get(name)!])
            }
            // an overlay entry only where the judged declaration is not the runtime declaration as written
            const entries = diff.filter(([n, rv]) => norm((T.get(n) ?? '').toLowerCase()) !== norm(rv.toLowerCase()))
            const after = new Map([...T, ...entries])
            for (const name of env[area].keys()) {
                if (b.has(name)) continue
                const rv = rt(R.get(name)!, R)
                if (same(resolve(`var(${name})`, after), rv) || (!judged[area].has(name) && env[area].get(name)!.some((x) => same(resolve(x, after), rv)))) put(name, entries.some((e) => e[0] === name) ? 'OVERLAY' : 'SAME')
                else fails.push(`[${area}/${v}] ${name}: no bucket (judged ${resolve(`var(${name})`, after).slice(0, 50)} | painted ${rv.slice(0, 50)})`)
            }
            for (const name of env[area].keys()) if (!b.has(name) && !fails.some((x) => x.includes(` ${name}:`))) fails.push(`[${area}/${v}] ${name}: no bucket`)
            const list = (k: string): string[] => [...b].filter(([, x]) => x === k).map(([n]) => n).sort()
            return { v, entries, docsOnly: list('DOCS-ONLY'), counts: ['USER', 'USER-DERIVED', 'SAME', 'OVERLAY', 'BENIGN', 'DOCS-ONLY'].map((k) => `${k} ${list(k).length}`).join(', '), size: b.size }
        })
        const sig = (r: typeof results[number]): string => JSON.stringify([r.entries, r.docsOnly, r.counts])
        for (const r of results.slice(1)) if (sig(r) !== sig(results[0])) fails.push(`[${area}] visit order or area changes the model (${r.v} vs ${results[0].v})`)
        const r0 = results[0]
        const expected = (DARK_BASE_TOKENS as Record<string, readonly (readonly [string, string])[]>)[area].map((x) => [x[0], norm(x[1])])
        const extra = r0.entries.filter((d) => !expected.some((e) => e[0] === d[0] && e[1] === norm(d[1]))), missing = expected.filter((e) => !r0.entries.some((d) => e[0] === d[0] && e[1] === norm(d[1])))
        if (extra.length || missing.length) fails.push(`[${area}] overlay entries differ from DARK_BASE_TOKENS: extra ${JSON.stringify(extra)} missing ${JSON.stringify(missing)}`)
        const want = [...(DOCS_ONLY_NAMES as Record<string, readonly string[]>)[area]].sort()
        if (JSON.stringify(r0.docsOnly) !== JSON.stringify(want)) fails.push(`[${area}] DOCS_ONLY_NAMES differs: got ${r0.docsOnly.filter((n) => !want.includes(n)).slice(0, 8)} missing ${want.filter((n) => !r0.docsOnly.includes(n)).slice(0, 8)}`)
    }
    // The names the golden's Home sheet reads (MC-5119): each one a pack leaves unset paints the value the judge reads.
    // Every Home job, whatever its variant, is judged with no context, so the judge resolves an unset name over the registry,
    // then DARK_BASE_TOKENS.home, and, for the light proof only, then the light prefix (COLOUR_AREA_SPECS.home.lightProofDeclarations).
    {
        const GOLDEN_READS = ['--home-angle-avatar', '--home-avatar-hue-shift', '--home-avatar-light-a', '--home-avatar-light-b', '--home-avatar-sat-a', '--home-avatar-sat-b', '--home-on-avatar', '--home-radius-pill', '--home-radius-round', '--home-space-1', '--home-text-avatar-lg', '--home-text-avatar-md']
        const SHAPE_READS = ['--home-radius-1', '--home-radius-7', '--home-radius-pill', '--home-radius-round', '--home-space-1', '--home-space-2', '--home-space-3', '--home-space-5', '--home-space-6', '--home-text-avatar-lg', '--home-text-avatar-md']
        const G = (a: string): string[] => SHELLS[a][1].map((f) => `src/styles/${f}`)
        const files = [...GLOBAL_FILES, ...G('chat'), ...G('home'), ...G('settings')]
        const registry = new Map<string, string>([...[...env.home].map(([k, v]) => [k, v[v.length - 1]] as [string, string]), ...judged.home])
        const dark = new Map<string, string>([...registry, ...DARK_BASE_TOKENS.home.map((x) => [x[0], x[1]] as [string, string])])
        const prefix = new Map<string, string>(COLOUR_AREA_SPECS.home.lightProofDeclarations!.map((d) => [d.slice(0, d.indexOf(':')).trim(), d.slice(d.indexOf(':') + 1).trim()]))
        const light = new Map<string, string>([...dark, ...prefix])
        const golden = strFromU8(unzipSync(new Uint8Array(readFileSync(ROOT + 'src/ts/themePack/goldens/banana-cocoa.risutheme')))['home.css'])
        const shapeText = shapeOnlySheet(judgeAreaSheet('home', golden, undefined, 'home').canonical, shapeTokenNames('home'))
        const shapeReads = [...new Set([...shapeText.matchAll(/var\(\s*(--[\w-]+)/g)].map((m) => m[1]))].filter((n) => env.home.has(n) && !new RegExp(`(^|[;{\\s])${n}\\s*:`).test(shapeText)).sort()
        // the pins keep the loop below from passing over nothing: a changed producer or allowlist must be looked at
        if (JSON.stringify(shapeReads) !== JSON.stringify(SHAPE_READS)) fails.push('[home/no base] the golden shape variant reads other names: ' + shapeReads)
        if (!GOLDEN_READS.some((n) => SHAPE_READS.includes(n))) fails.push('[home/no base] the shape variant reads none of the golden names')
        // no base: Home applies its shape variant alone today, so the root carries no pack attribute
        const bare = runtime('home', files, 'home', {})
        for (const n of shapeReads) {
            const painted = bare.has(n) ? rt(bare.get(n)!, bare) : 'UNDECLARED', want = resolve(`var(${n})`, dark)
            if (!same(want, painted)) fails.push(`[home/no base] ${n}: judged ${want} | painted ${painted}`)
        }
        // light base: the dark-base block also serves the light base for every name home-light-base.css leaves out
        const lit = runtime('home', files, 'home', { 'data-theme-pack-base': 'light', 'data-theme-pack-area': 'home' })
        let visited = 0
        for (const n of GOLDEN_READS) {
            visited++
            const painted = lit.has(n) ? rt(lit.get(n)!, lit) : 'UNDECLARED', want = resolve(`var(${n})`, light)
            if (!same(want, painted)) fails.push(`[home/light] ${n}: judged ${want} | painted ${painted}`)
        }
        if (visited !== 12) fails.push('[home/light] visited ' + visited)
    }
    for (const n of Object.keys(BENIGN)) if (!usedBenign.has(n)) fails.push(`stale benign entry ${n}`)
    for (const n of USER_DERIVED) if (!usedDerived.has(n)) fails.push(`stale user-derived entry ${n}`)
    for (const [k, why] of unrecSeen) {
        if (!(k in ALLOW) || !ALLOW[k]) fails.push(`unclassified block: ${k} (${why})`)
        else if (colourBlocks.has(k) && !ALLOW[k].startsWith('COLOUR ')) fails.push(`allow-listed block declares colour names without a COLOUR reason: ${k}`)
    }
    for (const k of Object.keys(ALLOW)) if (!unrecSeen.has(k)) fails.push(`stale allow entry: ${k}`)
    expect(fails).toEqual([])
})
