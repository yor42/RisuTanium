(async () => {
// DV-s5u / DV-s5d: after a reset the app opens on the first-run Welcome screen, which has no settings opener. If its "skip setup" button
// is visible (found by its label in any of the 8 locales; the buttons carry no data-part), it is clicked so the restore goes through the Settings route of
// restore-inpage.mjs, as in S3. No Welcome screen: nothing is clicked. No CFG.
const SKIP = ['\u8DF3\u8FC7\u8BBE\u7F6E', '\u7565\u904E\u8A2D\u5B9A', '\uC124\uC815 \uAC74\uB108\uB6F0\uAE30', 'B\u1ECF qua thi\u1EBFt l\u1EADp', 'Einrichtung \u00FCberspringen', 'Omitir configuraci\u00F3n', 'Skip setup', '\u30BB\u30C3\u30C8\u30A2\u30C3\u30D7\u3092\u30B9\u30AD\u30C3\u30D7'];
const vis = (e) => !!(e && e.getClientRects().length);
const lab = (e) => (e.textContent || '').trim().replace(/\s+/g, ' ');
const find = () => [...document.querySelectorAll('button')].filter(vis).find((b) => SKIP.includes(lab(b)) && !b.disabled) || null;
let b = find(); const appear = Date.now() + 30000; while (!b && Date.now() < appear) { await new Promise((r) => setTimeout(r, 500)); b = find(); }
if (!b) return { welcome: false, clicked: false };
b.click();
const end = Date.now() + 15000;
while (Date.now() < end && find()) await new Promise((r) => setTimeout(r, 250));
await new Promise((r) => setTimeout(r, 1500));
return { welcome: true, clicked: true, gone: !find() };

})()
