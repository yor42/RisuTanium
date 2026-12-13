JSON.stringify((function(){ var P = window.__p282 || {}; var m = performance.getEntriesByType('mark').filter(function(x){return x.name.indexOf('risu:boot:')===0}).map(function(x){return [x.name.slice(10), Math.round(x.startTime)]});
 var nav = performance.getEntriesByType('navigation')[0] || {};
 return { timeOrigin: performance.timeOrigin, nowAtRead: Math.round(performance.now()), t0: P.t0 && Math.round(P.t0), installErr: P.installErr, lt: P.lt, loaf: P.loaf, tick: P.tick, raf: P.raf, paint: P.paint, marks: m,
   heap: performance.memory ? performance.memory.usedJSHeapSize : null, dcl: Math.round(nav.domContentLoadedEventEnd||0), hasPhaseRing: typeof window.__risuChatPhases, phases: (window.__risuChatPhases && window.__risuChatPhases.snapshot) ? window.__risuChatPhases.snapshot().length : null,
   text: document.body ? document.body.innerText.slice(0,120).replace(/\s+/g,' ') : null, hash: location.hash.slice(0,40) }; })())
