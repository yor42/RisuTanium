### MC-6700 — #745: the repair of a damaged trigger row is an undoable remove only, 2026-12-02

- Tag: decision (maintainer, AskUserQuestion in the #745 plan session). Date: 2026-12-02. Exact times: UNKNOWN. Related: `#745`, `#708`, `MC-4860`, `MC-4861`.

**What the maintainer chose.** "Remove only (Recommended)": each trigger row that is not editor-readable gets one Remove action, applied as one undoable step, as for lore (#720) and regex (#713). No confirm sheet: Undo covers it. Alternatives: also a "reset to an empty trigger" action, or a confirm sheet before the remove.

### MC-6701 — #745: a removed damaged trigger row that is an object goes to Recently deleted, 2026-12-02

- Tag: decision (maintainer, AskUserQuestion in the #745 plan session). Date: 2026-12-02. Exact times: UNKNOWN. Related: `#745`, `#713`, `MC-6700`.

**What the maintainer chose.** "Recently deleted (Recommended)": a removed damaged row that is a plain object becomes a deleted item, as regex #713 does for an unreadable object, and Restore from History brings it back where the list's mode accepts it. A row that is not an object (string, null, number, array) can only be brought back by Undo or a History step, and is gone once that step leaves the history (the lore and regex trade-off). Alternative: undo-only for object rows too.

### MC-6702 — #745: a damaged row 0 may be removed, and the mode then follows the new first row, 2026-12-02

- Tag: decision (maintainer, AskUserQuestion in the #745 plan session). Date: 2026-12-02. Exact times: UNKNOWN. Related: `#745`, `SCRIPTS_SPEC.md` T1 to T4, D14.

**What the maintainer chose.** "Allow remove of row 0 (Recommended)": Remove is offered on a damaged row 0 as well. The list's mode then follows the new row 0; this repair is exempt from the rule that an edit keeps the mode (T3), as the mode switch is. Alternative: no row-0 remove, only the mode switch after the other damaged rows are removed, which would leave a non-object row 0 without a way out.

### MC-6703 — #745: a trigger list that is not a list is repaired in a later history-core stage by an undoable replace with an empty list, 2026-12-02

- Tag: decision (maintainer, AskUserQuestion in the #745 plan session). Date: 2026-12-02. Exact times: UNKNOWN. Related: `#745`, `MC-4862`, `MC-350`, `SCRIPTS_SPEC.md` T1.

**What the maintainer chose.** "Later stage, replace with []": the plan carries a separate history-core stage, after the row repair, that replaces a stored trigger list that is not an array (object, string, number, boolean) with an empty list as one undoable step, the old value kept in History. It widens the stored history format; as MC-4862 allowed for #720, an older build may refuse such a record, but only cleanly. Alternatives: defer to a follow-up ticket built only if the state is seen (recommended), or keep the refusal permanently.

**Clarification (same session, after the senior-advisor challenge).** The maintainer chose "Every object list (Recommended)": the stored replace op is accepted for every Studio object list its owner kind holds (lore on character, chat and module records; regex; trigger), as #720's widened shape was (MC-4861), so a later lore or regex repair needs no second format change. Only the trigger list gets the button and texts in #745. Alternative: trigger only.

### MC-6704 — #745: a removed damaged object row that no span can name is undo-only, 2026-12-02

- Tag: decision (maintainer, AskUserQuestion in the #745 plan session, grilling round). Date: 2026-12-02. Exact times: UNKNOWN. Related: `#745`, `MC-6701`, `MC-4114`.

**What the maintainer chose.** "Undo-only for those (Recommended)": a damaged object row that no span can name (a V2 list's row 0, and the rows of a Lua or legacy-mode list) is removed as an untagged step, brought back only by Undo or a History step, like a non-object row. Every other damaged object row goes to Recently deleted (MC-6701). Alternatives: tag them `v1` anyway, or add a new span value (a stored-format change).

### MC-6705 — #745: the only V2 event may be removed when it is damaged, 2026-12-02

- Tag: decision (maintainer, AskUserQuestion in the #745 plan session, grilling round). Date: 2026-12-02. Exact times: UNKNOWN. Related: `#745`, `MC-6700`.

**What the maintainer chose.** "Allow (Recommended)": Remove on a damaged only event is allowed and leaves a V2 list with its header and no events. The V2 editor's last-event limit stays for readable events. Alternative: keep the limit and leave the mode switch as the way out.

### MC-6706 — #745: every repair remove shows one removal toast with Undo, in all three views, 2026-12-02

- Tag: decision (maintainer, AskUserQuestion in the #745 plan session, grilling round). Date: 2026-12-02. Exact times: UNKNOWN. Related: `#745`, `MC-6700`, `MC-6701`.

**What the maintainer chose.** "Toast everywhere (Recommended)": after a repair remove, one removal toast with an Undo action (and Restore for a row listed in Recently deleted) shows in the whole-list read-only view, the V2 event list and the interim V1 view. Alternatives: today's V2-only toast, or no toast.

**Clarification (same session, plan r2 Q7).** The toast host holds one action, so the maintainer chose "Restore if possible, else Undo (Recommended)": a row listed in Recently deleted gets Restore where Restore can apply, every other repair gets Undo of the step. Alternatives: Undo everywhere, or two buttons by changing the shared toast host.

### MC-6707 — #745: a list replace whose old value cannot be kept in History is refused and writes nothing, 2026-12-02

- Tag: decision (maintainer, AskUserQuestion in the #745 plan session, grilling round). Date: 2026-12-02. Exact times: UNKNOWN. Related: `#745`, `MC-6703`, `MC-350`.

**What the maintainer chose.** "Refuse, write nothing (Recommended)": when the stage B replace step would be too large for Studio's per-owner history storage, Studio refuses it with a named message and changes nothing, so the old value is never lost. Alternatives: write without an Undo after a warning, or let this one step exceed the cap.

**Clarification (same session, after the senior-advisor challenge).** The maintainer chose "Refuse there too (Recommended)": where History stores nothing (owner phase `memoryOnly`, or `ready` with an unwritable store), the replace is refused before anything changes, with the same rule and message as an asset removal today. The repair is then unavailable on pages without Web Locks, such as a hosted build over plain HTTP. Alternative: land it with session-only Undo.

### MC-6708 — #745: "Replace with an empty list" asks no confirm, 2026-12-02

- Tag: decision (maintainer, AskUserQuestion in the #745 plan session, grilling round). Date: 2026-12-02. Exact times: UNKNOWN. Related: `#745`, `MC-6700`, `MC-6703`.

**What the maintainer chose.** "No confirm (Recommended)": the stage B replace is one undoable step with its toast, like a row remove. Alternative: a confirm sheet.

### MC-6709 — #745: no note that removing a damaged row may change how chats run, 2026-12-02

- Tag: decision (maintainer, AskUserQuestion in the #745 plan session, grilling round). Date: 2026-12-02. Exact times: UNKNOWN. Related: `#745`.

**What the maintainer chose.** "No note (Recommended)": Studio states nothing about the runtime effect of a removal, because whether the run error such a row causes is caught has not been traced. Alternative: one hint line under the read-only rows block.
