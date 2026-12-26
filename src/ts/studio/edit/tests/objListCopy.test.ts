// TM1: the object-list wording resolves to the English text of `en.ts`, and the refusal mapping routes each rule to its
// own sentence. The component tests (restore sheet, History panel) pin where the text is shown.
import { describe, expect, test } from 'vitest'
import { language } from '../../../../lang'
import { OBJ_LIST_MESSAGES, OBJ_PROPS } from '../../history/objectLists'
import type { ObjDeletedItem, ObjLabel } from '../../history/objectListOps'
import { LORE_SCAN_DECORATORS } from '../../../process/loreScanDecorators'
import {
    loreDecoratorCopy,
    loreStepText,
    objItemPreview,
    objListChanged,
    objListEarlierVisit,
    objListIdTaken,
    objListLine,
    objListMixed,
    objRefusalText,
    onboardingStepText,
    regexImportBadText,
    regexStepText,
    removedOnboardingPreview,
} from '../objListCopy'
import type { RemovedOnboarding } from '../../history/removedOnboarding'

describe('the message table resolves to language keys', () => {
    test('every key the table names exists in the language', () => {
        for (const key of Object.values(OBJ_LIST_MESSAGES.lore)) {
            expect(language[key]).toBeDefined()
        }
    })

    test('the restore line counts one change or several, and the notes are the plain sentences', () => {
        expect(objListLine('lore', 1)).toBe('Lorebook: undo 1 change')
        expect(objListLine('lore', 4)).toBe('Lorebook: undo 4 changes')
        expect(objListChanged('lore')).toBe(language.studioLoreRestoreChanged)
        expect(objListEarlierVisit('lore')).toBe(language.studioLoreRestoreEarlierVisit)
        expect(objListIdTaken('lore')).toBe(language.studioLoreRestoreIdTaken)
        expect(objListMixed('lore')).toBe(language.studioLoreRevertMixed)
    })
})

describe('objRefusalText', () => {
    test('idTaken and mixed have their own sentence; changed and no list rule fall back to the precondition text', () => {
        expect(objRefusalText({ obj: { list: 'lore', kind: 'idTaken' } })).toBe(language.studioLoreRestoreIdTaken)
        expect(objRefusalText({ obj: { list: 'lore', kind: 'mixed' } })).toBe(language.studioLoreRevertMixed)
        expect(objRefusalText({ obj: { list: 'lore', kind: 'changed' } })).toBeNull()
        expect(objRefusalText({})).toBeNull()
    })
})

describe('loreStepText', () => {
    const label = (action: ObjLabel['action'], name: string | null, extra: Partial<ObjLabel> = {}): ObjLabel => ({ kind: 'obj', list: 'lore', action, name, ...extra })

    test('each action reads as its own sentence, with the name', () => {
        expect(loreStepText(label('add', 'Dragon'))).toBe('Added "Dragon"')
        expect(loreStepText(label('delete', 'Dragon', { count: 1 }))).toBe('Deleted "Dragon"')
        expect(loreStepText(label('move', 'Dragon'))).toBe('Moved "Dragon"')
        expect(loreStepText(label('duplicate', 'Dragon'))).toBe('Duplicated "Dragon"')
        expect(loreStepText(label('newId', 'Dragon'))).toBe('Gave "Dragon" a new ID')
        expect(loreStepText(label('link', 'Dragon'))).toBe('Made "Dragon" always active in this chat')
        expect(loreStepText(label('unlink', 'Dragon'))).toBe('Stopped "Dragon" being always active in this chat')
        expect(loreStepText(label('edit', 'Dragon', { field: 'probability' }))).toBe('Changed the probability of "Dragon"')
        expect(loreStepText(label('edit', 'Dragon', { field: 'comment' }))).toBe(`Changed ${language.name} of "Dragon"`)
        expect(loreStepText(label('edit', 'Dragon', { field: 'activationPercent' }))).toBe(`Changed ${language.studioLoreLegacyProbabilityLabel} of "Dragon"`)
        expect(loreStepText(label('folderCreate', 'Lairs'))).toBe('Added folder "Lairs"')
        expect(loreStepText(label('folderRename', 'Lairs'))).toBe('Renamed folder to "Lairs"')
        expect(loreStepText(label('folderActive', 'Lairs'))).toBe('Changed always active of folder "Lairs"')
        expect(loreStepText(label('bulkActive', null, { count: 3 }))).toBe('Changed always active of 3 entries')
        expect(loreStepText(label('bulkActive', null, { count: 1 }))).toBe('Changed always active of 1 entry')
        expect(loreStepText(label('import', null, { count: 2 }))).toBe('Imported 2 entries')
    })

    test('a folder delete says how many items went with it', () => {
        expect(loreStepText(label('folderDelete', 'Lairs', { count: 0 }))).toBe('Deleted folder "Lairs"')
        expect(loreStepText(label('folderDelete', 'Lairs', { count: 1 }))).toBe('Deleted folder "Lairs" and 1 item in it')
        expect(loreStepText(label('folderDelete', 'Lairs', { count: 5 }))).toBe('Deleted folder "Lairs" and 5 items in it')
    })

    test('an unnamed step shows what it is; a settings step shows the settings text', () => {
        expect(loreStepText(label('add', null))).toBe(`Added "${language.sidebarUi.unnamedLore}"`)
        expect(loreStepText(label('folderCreate', null))).toBe(`Added folder "${language.sidebarUi.unnamedFolder}"`)
        expect(loreStepText({ kind: 'prop', prop: 'loreSettings' })).toBe(language.studioLoreStepSettings)
    })
})

