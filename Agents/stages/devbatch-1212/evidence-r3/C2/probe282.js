(function(){
  if (window.__p282) return 'already';
  var P = window.__p282 = { lt: [], loaf: [], tick: [], raf: [], paint: [], t0: performance.now(), installErr: [] };
  try { new PerformanceObserver(function(l){ l.getEntries().forEach(function(e){ P.lt.push([Math.round(e.startTime), Math.round(e.duration)]); }); }).observe({type:'longtask', buffered:true}); } catch(e){ P.installErr.push('lt:'+e.message); }
  try { new PerformanceObserver(function(l){ l.getEntries().forEach(function(e){
      var sc = (e.scripts||[]).map(function(s){ return {inv:(s.invoker||'').slice(0,80), type:s.invokerType, fn:(s.sourceFunctionName||'').slice(0,60), url:(s.sourceURL||'').split('/').pop().slice(0,60), ch:s.sourceCharPosition, dur:Math.round(s.duration), exec:Math.round(s.executionStart), forced:Math.round(s.forcedStyleAndLayoutDuration||0), pause:Math.round(s.pauseDuration||0)}; });
      P.loaf.push({s:Math.round(e.startTime), d:Math.round(e.duration), blk:Math.round(e.blockingDuration||0), rs:Math.round(e.renderStart||0), sl:Math.round(e.styleAndLayoutStart||0), fs:Math.round(e.firstUIEventTimestamp||0), sc:sc});
    }); }).observe({type:'long-animation-frame', buffered:true}); } catch(e){ P.installErr.push('loaf:'+e.message); }
  try { new PerformanceObserver(function(l){ l.getEntries().forEach(function(e){ P.paint.push([e.name, Math.round(e.startTime)]); }); }).observe({type:'paint', buffered:true}); } catch(e){ P.installErr.push('paint:'+e.message); }
  var last = performance.now();
  setInterval(function(){ var n = performance.now(); var g = n - last; if (g > 60) P.tick.push([Math.round(last), Math.round(g)]); last = n; }, 20);
  var lr = performance.now();
  (function f(){ requestAnimationFrame(function(t){ var n = performance.now(); if (n - lr > 60) P.raf.push([Math.round(lr), Math.round(n-lr)]); lr = n; f(); }); })();
  return 'ok t0=' + Math.round(P.t0);
})()
