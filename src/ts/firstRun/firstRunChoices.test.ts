// @vitest-environment happy-dom

/**
 * The first-run choices as pure rules: the steps a set of answers shows, what the answers resolve to, and the database
 * fields the choices write. Faked: `setPreset` (it writes values no choice produces, so the order of the writes shows),
 * the preset table, the live database holder and the theme refresh. Nothing here renders Welcome.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from '../storage/database.svelte'

const box = vi.hoisted(() => ({
    state: { db: {} as unknown } as { db: unknown },
    order: [] as string[],
    flagAtThemeRefresh: undefined as unknown,
    flagAtRedrain: undefined as unknown,
    modesAtThemeRefresh: undefined as unknown,
}))

vi.mock('../storage/database.svelte', () => ({
    setPreset: (db: Record<string, unknown>) => {
        box.order.push('setPreset')
        db.maxContext = 9999
        db.maxResponse = 9999
        db.aiModel = 'preset'
        db.subModel = 'preset'
        return db
    },
}))
vi.mock('../process/templates/templates', () => ({ prebuiltPresets: { OAI2: { name: 'oai2' } } }))
vi.mock('../stores.svelte', () => ({ DBState: box.state }))
vi.mock('../gui/colorscheme', () => ({
    updateTextThemeAndCSS: () => {
        box.order.push('theme')
        box.flagAtThemeRefresh = (box.state.db as { didFirstSetup?: unknown }).didFirstSetup
        const { visibleModes, hideUnusedModes } = box.state.db as { visibleModes?: unknown, hideUnusedModes?: unknown }
        box.modesAtThemeRefresh = { visibleModes, hideUnusedModes }
    },
}))

import { switcherEntries } from 'src/lib/UI/Home/homeSwitcher'
import { FIRST_RUN_MODELS } from '../model/firstRunModels'
import { HOME_MODES, isRepairState, lockOf, showAllModes, type ModeState } from '../storage/homeModes'
import {
    FIRST_RUN_LANGUAGES,
    MEMORY_SIZES,
    applyFirstRunChoices,
    detectLanguage,
    finishFirstRun,
    keyAdvisory,
    languageToWrite,
    offersHideUnused,
    standardKeyPrefix,
    nicknameReady,
    providerTakesKey,
    resolveChoices,
    stepsFor,
    useStepReady,
    type ChatLanguageChoice,
    type FirstRunChoices,
    type FirstRunLanguage,
    type FirstRunProvider,
    type FirstRunState,
    type MemoryChoice,
} from './firstRunChoices'

type FakeDb = Record<string, unknown> & {
    google: { accessToken: string }
    personas: Array<{ name: string, icon: string, personaPrompt: string, note: string }>
}

function freshDb(language = 'en'): FakeDb {
    return {
        language,
        username: 'User',
        userIcon: 'old-icon',
        personaPrompt: 'old prompt',
        userNote: 'a note',
        selectedPersona: 0,
        personas: [{ name: 'User', icon: 'old-icon', personaPrompt: 'old prompt', note: 'a note' }],
        google: { accessToken: '' },
        claudeAPIKey: '',
        openAIKey: '',
        openrouterKey: '',
        translator: 'untouched',
        translatorType: 'untouched',
        autoTranslate: false,
        useAutoTranslateInput: false,
        maxContext: 1,
        maxResponse: 1,
        aiModel: 'untouched',
        subModel: 'untouched',
        openrouterRequestModel: 'untouched',
        textTheme: 'untouched',
        claudeCachingExperimental: false,
    }
}

function choices(over: Partial<FirstRunChoices> = {}): FirstRunChoices {
    return {
        provider: 'later',
        apiKey: '',
        memory: 'balanced',
        chatLanguage: 'unchanged',
        persona: { name: '', description: '', keepPicture: true },
        onlyMode: null,
        ...over,
    }
}

function state(over: Partial<FirstRunState> = {}): FirstRunState {
    return {
        skipped: false,
        appLanguage: 'en',
        use: 'stories',
        hideUnused: false,
        name: '',
        description: '',
        keepPicture: false,
        wantsNickname: null,
        provider: 'claude',
        apiKey: '',
        setUpNow: null,
        memory: 'balanced',
        chatLanguage: 'unchanged',
        ...over,
    }
}

const apply = (db: FakeDb, c: FirstRunChoices): FakeDb => applyFirstRunChoices(db as unknown as Database, c) as unknown as FakeDb

beforeEach(() => {
    box.order.length = 0
    box.flagAtThemeRefresh = undefined
    box.flagAtRedrain = undefined
    box.modesAtThemeRefresh = undefined
})

afterEach(() => {
    delete window.__risuTaniumOpenedFiles
})

/** The key a first-run write put into the connection of provider, or undefined when that provider has none. */
function connectionKeyOf(db: FakeDb, provider: string): string | undefined {
    const conns = (db.connections ?? []) as Array<{ provider: string, key: string }>
    return conns.find((conn) => conn.provider === provider)?.key
}

