import { auxSlotModel } from '../process/request/auxModelSlot'
import { DBState } from '../stores.svelte'

/** The model Iris sends to: the OtherAx slot when set, else the Auxiliary Model. A leaf, so a preset seed can copy it without loading the Iris session. */
export function irisModelId(): string {
    return auxSlotModel(DBState.db.seperateModels, 'otherAx') || DBState.db.subModel
}
