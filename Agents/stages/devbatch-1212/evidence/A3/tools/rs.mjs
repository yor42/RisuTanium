export default async ({ev})=>ev(`JSON.stringify({n:performance.getEntriesByType("resource").length,sample:performance.getEntriesByType("resource").map(e=>e.name.split("/").pop()).slice(0,60)})`)
