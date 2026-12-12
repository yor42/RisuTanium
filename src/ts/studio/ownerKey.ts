import type { StudioOwnerType } from './studioTarget'

// Leaf: the owner row key, so the screen state does not load the owner model and its script-mode list helpers.
export function ownerKeyOf(type: StudioOwnerType, id: string): string {
    return `${type}:${id}`
}
