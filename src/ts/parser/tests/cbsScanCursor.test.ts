import fc from 'fast-check'
import { describe, expect, test } from 'vitest'
import { CbsScanCursor } from '../cbsScanCursor'

// The string model: one string and an index, with an insert that rebuilds the string.
class ConcatModel {
  private da: string
  private pointer = 0

  constructor(text: string) {
    this.da = text
  }

  get done() {
    return this.pointer >= this.da.length
  }

  char() {
    return this.da[this.pointer]
  }

  peek() {
    return this.da[this.pointer + 1]
  }

  advance() {
    this.pointer++
  }

  insertAfterCurrent(x: string) {
    this.da = this.da.substring(0, this.pointer + 1) + x + this.da.substring(this.pointer + 1)
  }
}

const drain = (c: { done: boolean, char(): string | undefined, advance(): void }) => {
  let s = ''
  while (!c.done) {
    s += c.char()
    c.advance()
  }
  return s
}

describe('CbsScanCursor', () => {
  test('U1: matches the concatenating model over random operations', () => {
    const chunk = fc.constantFrom('', '{', '}', '#', '{{', '}}', '#}', ' ', '\n', 'ab', '{x}')
    const op = fc.oneof(
      fc.constant({ kind: 'advance' as const }),
      fc.constant({ kind: 'advance2' as const }),
      fc.record({ kind: fc.constant('insert' as const), x: chunk }),
    )
    fc.assert(
      fc.property(fc.string({ unit: fc.constantFrom('{', '}', '#', 'a', ' ') , maxLength: 12 }), fc.array(op, { maxLength: 40 }), (init, ops) => {
        const cur = new CbsScanCursor(init)
        const model = new ConcatModel(init)
        for (const o of ops) {
          if (model.done) {
            break
          }
          if (o.kind === 'advance') {
            cur.advance()
            model.advance()
          } else if (o.kind === 'advance2') {
            // A consume of two chars, as the { # } branches do.
            cur.advance()
            model.advance()
            if (!model.done) {
              cur.advance()
              model.advance()
            }
          } else {
            // Insert is always followed by advance, as in the #each close branch.
            cur.insertAfterCurrent(o.x)
            model.insertAfterCurrent(o.x)
            cur.advance()
            model.advance()
          }
          expect(cur.done).toBe(model.done)
          if (!model.done) {
            expect(cur.char()).toBe(model.char())
            expect(cur.peek()).toBe(model.peek())
          }
        }
        expect(drain(cur)).toBe(drain(model))
      }),
      { seed: 2764, numRuns: 2000 },
    )
  })

  test('U2: edges', () => {
    expect(new CbsScanCursor('').done).toBe(true)

    const empty = new CbsScanCursor('ab')
    empty.insertAfterCurrent('')
    empty.advance()
    expect(empty.char()).toBe('b')

    const last = new CbsScanCursor('a')
    last.insertAfterCurrent('xy')
    last.advance()
    expect(last.char()).toBe('x')
    expect(last.peek()).toBe('y')
    last.advance()
    last.advance()
    expect(last.done).toBe(true)

    // peek at the end of an expansion reads the first char of the stacked remainder
    const edge = new CbsScanCursor('a{b')
    edge.insertAfterCurrent('{')
    edge.advance()
    expect(edge.char()).toBe('{')
    expect(edge.peek()).toBe('{')
  })

  test('U3: a sequential insert returns to the remainder at the right char', () => {
    const c = new CbsScanCursor('1}2')
    c.advance()
    c.insertAfterCurrent('XY')
    c.advance()
    expect(drain(c)).toBe('XY2')
  })
})
