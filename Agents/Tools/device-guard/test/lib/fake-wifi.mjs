// Stand-in adb for the adbg Wi-Fi window suite (ADBG_FAKE_ADB_SCRIPT). It keeps the phone's wifi_on value in a file, so a switch and a read-back
// agree the way they do on a device; any other call is answered by fake-pick.mjs when FAKE_PICK is set, else with an empty success.
// Knobs (environment, all optional except FAKE_CALLS and FAKE_WIFI_FILE):
//   FAKE_CALLS        file that receives every call as one JSON array per line
//   FAKE_WIFI_FILE    file holding the wifi_on value, 0 or 1
//   FAKE_MODES        comma list: read-null (every wifi_on read prints null), enable-noop (svc wifi enable changes nothing),
//                     disable-noop (svc wifi disable changes nothing), clear-record-on-enable (svc wifi enable removes the window record from FAKE_STATE_FILE)
//   FAKE_STATE_FILE   the fixture's Workflow-State.json, and FAKE_SERIAL the member whose record clear-record-on-enable removes
//   FAKE_WAIT_OTHER_SVC     path of another run's calls file: a wifi_on read waits until that file holds an `svc wifi` call
//   FAKE_WAIT_RECORD_GONE   once this run has sent an `svc wifi` call, a wifi_on read waits until FAKE_STATE_FILE holds no window record for FAKE_SERIAL
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'

const a = process.argv.slice(2)
const env = process.env
const j = a.slice(2).join(' ')
const modes = (env.FAKE_MODES ?? '').split(',').filter(Boolean)
const wifiCall = ['shell settings get global wifi_on', 'shell svc wifi enable', 'shell svc wifi disable'].includes(j)
const note = () => appendFileSync(env.FAKE_CALLS, JSON.stringify(a) + '\n')
const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
const waitFor = (cond) => { for (let i = 0; i < 400 && !cond(); i++) pause(50) }
const record = () => JSON.parse(readFileSync(env.FAKE_STATE_FILE, 'utf8')).deviceLeases?.members?.[`device:${env.FAKE_SERIAL}`]?.wifiWindow

if (!wifiCall) {
  if (env.FAKE_PICK) await import('./fake-pick.mjs')
  else { note(); process.exit(0) }
} else {
  note()
  if (j === 'shell settings get global wifi_on') {
    if (env.FAKE_WAIT_OTHER_SVC) waitFor(() => existsSync(env.FAKE_WAIT_OTHER_SVC) && readFileSync(env.FAKE_WAIT_OTHER_SVC, 'utf8').includes('svc wifi'))
    if (env.FAKE_WAIT_RECORD_GONE && readFileSync(env.FAKE_CALLS, 'utf8').includes('svc wifi')) waitFor(() => record() === undefined)
    process.stdout.write(modes.includes('read-null') ? 'null' : readFileSync(env.FAKE_WIFI_FILE, 'utf8').trim())
  } else if (j === 'shell svc wifi enable') {
    if (modes.includes('clear-record-on-enable')) {
      const s = JSON.parse(readFileSync(env.FAKE_STATE_FILE, 'utf8'))
      delete s.deviceLeases.members[`device:${env.FAKE_SERIAL}`].wifiWindow
      writeFileSync(env.FAKE_STATE_FILE, JSON.stringify(s))
    }
    if (!modes.includes('enable-noop')) writeFileSync(env.FAKE_WIFI_FILE, '1')
  } else if (!modes.includes('disable-noop')) writeFileSync(env.FAKE_WIFI_FILE, '0')
  process.exit(0)
}
