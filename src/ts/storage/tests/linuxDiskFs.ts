/**
 * `fs.promises` as a Linux process sees a disk that ignores letter case (a
 * Windows drive in WSL, a mounted Windows share) or one that respects it, on
 * any host. Measured on `/mnt/c` in WSL: a wrong spelling opens the file, and
 * `realpath` answers with the spelling it was asked for.
 */
import * as nodeFs from 'node:fs'
import * as nodePath from 'node:path'

type Promises = typeof nodeFs.promises

const foldOf = (name: string): string => name.normalize('NFC').toLowerCase()

/** `target` as the disk spells it: each name below `root` that exists in some spelling takes the listed one. */
function heldSpelling(root: string, target: string): string {
    let held = root
    for (const name of nodePath.relative(root, target).split(nodePath.sep).filter((part) => part !== '')) {
        const listed = nodeFs.existsSync(held) && nodeFs.statSync(held).isDirectory() ? nodeFs.readdirSync(held) : []
        held = nodePath.join(held, listed.find((entry) => entry === name) ?? listed.find((entry) => foldOf(entry) === foldOf(name)) ?? name)
    }
    return held
}

export function linuxDisk(root: string, disk: 'folds' | 'respects'): Promises {
    const real = nodeFs.promises
    const at = (target: nodeFs.PathLike): string => {
        const asked = String(target)
        const held = heldSpelling(root, asked)
        if (disk === 'respects' && held !== asked) {
            throw Object.assign(new Error(`ENOENT: ${asked}`), { code: 'ENOENT' })
        }
        return held
    }
    return {
        ...real,
        lstat: async (target: nodeFs.PathLike, options: { bigint: true }) => real.lstat(at(target), options),
        realpath: async (target: nodeFs.PathLike) => {
            const held = at(target)
            const answer = await real.realpath(held)
            return answer === held ? String(target) : answer
        },
        readdir: async (target: nodeFs.PathLike, options: { withFileTypes: true }) => real.readdir(at(target), options),
        open: async (target: nodeFs.PathLike, flags: string | number, mode?: number) => real.open(at(target), flags, mode),
        mkdir: async (target: nodeFs.PathLike) => real.mkdir(at(target)),
        rename: async (from: nodeFs.PathLike, to: nodeFs.PathLike) => real.rename(at(from), at(to)),
        unlink: async (target: nodeFs.PathLike) => real.unlink(at(target)),
        rmdir: async (target: nodeFs.PathLike) => real.rmdir(at(target)),
    } as Promises
}
