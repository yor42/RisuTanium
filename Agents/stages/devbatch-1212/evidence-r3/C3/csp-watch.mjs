import fs from 'node:fs'
import { connect, RUN } from './lib.mjs'
const OUT = RUN + '\\csp-watch.log'
const c = await connect()
const log = (s) => fs.appendFileSync(OUT, Date.now() + ' ' + s + '\n')
c.on(m => {
  if (m.method === 'Log.entryAdded') log('LOG ' + JSON.stringify(m.params.entry).slice(0, 400))
  else if (m.method === 'Runtime.exceptionThrown') log('EXC ' + JSON.stringify(m.params.exceptionDetails).slice(0, 400))
  else if (m.method === 'Runtime.consoleAPICalled' && (m.params.type === 'error' || m.params.type === 'warning')) log('CON ' + m.params.type + ' ' + JSON.stringify(m.params.args.map(a => a.value ?? a.description)).slice(0, 400))
  else if (m.method === 'Page.frameNavigated') log('NAV ' + m.params.frame.url)
})
await c.send('Log.enable')
const src = `document.addEventListener('securitypolicyviolation',e=>console.error('CSPV '+e.violatedDirective+' '+e.blockedURI+' '+e.sourceFile))`
await c.send('Page.addScriptToEvaluateOnNewDocument', { source: src })
await c.ev(src)
log('WATCH STARTED')
await new Promise(() => {})
