// DV-f3 last page read before the force-stop: the whole recorder. No CFG.
const R = window.__f3;
if (!R) return { noRecorder: true };
return { rec: JSON.parse(JSON.stringify(R)), vis: document.visibilityState, state: STATE(), status: await fStatus(), at: Date.now() };
