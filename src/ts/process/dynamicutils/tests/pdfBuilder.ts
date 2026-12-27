/** Small made-up PDFs built in code for the reader tests; no binary fixture. */

export interface PdfPageSpec {
    /** Latin lines, drawn one under the other in a standard font. */
    lines?: readonly string[]
    /** UTF-16 code units drawn in a composite font that uses the predefined map `UniKS-UCS2-H`. */
    korean?: string
}

const hex = (text: string) => Array.from({ length: text.length }, (_unused, index) => text.charCodeAt(index).toString(16).padStart(4, '0')).join('')

function content(page: PdfPageSpec): string {
    const parts: string[] = []
    if (page.lines !== undefined && page.lines.length > 0) {
        parts.push(`BT /F1 12 Tf 72 700 Td ${page.lines.map((line, index) => `${index === 0 ? '' : '0 -20 Td '}(${line.replace(/[\\()]/g, '\\$&')}) Tj`).join(' ')} ET`)
    }
    if (page.korean !== undefined) {
        parts.push(`BT /F2 12 Tf 72 400 Td <${hex(page.korean)}> Tj ET`)
    }
    return parts.join('\n')
}

/** `locked` adds a standard security handler whose stored keys no password of the test matches, so it needs one. */
export function buildPdf(pages: readonly PdfPageSpec[], options: { locked?: boolean } = {}): Uint8Array {
    const objects: string[] = []
    const add = (body: string) => objects.push(body)
    add('<< /Type /Catalog /Pages 2 0 R >>')
    add('')
    add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>')
    add('<< /Type /Font /Subtype /Type0 /BaseFont /HYGoThic-Medium /Encoding /UniKS-UCS2-H /DescendantFonts [5 0 R] >>')
    add('<< /Type /Font /Subtype /CIDFontType0 /BaseFont /HYGoThic-Medium /CIDSystemInfo << /Registry (Adobe) /Ordering (Korea1) /Supplement 1 >> /FontDescriptor 6 0 R /DW 1000 >>')
    add('<< /Type /FontDescriptor /FontName /HYGoThic-Medium /Flags 4 /FontBBox [0 -200 1000 900] /ItalicAngle 0 /Ascent 800 /Descent -200 /CapHeight 700 /StemV 80 >>')
    const kids: string[] = []
    for (const page of pages) {
        const stream = content(page)
        const number = objects.length + 1
        kids.push(`${number} 0 R`)
        add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${number + 1} 0 R >>`)
        add(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`)
    }
    objects[1] = `<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${pages.length} >>`
    let trailer = '/Root 1 0 R'
    if (options.locked) {
        add(`<< /Filter /Standard /V 1 /R 2 /P -4 /O <${'ab'.repeat(32)}> /U <${'cd'.repeat(32)}> >>`)
        trailer += ` /Encrypt ${objects.length} 0 R /ID [<${'12'.repeat(16)}> <${'12'.repeat(16)}>]`
    }

    let file = '%PDF-1.6\n'
    const offsets = objects.map((body, index) => {
        const offset = file.length
        file += `${index + 1} 0 obj\n${body}\nendobj\n`
        return offset
    })
    const xref = file.length
    file += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')}`
    file += `trailer\n<< /Size ${objects.length + 1} ${trailer} >>\nstartxref\n${xref}\n%%EOF\n`
    return new TextEncoder().encode(file)
}
