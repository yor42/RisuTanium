# MT (#2287): the `manager` theme area, MC-13490..MC-13499

Block MC-13490..MC-13499 (lane A); this file uses MC-13490 and MC-13491. Lane A folds these into Maintainer-Context. Plan authority: `Agents/stages/2274/PLAN.md` (section MT), `Agents/mc/mgr.md` MC-13379.

### MC-13490 — The manager theme area is shape and parts only, 2026-12-19

- Tag: **maintainer ruling**. Related: MC-13379, MC-3638, #2287.

**Question.** How far should the new manager theme area go for packs. **Chosen option.** "Shape/parts only": packs style the manager's `manager-*` parts under the same rules as popups, with no colour-role token family, no base stylesheet and no light proof. Declined: "Colour-ready like Home" (a manager token family, base CSS and dark/light base rows). Colour roles can follow as their own ticket.

### MC-13491 — A pack that ships only `manager.css` counts as themeing a screen, 2026-12-19

- Tag: **maintainer ruling**. Related: MC-3123, #2287.

**Question.** Whether a manager-only pack satisfies the "at least one screen sheet" rule. **Chosen option.** "Yes, it counts": the manager is a full screen, so `manager` joins the screen areas like Home; a popups-only pack stays refused. Such a pack is always in shape mode (colours need the chat sheet's default scheme), and the install flow says its colours are held.
