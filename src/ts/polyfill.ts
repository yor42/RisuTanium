import { Buffer as BufferPolyfill } from 'buffer'
import { polyfill as dragPolyfill} from "mobile-drag-drop"
import {scrollBehaviourDragImageTranslateOverride} from 'mobile-drag-drop/scroll-behaviour'
import rfdc from 'rfdc'
import { isIOS } from "./platform";
/**
 * Polyfill for structuredClone.
 * Falls back to rfdc (Really Fast Deep Clone) if structuredClone throws an error.
 */

const rfdcClone = rfdc({
  circles:false,
})

/**
 * The engine's own `structuredClone`, read when this module first runs. `main.ts` imports this module before
 * `core-js/actual`, which replaces the global with its JS implementation even where the engine has a working one, so the
 * global read later is the slower copy. Where the engine has none, the global stays the fallback.
 */
const engineStructuredClone: typeof structuredClone | undefined = typeof globalThis.structuredClone === 'function' ? globalThis.structuredClone : undefined

export function safeStructuredClone<T>(data:T):T{
  try {
      return (engineStructuredClone ?? structuredClone)(data)
  } catch (error) {
      return rfdcClone(data)
  }
}

try {
    const testDom = document.createElement('div');
    const supports  = ('draggable' in testDom) || ('ondragstart' in testDom && 'ondrop' in testDom);
    testDom.remove()
    
    if((!supports) || isIOS()){
      globalThis.polyfilledDragDrop = true
      dragPolyfill({
        // use this to make use of the scroll behaviour
        dragImageTranslateOverride: scrollBehaviourDragImageTranslateOverride,
        // holdToDrag: 400,
        forceApply: true
      });
    }
} catch (error) {
    
}

globalThis.safeStructuredClone = safeStructuredClone

globalThis.Buffer = BufferPolyfill
// The stream ponyfill is a separate chunk, fetched only on an engine that lacks one of the three classes. Every engine the
// fork ships to (Chrome/Edge 111, Safari 16.4, Firefox 111 floor; Node 18+) has all three natively, so the usual boot never
// loads it. Top-level await keeps every importer evaluating after the globals exist, as the static import did.
if (!globalThis.WritableStream || !globalThis.ReadableStream || !globalThis.TransformStream) {
  const ponyfill = await import("web-streams-polyfill/ponyfill/es2018")
  //@ts-expect-error ponyfill WritableStream type is incompatible with globalThis.WritableStream
  globalThis.WritableStream = globalThis.WritableStream ?? ponyfill.WritableStream
  //@ts-expect-error ponyfill ReadableStream type is incompatible with globalThis.ReadableStream
  globalThis.ReadableStream = globalThis.ReadableStream ?? ponyfill.ReadableStream
  //@ts-expect-error ponyfill TransformStream type is incompatible with globalThis.TransformStream
  globalThis.TransformStream = globalThis.TransformStream ?? ponyfill.TransformStream
}
