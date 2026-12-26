/**
 * The share naming of the folder picks (#2229): T20 (network_share_of_canon, share_in_use), T22 (workspace_pick_refusal_texts),
 * T23 (profile_share_of_dirs). All rows are guards over plain text; none needs the native side.
 */
import { describe, expect, test } from 'vitest'
import { language } from 'src/lang'
import { androidPickRefusal, countedShareOf, networkShareOf, profileShareFrom, profileShareOf, shareInUse, workspacePickRefusal } from '../folderShare'

const words = language.utility.workspaces

describe('T20 network_share_of_canon', () => {
    test('a verbatim UNC canon is named by its server and share, spelling kept', () => {
        expect(networkShareOf('\\\\?\\UNC\\NAS\\Home$\\a\\b')).toBe('\\\\NAS\\Home$')
        expect(networkShareOf('\\\\?\\UNC\\nas\\s')).toBe('\\\\nas\\s')
    })

    test('only UNC canons are named: a drive, a remote letter, a bare server or a plain path is null', () => {
        for (const canon of ['\\\\?\\Z:\\a', 'C:\\a', '\\\\?\\UNC\\nas', '\\\\nas\\s\\a', '/home/u', '']) {
            expect(networkShareOf(canon)).toBeNull()
        }
    })
})

describe('T20 share_in_use', () => {
    test('the first counted network canon names the share', () => {
        expect(shareInUse(['C:\\a', '\\\\?\\UNC\\nas\\s\\x', '\\\\?\\UNC\\nas\\s\\y'])).toBe('\\\\nas\\s')
    })

    test('loopback, WSL and WebDAV spellings of them never count', () => {
        for (const host of ['localhost', 'LocalHost', '127.0.0.1', '127.8.8.8', '::1', '[::1]', '::ffff:127.0.0.1', 'wsl.localhost', 'wsl$', 'localhost@SSL@443', 'wsl.localhost@SSL']) {
            expect(shareInUse([`\\\\?\\UNC\\${host}\\c$\\x`]), host).toBeNull()
        }
        expect(shareInUse(['\\\\?\\UNC\\localhost\\c$\\x', '\\\\?\\UNC\\wsl$\\Ubuntu\\x', '\\\\?\\UNC\\nas\\s\\x'])).toBe('\\\\nas\\s')
    })

    test('other hosts count, a WebDAV port on a real host included', () => {
        for (const host of ['nas', '10.0.0.1', '128.0.0.1', 'nas@8080']) {
            expect(shareInUse([`\\\\?\\UNC\\${host}\\s\\x`]), host).not.toBeNull()
        }
    })

    test('counted canons on more than one share name none, and the same share by another case names it', () => {
        expect(shareInUse(['\\\\?\\UNC\\nas\\s\\x', '\\\\?\\UNC\\nas2\\s\\y'])).toBeNull()
        expect(shareInUse(['\\\\?\\UNC\\nas\\s\\x', '\\\\?\\UNC\\NAS\\S\\y'])).toBe('\\\\nas\\s')
    })

    test('no canon, or no network canon, is null', () => {
        expect(shareInUse([])).toBeNull()
        expect(shareInUse(['C:\\a'])).toBeNull()
    })

    test('counted share of a canon follows the same rule', () => {
        expect(countedShareOf('\\\\?\\UNC\\nas\\s\\x')).toBe('\\\\nas\\s')
        expect(countedShareOf('\\\\?\\UNC\\localhost\\s\\x')).toBeNull()
    })
})

describe('T23 profile_share_of_dirs', () => {
    test('a UNC directory gives its share, plain or verbatim', () => {
        expect(profileShareOf(['\\\\corp\\home$\\u\\AppData\\Roaming'])).toBe('\\\\corp\\home$')
        expect(profileShareOf(['\\\\?\\UNC\\corp\\h\\u'])).toBe('\\\\corp\\h')
    })

    test('a local path or a drive root gives null, and the first UNC directory wins', () => {
        expect(profileShareOf(['C:\\Users\\u', 'H:\\'])).toBeNull()
        expect(profileShareOf(['C:\\Users\\u', '\\\\a\\one\\x', '\\\\b\\two\\y'])).toBe('\\\\a\\one')
        expect(profileShareOf([])).toBeNull()
    })

    test('a rejecting reader gives null, so the unnamed sentence shows', async () => {
        expect(await profileShareFrom([async () => 'C:\\u', async () => { throw new Error('denied') }])).toBeNull()
        expect(await profileShareFrom([async () => 'C:\\u', async () => '\\\\corp\\h\\u'])).toBe('\\\\corp\\h')
    })
})

