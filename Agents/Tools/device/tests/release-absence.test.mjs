// npx vitest run Agents/Tools/device/tests/release-absence.test.mjs   (CI skips Agents/**, so this runs in a session)
// Proves both modes of release-absence.mjs pass and fail correctly on synthetic libraries.
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ABSENT_IN_RELEASE, CONTROLS, PRESENT_IN_MEASURE, countHits, scan } from '../release-absence.mjs'

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), '..', 'release-absence.mjs')

/** A synthetic library: filler bytes with each given string embedded, as a string table packs them. */
function library(strings) {
  const parts = [Buffer.from([0x7f, 0x45, 0x4c, 0x46, 0, 1, 2, 3])]
  for (const text of strings) {
    parts.push(Buffer.from(text, 'latin1'), Buffer.from([0, 9, 8, 7]))
  }
  return Buffer.concat(parts)
}

describe('release-absence scan', () => {
  let dir = ''
  beforeAll(() => { dir = mkdtempSync(join(tmpdir(), 'release-absence-')) })
  afterAll(() => { rmSync(dir, { recursive: true, force: true }) })

  const release = library(['production table', ...CONTROLS])
  const measure = library([...PRESENT_IN_MEASURE, ...CONTROLS])

  test('a release library with the controls and no measure marker passes release mode', () => {
    const result = scan(release, 'release')
    expect(result.ok).toBe(true)
    expect(result.lines.filter((line) => line.startsWith('FAIL'))).toEqual([])
    expect(result.lines).toHaveLength(ABSENT_IN_RELEASE.length + CONTROLS.length)
  })

  test('a release library carrying any single measure marker fails release mode', () => {
    for (const marker of ABSENT_IN_RELEASE) {
      const result = scan(library([...CONTROLS, `prefix ${marker} suffix`]), 'release')
      expect(result.ok, marker).toBe(false)
      expect(result.lines.some((line) => line.startsWith('FAIL') && line.includes(marker)), marker).toBe(true)
    }
    // The bare arm name is enough: a ';'-terminated measure marker contains it.
    expect(scan(library([...CONTROLS, 'risu-bakeoff-arm-p;']), 'release').ok).toBe(false)
  })

  test('a release library without a production control fails: the scan is reading a real library', () => {
    for (const control of CONTROLS) {
      const result = scan(library(CONTROLS.filter((name) => name !== control)), 'release')
      expect(result.ok, control).toBe(false)
    }
    expect(scan(Buffer.alloc(0), 'release').ok).toBe(false)
  })

  test('a measurement library with every marker and the controls passes measure mode', () => {
    const result = scan(measure, 'measure')
    expect(result.ok).toBe(true)
    expect(result.lines.filter((line) => line.startsWith('FAIL'))).toEqual([])
  })

  test('a measurement library missing any one marker fails measure mode', () => {
    for (const marker of [...PRESENT_IN_MEASURE, ...CONTROLS]) {
      const without = library([...PRESENT_IN_MEASURE, ...CONTROLS].filter((name) => name !== marker))
      const result = scan(without, 'measure')
      expect(result.ok, marker).toBe(false)
      expect(result.lines.some((line) => line.startsWith('FAIL') && line.includes(marker)), marker).toBe(true)
    }
  })

  test('the h arm is not satisfied by the hc marker, nor s by step1', () => {
    const base = [...PRESENT_IN_MEASURE, ...CONTROLS]
    for (const [missing, stays] of [
      ['risu-bakeoff-arm-h;', 'risu-bakeoff-arm-hc;'],
      ['risu-bakeoff-arm-s;', 'risu-bakeoff-arm-step1;'],
    ]) {
      const result = scan(library(base.filter((name) => name !== missing)), 'measure')
      expect(base).toContain(stays)
      expect(result.ok, missing).toBe(false)
    }
  })

  test('no control contains a marker and no marker contains a control, so a control can never fail a release scan', () => {
    const markers = [...ABSENT_IN_RELEASE, ...PRESENT_IN_MEASURE]
    for (const control of CONTROLS) {
      for (const marker of markers) {
        expect(control.includes(marker), `${control} contains ${marker}`).toBe(false)
        expect(marker.includes(control), `${marker} contains ${control}`).toBe(false)
      }
    }
  })

  test('the binary stage exports are controls: a release library carries them, and one without them fails', () => {
    for (const name of ['NativeStreams_stageChunk', 'NativeStreams_stageAvailable']) {
      expect(CONTROLS).toContain(name)
      expect(ABSENT_IN_RELEASE).not.toContain(name)
      expect(PRESENT_IN_MEASURE).not.toContain(name)
      const result = scan(library(CONTROLS.filter((control) => control !== name)), 'release')
      expect(result.ok, name).toBe(false)
      expect(result.lines).toContain(`FAIL ${name} hits=0 expected=present (control)`)
    }
  })

  test('the staged store2 commit is a control: a release library carries it, and one without it fails', () => {
    const name = 'stage_commit_store2_units'
    expect(CONTROLS).toContain(name)
    expect(ABSENT_IN_RELEASE).not.toContain(name)
    expect(PRESENT_IN_MEASURE).not.toContain(name)
    const result = scan(library(CONTROLS.filter((control) => control !== name)), 'release')
    expect(result.ok).toBe(false)
    expect(result.lines).toContain('FAIL stage_commit_store2_units hits=0 expected=present (control)')
  })
  test('countHits counts overlapping occurrences and none in an empty buffer', () => {
    expect(countHits(Buffer.from('aaaa'), 'aa')).toBe(3)
    expect(countHits(Buffer.alloc(0), 'aa')).toBe(0)
  })

  test('the command line exits 0 when the expectation holds, 1 when it does not and 2 on bad usage', () => {
    const releaseFile = join(dir, 'release.so')
    const measureFile = join(dir, 'measure.so')
    writeFileSync(releaseFile, release)
    writeFileSync(measureFile, measure)
    const run = (...args) => spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8' })

    expect(run(releaseFile, '--expect', 'release').status).toBe(0)
    expect(run(measureFile, '--expect', 'measure').status).toBe(0)
    const wrongRelease = run(measureFile, '--expect', 'release')
    expect(wrongRelease.status).toBe(1)
    expect(wrongRelease.stdout).toContain('FAIL risu-bakeoff-arm-hc')
    expect(run(releaseFile, '--expect', 'measure').status).toBe(1)
    expect(run(releaseFile).status).toBe(2)
    expect(run(releaseFile, '--expect', 'neither').status).toBe(2)
    const lines = run(releaseFile, '--expect', 'release').stdout.trim().split(/\r?\n/)
    expect(lines).toHaveLength(ABSENT_IN_RELEASE.length + CONTROLS.length + 1)
    expect(lines[lines.length - 1]).toBe('OK release')
  })
})
