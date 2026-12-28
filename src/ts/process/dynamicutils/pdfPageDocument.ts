/**
 * What pdfjs puts on the app's page while it draws: font faces, and a hidden element with filters. It removes them only after
 * its worker answers, and a read ends its worker without waiting. So pdfjs is handed this stand-in for the page's document,
 * and `clear` removes everything it added; what it adds later is ignored.
 */
export interface PdfPageDocument {
    /** For pdfjs `ownerDocument`. */
    readonly ownerDocument: HTMLDocument
    clear(): void
}

export function pdfPageDocument(page: Document): PdfPageDocument {
    const faces = new Set<FontFace>()
    const nodes = new Set<Element>()
    let cleared = false
    // Only the members pdfjs uses.
    const standIn = {
        fonts: {
            add: (face: FontFace) => {
                if (!cleared) {
                    faces.add(face)
                    page.fonts.add(face)
                }
            },
            delete: (face: FontFace) => {
                faces.delete(face)
                return page.fonts.delete(face)
            },
        },
        body: {
            append: (node: Element) => {
                if (!cleared) {
                    nodes.add(node)
                    page.body.append(node)
                }
            },
        },
        createElement: (name: string) => page.createElement(name),
        createElementNS: (namespace: string, name: string) => page.createElementNS(namespace, name),
        get URL() { return page.URL },
        get baseURI() { return page.baseURI },
    }
    return {
        ownerDocument: standIn as unknown as HTMLDocument,
        clear: () => {
            cleared = true
            faces.forEach((face) => page.fonts.delete(face))
            nodes.forEach((node) => node.remove())
            faces.clear()
            nodes.clear()
        },
    }
}
