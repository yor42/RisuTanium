/**
 * The predefined character maps of the installed pdfjs package, so reading a PDF makes no network request. Loaded on first
 * use only: the eager glob names every map.
 */
const urls = import.meta.glob<string>('/node_modules/pdfjs-dist/cmaps/*.bcmap', { query: '?url', import: 'default', eager: true })

/** The asset URL of each map, by the name pdfjs asks for. */
export const cMapUrls: ReadonlyMap<string, string> = new Map(
    Object.entries(urls).map(([path, url]) => [path.slice(path.lastIndexOf('/') + 1, -'.bcmap'.length), url]),
)

/** The `CMapReaderFactory` pdfjs takes. `load` fetches one asset; a name this package does not ship is refused. */
export function cMapReaderFactory(load: (url: string) => Promise<Response> = (url) => fetch(url)) {
    return class CMapReaderFactory {
        async fetch({ name }: { name: string }): Promise<{ cMapData: Uint8Array, isCompressed: true }> {
            const url = cMapUrls.get(name)
            if (url === undefined) {
                throw new Error(`No character map named ${name}`)
            }
            const response = await load(url)
            if (!response.ok) {
                throw new Error(`The character map ${name} did not load`)
            }
            return { cMapData: new Uint8Array(await response.arrayBuffer()), isCompressed: true }
        }
    }
}
