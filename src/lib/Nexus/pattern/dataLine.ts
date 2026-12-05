/** Joins the data-state line and a failure reason as two sentences; the line may already end in its own stop. */
export function joinDataLine(base: string, detail: string | undefined): string {
    if (!detail) return base
    return /[.!?。！？]$/.test(base) ? `${base} ${detail}` : `${base}. ${detail}`
}