describe('provider, model and key', () => {
    test.each([
        ['claude', 'anthropic'],
        ['openai', 'openai'],
        ['openrouter', 'openrouter'],
    ] as const)('%s writes the trimmed key only into the %s connection, never a legacy field', (provider, connectionProvider) => {
        const db = apply(freshDb(), choices({ provider, apiKey: 'K-1' }))

        for (const other of ['anthropic', 'openai', 'openrouter', 'google']) {
            expect(connectionKeyOf(db, other)).toBe(other === connectionProvider ? 'K-1' : undefined)
        }
        expect([db.claudeAPIKey, db.openAIKey, db.openrouterKey, db.google.accessToken]).toEqual(['', '', '', ''])
    })

    test('gemini writes its key into the google connection and nowhere else, with the recommended model', () => {
        const db = apply(freshDb(), choices({ provider: 'gemini', apiKey: 'K-2' }))

        expect(connectionKeyOf(db, 'google')).toBe('K-2')
        expect(db.google.accessToken).toBe('')
        expect(db.openAIKey).toBe('')
        expect(db.claudeAPIKey).toBe('')
        expect(db.aiModel).toBe(FIRST_RUN_MODELS.gemini)
        expect(db.subModel).toBe(FIRST_RUN_MODELS.gemini)
        expect(FIRST_RUN_MODELS.gemini).toBe('gemini-flash-latest')
    })

    test.each(['claude', 'openai'] as const)('%s sets both models from the first-run table', (provider) => {
        const db = apply(freshDb(), choices({ provider, apiKey: 'K' }))

        expect(db.aiModel).toBe(FIRST_RUN_MODELS[provider])
        expect(db.subModel).toBe(FIRST_RUN_MODELS[provider])
    })

    test('openrouter sets the free router model; horde sets the auto model; later changes no model', () => {
        const router = apply(freshDb(), choices({ provider: 'openrouter', apiKey: 'K' }))
        expect([router.aiModel, router.subModel, router.openrouterRequestModel]).toEqual(['openrouter', 'openrouter', 'risu/free'])

        const horde = apply(freshDb(), choices({ provider: 'horde' }))
        expect([horde.aiModel, horde.subModel]).toEqual(['horde:::auto', 'horde:::auto'])

        const later = apply(freshDb(), choices({ provider: 'later' }))
        expect([later.aiModel, later.subModel]).toEqual(['preset', 'preset'])
    })

    test('a provider without a key field writes no key', () => {
        const db = apply(freshDb(), choices({ provider: 'horde', apiKey: 'ignored' }))

        expect([db.claudeAPIKey, db.openAIKey, db.openrouterKey, db.google.accessToken]).toEqual(['', '', '', ''])
        expect(db.connections).toBeUndefined()
    })
})

describe('memory', () => {
    test('the size table', () => {
        expect(MEMORY_SIZES).toEqual({
            cheap: { maxContext: 8000, maxResponse: 500 },
            balanced: { maxContext: 12000, maxResponse: 800 },
            memory: { maxContext: 16000, maxResponse: 1000 },
            unlimited: { maxContext: 100000, maxResponse: 1000 },
        })
    })

    test.each(Object.keys(MEMORY_SIZES) as MemoryChoice[])('%s writes its sizes', (memory) => {
        const db = apply(freshDb(), choices({ memory }))

        expect([db.maxContext, db.maxResponse]).toEqual([MEMORY_SIZES[memory].maxContext, MEMORY_SIZES[memory].maxResponse])
    })
})

