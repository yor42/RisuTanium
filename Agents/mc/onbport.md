# #2839 onboarding custom HTML port rulings

Block MC-15940..15949. Raised in #2839 (port of upstream `978655854`).

### MC-15940 — #2839 ports the onboarding data fields only; the onboarding UI is a later ticket
Kind: scope cut
Recorded 2026-12-24. #2839 assumed the fork already had upstream's character onboarding UI, but MC-324 item 5 took only the data fields of upstream `450a598aa`, so the modal, editor, floating button and `parseOnboardingHTML` do not exist in the fork. Asked through AskUserQuestion, the maintainer chose "Data only, UI later": #2839 adds `fullCustomHTML` and `floatingButtonHTML` to `CharacterOnboarding` and to `normalizeOnboarding`, so cards keep every onboarding field on import and export (MC-175). Deferred: the onboarding UI of both upstream commits and the four design questions of #2839 (spoofing layer, touch dismissal, per-event chat-variable writes, re-parse cost), tracked in #2840. This entry does not rule the UI in or out for a later ticket.
