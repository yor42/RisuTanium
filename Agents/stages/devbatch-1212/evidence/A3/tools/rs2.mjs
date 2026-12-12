export default async ({ev})=>ev(`JSON.stringify(performance.getEntriesByType("resource").map(e=>e.name.split("/").pop()+" "+Math.round(e.startTime)))`)
