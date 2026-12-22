/**
 * The escaped length above which a card shows a value clipped behind "Show more". The card clips with it and the review
 * measures the same escaped text against it, so a value is unlocked for the tick exactly when the card shows it whole
 * or the user opened it. Keep this module free of imports: both the card and the review rely on it loading anywhere.
 */
export const IRIS_CARD_COLLAPSE_OVER = 400