describe('preset order', () => {
    test('the preset is applied first: the person\'s memory and model replace what it wrote', () => {
        const db = apply(freshDb(), choices({ provider: 'claude', apiKey: 'K', memory: 'cheap' }))

        expect(box.order[0]).toBe('setPreset')
        expect([db.maxContext, db.maxResponse]).toEqual([8000, 500])
        expect(db.aiModel).toBe(FIRST_RUN_MODELS.claude)
        expect(db.textTheme).toBe('highcontrast')
        expect(db.claudeCachingExperimental).toBe(true)
    })
})

describe('skip and set-up-later resolve to the defaults', () => {
    test('skip setup resolves to Balanced, unchanged chat language, no provider and no persona', () => {
        const resolved = resolveChoices(state({ skipped: true, memory: 'unlimited', chatLanguage: 'englishProcessing', appLanguage: 'ko', provider: 'claude', apiKey: 'K' }))

        expect(resolved).toEqual({
            provider: 'later',
            apiKey: '',
            memory: 'balanced',
            chatLanguage: 'unchanged',
            persona: { name: '', description: '', keepPicture: false },
            onlyMode: null,
        })
        const db = apply(freshDb(), resolved as FirstRunChoices)
        expect([db.maxContext, db.maxResponse]).toEqual([12000, 800])
        expect([db.aiModel, db.subModel]).toEqual(['preset', 'preset'])
        expect(db.textTheme).toBe('highcontrast')
    })

    test.each(['horde', 'later'] as const)('%s with No discards an earlier Unlimited and chat-language answer', (provider) => {
        const resolved = resolveChoices(state({ provider, setUpNow: false, memory: 'unlimited', chatLanguage: 'englishProcessing', appLanguage: 'ko' }))

        expect(resolved?.memory).toBe('balanced')
        expect(resolved?.chatLanguage).toBe('unchanged')
    })

    test.each(['horde', 'later'] as const)('%s with Yes keeps the memory and chat-language answers', (provider) => {
        const resolved = resolveChoices(state({ provider, setUpNow: true, memory: 'unlimited', chatLanguage: 'ownLanguage', appLanguage: 'ko' }))

        expect(resolved?.memory).toBe('unlimited')
        expect(resolved?.chatLanguage).toBe('ownLanguage')
    })

    test('an English app language never carries a chat-language answer', () => {
        expect(resolveChoices(state({ appLanguage: 'en', chatLanguage: 'englishProcessing' }))?.chatLanguage).toBe('unchanged')
    })

    test('an unanswered question resolves to nothing', () => {
        expect(resolveChoices(state({ use: null }))).toBeNull()
        expect(resolveChoices(state({ provider: null }))).toBeNull()
        expect(resolveChoices(state({ provider: 'horde', setUpNow: null }))).toBeNull()
    })
})

describe('chat language table', () => {
    const TRANSLATORS: Record<FirstRunLanguage, string> = { de: 'de', en: 'en', ko: 'ko', cn: 'zh', vi: 'vi', es: 'es', 'zh-Hant': 'zh-TW', ja: 'ja' }

    test.each(FIRST_RUN_LANGUAGES.flatMap((code) => (['english', 'unchanged', 'englishProcessing', 'ownLanguage'] as ChatLanguageChoice[]).map((choice) => [code, choice] as const)))('%s with %s', (code, choice) => {
        const db = apply(freshDb(code), choices({ chatLanguage: choice }))

        if (choice === 'english' || choice === 'unchanged') {
            expect([db.translator, db.translatorType, db.autoTranslate, db.useAutoTranslateInput]).toEqual(['untouched', 'untouched', false, false])
        } else if (choice === 'ownLanguage') {
            expect([db.translator, db.translatorType, db.autoTranslate, db.useAutoTranslateInput]).toEqual([TRANSLATORS[code], 'untouched', false, false])
        } else {
            expect([db.translator, db.translatorType, db.autoTranslate, db.useAutoTranslateInput]).toEqual([TRANSLATORS[code], 'google', true, true])
        }
    })

    test('an app language outside the table writes no translator', () => {
        const db = apply(freshDb('fr'), choices({ chatLanguage: 'englishProcessing' }))

        expect(db.translator).toBe('untouched')
    })
})

