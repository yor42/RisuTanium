/**
 * Pure helpers of the post-reply emotion classifier. The classifier asks the sub or slot model for one label, so
 * nothing here may depend on the main model's tokenizer or on a provider honouring logit_bias.
 */

const MAX_TAIL_SENTENCES = 4
const MAX_TAIL_CHARS = 800

/** The part of a reply the label is chosen from: its last sentences, capped, so a long reply costs no more input. */
export function emotionClassifierInput(reply:string):string {
    const text = reply.trim()
    if(text.length <= MAX_TAIL_CHARS){
        return text
    }
    const sentences = text.match(/[^.!?。！？\n]+[.!?。！？]*\s*/g) ?? [text]
    let tail = sentences.slice(-MAX_TAIL_SENTENCES).join('').trim()
    if(tail.length > MAX_TAIL_CHARS){
        tail = tail.slice(tail.length - MAX_TAIL_CHARS)
    }
    return tail
}

/** A schema that makes a schema-capable provider answer with one of the labels and nothing else. */
export function emotionClassifierSchema(labels:string[]):string {
    return JSON.stringify({
        type: 'object',
        properties: {
            emotion: { type: 'string', enum: [...new Set(labels)] }
        },
        required: ['emotion'],
        additionalProperties: false
    })
}

/**
 * The label a reply names, or '' when it names none. A provider that ignored the schema answers with a bare word, so
 * a plain word, a JSON object and a JSON string are all read.
 */
export function parseEmotionAnswer(raw:string, labels:string[]):string {
    let answer = raw.trim()
    if(answer.startsWith('{')){
        try {
            const parsed = JSON.parse(answer)
            answer = typeof parsed?.emotion === 'string' ? parsed.emotion : ''
        } catch {
            // Not JSON after all: read it as the plain text it is.
        }
    }
    const word = answer.replace(/ |\n/g, '').trim().toLocaleLowerCase()
    if(!word){
        return ''
    }
    const exact = labels.find((label) => label === word)
    if(exact !== undefined){
        return exact
    }
    return labels.find((label) => word.includes(label)) ?? ''
}

/** The recently shown labels as a prompt hint, replacing the per-token bias that only one request format could carry. */
export function recentEmotionHint(recent:string[]):string {
    const unique = [...new Set(recent)]
    return unique.length > 0 ? `\nRecently used (prefer another when it fits equally well): ${unique.join(', ')}` : ''
}
