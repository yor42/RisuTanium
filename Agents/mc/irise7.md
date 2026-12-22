# E7 (#2646) maintainer decisions

MC block 15470..15479.

## MC-15470 (2026-12-23) The Iris history import counts unreadable buckets in its notice
Kind: product ruling
When an import pass skips a bucket it cannot fully read (kept in `side.iris` and `.rtb`, not imported, MC-14719), the one notice of that pass also says how many buckets could not be read and were kept in backups. Answers Gate 1 r1 MQ-1 (MC-350 item 3 against MC-14719).

## MC-15471 (2026-12-23) Imported Iris history feeds the built-in's memory like side chats
Kind: product ruling
An imported "Iris history" conversation feeds the built-in Iris assistant's memory sources exactly as any other conversation bound to that assistant does (as MC-15372 rules for side chats). No filter is added.

## MC-15472 (2026-12-23) A damaged imported conversation does not block its bucket's re-import
Kind: product ruling
An imported "Iris history" conversation that later reads as a damaged placeholder names no bucket: the import brings that bucket in again as a fresh conversation, and the placeholder is kept byte-equal (MC-350). Answers plan open item O6 (Option 1).