describe('persona', () => {
    test('a named persona with a description and a kept picture writes the fields and syncs the selected persona', () => {
        const db = apply(freshDb(), choices({ persona: { name: 'Mina', description: 'A traveller.', keepPicture: true } }))

        expect([db.username, db.personaPrompt, db.userIcon]).toEqual(['Mina', 'A traveller.', 'old-icon'])
        expect(db.personas[0]).toEqual({ name: 'Mina', icon: 'old-icon', personaPrompt: 'A traveller.', note: 'a note' })
    })

    test('an empty name keeps the current username instead of writing an empty one', () => {
        const db = apply(freshDb(), choices({ persona: { name: '', description: '', keepPicture: true } }))

        expect(db.username).toBe('User')
        expect(db.personas[0].name).toBe('User')
    })

    test('a persona without a picture or description clears both, in the database and the selected persona', () => {
        const db = apply(freshDb(), choices({ persona: { name: '', description: '', keepPicture: false } }))

        expect([db.personaPrompt, db.userIcon]).toEqual(['', ''])
        expect([db.personas[0].personaPrompt, db.personas[0].icon]).toEqual(['', ''])
    })

    test('tools with a nickname carries only the nickname; tools with No leaves the default name', () => {
        const yes = resolveChoices(state({ use: 'tools', wantsNickname: true, name: '  Kai ', description: 'ignored', keepPicture: true }))
        expect(yes?.persona).toEqual({ name: 'Kai', description: '', keepPicture: false })

        const no = resolveChoices(state({ use: 'tools', wantsNickname: false, name: 'ignored' }))
        expect(no?.persona).toEqual({ name: '', description: '', keepPicture: false })
        const db = apply(freshDb(), no as FirstRunChoices)
        expect([db.username, db.personaPrompt, db.userIcon]).toEqual(['User', '', ''])
    })

    test('a key typed with surrounding spaces resolves to the trimmed key', () => {
        const resolved = resolveChoices(state({ provider: 'claude', apiKey: '  sk-test  ' }))

        expect(resolved?.apiKey).toBe('sk-test')
    })

    test('stories and both trim the name and keep the description and picture answer', () => {
        const resolved = resolveChoices(state({ use: 'both', name: ' Mina ', description: 'A traveller.', keepPicture: true }))

        expect(resolved?.persona).toEqual({ name: 'Mina', description: 'A traveller.', keepPicture: true })
    })
})

