// The role tags the parser rewrites to macros; the early return in `risuChatParser` must test the same set, without `g` so `test` keeps no state.
const ROLE_TAG_PATTERN = /<(?:user|char|bot)>/i

// Text without a macro, a `{#` or a role tag passes the scan unchanged. A leaf module with no imports, so a caller that
// only needs this check loads nothing of the parser.
export function isCbsIdentityText(da:string):boolean{
    return typeof da === 'string' && !da.includes('{{') && !da.includes('{#') && !ROLE_TAG_PATTERN.test(da)
}
