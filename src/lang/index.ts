import merge from "lodash/merge";
import { languageEnglish } from "./en";
import { setAppLanguage } from "../ts/appIntl.svelte";

export let language:typeof languageEnglish = languageEnglish

type LocaleTable = Readonly<Record<string, unknown>>

/** The non-English tables, each a chunk of its own so a boot loads only the saved language's. */
const localeImports: Readonly<Record<string, () => Promise<LocaleTable>>> = {
    cn: () => import("./cn").then((m) => m.languageChinese),
    de: () => import("./de").then((m) => m.languageGerman),
    ko: () => import("./ko").then((m) => m.languageKorean),
    vi: () => import("./vi").then((m) => m.languageVietnamese),
    'zh-Hant': () => import("./zh-Hant").then((m) => m.languageChineseTraditional),
    es: () => import("./es").then((m) => m.languageSpanish),
    ja: () => import("./ja").then((m) => m.languageJapanese),
}

const loadedTables = new Map<string, LocaleTable>()
const pendingTables = new Map<string, Promise<boolean>>()

/**
 * Loads the table of `lang` so a later `changeLanguage(lang)` can apply it. Resolves true when the table is ready
 * (English and unknown codes need none), false when its chunk failed to load: a failure is silent, caches nothing and
 * leaves the stored language setting alone, so the next call or the next boot tries the import again (MC-9725).
 */
export function loadLocale(lang:string|null|undefined):Promise<boolean>{
    if(typeof lang !== 'string' || !Object.prototype.hasOwnProperty.call(localeImports, lang)){
        return Promise.resolve(true)
    }
    if(loadedTables.has(lang)){
        return Promise.resolve(true)
    }
    const pending = pendingTables.get(lang)
    if(pending){
        return pending
    }
    const attempt = localeImports[lang]().then((table) => {
        loadedTables.set(lang, table)
        return true
    }, () => false).then((ok) => {
        pendingTables.delete(lang)
        return ok
    })
    pendingTables.set(lang, attempt)
    return attempt
}

/** The raw Korean table once it has loaded, else null. Settings search indexes it next to the current language. */
export function loadedKoreanTable():LocaleTable|null{
    return loadedTables.get('ko') ?? null
}

function isReady(lang:string):boolean{
    return !Object.prototype.hasOwnProperty.call(localeImports, lang) || loadedTables.has(lang)
}

/**
 * Loads the table of `lang`, then applies it. A table that is already loaded applies before this returns. A failed load leaves English showing; the stored language is not touched.
 */
export async function switchLanguage(lang:string):Promise<void>{
    const request = ++latestSwitch
    if(!isReady(lang)){
        await loadLocale(lang)
    }
    // A later switch owns the language: a slow chunk must not overwrite it.
    if(request === latestSwitch){
        changeLanguage(lang)
    }
}

let latestSwitch = 0

/**
 * Applies the table of `lang` if it is loaded and English otherwise. Synchronous on purpose: `setDatabase` calls it,
 * so every caller that installs a database whose language may differ awaits `loadLocale` first.
 */
export function changeLanguage(lang:string){
    const table = loadedTables.get(lang)
    // Formats and the document language follow the text on screen, not the requested language: a failed chunk shows English.
    const shown = table ? lang : 'en'
    if(table){
        language = merge(safeStructuredClone(languageEnglish), table)
    }
    else{
        language = languageEnglish
    }
    const tag = setAppLanguage(shown)
    if(typeof document !== 'undefined'){
        document.documentElement.lang = tag
    }
}
