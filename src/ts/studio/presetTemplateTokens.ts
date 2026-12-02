/**
 * The two token totals of a preset's prompt template, as the classic prompt page shows them (fixed: macros that
 * depend on the character fill in consistently; exact: they do not). They count what `tokenizePreset` counts, through
 * Studio's own counter route: a local tokenizer counts exactly as the app would, and an online-only tokenizer is never
 * called, so its total is an estimate that says so. Nothing is cached here: every call counts the list it is given.
 */
import { createTokenCounter, type TokenRoute } from './longText/tokenCount'

export type TotalsDeps = {
    encode(text: string): Promise<ArrayLike<number>>
    modelName(): string
    route(): TokenRoute
    /** The risuChatParser step of `tokenizeAccurate`; `consistantChar` is on for the fixed total only. */
    parse(text: string, consistantChar: boolean): string
}

export type TotalsEstimate = 'online-only' | 'unavailable' | 'error'

export type PresetTotals = { fixed: number; exact: number; model: string; estimate: TotalsEstimate | null }

/**
 * The texts `tokenizePreset` counts: `text` of plain and jailbreak items and a non-empty `innerFormat` of the four
 * typed kinds. `cot`, `chatML`, `defaultText` and every other type are not counted. A counted value that is not a
 * string is skipped, and so is an entry that is not an object.
 */
export function countedTexts(template: readonly unknown[]): string[] {
    const texts: string[] = []
    for (const entry of template) {
        if (typeof entry !== 'object' || entry === null) {
            continue
        }
        const item = entry as Record<string, unknown>
        switch (item.type) {
            case 'plain':
            case 'jailbreak':
                if (typeof item.text === 'string') {
                    texts.push(item.text)
                }
                break
            case 'persona':
            case 'description':
            case 'authornote':
            case 'memory':
                if (typeof item.innerFormat === 'string' && item.innerFormat !== '') {
                    texts.push(item.innerFormat)
                }
                break
        }
    }
    return texts
}

function safeModelName(deps: TotalsDeps): string {
    try {
        return deps.modelName()
    } catch {
        return ''
    }
}

function routeEstimate(deps: TotalsDeps): TotalsEstimate | null {
    try {
        const route = deps.route()
        return route.kind === 'online-only' ? 'online-only' : route.kind === 'unavailable' ? 'unavailable' : null
    } catch {
        return 'error'
    }
}

/** Counts one list. Never rejects; a count that could not use the tokenizer is an estimate with its reason. */
export async function countPresetTemplate(template: readonly unknown[], deps: TotalsDeps): Promise<PresetTotals> {
    const texts = countedTexts(template)
    let estimate: TotalsEstimate | null = routeEstimate(deps)
    let model = safeModelName(deps)
    const totals = { fixed: 0, exact: 0 }

    for (const consistantChar of [true, false]) {
        const counter = createTokenCounter({
            encode: (text) => deps.encode(text),
            modelName: () => deps.modelName(),
            route: () => deps.route(),
            // `tokenizeAccurate` removes the first `{{slot}}` only, then runs the parser.
            prepare: (text) => deps.parse(text.replace('{{slot}}', ''), consistantChar),
        })
        let sum = 0
        for (const text of texts) {
            const result = await counter.count(text)
            sum += result.count
            model = result.model
            if (result.kind === 'estimate') {
                estimate = estimate ?? result.reason
            }
        }
        if (consistantChar) {
            totals.fixed = sum
        } else {
            totals.exact = sum
        }
    }
    return { fixed: totals.fixed, exact: totals.exact, model, estimate }
}

let seam: TotalsDeps | null = null
let loaded: Promise<TotalsDeps> | null = null

/** The app's tokenizer, settings and parser. Heavy, so it is imported on the first request only. */
async function loadAppDeps(): Promise<TotalsDeps> {
    const [tokenizer, app, database, plugins, models, parser] = await Promise.all([
        import('../tokenizer'),
        import('./longText/tokenCountApp'),
        import('../storage/database.svelte'),
        import('../plugins/plugins.svelte'),
        import('../model/modellist'),
        import('../parser/parser.svelte'),
    ])
    return {
        encode: (text) => tokenizer.encode(text),
        modelName: () => models.getModelInfo(database.getDatabase().aiModel).name,
        route: () => {
            const db = database.getDatabase()
            const provider = plugins.pluginV2.providerOptions.get(db.currentPluginProvider)
            return app.resolveTokenRoute({
                aiModel: db.aiModel,
                customTokenizer: db.customTokenizer,
                pluginTokenizer: provider?.tokenizer,
                hasPluginTokenizerFunc: typeof provider?.tokenizerFunc === 'function',
                modelTokenizer: models.getModelInfo(db.aiModel).tokenizer,
                googleClaudeTokenizing: db.googleClaudeTokenizing,
            })
        },
        parse: (text, consistantChar) => parser.risuChatParser(text, { tokenizeAccurate: true, consistantChar }),
    }
}

function load(): Promise<TotalsDeps> {
    if (loaded === null) {
        loaded = loadAppDeps().catch((error: unknown) => {
            loaded = null
            throw error
        })
    }
    return loaded
}

/** The totals of `template` with the active model; `null` when the tokenizer modules could not load. */
export async function requestPresetTotals(template: readonly unknown[]): Promise<PresetTotals | null> {
    try {
        return await countPresetTemplate(template, seam ?? await load())
    } catch {
        return null
    }
}

/** Replaces the counter's dependencies, or restores the real ones with `null`. */
export function setPresetTotalsDepsForTests(deps: TotalsDeps | null): void {
    seam = deps
}
