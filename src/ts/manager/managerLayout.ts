/** The manager shows its list and editor side by side from this width (px); below it, one pane at a time. */
export const MANAGER_SPLIT_MIN_WIDTH = 720

export type ManagerLayout = 'split' | 'stack'

export function managerLayoutOf(width: number): ManagerLayout {
    return width >= MANAGER_SPLIT_MIN_WIDTH ? 'split' : 'stack'
}
