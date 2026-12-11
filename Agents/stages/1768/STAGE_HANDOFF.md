# Stage handoff: #1768 cold start G5a (lazy Intl.NumberFormat)

- Change: `createKeepAliveConsumer` (src/ts/android/keepAliveService.ts) builds its `Intl.NumberFormat` on the first count that needs it, once, instead of at consumer creation. Same default-locale resolution and formatting; the locale was already fixed at creation per consumer and still is fixed at first use per consumer.
- Test: keepAliveService.test.ts "the number formatter is built on the first count, once, not at consumer creation". Red on a mutant that restores eager construction; green on the fix (124/124 in the file).
- Also run: src/ts/android + src/ts/bootstrap + themePack/localeParity/areaParts/fieldRegistry/StudioPresetAdvancedForm.provider all green; svelte-check 0 errors.
- No persisted-contract or boot-order change (I-1..I-9 untouched). No MC entry needed.
- Owed: optional soft Note 9 coarse-trace A/B of the entry task (not leased).
