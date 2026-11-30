// The shape of a preset's mode step (#706 stage f): the step Studio records when a task's parameter mode changes. It holds
// the copied value rows of that task, in order, and ends with the one op on the mode pair. The history model replays,
// reverts and moves such a step whole (see `planReplay` and `planRevert`), and decides by this shape only, never by the
// step's label and never by "holds the pair op" alone.
//
// `MODE_STEP_VALUE_PATHS` is a behaviour table (as `RISKY_FLAG_PATHS` is), not a persisted fact: the persisted facts of each
// path are its registry row. A unit test pins the table against the registry's separate-parameter paths.
import type { Op } from './historyModel'
import type { SetPath } from './fieldRegistry'

export const MODE_STEP_PAIR_PATH = 'presetSepParamsModes' as const satisfies SetPath

// The four task purposes that own a mode, as the purpose segment of a value-row path. `overrides` owns none, so none of its
// rows can be part of a mode step.
const MODE_TASK_SEGMENTS = ['Memory', 'Emotion', 'Translate', 'OtherAx'] as const

// The key segment of a value-row path, in classic row order.
const MODE_KEY_SEGMENTS = [
    'Temperature',
    'TopK',
    'RepetitionPenalty',
    'MinP',
    'TopA',
    'TopP',
    'FrequencyPenalty',
    'PresencePenalty',
    'ThinkingType',
    'ThinkingTokens',
    'AdaptiveThinkingEffort',
    'DeepseekThinkingType',
    'DeepseekReasoningEffort',
    'ReasoningEffort',
    'Verbosity',
] as const

export type ModeStepValuePath = `presetSepParam${(typeof MODE_TASK_SEGMENTS)[number]}${(typeof MODE_KEY_SEGMENTS)[number]}`

// Compile-time: every named value path is a registry path.
const MODE_STEP_VALUE_LIST: readonly (ModeStepValuePath & SetPath)[] = MODE_TASK_SEGMENTS.flatMap((task) =>
    MODE_KEY_SEGMENTS.map((key): ModeStepValuePath & SetPath => `presetSepParam${task}${key}`),
)

export const MODE_STEP_VALUE_PATHS: ReadonlySet<SetPath> = new Set<SetPath>(MODE_STEP_VALUE_LIST)

// A step is a mode step when every op is a `set`, exactly one op is on the mode pair, and every other op is on a value row
// of a task. A step of any other shape (a revert or restore step that also holds object ops or other preset rows, a step
// holding the pair op beside them) replays per op as every step does.
export function isModeStep(ops: readonly Op[]): boolean {
    let pairOps = 0
    for (const op of ops) {
        if (op.op !== 'set') {
            return false
        }
        if (op.path === MODE_STEP_PAIR_PATH) {
            pairOps += 1
        } else if (!MODE_STEP_VALUE_PATHS.has(op.path)) {
            return false
        }
    }
    return pairOps === 1
}
