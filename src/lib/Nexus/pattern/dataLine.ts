/** Joins the data-state line and a failure reason as two sentences; the line may already end in its own stop. */
export function joinDataLine(base: string, detail: string | undefined): string {
    if (!detail) return base
    if (/[.!?。！？]$/.test(base)) return `${base} ${detail}`
    // Chinese and Japanese lines end on a kana or ideograph and take the full-width stop with no space.
    return /[぀-ヿ㐀-鿿]$/.test(base) ? `${base}。${detail}` : `${base}. ${detail}`
}