describe('onboardingStepText', () => {
    const step = (field?: string) => onboardingStepText(field === undefined ? { kind: 'prop', prop: 'onboarding' } : { kind: 'prop', prop: 'onboarding', field })

    test('the step without a field created onboarding; enabled has its own text', () => {
        expect(step()).toBe(language.studioOnboardingStepCreate)
        expect(step('enabled')).toBe(language.studioOnboardingStepToggle)
    })

    test('every other key names its own field', () => {
        const names: [string, string][] = [
            ['title', language.charOnboardingTitle],
            ['description', language.description],
            ['html', 'HTML'],
            ['mode', language.studioOnboardingFieldMode],
            ['fullCustomHTML', language.charOnboardingFullCustomHTML],
            ['floatingButton', language.charOnboardingFloatingButton],
            ['floatingButtonHTML', language.charOnboardingFloatingButtonHTML],
            ['questions', language.studioOnboardingFieldQuestions],
        ]
        for (const [field, name] of names) {
            expect(step(field), field).toBe(language.studioOnboardingStepEdit(name))
        }
        expect(Object.keys(OBJ_PROPS.onboarding.fields).sort()).toEqual([...names.map(([field]) => field), 'enabled'].sort())
    })
})

describe('objItemPreview', () => {
    const item = (entries: Record<string, unknown>[]): ObjDeletedItem => ({
        id: 'd1',
        at: 0,
        list: 'lore',
        entries: entries.map((entry, index) => ({ index, entry: entry as ObjDeletedItem['entries'][number]['entry'], counts: {} })),
    })

    test('the deleted entry, and how many more went with it', () => {
        expect(objItemPreview(item([{ comment: 'Dragon', mode: 'normal' }]))).toBe('Dragon')
        expect(objItemPreview(item([{ comment: 'Lairs', key: 'K', mode: 'folder' }, { comment: 'Dragon', mode: 'normal' }, { comment: 'Cave', mode: 'normal' }]))).toBe('Lairs and 2 more')
    })

    test('the folder is the subject even when a child row comes first; an unnamed row shows what it is', () => {
        expect(objItemPreview(item([{ comment: 'Dragon', mode: 'normal' }, { comment: 'Lairs', key: 'K', mode: 'folder' }]))).toBe('Lairs and 1 more')
        expect(objItemPreview(item([{ comment: '', key: '', mode: 'normal' }]))).toBe(language.sidebarUi.unnamedLore)
    })
})

