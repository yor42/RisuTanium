/**
 * Tells the user that the folder cap just removed the saved search vectors of older chats. A toast carries it: one line
 * per persist that evicted, posted once, gone by itself. The modules are imported on demand so the persist path pulls
 * in no UI at load; a failure to post never reaches the persist.
 */
export async function announceVectorsEvicted(count: number, cap: number): Promise<void> {
    if (count <= 0) return
    try {
        const [{ alertToast }, { language }] = await Promise.all([import('src/ts/alert'), import('src/lang')])
        alertToast(language.chroMemoryVectorsEvicted(count, cap))
    } catch {
        // The notice is advisory; the eviction already happened.
    }
}
