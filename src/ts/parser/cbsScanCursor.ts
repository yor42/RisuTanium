// Read cursor for the risuChatParser scan loop. It exposes a logical string L without ever
// concatenating: the current segment from `pos`, then the stacked remainders, top first.
//
// Invariants:
// I: L equals what a single string with the insertions spliced in would hold from the
//    current index on, so char() and peek() read what that string would at index 0 and 1.
// J: every stack entry has p < s.length. Only a non-empty remainder is ever pushed, and an
//    entry is never mutated while stacked, so peek() can read the top entry's first char.
// N: after construction or advance(), pos < seg.length or the stack is empty, so done is
//    exactly "L is empty" and one pop per advance() is enough.
export class CbsScanCursor {
    private seg: string
    private pos: number
    private stack: { s: string, p: number }[] = []

    constructor(text: string){
        this.seg = text
        this.pos = 0
    }

    get done(): boolean {
        return this.pos >= this.seg.length
    }

    char(): string | undefined {
        return this.seg[this.pos]
    }

    peek(): string | undefined {
        if(this.pos + 1 < this.seg.length){
            return this.seg[this.pos + 1]
        }
        const top = this.stack[this.stack.length - 1]
        return top === undefined ? undefined : top.s[top.p]
    }

    advance(): void {
        this.pos++
        if(this.pos >= this.seg.length && this.stack.length > 0){
            const top = this.stack.pop()
            this.seg = top.s
            this.pos = top.p
        }
    }

    // Splices `x` right after the current char. The caller must call advance() next and read
    // nothing in between: pos is left at -1 so that advance() lands on x[0].
    insertAfterCurrent(x: string): void {
        if(x.length === 0){
            return
        }
        if(this.pos + 1 < this.seg.length){
            this.stack.push({ s: this.seg, p: this.pos + 1 })
        }
        this.seg = x
        this.pos = -1
    }
}
