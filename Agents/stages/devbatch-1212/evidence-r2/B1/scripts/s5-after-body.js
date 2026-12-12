// DV-s5u after the force-stop and restart: the store2 units whose frames were acked 0 (and committed), read back through read_store2_units.
// CFG: { units: [{ key, bytes, sha }] }   (sha may be null when the page had no crypto.subtle: size only)
const out = { count: CFG.units.length, units: null };
out.units = await s5Check(CFG.units);
out.presentCount = out.units.filter((u) => u.present).length;
out.exactCount = out.units.filter((u) => u.exact).length;
out.allExact = out.units.length > 0 && out.exactCount === out.units.length;
out.shaChecked = CFG.units.filter((u) => u.sha).length;
return out;
