import { getCurrentCharacter, getDatabase, type triggerscript } from '../storage/database.svelte';
import { countLuaScripts } from './luaScriptCount';
import { getModuleTriggers } from './modules';

/**
 * Whether the selected chat can run Lua triggers: its character's own triggers (every member's for a group, active or
 * not, since a member's own triggers run on its turn) plus the triggers of the modules the selected chat resolves.
 * It reads live state at call time and keeps nothing between calls. A trigger list that is missing or malformed, as
 * on a member not yet restored from cold storage, counts as no Lua. It throws only if a store read throws; the caller
 * decides what that means.
 */
export function selectedChatUsesLua(): boolean {
    const selected = getCurrentCharacter()
    if (!selected) {
        return false
    }
    const lists: triggerscript[][] = []
    if (selected.type === 'group') {
        const memberIds = Array.isArray(selected.characters) ? selected.characters : []
        const characters = getDatabase().characters
        for (const member of Array.isArray(characters) ? characters : []) {
            if (member?.type !== 'group' && memberIds.includes(member?.chaId) && Array.isArray(member.triggerscript)) {
                lists.push(member.triggerscript)
            }
        }
    } else if (Array.isArray(selected.triggerscript)) {
        lists.push(selected.triggerscript)
    }
    lists.push(getModuleTriggers())
    return lists.some((list) => countLuaScripts(list) > 0)
}
