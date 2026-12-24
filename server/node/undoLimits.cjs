// The limits of the Undo history a Node server's assistant workspaces keep, read
// from the environment at start and sent to the page in `/api/caps`. The server
// owns the accepted ranges: the page only checks that each number is a safe
// integer of at least 1. The returned numbers are always safe integers, because
// JSON writes `Infinity` as `null` and the page then knows no limit at all.
// The defaults equal the page's fixed limits, and the lowest byte value equals
// the largest undo copy, so a limit never drops a single copy at once.
// `max: null` is a rule with no highest value.
const UNDO_LIMIT_RULES = [
    { name: 'RISU_WORKSPACE_UNDO_MAX_CHANGES', field: 'changes', min: 1, max: 500, fallback: 50 },
    { name: 'RISU_WORKSPACE_UNDO_MAX_BYTES', field: 'bytes', min: 5242880, max: null, fallback: 52428800 },
    { name: 'RISU_WORKSPACE_UNDO_MAX_DAYS', field: 'days', min: 1, max: 3650, fallback: 30 },
];

// An unset or blank variable gives the default in silence. An invalid one gives
// the default of that limit only, and one line that names the variable. The
// value is never logged, so a secret pasted into it stays out of the log.
function resolveUndoLimit(text, rule, log) {
    if (text === '') {
        return rule.fallback;
    }
    const value = /^\d+$/.test(text) ? Number(text) : null;
    if (value === null || value < rule.min || (rule.max !== null && value > rule.max)) {
        const range = rule.max === null ? `of at least ${rule.min}` : `from ${rule.min} to ${rule.max}`;
        log(`${rule.name} is not a whole number ${range}. Using the default, ${rule.fallback}.`);
        return rule.fallback;
    }
    return Math.min(value, Number.MAX_SAFE_INTEGER);
}

function resolveUndoLimits(env, log) {
    const limits = {};
    for (const rule of UNDO_LIMIT_RULES) {
        limits[rule.field] = resolveUndoLimit((env[rule.name] ?? '').trim(), rule, log);
    }
    return limits;
}

module.exports = { resolveUndoLimits, UNDO_LIMIT_RULES };
