window.__lt=[]; try{ if(window.__ltObs) window.__ltObs.disconnect(); window.__ltObs=new PerformanceObserver(l=>l.getEntries().forEach(e=>window.__lt.push([Math.round(e.startTime),Math.round(e.duration)]))); window.__ltObs.observe({entryTypes:['longtask']}); }catch(e){ 'ERR'+e.message }
try{ window.__risuImportPhases&&window.__risuImportPhases.reset&&window.__risuImportPhases.reset() }catch(e){}
JSON.stringify({knob:localStorage.getItem('risu-measure-rtb-block'),imp:localStorage.getItem('risu-measure-import'),ring:typeof window.__risuImportPhases,t:performance.now()})
