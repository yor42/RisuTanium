import { checkNullish } from "../util"
import { defaultSdDataFunc, type Database } from "./database.svelte"
import { repairBotPresetsId } from "./botPresetRepair"
import { applyCharacterDefaults } from "./characterDefaults"
import { repairModuleListLorebooks } from "../process/moduleLorebookRepair"
import { repairPersonas } from "./characterTreeRepair"
import { stampPersonaIds } from "../personaList"
import { markBootWrite } from "../bootWindow"
import { reconcileCharMeta } from "../characterMeta"
import { alertToast } from "../alert"
import { language } from "src/lang"
import { defaultJailbreak, defaultMainPrompt, oldJailbreak, oldMainPrompt } from "./defaultPrompts"
import { isTrashPurgeDue } from "./trashPurge"

/**
 * The data steps of the boot's format check, run on the tree given and nowhere else: a store2 boot runs them on the raw
 * decoded tree before the install, a legacy page on the installed tree. With `ask: false` a lorebook question is not
 * asked and `questionPending` reports that one remains. Returns the characters whose trash time ran out and that were
 * removed from `db.characters`; the caller queues their inlay cleanup.
 */
export async function repairBootDatabase(db: Database, options: { ask: boolean }): Promise<{ purged: Database['characters'], questionPending: boolean }> {
    // A database that has just been loaded may name
    // no preset: the working settings are kept as a new one, never over another.
    repairBotPresetsId(db);

    // Check data integrity
    db.characters = db.characters.map((v) => {
        if (!v) {
            return null;
        }
        return applyCharacterDefaults(v);
    }).filter((v) => {
        return v !== null;
    });

    // Sequential and live-list safe; see repairModuleListLorebooks.
    const lorebookRepair = await repairModuleListLorebooks(db, { ask: options.ask });
    const questionPending = lorebookRepair?.questionPending ?? false;

    // Fork-specific: after the repair the list is a non-empty list of objects
    // and the selected persona is an index into it, so the pass below cannot
    // throw and every reader finds a selected persona. The repair runs before
    // the id pass so a persona it adds gets an id. It changes only the in-memory
    // database; the mark makes the boot's normal save write it, and a read-only
    // page keeps it in memory.
    const personaRepair = repairPersonas(db);
    // Ids are stamped here (missing, empty or repeated), not when the Personas page opens: the
    // loadout save and the chat bindings resolve a persona by id.
    const stampedPersonaIds = stampPersonaIds(db);
    const personaNotices: string[] = []
    if (personaRepair.dropped > 0) {
        personaNotices.push(language.personasRepairedNotice(personaRepair.dropped))
    }
    if (personaRepair.added === 'empty') {
        personaNotices.push(language.personaListEmptyNotice)
    } else if (personaRepair.added === 'buffer') {
        personaNotices.push(language.personaSelectionMissingNotice)
    }
    if (stampedPersonaIds || personaNotices.length > 0) {
        markBootWrite()
    }
    if (personaNotices.length > 0) {
        alertToast(personaNotices.join(' '))
    }

    if (!db.formatversion) {
        function checkClean(data: string) {

            if (data.startsWith('assets') || (data.length < 3)) {
                return data
            }
            else {
                const d = 'assets/' + (data.replace(/\\/g, '/').split('assets/')[1])
                if (!d) {
                    return data
                }
                return d;
            }
        }

        db.customBackground = checkClean(db.customBackground);
        db.userIcon = checkClean(db.userIcon);

        for (let i = 0; i < db.characters.length; i++) {
            if (db.characters[i].image) {
                db.characters[i].image = checkClean(db.characters[i].image);
            }
            if (db.characters[i].emotionImages) {
                for (let i2 = 0; i2 < db.characters[i].emotionImages.length; i2++) {
                    if (db.characters[i].emotionImages[i2] && db.characters[i].emotionImages[i2].length >= 2) {
                        db.characters[i].emotionImages[i2][1] = checkClean(db.characters[i].emotionImages[i2][1]);
                    }
                }
            }
        }

        db.formatversion = 2;
    }
    if (db.formatversion < 3) {
        for (let i = 0; i < db.characters.length; i++) {
            let cha = db.characters[i];
            if (cha.type === 'character') {
                if (checkNullish(cha.sdData)) {
                    cha.sdData = defaultSdDataFunc();
                }
            }
        }

        db.formatversion = 3;
    }
    if (db.formatversion < 4) {
        //migration removed due to issues
        db.formatversion = 4;
    }
    if (db.formatversion < 5) {
        if (db.loreBookToken < 8000) {
            db.loreBookToken = 8000;
        }
        db.formatversion = 5;
    }
    if (!db.characterOrder) {
        db.characterOrder = [];
    }
    if (db.mainPrompt === oldMainPrompt) {
        db.mainPrompt = defaultMainPrompt;
    }
    if (db.mainPrompt === oldJailbreak) {
        db.mainPrompt = defaultJailbreak;
    }
    const purged: typeof db.characters = [];
    for (let i = 0; i < db.characters.length; i++) {
        if (isTrashPurgeDue(db.characters[i].trashTime, Date.now())) {
            purged.push(...db.characters.splice(i, 1));
            i--;
        }
    }
    // Every boot clears the entries no slot carries: the purge above, and orphans that an older build or an upstream round
    // trip left. This runs on the raw tree, so the change reaches the store only through the boot write.
    if (reconcileCharMeta(db)) {
        markBootWrite()
    }
    return { purged, questionPending }
}
