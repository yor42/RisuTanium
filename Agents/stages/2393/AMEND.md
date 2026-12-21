# #2393 Gate 1 amendments (binding, from g1-r2 [EDITORIAL])

- **E-a.** `flush()` snapshots `held` and clears it before posting; each `post` call is wrapped in try/catch (console.error), so a throwing post never makes a later flush repeat toasts already posted (I3 at most once).
- **E-b.** `onSwitch` returns early (reverting `switchShown` from `read`) while `confirming` is true, so a second toggle during the ON confirm cannot start a concurrent OFF.
- **UI (frontend-design, project tokens win).** No new decoration: the switch and status line reuse the section's existing type scale and theme tokens (`text-textcolor2`, `text-draculared`); copy is plain, sentence case, says what to do next.
