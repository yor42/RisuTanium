## MC-8320 — Show Memory Limit toggle keeps legacy meaning (2026-12-06)

Maintainer chose, for #1382: the restored "Show Memory Limit" toggle only reveals the thickness slider. The divider stays live from `supaMemoryCoveredId`, in the shell and in the legacy chat. Rejected: toggle hides the divider (existing users, default off, would lose it) and a default-on migration.
