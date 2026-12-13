import { ASSET_REF_V, IL_REF_V, type AssetList, type InlayList } from '../format'
import type { ConfigOwner, ListDerivation } from '../codec'
import { deriveCharacterAssets, deriveConfigAssets, deriveModuleAssets } from './assetList'
import { deriveInlayList, inlayListOf } from './inlayList'
import { InlayIdCollector } from './scan'
import { DEFAULT_MAX_INLAY_BODY_BYTES, type ListParams } from './params'

/**
 * The real derivation for the codec's injected `ListDerivation`. Every owner
 * gets a list: an owner without ids derives an empty one, never a missing one.
 *
 * The derivation opts in to carrying a module's previous list units
 * (`moduleListVersions`) only with the default inlay cap: the cap cannot be read
 * back from a stored list, so a derivation with any other cap always derives.
 * Version discipline: any change to the output of `deriveModuleAssets`,
 * `deriveInlayList` for a module, `InlayIdCollector`, `assetRefKey`,
 * `hexStemToBase64url`, the default cap or the list body shape must bump
 * `ASSET_REF_V` / `IL_REF_V`; the bump makes a stored list stale, so it is
 * derived again instead of carried. The module list golden test catches only
 * the changes its one fixture shows; the derivation pin test fails when the
 * module fields read change. Neither forces the bump: that is the author's duty.
 *
 * A derivation that starts reading a field no earlier build writes needs no bump
 * (the retained-paths field is the case): a list stored without it is already
 * what that derivation gives for an owner that lacks the field, and an owner that
 * carries it is derived again when its bytes change. The downgrade caveat: an
 * older build's re-derived list omits the field until this build encodes the
 * owner again.
 */
export function createListDerivation(params?: Partial<ListParams>): ListDerivation {
    const defaultCap = (params?.maxInlayBodyBytes ?? DEFAULT_MAX_INLAY_BODY_BYTES) === DEFAULT_MAX_INLAY_BODY_BYTES
    // The ids collected from a plain statics value, by the identity of that value. INVARIANT: a statics value is never
    // mutated after it is read (the `StaticsMemo` rule), so an identity hit is the same strings, and the collected sets
    // are a union, so collecting this part apart from the others gives the same list as collecting them together.
    const staticsTerms = new WeakMap<object, InlayIdCollector>()
    return {
        ...(defaultCap ? { moduleListVersions: { asset: ASSET_REF_V, inlay: IL_REF_V } } : {}),
        configAssets: (owner: ConfigOwner): AssetList => deriveConfigAssets(owner.config, owner.characterOrder, owner.loadouts),
        configInlays: (owner: ConfigOwner): InlayList => {
            const collector = new InlayIdCollector()
            for (const part of [owner.config, owner.presets, owner.plugins, owner.pluginStorage, owner.loadouts]) {
                collector.addAll(part)
            }
            const statics: unknown = owner.statics
            if (typeof statics === 'object' && statics !== null) {
                let term = staticsTerms.get(statics)
                if (term === undefined) {
                    term = new InlayIdCollector()
                    term.addAll(statics)
                    staticsTerms.set(statics, term)
                }
                collector.addCollected(term)
            } else {
                collector.addAll(statics)
            }
            collector.addAll(owner.characterOrder)
            return inlayListOf(collector, params)
        },
        characterAssets: deriveCharacterAssets,
        characterInlays: character => deriveInlayList([character], params),
        characterInlayTerm: (part) => {
            const term = new InlayIdCollector()
            term.addAll(part)
            return term
        },
        characterInlaysOfTerms: (terms) => {
            // Collected sets are a union, so the terms of the parts give the ids of the whole; the cap is decided here.
            const collector = new InlayIdCollector()
            for (const term of terms) {
                if (!(term instanceof InlayIdCollector)) {
                    throw new TypeError('An inlay term of another derivation was handed to this one.')
                }
                collector.addCollected(term)
            }
            return inlayListOf(collector, params)
        },
        moduleAssets: deriveModuleAssets,
        moduleInlays: module => deriveInlayList([module], params),
    }
}