describe('hiding unused modes', () => {
    /** A database holding the mode fields in the shapes the real loader produces. */
    const defaultModesDb = (): FakeDb => ({ ...freshDb(), visibleModes: [...HOME_MODES], hideUnusedModes: false })

    test('the checkbox is offered for stories and tools, never for both or before a pick', () => {
        expect(offersHideUnused('stories')).toBe(true)
        expect(offersHideUnused('tools')).toBe(true)
        expect(offersHideUnused('both')).toBe(false)
        expect(offersHideUnused(null)).toBe(false)
    })

    test('a ticked box resolves stories to Roleplay only and tools to Utility only', () => {
        expect(resolveChoices(state({ use: 'stories', hideUnused: true }))?.onlyMode).toBe('rp')
        expect(resolveChoices(state({ use: 'tools', wantsNickname: false, hideUnused: true }))?.onlyMode).toBe('utility')
    })

    test('an unticked box, and a stale tick for both, resolve to no mode', () => {
        expect(resolveChoices(state({ use: 'both', hideUnused: true }))?.onlyMode).toBeNull()
        expect(resolveChoices(state({ use: 'stories', hideUnused: false }))?.onlyMode).toBeNull()
        expect(resolveChoices(state({ use: 'tools', wantsNickname: false, hideUnused: false }))?.onlyMode).toBeNull()
    })

    test('skip setup never carries a tick', () => {
        expect(resolveChoices(state({ skipped: true, use: 'stories', hideUnused: true }))?.onlyMode).toBeNull()
    })

    test.each([
        ['rp', ['rp']],
        ['utility', ['utility']],
    ] as const)('applying only mode %s remembers that set and turns hiding on, in a new array', (onlyMode, expected) => {
        const before = defaultModesDb()
        const previousSet = before.visibleModes

        const db = apply(before, choices({ onlyMode }))

        expect(db.visibleModes).toEqual(expected)
        expect(db.hideUnusedModes).toBe(true)
        expect(db.visibleModes).not.toBe(previousSet)
    })

    test('no only mode leaves non-default mode fields untouched, writes none that are absent and never sets the setup flag', () => {
        const stored = (): FakeDb => ({ ...freshDb(), visibleModes: ['hybrid', 'utility'], hideUnusedModes: true })
        const resolvedSkip = resolveChoices(state({ skipped: true, use: 'stories', hideUnused: true })) as FirstRunChoices
        const resolvedUnticked = resolveChoices(state({ use: 'stories', hideUnused: false })) as FirstRunChoices

        for (const applied of [choices(), resolvedSkip, resolvedUnticked]) {
            const db = apply(stored(), applied)

            expect(db.visibleModes).toEqual(['hybrid', 'utility'])
            expect(db.hideUnusedModes).toBe(true)
        }
        const bare = apply(freshDb(), choices({ provider: 'claude', apiKey: 'K', chatLanguage: 'englishProcessing', persona: { name: 'Mina', description: 'd', keepPicture: true } }))
        expect(Object.keys(bare)).not.toContain('hideUnusedModes')
        expect(Object.keys(bare)).not.toContain('visibleModes')
        expect(Object.keys(bare)).not.toContain('didFirstSetup')
    })

    test('the modes are set before the theme refresh and the setup flag comes last', () => {
        box.state.db = defaultModesDb()

        finishFirstRun(choices({ onlyMode: 'rp' }))

        expect(box.order).toEqual(['setPreset', 'theme'])
        expect(box.modesAtThemeRefresh).toEqual({ visibleModes: ['rp'], hideUnusedModes: true })
        expect(box.flagAtThemeRefresh).toBeUndefined()
        expect((box.state.db as { didFirstSetup?: unknown }).didFirstSetup).toBe(true)
    })

    test.each([
        ['rp'],
        ['utility'],
    ] as const)('after finishing with only %s, Home has no switcher, Settings shows the repair state, and Show all restores three modes', (onlyMode) => {
        box.state.db = defaultModesDb()

        finishFirstRun(choices({ onlyMode }))

        const modes = box.state.db as ModeState
        expect(switcherEntries(modes)).toEqual([])
        expect(isRepairState(modes)).toBe(true)
        expect(lockOf(onlyMode, modes)).toBe('last')
        showAllModes(modes)
        expect(switcherEntries(modes)).toHaveLength(3)
    })
})

describe('key advisory', () => {
    test.each([
        ['claude', 'sk-abc', true],
        ['openai', 'sk-abc', true],
        ['openrouter', 'sk-or-abc', true],
        ['gemini', 'AIzaSyAbc', true],
        ['gemini', 'sk-abc', false],
        ['claude', 'AIzaSyAbc', false],
        ['openai', 'abc', false],
    ] as const)('%s with %s: standard prefix %s', (provider, key, standard) => {
        expect(keyAdvisory(provider, key)).toEqual({ ready: true, standardPrefix: standard })
    })

    test('a non-standard key is still ready, so the advisory never blocks Continue', () => {
        expect(keyAdvisory('claude', 'abc').ready).toBe(true)
    })

    test('an empty or whitespace key is not ready and has no standard prefix', () => {
        expect(keyAdvisory('claude', '')).toEqual({ ready: false, standardPrefix: false })
        expect(keyAdvisory('gemini', '   ')).toEqual({ ready: false, standardPrefix: false })
    })

    test('the prefix is judged on the trimmed key', () => {
        expect(keyAdvisory('claude', '  sk-abc ')).toEqual({ ready: true, standardPrefix: true })
    })

    test('the displayed standard prefix is the one the advisory judges against', () => {
        expect(standardKeyPrefix('claude')).toBe('sk-')
        expect(standardKeyPrefix('openai')).toBe('sk-')
        expect(standardKeyPrefix('openrouter')).toBe('sk-')
        expect(standardKeyPrefix('gemini')).toBe('AIza')
        expect(standardKeyPrefix('horde')).toBe('')
        expect(standardKeyPrefix('later')).toBe('')
    })

    test('horde and later take no key', () => {
        expect(providerTakesKey('horde')).toBe(false)
        expect(providerTakesKey('later')).toBe(false)
        expect((['claude', 'openai', 'gemini', 'openrouter'] as FirstRunProvider[]).every(providerTakesKey)).toBe(true)
        expect(keyAdvisory('horde', 'sk-abc').standardPrefix).toBe(false)
    })
})

