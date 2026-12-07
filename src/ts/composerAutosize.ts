export interface AutosizeTarget {
    scrollHeight: number
    style: { height: string }
}

/**
 * Height in px that fits the target's text, or null when the text can only have kept the
 * current height. Plain appends cannot shrink the content, so they read `scrollHeight` as it
 * stands and skip the zero-height reset that forces a second layout per keystroke; every other
 * edit (deletion, replacement, IME recomposition, a different record) resets and re-measures so
 * the box can shrink. `shown` is the height last applied, `prevText` the text it was sized for.
 */
export function fitHeight(el: AutosizeTarget, prevText: string | null, nextText: string, shown: number): number | null {
    if (prevText !== null && shown > 0 && nextText.length > prevText.length && nextText.startsWith(prevText)) {
        const needed = el.scrollHeight
        return needed > shown ? needed : null
    }
    el.style.height = "0"
    const needed = el.scrollHeight
    el.style.height = needed + "px"
    return needed
}
