### MC-15840 — The chat parser holds at most 1 MiB of unparsed `data:` text; going over drops it and the stream goes on, 2026-12-24

Kind: product ruling

- Source: maintainer answer to #2763 (2026-12-24), option "Drop at 1 MiB, keep streaming". Builds the cap MC-15534 deferred.
- Cap: 1,048,576 characters of the held payloads joined by newline (`MAX_HELD_DATA_CHARS`). A held line that would take the total past it drops all held text, as a blank line does, and the line itself is not held. Exactly at the cap is kept.
- No error, no user-facing string. Live and replay share the one transform, so a stored record replays to the same text.
- A line that parses alone is never held, so a single large event (including from a plugin-added provider) is not subject to the cap. Only multi-line events whose parts do not parse alone and total over 1 MiB lose their text (MC-14640: nothing is refused).
- Not covered: the incomplete last line of a read (the carry) is still uncapped; that is a different buffer.
