// Writes the gitignored files the Android gradle build needs, without compiling Rust or needing the NDK.
//
// On a developer machine `tauri android build` produces them as a side effect of cargo's build scripts:
//   - wry's and tauri's build.rs template their Kotlin (WryActivity, TauriActivity, Rust, ...) into
//     app/src/main/java/<package path>/generated/ ({{package}} and {{library}} are filled in),
//   - tauri's build.rs writes app/proguard-tauri.pro,
//   - tauri-build writes tauri.settings.gradle and app/tauri.build.gradle.kts, one project per dependency crate that ships
//     an Android library.
// Those build scripts only run for an Android target, so the JVM unit-test job redoes the same steps from the crate
// sources `cargo fetch` unpacks. Inputs are the crates src-tauri/Cargo.lock pins for the Android target, the identifier in tauri.conf.json
// and the [lib] name in Cargo.toml. wry's per-file class-extension/class-init hooks are unset in this repository, so they
// stay empty as in a local build.
//
//   node .github/scripts/android-prepare.mjs [--project <gen/android dir>]
//
// Needs `cargo fetch --locked --target aarch64-linux-android --manifest-path src-tauri/Cargo.toml` first (also run by the CI job).

import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const args = process.argv.slice(2)
const option = (name, fallback) => {
  const i = args.indexOf(name)
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback
}

const project = resolve(option('--project', join(repo, 'src-tauri', 'gen', 'android')))

function fail(message) {
  console.error(`android-prepare: ${message}`)
  process.exit(1)
}

// The crates the Android target resolves to, with the directories cargo unpacked them to. The lock pins the versions;
// the platform filter is what keeps desktop-only plugins (deep-link) out of the gradle projects, as in a real build.
function resolvedCrates() {
  const out = spawnSync(
    'cargo',
    ['metadata', '--locked', '--format-version', '1', '--filter-platform', 'aarch64-linux-android', '--manifest-path', join(repo, 'src-tauri', 'Cargo.toml')],
    { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 },
  )
  if (out.status !== 0) fail(`cargo metadata failed (run cargo fetch --locked first): ${out.stderr.slice(0, 400)}`)
  const meta = JSON.parse(out.stdout)
  const wanted = new Set(meta.resolve.nodes.map((n) => n.id))
  return meta.packages.filter((p) => wanted.has(p.id)).map((p) => ({ name: p.name, dir: dirname(p.manifest_path) }))
}
const crates = resolvedCrates()
function crateDir(name) {
  const found = crates.filter((c) => c.name === name)
  if (found.length !== 1) fail(`expected one resolved ${name}, found ${found.length}`)
  return found[0].dir
}

const conf = JSON.parse(readFileSync(join(repo, 'src-tauri', 'tauri.conf.json'), 'utf8'))
const pkg = conf.identifier
if (typeof pkg !== 'string' || !/^[A-Za-z0-9_.]+$/.test(pkg)) fail('tauri.conf.json has no usable identifier')
const lib = /^\[lib\]\s*\nname\s*=\s*"([^"]+)"/m.exec(readFileSync(join(repo, 'src-tauri', 'Cargo.toml'), 'utf8'))?.[1]
if (!lib) fail('Cargo.toml has no [lib] name')

function write(path, content) {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, content)
}

const kotlinDir = join(project, 'app', 'src', 'main', 'java', ...pkg.split('.'), 'generated')

// wry: every file in src/android/kotlin, with the auto-generated banner.
const wry = crateDir('wry')
const kotlinSource = join(wry, 'src', 'android', 'kotlin')
for (const file of readdirSync(kotlinSource)) {
  const banner = file.endsWith('.pro')
    ? '# THIS FILE IS AUTO-GENERATED. DO NOT MODIFY!!\n\n'
    : file.endsWith('.kt')
      ? '/* THIS FILE IS AUTO-GENERATED. DO NOT MODIFY!! */\n\n'
      : ''
  const text = readFileSync(join(kotlinSource, file), 'utf8')
    .replaceAll('{{package}}', pkg)
    .replaceAll('{{package-unescaped}}', pkg.replaceAll('`', ''))
    .replaceAll('{{library}}', lib)
    .replaceAll('{{class-extension}}', '')
    .replaceAll('{{class-init}}', '')
  write(join(kotlinDir, file), banner + text)
}

// tauri: its android-codegen files go to the same directory; its proguard rules go to the app module.
const tauri = crateDir('tauri')
const codegen = join(tauri, 'mobile', 'android-codegen')
for (const file of readdirSync(codegen)) {
  write(
    join(kotlinDir, file),
    readFileSync(join(codegen, file), 'utf8').replaceAll('{{package}}', pkg).replaceAll('{{library}}', lib),
  )
}
write(
  join(project, 'app', 'proguard-tauri.pro'),
  readFileSync(join(tauri, 'mobile', 'proguard-tauri.pro'), 'utf8').replaceAll('$PACKAGE', pkg),
)

// Every locked crate that ships an Android library becomes a gradle project: tauri itself (as tauri-android) and the
// plugins that carry an android/ directory with a gradle build.
const libraries = [{ name: 'tauri-android', dir: join(tauri, 'mobile', 'android') }]
for (const c of crates) {
  if (c.name.startsWith('tauri-plugin-') && existsSync(join(c.dir, 'android', 'build.gradle.kts'))) {
    libraries.push({ name: c.name, dir: join(c.dir, 'android') })
  }
}
libraries.sort((a, b) => a.name.localeCompare(b.name))

// gradle wants forward slashes on every OS; Rust's {:?} would escape backslashes the same way.
const gradlePath = (p) => JSON.stringify(p.replaceAll('\\', '/'))
write(
  join(project, 'tauri.settings.gradle'),
  '// THIS IS AN AUTOGENERATED FILE. DO NOT EDIT THIS FILE DIRECTLY.\n' +
    libraries
      .map((l) => `include ':${l.name}'\nproject(':${l.name}').projectDir = new File(${gradlePath(l.dir)})\n`)
      .join(''),
)
write(
  join(project, 'app', 'tauri.build.gradle.kts'),
  '// THIS IS AN AUTOGENERATED FILE. DO NOT EDIT THIS FILE DIRECTLY.\n' +
    'val implementation = configurations.getByName("implementation")\n' +
    'dependencies {\n' +
    '  implementation("androidx.lifecycle:lifecycle-process:2.10.0")\n' +
    libraries.map((l) => `  implementation(project(":${l.name}"))`).join('\n') +
    '\n}',
)

console.log(`android-prepare: ${libraries.length} android libraries (${libraries.map((l) => l.name).join(', ')}), package ${pkg}, library ${lib}`)
