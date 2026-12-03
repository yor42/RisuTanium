### MC-7100 - #1259, 2026-12-03: a regex change of the type or the flags shows the whole script, with the link warning

Maintainer, 2026-12-03, via lane A. A regex `change` row that sets the type or the flags (alone or with other fields) shows the script as it will be after Apply: find, replacement, type and flags, each in full and never collapsed. Fields the change does not set show only their After side. The link warning covers the replacement: a replacement that is also set is compared with the old one as before, an unchanged replacement is compared with nothing, so every site it links to is named. A change of the name, the find or the replacement alone still shows only the changed fields. The unchanged text counts toward the shown-text bound (MC-7069), so a type or flags change of a script over the bound is refused with the "explain the change" message.

### MC-7101 - #1259, 2026-12-03: MC-7060 and MC-7069 reconciled

MC-7060 ("a change row shows Before and After of the changed settings only") holds for every change except MC-7100's type or flags change. MC-7069 ("find, replacement, type and flags of a changed regex script are always shown in full") is read as "never collapsed": what a change row lists is decided by MC-7060 and MC-7100, and whatever its After side lists is shown in full.

### MC-7102 - #1259, 2026-12-03: the link warning reads a backslash as a slash and ignores tab, CR and LF inside the scheme

`irisLinks.ts` names the host after `http:` or `https:` even when tab, CR or LF split the scheme (`ht<TAB>tps:host`, with or without slashes), and after a protocol-relative pair of slashes written with any mix of `/` and `\` (`\host`, `/\host`, `\/host`), with tab, CR or LF allowed between them. A single `/` or `\` is a path and names nothing. This serves the I2, I3 and I4 cards. The issue text's `\host` is read as the two-character forms, because a lone backslash is a path and would warn on ordinary text.

Accepted limitation (Gate 2, editorial): two backslashes or `\/` inside ordinary text (`a\nb`, `<\/script>`) now name `nb` or `script`. The warning fails toward a notice and never hides a link.
