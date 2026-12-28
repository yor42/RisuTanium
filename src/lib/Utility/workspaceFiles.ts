import { normalizeWorkspacePath, workspacePathKey } from 'src/ts/process/utility/workspace/paths'
import { importContent, isPdfFile, pdfContent, readPdfImport, type ImportContent, type PdfImport } from 'src/ts/process/utility/workspace/workspaceImport'
import {
    commitWorkspaceChange, hasWorkspace, listFiles, WORKSPACE_LIMITS,
    type WorkspaceChangeError, type WorkspaceEnv, type WorkspaceLimits, type WorkspaceOp,
} from 'src/ts/process/utility/workspace/workspaceModel.svelte'
import type { CollisionChoice, ZipRefusedEntry } from 'src/ts/process/utility/workspace/workspaceZip'

/**
 * Files picked one by one go through the same rules as a zip import: the same path rules, the same text guard,
 * one collision question for the whole import (MC-3411), and one commit so a cap overrun leaves the workspace untouched.
 * Pictures and PDFs are taken only when the caller asks for them (the workspace's own "Add files"); copying a skill takes
 * text only. Nothing here touches the picker or the UI.
 */

/** A file as picked: its bytes, or, for a PDF already read, what was read from it (the PDF itself is not held). */
export type PickedFile =
    | { name: string, bytes: Uint8Array }
    | { name: string, pdf: PdfImport }

export interface ImportOptions {
    /** Keep pictures coded and PDFs as their text. */
    media?: boolean
}

/** Reads a PDF into its text, so only the text is kept in memory. Any other file is returned as it is. */
export async function preparePickedFile(file: PickedFile): Promise<PickedFile> {
    if ('pdf' in file || !isPdfFile(file.bytes)) {
        return file
    }
    return { name: file.name, pdf: await readPdfImport(file.bytes) }
}

export interface FileImportPlan {
    accepted: Array<{ path: string, text: string }>
    refused: ZipRefusedEntry[]
    /** Accepted paths that already exist under exactly that spelling. */
    collisions: string[]
}

export function planFileImport(files: readonly PickedFile[], existingPaths: readonly string[], limits: WorkspaceLimits = WORKSPACE_LIMITS, options: ImportOptions = {}): FileImportPlan {
    const accepted: FileImportPlan['accepted'] = []
    const refused: ZipRefusedEntry[] = []
    const existingByKey = new Map<string, string>()
    for (const path of existingPaths) {
        existingByKey.set(workspacePathKey(path), path)
    }
    const existing = new Set(existingPaths)
    const seen = new Map<string, string>()
    // Names held only by a PDF that was not kept: a text file may still take one, another PDF may not.
    const freed = new Set<string>()
    const collisions: string[] = []
    for (const file of files) {
        const refuse = (reason: ZipRefusedEntry['reason'], detail: string): void => {
            refused.push({ name: file.name, reason, detail })
        }
        const normalized = normalizeWorkspacePath('pdf' in file ? `${file.name}.txt` : file.name)
        if (normalized.ok === false) {
            refuse('bad-name', `The path is not allowed (${normalized.reason}).`)
            continue
        }
        const path = normalized.path
        const key = workspacePathKey(path)
        const earlier = seen.get(key)
        if (earlier !== undefined && ('pdf' in file || !freed.has(key))) {
            refuse(earlier === path ? 'duplicate' : 'case-collision', `The path repeats "${earlier}".`)
            continue
        }
        seen.set(key, path)
        freed.delete(key)
        const present = existingByKey.get(key)
        if (present !== undefined && present !== path) {
            refuse('collides-with-existing', `The path differs from the existing "${present}" only by case or normalization.`)
            continue
        }
        let content: ImportContent
        if ('pdf' in file) {
            content = pdfContent(file.pdf, limits.fileBytes)
            if (content.ok === false) {
                freed.add(key)
            }
        } else if (options.media === true && isPdfFile(file.bytes)) {
            // A PDF is never taken as text; `preparePickedFile` turns it into its text first.
            content = { ok: false, reason: 'binary', detail: 'The PDF was not read.' }
        } else {
            content = importContent(file.bytes, limits.fileBytes, options.media === true)
        }
        if (content.ok === false) {
            refuse(content.reason, content.detail)
            continue
        }
        accepted.push({ path, text: content.text })
        if (existing.has(path)) {
            collisions.push(path)
        }
    }
    return { accepted, refused, collisions }
}

export type FileImportResult =
    | { ok: true, written: string[], keptExisting: string[], refused: ZipRefusedEntry[] }
    | { ok: false, reason: 'no-workspace' }
    | { ok: false, reason: 'cancelled' }
    | { ok: false, reason: 'changed' }
    | { ok: false, reason: 'caps', error: WorkspaceChangeError, refused: ZipRefusedEntry[] }

/**
 * Imports `files` into a workspace. `askCollision` is called at most once, and the plan is made again after the answer so
 * a path that appeared meanwhile is never replaced without having been asked about.
 */
export async function importPickedFiles(
    workspaceId: string,
    files: readonly PickedFile[],
    askCollision: (collisions: readonly string[]) => Promise<CollisionChoice>,
    env?: WorkspaceEnv,
    limits: WorkspaceLimits = WORKSPACE_LIMITS,
    options: ImportOptions = {},
): Promise<FileImportResult> {
    if (!hasWorkspace(workspaceId)) {
        return { ok: false, reason: 'no-workspace' }
    }
    const prepared: PickedFile[] = []
    for (const file of files) {
        prepared.push(options.media === true ? await preparePickedFile(file) : file)
    }
    // Reading PDFs waits, so the workspace can be gone by now.
    if (!hasWorkspace(workspaceId)) {
        return { ok: false, reason: 'no-workspace' }
    }
    const plan = planFileImport(prepared, listFiles(workspaceId).map(file => file.path), limits, options)
    let choice: CollisionChoice = 'replace'
    let current = plan
    if (plan.collisions.length > 0) {
        choice = await askCollision(plan.collisions)
        if (choice === 'cancel') {
            return { ok: false, reason: 'cancelled' }
        }
        if (!hasWorkspace(workspaceId)) {
            return { ok: false, reason: 'no-workspace' }
        }
        current = planFileImport(prepared, listFiles(workspaceId).map(file => file.path), limits, options)
        const asked = new Set(plan.collisions)
        if (current.collisions.some(path => !asked.has(path))) {
            return { ok: false, reason: 'changed' }
        }
    }
    const colliding = new Set(current.collisions)
    const keptExisting = choice === 'keep' ? current.collisions : []
    const writes = current.accepted.filter(file => !(choice === 'keep' && colliding.has(file.path)))
    if (writes.length > 0) {
        const ops: WorkspaceOp[] = writes.map(file => ({ kind: 'write', path: file.path, text: file.text }))
        const result = commitWorkspaceChange(workspaceId, ops, env, limits)
        if (result.ok === false) {
            return { ok: false, reason: 'caps', error: result.error, refused: current.refused }
        }
    }
    return { ok: true, written: writes.map(file => file.path), keptExisting, refused: current.refused }
}

/** A byte count for display: bytes below one KiB, otherwise KiB or MiB with one decimal. */
export function formatBytes(bytes: number): string {
    if (bytes < 1024) {
        return `${bytes} B`
    }
    if (bytes < 1024 * 1024) {
        return `${(bytes / 1024).toFixed(1)} KiB`
    }
    return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`
}
