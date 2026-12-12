// Waits for the binary probe and reports the page state. CFG: { waitMs }
const s = await waitOn(CFG.waitMs);
return { on: isOn(s), state: s, vis: document.visibilityState };
