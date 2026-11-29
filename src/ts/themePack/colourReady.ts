// The areas whose judged colour text applies, with their base (MC-3121). Every applied screen area is listed; popups is
// not, because its colour follows the screen it covers (H-7.9 in docs/design/THEMING.md). An area that is not listed
// applies only its judged shape variant, with no base, in both modes. How a listed area is judged and painted is its row
// in colourAreas.ts.
import type { AppliedArea } from './intake'

export const COLOUR_READY_AREAS: ReadonlySet<AppliedArea> = new Set<AppliedArea>(['chat', 'studio', 'settings', 'home'])