describe('steps', () => {
    test('the persona step becomes the nickname step for tools', () => {
        expect(stepsFor(state({ use: 'tools' })).steps).toContain('nickname')
        expect(stepsFor(state({ use: 'tools' })).steps).not.toContain('persona')
        expect(stepsFor(state({ use: 'stories' })).steps).toContain('persona')
        expect(stepsFor(state({ use: 'both' })).steps).not.toContain('nickname')
    })

    test('the English app language has no chat-language step; any other has one before memory', () => {
        expect(stepsFor(state({ appLanguage: 'en' })).steps).toEqual(['welcome', 'use', 'persona', 'provider', 'memory', 'review'])
        expect(stepsFor(state({ appLanguage: 'ko' })).steps).toEqual(['welcome', 'use', 'persona', 'provider', 'chatLanguage', 'memory', 'review'])
    })

    test('horde and later with No have no memory or chat-language step; with Yes they do', () => {
        for (const provider of ['horde', 'later'] as const) {
            expect(stepsFor(state({ provider, setUpNow: false, appLanguage: 'ko' })).steps).toEqual(['welcome', 'use', 'persona', 'provider', 'review'])
            expect(stepsFor(state({ provider, setUpNow: true, appLanguage: 'ko' })).steps).toEqual(['welcome', 'use', 'persona', 'provider', 'chatLanguage', 'memory', 'review'])
        }
    })

    test('an unanswered set-up-now question has no default: the list reports that it needs an answer', () => {
        for (const provider of ['horde', 'later'] as const) {
            const list = stepsFor(state({ provider, setUpNow: null, appLanguage: 'ko' }))

            expect(list.needsAnswer).toBe('setUpNow')
            expect(list.steps).toEqual(['welcome', 'use', 'persona', 'provider'])
        }
    })

    test('a keyed provider, or none chosen yet, needs no extra answer', () => {
        expect(stepsFor(state({ provider: 'claude' })).needsAnswer).toBeNull()
        expect(stepsFor(state({ provider: null })).needsAnswer).toBeNull()
    })

    test('the Use step has no preselection: it is ready only after a pick', () => {
        expect(useStepReady(null)).toBe(false)
        expect(useStepReady('stories')).toBe(true)
        expect(useStepReady('both')).toBe(true)
        expect(useStepReady('tools')).toBe(true)
    })
})

describe('nickname', () => {
    test('with Yes a nickname is required before Continue; with No nothing is; unanswered is not ready', () => {
        expect(nicknameReady(true, '')).toBe(false)
        expect(nicknameReady(true, '   ')).toBe(false)
        expect(nicknameReady(true, 'Kai')).toBe(true)
        expect(nicknameReady(false, '')).toBe(true)
        expect(nicknameReady(null, 'Kai')).toBe(false)
    })
})

