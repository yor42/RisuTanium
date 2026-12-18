/**
 * The right names a folder grant carries (#2284). A leaf module with no imports: the audit log reads the list on every
 * entry and must not pull the grant wrappers' heavy layers in.
 */

export type FolderRight = 'discover' | 'read' | 'create' | 'modify' | 'move' | 'delete'

/** Every right, in the native order; the type below fails the check when a union member is missing. */
export const FOLDER_RIGHTS = ['discover', 'read', 'create', 'modify', 'move', 'delete'] as const satisfies readonly FolderRight[]

const allListed: [Exclude<FolderRight, typeof FOLDER_RIGHTS[number]>] extends [never] ? true : never = true
void allListed
