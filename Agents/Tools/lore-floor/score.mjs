/** Pure scoring for the lore floor measurement: cosines, percentiles and the MC-8128 floor rule. */

export function cosine(a, b) {
    let dot = 0, na = 0, nb = 0
    for (let i = 0; i < a.length; i++) {
        dot += a[i] * b[i]
        na += a[i] * a[i]
        nb += b[i] * b[i]
    }
    return dot / Math.sqrt(na * nb)
}

/** Nearest-rank percentile, `p` in (0, 1]. */
export function percentile(values, p) {
    const sorted = [...values].sort((x, y) => x - y)
    return sorted[Math.max(0, Math.ceil(p * sorted.length - 1e-9) - 1)]
}

/** Rounded up to 0.01; a value already on a hundredth stays. */
export const roundUp = (v) => Math.ceil(v * 100 - 1e-6) / 100
const r4 = (v) => Math.round(v * 1e4) / 1e4

/** `matrix[q][d]`: the cosine of query q with document d. Related pairs are the diagonal. */
export function cosineMatrix(queries, docs) {
    return queries.map((q) => docs.map((d) => r4(cosine(q, d))))
}

export function split(matrix) {
    const related = [], unrelated = []
    matrix.forEach((line, q) => line.forEach((v, d) => (q === d ? related : unrelated).push(v)))
    return { related, unrelated }
}

const mean = (v) => v.reduce((s, x) => s + x, 0) / v.length

export function describe(matrix) {
    const { related, unrelated } = split(matrix)
    return {
        relatedPairs: related.length,
        unrelatedPairs: unrelated.length,
        relatedMean: r4(mean(related)),
        relatedMin: Math.min(...related),
        relatedP50: percentile(related, 0.5),
        unrelatedMean: r4(mean(unrelated)),
        unrelatedP50: percentile(unrelated, 0.5),
        unrelatedP95: percentile(unrelated, 0.95),
        unrelatedP99: percentile(unrelated, 0.99),
        unrelatedMax: Math.max(...unrelated),
    }
}

export function atFloor(matrix, floor) {
    const { related, unrelated } = split(matrix)
    return {
        relatedFound: related.filter((v) => v >= floor).length,
        relatedPairs: related.length,
        unrelatedLetThrough: unrelated.filter((v) => v >= floor).length,
        unrelatedPairs: unrelated.length,
    }
}

/** MC-8128: the p99 of the unrelated pairs rounded up to 0.01, the higher language. `matrices` is `{ en, ko }`. */
export function summarize(matrices) {
    const langs = Object.keys(matrices)
    const floor = Math.max(...langs.map((l) => roundUp(describe(matrices[l]).unrelatedP99)))
    return {
        floor,
        languages: Object.fromEntries(langs.map((l) => [l, { ...describe(matrices[l]), atFloor: atFloor(matrices[l], floor) }])),
    }
}