describe('app language', () => {
    test.each(FIRST_RUN_LANGUAGES.filter((code) => code !== 'zh-Hant'))('a %s browser language is supported and shown', (code) => {
        expect(detectLanguage(`${code}-XX`)).toEqual({ shown: code, supported: true })
    })

    test.each([
        ['zh', 'cn'], ['zh-CN', 'cn'], ['zh-SG', 'cn'], ['zh-Hans', 'cn'], ['zh-Hans-CN', 'cn'], ['zh_CN', 'cn'],
        ['zh-TW', 'zh-Hant'], ['zh-HK', 'zh-Hant'], ['zh-MO', 'zh-Hant'], ['zh-Hant', 'zh-Hant'], ['zh-Hant-HK', 'zh-Hant'],
        ['zh-Hans-TW', 'cn'], ['ZH-tw', 'zh-Hant'],
    ])('a %s browser language shows %s and is supported', (tag, shown) => {
        expect(detectLanguage(tag)).toEqual({ shown, supported: true })
    })

    test('a Chinese browser language is written at mount', () => {
        expect(languageToWrite('mount', detectLanguage('zh-TW'), null)).toBe('zh-Hant')
        expect(languageToWrite('mount', detectLanguage('zh-CN'), null)).toBe('cn')
    })

    test('es-ES and ko-KR are supported; fr-FR shows en and is unsupported', () => {
        expect(detectLanguage('es-ES')).toEqual({ shown: 'es', supported: true })
        expect(detectLanguage('ko-KR')).toEqual({ shown: 'ko', supported: true })
        expect(detectLanguage('fr-FR')).toEqual({ shown: 'en', supported: false })
    })

    test('a supported browser language is written at mount; an unsupported one writes nothing at mount', () => {
        expect(languageToWrite('mount', detectLanguage('es-ES'), null)).toBe('es')
        expect(languageToWrite('mount', detectLanguage('fr-FR'), null)).toBeNull()
    })

    test('an unsupported browser language writes en on Start and on Skip, and nothing on Restore', () => {
        const detected = detectLanguage('fr-FR')

        expect(languageToWrite('start', detected, null)).toBe('en')
        expect(languageToWrite('skip', detected, null)).toBe('en')
        expect(languageToWrite('restore', detected, null)).toBeNull()
    })

    test('a restore writes no language even for a supported browser language, and a picked language wins on Start', () => {
        expect(languageToWrite('restore', detectLanguage('es-ES'), null)).toBeNull()
        expect(languageToWrite('start', detectLanguage('fr-FR'), 'ja')).toBe('ja')
    })
})

describe('finishing', () => {
    test('the flag is the last write: the theme refresh sees it unset, the opened-files re-drain sees it set, once', () => {
        const db = freshDb()
        box.state.db = db
        const redrain = vi.fn(() => {
            box.order.push('redrain')
            box.flagAtRedrain = (box.state.db as { didFirstSetup?: unknown }).didFirstSetup
        })
        window.__risuTaniumOpenedFiles = redrain

        finishFirstRun(choices({ provider: 'claude', apiKey: 'K' }))

        expect(box.order).toEqual(['setPreset', 'theme', 'redrain'])
        expect(box.flagAtThemeRefresh).toBeUndefined()
        expect(box.flagAtRedrain).toBe(true)
        expect(redrain).toHaveBeenCalledTimes(1)
        expect(connectionKeyOf(db, 'anthropic')).toBe('K')
    })

    test('without an opened-files hook the finish still sets the flag', () => {
        const db = freshDb()
        box.state.db = db

        finishFirstRun(choices())

        expect((box.state.db as { didFirstSetup?: unknown }).didFirstSetup).toBe(true)
    })
})

describe('model-data downloads', () => {
    test.each(['claude', 'openai', 'gemini', 'openrouter', 'horde'] as const)('choosing %s turns them on', (provider) => {
        const db = freshDb() as FakeDb & { dynamicModelRegistry?: boolean }
        db.dynamicModelRegistry = false

        applyFirstRunChoices(db as unknown as Database, choices({ provider, apiKey: provider === 'horde' ? '' : 'K' }))

        expect(db.dynamicModelRegistry).toBe(true)
    })

    test('set-up-later and Skip leave them as they were', () => {
        const db = freshDb() as FakeDb & { dynamicModelRegistry?: boolean }
        db.dynamicModelRegistry = false

        applyFirstRunChoices(db as unknown as Database, choices({ provider: 'later' }))

        expect(db.dynamicModelRegistry).toBe(false)
    })
})
