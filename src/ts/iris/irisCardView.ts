import type { IrisAnyProposal } from './irisProposal'

/**
 * A suggestion of Iris waiting for, or showing the outcome of, the user's decision. Cards live in memory only: they
 * are never stored, and every end of the conversation view drops them. `proposal` is the frozen object the tool
 * delivered, never copied or proxied, so the card shows exactly what Apply writes. A type-only leaf, so a card component
 * needs no session code.
 */
export type IrisCard = {
    proposal: IrisAnyProposal
    state: 'pending' | 'applying' | 'applied' | 'refused'
    message: string
}
