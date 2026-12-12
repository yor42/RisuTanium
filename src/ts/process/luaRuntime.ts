// The Lua engine's only value import of `wasmoon`. Only `makeLuaFactory` in scriptings.ts loads this module, through a
// dynamic import, so the engine stays out of the entry's static graph and arrives as its own chunk on first use.
export { LuaFactory } from 'wasmoon'
