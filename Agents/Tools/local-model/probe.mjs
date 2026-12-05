// Health/model probe for the local llama.cpp router. Exit 0 and one JSON line when the server is up and serves a model;
// exit 1 with a one-line reason when it is down, unhealthy or lacks the model; exit 2 for a bad configuration.
// Usage: node Agents/Tools/local-model/probe.mjs        (LOCAL_MODEL_URL / LOCAL_MODEL_NAME override the defaults)
import { fileURLToPath } from 'node:url'
import { ConfigError, ProbeError, probe, resolveConfig } from './config.mjs'

export async function main(env = process.env, fetchImpl = fetch, log = console) {
  let cfg
  try { cfg = resolveConfig(env) } catch (e) {
    if (e instanceof ConfigError) { log.error(`local-model: ${e.message}`); return 2 }
    throw e
  }
  try {
    const info = await probe(cfg, fetchImpl)
    log.log(JSON.stringify(info))
    return 0
  } catch (e) {
    if (e instanceof ProbeError) { log.error(`local-model: ${e.message}`); return 1 }
    throw e
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  process.exitCode = await main()
}
