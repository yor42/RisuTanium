/** Writer thresholds for anchored message chunks, in canonical JSON bytes. */
export const MESSAGE_CHUNKING = Object.freeze({ min: 2_048, target: 32_768, max: 131_072 })

/**
 * Writer thresholds for the anchored units of the shared-memory form of the alternatives (record units and pool units),
 * in canonical JSON bytes; their own constant, so tuning message chunks does not rewrite them. Changing a value makes
 * every chat already in that form read as changed and be written again in full, and while pages with different values
 * share a store, fast forward over such a chat parks. No data is lost.
 */
export const ALT_SEALING = Object.freeze({ min: 2_048, target: 32_768, max: 131_072 })