describe('T22 workspace_pick_refusal_texts', () => {
    test('this-pc and wsl-folder have their own texts', () => {
        expect(workspacePickRefusal('this-pc', null, words)).toBe(words.folderRefusedThisPc)
        expect(workspacePickRefusal('wsl-folder', null, words)).toBe(words.folderRefusedWsl)
    })

    test('other-share is named or unnamed, and never reads as the profile text', () => {
        expect(workspacePickRefusal('other-share', '\\\\nas\\s', words)).toBe(words.folderRefusedOtherShare('\\\\nas\\s'))
        expect(workspacePickRefusal('other-share', null, words)).toBe(words.folderRefusedOtherShareUnnamed)
        expect(workspacePickRefusal('other-share', '\\\\nas\\s', words)).toContain('Only one network share')
    })

    test('profile-share is named or unnamed, and never reads as the other-share text', () => {
        const named = workspacePickRefusal('profile-share', '\\\\corp\\h', words)
        expect(named).toBe(words.folderRefusedProfileShare('\\\\corp\\h'))
        expect(named).toContain('\\\\corp\\h')
        expect(named).not.toBe(words.folderRefusedOtherShare('\\\\corp\\h'))
        expect(workspacePickRefusal('profile-share', null, words)).toBe(words.folderRefusedProfileShareUnnamed)
    })

    test('RR-TX1 workspace_pick_refusal_has_own_text_for_unverifiable_and_overlap', () => {
        const literal = { ...words, folderRefusedUnusable: 'G', folderRefusedUnverifiable: 'U', folderRefusedOverlap: 'O' }
        expect(workspacePickRefusal('unverifiable', null, literal)).toBe('U')
        expect(workspacePickRefusal('overlap', null, literal)).toBe('O')
        expect(workspacePickRefusal('unverifiable', '\\\\nas\\s', words)).toBe(words.folderRefusedUnverifiable)
        expect(workspacePickRefusal('overlap', '\\\\nas\\s', words)).toBe(words.folderRefusedOverlap)
        expect(words.folderRefusedUnverifiable).not.toBe(words.folderRefusedUnusable)
        expect(words.folderRefusedOverlap).not.toBe(words.folderRefusedUnusable)
    })

    test('T37 workspace_pick_refusal_has_its_own_text_for_the_sync_folder', () => {
        const literal = { ...words, folderRefusedUnusable: 'G', folderRefusedSyncFolder: 'S' }
        expect(workspacePickRefusal('sync-folder', null, literal)).toBe('S')
        expect(workspacePickRefusal('sync-folder', '\\\\nas\\s', words)).toBe(words.folderRefusedSyncFolder)
        expect(words.folderRefusedSyncFolder).not.toBe(words.folderRefusedUnusable)
    })

    test('unknown codes keep the generic text, and the existing codes are unchanged', () => {
        for (const code of ['unusable', 'io', 'nonsense']) {
            expect(workspacePickRefusal(code, '\\\\nas\\s', words), code).toBe(words.folderRefusedUnusable)
        }
        expect(workspacePickRefusal('drive-root', null, words)).toBe(words.folderRefusedDriveRoot)
        expect(workspacePickRefusal('profile-root', null, words)).toBe(words.folderRefusedProfileRoot)
        expect(workspacePickRefusal('app-data', null, words)).toBe(words.folderRefusedAppData)
        expect(workspacePickRefusal('floor-dir', null, words)).toBe(words.folderRefusedFloorDir)
    })
})

describe('the Android pick refusal texts (T-S2l)', () => {
    const literal = {
        folderStoreUnreadable: 'S', folderStoreReadRetry: 'R', folderPickNoAccess: 'A', folderPickLinkNotSaved: 'L',
        folderProviderUnsupported: 'P', folderRefusedPhoneRoot: 'D', folderOverlapWorkspace: 'O',
    }

    test('each Android code has its own text, and drive-root reads as the phone root', () => {
        expect(androidPickRefusal('not-saved', literal)).toBe('S')
        expect(androidPickRefusal('io', literal)).toBe('R')
        expect(androidPickRefusal('unverifiable', literal)).toBe('A')
        expect(androidPickRefusal('store-write-failed', literal)).toBe('L')
        expect(androidPickRefusal('provider-unsupported', literal)).toBe('P')
        expect(androidPickRefusal('drive-root', literal)).toBe('D')
        expect(androidPickRefusal('overlap', literal)).toBe('O')
    })

    test('a code without an Android text answers null, so the caller falls back to the desktop table', () => {
        for (const code of ['unusable', 'app-data', 'other-share', 'nonsense']) {
            expect(androidPickRefusal(code, literal), code).toBeNull()
        }
    })

    test('the desktop table is unchanged for the same codes (compatibility guard)', () => {
        expect(workspacePickRefusal('io', null, words)).toBe(words.folderRefusedUnusable)
        expect(workspacePickRefusal('not-saved', null, words)).toBe(words.folderRefusedUnusable)
        expect(workspacePickRefusal('drive-root', null, words)).toBe(words.folderRefusedDriveRoot)
        expect(workspacePickRefusal('overlap', null, words)).toBe(words.folderRefusedOverlap)
        expect(workspacePickRefusal('unverifiable', null, words)).toBe("Can't confirm which network folder this is. Check that the network location is reachable, then choose it again.")
    })

    test('the English words are distinct texts', () => {
        const english = language.utility.workspaces
        const texts = [english.folderStoreUnreadable, english.folderStoreReadRetry, english.folderPickNoAccess, english.folderPickLinkNotSaved, english.folderProviderUnsupported, english.folderRefusedPhoneRoot, english.folderOverlapWorkspace]
        expect(new Set(texts).size).toBe(7)
        expect(english.folderStoreUnreadable).toContain(english.folderForgetAll)
    })
})
