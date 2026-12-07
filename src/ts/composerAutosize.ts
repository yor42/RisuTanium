export interface AutosizeTarget {
    scrollHeight: number
    clientWidth: number
    style: { height: string }
}

/**
 * Height in px that fits the target's text, or null when the text can only have kept the
 * current height. Plain appends cannot shrink the content, so they read `scrollHeight` as it
 * stands and skip the zero-height reset that forces a second layout per keystroke; every other
 * edit (deletion, replacement, IME recomposition, a different record) resets and re-measures so
 * the box can shrink. A width change (rotation, panel, zoom) also takes the full path, since it can
 * shrink the text's height with no edit. `shown` is the height last applied, `prev` the text and
 * width it was sized for; the caller records `sizedState(el, nextText)` after each call.
 */
export interface SizedState {
    text: string
    width: number
}

export function sizedState(el: AutosizeTarget, text: string): SizedState {
    return { text, width: el.clientWidth }
}

export function fitHeight(el: AutosizeTarget, prev: SizedState | null, nextText: string, shown: number): number | null {
    if (prev !== null && shown > 0 && el.clientWidth === prev.width && nextText.length > prev.text.length && nextText.startsWith(prev.text)) {
        const needed = el.scrollHeight
        return needed > shown ? needed : null
    }
    el.style.height = "0"
    const needed = el.scrollHeight
    el.style.height = needed + "px"
    return needed
}
