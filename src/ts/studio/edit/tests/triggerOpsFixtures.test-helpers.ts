// The lists the trigger builder tests need that the templates cannot give: rows another producer wrote (a card with a
// non-object row, a row without `effect`, a V2 `effect` that is a string, a header holding a `v2RunTrigger`). Each list
// is exported from the card that carries it; `triggerOps.cardFixture.test.ts` proves, through the real card decoder, that
// a card keeps each list as written, so a test never relies on a hand-made list the decoder would have changed.
import { modeTemplate, v1RowTemplate, v2EventTemplate } from '../triggerTemplates'

export type Row = Record<string, unknown>

export const HEADER = (): Row => modeTemplate('v2')[0] as unknown as Row
export const LUA_ROW = (): Row => modeTemplate('lua')[0] as unknown as Row
export const EVENT = (name: string, effect: unknown[] = []): Row => ({ ...(v2EventTemplate() as unknown as Row), comment: name, effect })
export const V1 = (name: string, effect: Row[] = [{ type: 'setvar', var: '', value: '', operator: '=' }]): Row => ({ ...(v1RowTemplate() as unknown as Row), comment: name, effect })

const RUN_E1 = (): Row => ({ type: 'v2RunTrigger', target: 'E1', indent: 0 })

/** A V1 row first, then a row whose own effect list starts with a Lua, legacy or header effect. */
export const MIXED_V1_LUA = (): Row[] => [V1('R0'), V1('R1', [{ type: 'triggerlua', code: '' }])]
export const MIXED_V1_CODE = (): Row[] => [V1('R0'), V1('R1', [{ type: 'triggercode', code: '' }])]
export const MIXED_V1_HEADER = (): Row[] => [V1('R0'), V1('R1', [{ type: 'v2Header', code: '', indent: 0 }])]
/** A V1 list whose row 0 holds a Lua effect after a variable set: moving or deleting the first effect flips the mode. */
export const V1_LUA_SECOND = (): Row[] => [V1('R0', [{ type: 'setvar', var: '', value: '', operator: '=' }, { type: 'triggerlua', code: '' }]), V1('R1')]
/** A V2 list whose header holds a `v2RunTrigger` to E1, as does row 2. */
export const HEADER_RUNTRIGGER = (): Row[] => [
    { ...HEADER(), effect: [{ type: 'v2Header', code: '', indent: 0 }, RUN_E1()] },
    EVENT('E1'),
    EVENT('E2', [RUN_E1()]),
]
/** A V1 row, then a string and a null: rows the seam cannot hold. */
export const NON_OBJECT_X = (): unknown[] => [V1('R0'), 'x']
export const NON_OBJECT_NULL = (): unknown[] => [V1('R0'), null]
/** One plain row that has no `effect` key. */
export const NO_EFFECT = (): Row[] => [{ comment: 'plain', type: 'start', conditions: [] }]
/** A V2 list whose event 2 stores its `effect` as a string. */
export const EFFECT_STRING = (): Row[] => [HEADER(), EVENT('E1'), { ...EVENT('S'), effect: 'oops' }, EVENT('E3')]
/** A Lua row that carries keys beyond the template: row, effect and trigger level extras, an extra effect and a row. */
export const LUA_EXTRAS = (): Row[] => [
    { ...LUA_ROW(), x_row: { keep: [1, 2] }, lowLevelAccess: true, effect: [{ type: 'triggerlua', x_eff: 1, code: 'print(1)' }, { type: 'setvar', var: 'a', value: 'b', operator: '=' }] },
    V1('extra'),
]

export const CARD_LISTS = {
    MIXED_V1_LUA,
    MIXED_V1_CODE,
    MIXED_V1_HEADER,
    V1_LUA_SECOND,
    HEADER_RUNTRIGGER,
    NON_OBJECT_X,
    NON_OBJECT_NULL,
    NO_EFFECT,
    EFFECT_STRING,
    LUA_EXTRAS,
} as const

/** A CCv2 card file body carrying `triggerscript`, the way the card exporter writes `extensions.risuai`. */
export function cardWith(triggerscript: unknown): Record<string, unknown> {
    return {
        spec: 'chara_card_v2',
        data: {
            name: 'Trigger Fixture',
            first_mes: 'hi',
            description: '',
            personality: '',
            scenario: '',
            mes_example: '',
            creator_notes: '',
            system_prompt: '',
            post_history_instructions: '',
            alternate_greetings: [],
            character_version: '',
            creator: '',
            tags: [],
            extensions: { risuai: { triggerscript } },
        },
    }
}
