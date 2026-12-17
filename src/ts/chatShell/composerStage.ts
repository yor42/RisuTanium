import { language } from '../../lang'

export type ComposerStageKey = 'working' | 'prompt' | 'memory' | 'request' | 'reply'

/** Maps a pipeline stage number (0 busy with none set yet, 1 prompt, 2 memory pass, 3 request sent, 4 after the reply) to its name; any other number reads as `working`. */
export function composerStageKey(stage: number): ComposerStageKey {
    switch (stage) {
        case 1: return 'prompt'
        case 2: return 'memory'
        case 3: return 'request'
        case 4: return 'reply'
        default: return 'working'
    }
}

/** The stage as plain text for the Stop button, so the stage color is never the only signal; auto mode names the mode first. */
export function composerStageLabel(stage: number, auto: boolean): string {
    const labels: Record<ComposerStageKey, string> = {
        working: language.chatShellStageWorking,
        prompt: language.chatShellStagePrompt,
        memory: language.chatShellStageMemory,
        request: language.chatShellStageRequest,
        reply: language.chatShellStageReply,
    }
    const label = labels[composerStageKey(stage)]
    return auto ? language.chatShellStageAuto(label) : label
}
