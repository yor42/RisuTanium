/**
 * Pure SSE event splitting for the MCP client. Line ends are CRLF, lone CR or LF; a CR that ends the buffer may be the
 * first half of a CRLF, so it stays in `rest` until the next call. Events end at a blank line.
 */
export function takeSseEvents(buffer:string, final:boolean):{events:string[], rest:string} {
    const holdCR = !final && buffer.endsWith("\r")
    const head = holdCR ? buffer.slice(0, -1) : buffer
    const parts = head.replace(/\r\n?/g, "\n").split("\n\n")
    let rest = parts.pop() ?? ""
    const events = parts
    if(final){
        if(rest.trim() !== ""){
            events.push(rest)
        }
        return {events, rest: ""}
    }
    if(holdCR){
        rest += "\r"
    }
    return {events, rest}
}

/**
 * Reads the fields of one normalized event. `data:` and `event:` take one optional space after the colon; data lines join
 * with a newline and `data` is null when the event has none.
 */
export function sseFields(raw:string):{data:string|null, event:string} {
    const dataLines:string[] = []
    let event = ""
    for(const line of raw.split("\n")){
        if(line.startsWith("data:")){
            const value = line.slice(5)
            dataLines.push(value.startsWith(" ") ? value.slice(1) : value)
        }
        else if(line.startsWith("event:")){
            event = line.slice(6).trim()
        }
    }
    return {data: dataLines.length > 0 ? dataLines.join("\n") : null, event}
}