describe('regex step and deleted-item text', () => {
    const label = (action: ObjLabel extends { action: infer A } ? A : never, name: string | null): ObjLabel => ({ kind: 'obj', list: 'regex', action, name })

    test('each list action names the script; an unnamed one shows the unnamed fallback', () => {
        expect(regexStepText(label('add', 'Alpha'))).toBe(language.studioRegexStepAdd('Alpha'))
        expect(regexStepText(label('delete', 'Alpha'))).toBe(language.studioRegexStepDelete('Alpha'))
        expect(regexStepText(label('move', 'Alpha'))).toBe(language.studioRegexStepMove('Alpha'))
        expect(regexStepText(label('duplicate', null))).toBe(language.studioRegexStepDuplicate(language.sidebarUi.unnamedScript))
        expect(regexStepText(label('add', 'Alpha'))).not.toBe(regexStepText(label('delete', 'Alpha')))
    })

    test('an import step says how many scripts it added, not the unnamed fallback', () => {
        const step: ObjLabel = { kind: 'obj', list: 'regex', action: 'import', name: null, count: 3 }
        expect(regexStepText(step)).toBe(language.studioRegexStepImport(3))
        expect(regexStepText(step)).toBe('Imported 3 scripts')
        expect(regexStepText(step)).not.toBe(language.studioRegexStepOther(language.sidebarUi.unnamedScript))
    })

    test('the bad import entry notice names the count, the first position and every reason of that entry', () => {
        expect(regexImportBadText(2, 2, [{ key: 'studioRegexWhyNotObject' }])).toBe('2 entries are not regex entries; first: entry 2, not an object')
        expect(regexImportBadText(1, 4, [{ key: 'studioRegexWhyField', field: 'in' }, { key: 'studioRegexWhyFlag' }]))
            .toBe(language.studioRegexImportBadEntry(1, 4, `${language.studioRegexWhyField('in')}, ${language.studioRegexWhyFlag}`))
        expect(language.studioRegexImportBadEntry(1, 4, 'x')).toContain('1 entry')
    })

    test('a deleted regex row previews as its name, else the unnamed script; an unreadable one says so', () => {
        const item = (entry: Record<string, unknown>): ObjDeletedItem => ({ id: 'd1', at: 0, list: 'regex', entries: [{ index: 0, entry: entry as ObjDeletedItem['entries'][number]['entry'], counts: {} }] })
        expect(objItemPreview(item({ comment: 'Alpha', in: '', out: '', type: 'editinput' }))).toBe('Alpha')
        expect(objItemPreview(item({ comment: '', in: '', out: '', type: 'editinput' }))).toBe(language.sidebarUi.unnamedScript)
        expect(objItemPreview(item({ in: '', out: '', type: 'editinput' }))).toContain(language.studioRegexWhyField('comment'))
        expect(objItemPreview(item({ comment: 'Beta', in: 5, out: '', type: 'editinput' }))).toBe(`Beta: ${language.studioRegexUnreadable(language.studioRegexWhyField('in'))}`)
    })
})

describe('loreDecoratorCopy', () => {
    test('every scan decorator has a help line and the picker count reads singular and plural', () => {
        const copy = loreDecoratorCopy()
        for (const name of LORE_SCAN_DECORATORS) {
            expect(copy.help(name).length).toBeGreaterThan(0)
        }
        expect(copy.matches(1)).toBe('1 decorator')
        expect(copy.matches(4)).toBe('4 decorators')
        expect(copy.unknown('foo')).toBe('@@foo isn\'t a decorator this app knows. It\'s ignored.')
        expect(copy.listLabel()).toBe(language.studioLoreDecoListLabel)
    })
})

describe('removedOnboardingPreview', () => {
    const cut = (text: string) => (text.length <= 4 ? text : `${text.slice(0, 4)}…`)
    const question = (row: Record<string, string>): RemovedOnboarding => ({ kind: 'question', id: 's1', at: 0, index: 1, question: row })
    const option = (row: Record<string, string>, label: Record<string, string>): RemovedOnboarding => ({ kind: 'option', id: 's1', at: 0, index: 2, option: label, questionIndex: 0, question: row })

    test('a question is its number and title, then description, then variable name, then the number alone', () => {
        expect(removedOnboardingPreview(question({ title: 'T', description: 'D', varName: 'v' }), cut)).toBe('Question 2: T')
        expect(removedOnboardingPreview(question({ title: ' ', description: 'D', varName: 'v' }), cut)).toBe('Question 2: D')
        expect(removedOnboardingPreview(question({ title: '', description: '', varName: 'v' }), cut)).toBe('Question 2: v')
        expect(removedOnboardingPreview(question({}), cut)).toBe('Question 2')
    })

    test('an option is its question and its own number and label, then value, then the number alone, each name cut on its own', () => {
        expect(removedOnboardingPreview(option({ title: 'Title one' }, { label: 'Label one', value: 'x' }), cut)).toBe('Question 1: Titl… · Option 3: Labe…')
        expect(removedOnboardingPreview(option({ title: 'T' }, { label: ' ', value: 'val' }), cut)).toBe('Question 1: T · Option 3: val')
        expect(removedOnboardingPreview(option({}, { label: '', value: '' }), cut)).toBe('Question 1 · Option 3')
    })
})
