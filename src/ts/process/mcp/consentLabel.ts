// Dependency-free on purpose: Home and the approval card use these, and they must not pull the MCP spec module into the eager graph.
export function isHiddenCode(code: number): boolean {
    return code <= 0x1f || (code >= 0x7f && code <= 0x9f) || (code >= 0x200b && code <= 0x200f) || (code >= 0x2028 && code <= 0x202e)
        || code === 0x2060 || (code >= 0x2066 && code <= 0x2069) || code === 0xfeff
}

function isInvisibleLabelCode(code: number): boolean {
    return isHiddenCode(code) || code === 0x061c || code === 0x00ad || code === 0x180e
        || (code >= 0xfff9 && code <= 0xfffb) || (code >= 0xe0000 && code <= 0xe007f);
}

/** One whitespace-collapsed, trimmed line: whitespace, controls and invisible or bidi characters become one space. */
function collapseLabel(text: string): string {
    let out = '';
    for (const ch of text) {
        const code = ch.codePointAt(0) ?? 0;
        out += /\s/u.test(ch) || isInvisibleLabelCode(code) ? ' ' : ch;
    }
    return out.replace(/ +/g, ' ').trim();
}

function clipLabel(text: string, max: number): string {
    const points = Array.from(text);
    return points.length > max ? points.slice(0, max).join('') + '…' : text;
}

/**
 * Untrusted label text (a title or a name) as one line that fits inside a double-quoted literal: whitespace and
 * invisible characters collapsed, clipped to `max` code points, then quotes and backslashes escaped.
 */
export function consentLabelText(text: string, max = 80): string {
    return clipLabel(collapseLabel(text), max).replace(/[\\"]/g, '\\$&')
}

/** Label lines as at most four non-empty single lines; idempotent over `consentLabelText` output. */
export function consentLabelLines(lines?: readonly string[]): string[] {
    const out: string[] = [];
    for (const line of lines ?? []) {
        const one = clipLabel(collapseLabel(String(line)), 160);
        if (one !== '') {
            out.push(one);
        }
    }
    return out.slice(0, 4);
}

