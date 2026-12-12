// Sends one start mark and one end ("ran") mark of call ordinal N through the page's own host object, the same two calls markScriptStart/markScriptEnd make.
export default async ({ ev }) => {
  const n = Number(process.env.CALLN || '1')
  const t = await ev(`typeof globalThis.__risuTaniumExitMarks + '/' + typeof (globalThis.__risuTaniumExitMarks||{}).mark`)
  if (t !== 'object/function' && t !== 'function/function') return 'host object shape: ' + t
  const a = await ev(`String(globalThis.__risuTaniumExitMarks.mark(${n},0,-1,-1))`)
  const b = await ev(`String(globalThis.__risuTaniumExitMarks.mark(${n},1,-1,-1))`)
  return 'shape ' + t + ' start->' + a + ' end->' + b
}
