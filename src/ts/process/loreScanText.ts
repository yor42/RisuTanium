// Per-scan text normalization for the lorebook scan. Everything here is pure:
// the memo lives in the object `createLoreScanText` returns, so a scan call owns
// its own cache and nothing survives it.

// Comment-stripped text a plain key matches against: lower case unless the entry
// is case-sensitive, then `{{// ...}}` and `{{comment:...}}` removed.
export function stripLoreComments(text:string, caseSensitive:boolean): string {
    return (caseSensitive ? text : text.toLocaleLowerCase())
        .replace(/\{\{\/\/(.+?)\}\}/gi,'').replace(/\{\{comment:(.+?)\}\}/gi,'')
}

export type LoreScanText = {
    // Comment-stripped text, memoized per raw string and case mode.
    plain: (text:string, caseSensitive:boolean) => string
    // The stripped text with every space removed, memoized per stripped string.
    spaceless: (plainText:string) => string
}

export function createLoreScanText(): LoreScanText {
    const insensitive = new Map<string, string>()
    const sensitive = new Map<string, string>()
    const spacelessMemo = new Map<string, string>()
    return {
        plain: (text, caseSensitive) => {
            const memo = caseSensitive ? sensitive : insensitive
            let value = memo.get(text)
            if(value === undefined){
                value = stripLoreComments(text, caseSensitive)
                memo.set(text, value)
            }
            return value
        },
        spaceless: (plainText) => {
            let value = spacelessMemo.get(plainText)
            if(value === undefined){
                value = plainText.replace(/ /g,'')
                spacelessMemo.set(plainText, value)
            }
            return value
        },
    }
}