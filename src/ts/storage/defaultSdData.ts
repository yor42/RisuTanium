/**
 * The image prompt table a character gets when it has none. It lives apart from `database.svelte.ts` so that a module can
 * give a character the running application's defaults without importing the database graph. It has no runtime import.
 */

const defaultSdData:[string,string][] = [
    ["always", "solo, 1girl"],
    ['negative', ''],
    ["|character\'s appearance", ''],
    ['current situation', ''],
    ['$character\'s pose', ''],
    ['$character\'s emotion', ''],
    ['current location', ''],
]

export const defaultSdDataFunc = () =>{
    return structuredClone(defaultSdData)
}
