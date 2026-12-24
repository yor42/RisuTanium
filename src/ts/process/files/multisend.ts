import { limitInMegabytes } from 'src/lang/formatByteLimit';
import { loadSendModule, peekSendModule } from '../sendChunk';
import { starterRefusalIn } from '../sendAdmission';
import { createSendSubject, registerWork, type OriginHint, type RunSubject } from '../chatOrigin';
import type { ComposerDraftKey } from '../composerDrafts.svelte';
import { downloadFile } from 'src/ts/globalApi.svelte';
import { isTauri } from "src/ts/platform"
import { isAndroidTransport } from "src/ts/storage/tauriByteTransport"
import { HypaProcesser } from '../memory/hypamemory';
import { BufferToText as BufferToText, selectMultipleFileObjects } from 'src/ts/util';
import { isInlayRefusal, postInlayAsset } from './inlays';
import type { InlayWriteProgress } from './inlays';
import { alertError } from '../../alert';
import { language } from 'src/lang';
import { chatFileExts, reportSkipped, type SkippedFile } from './attachFiles';

type sendFileArg = {
    file:string
    query:string
}

/**
 * Sends each entry of a `.po` file into the chat `subject` addresses, and
 * hands over the file it builds. The chat is found again by id at every entry,
 * never through the selection and never through an object held across an
 * `await`; a chat that is gone stops the job.
 *
 * The job is registered against its chat for its whole duration, including the
 * waits between entries, and ends that registration in a `finally`. The
 * registration's stop aborts the job's signal: no further entry is posted and no
 * further request starts, and a send running for the job is aborted with it.
 */
async function sendPofile(arg:sendFileArg, subject:RunSubject, hint:OriginHint|undefined){
    const controller = new AbortController()
    const workHandle = registerWork(subject.origin, () => controller.abort())
    try {
        await sendPofileEntries(arg, subject, hint, controller.signal)
    }
    finally {
        workHandle.end()
    }
}

/**
 * The job's entries. A stopped job takes the same exits as a job whose chat is
 * gone or whose send returned false: it posts nothing more, and hands over the
 * file it has built so far if it had already sent an entry.
 */
async function sendPofileEntries(arg:sendFileArg, subject:RunSubject, hint:OriginHint|undefined, signal:AbortSignal){

    let result = ''
    let msgId = ''
    let note = ''
    let speaker = ''
    let parseMode = 0
    let sentEntries = 0
    // The job's sends need the send module; a failed load throws before the first entry and the registration's finally ends it.
    const sendModule = peekSendModule() ?? await loadSendModule()
    if(!subject.resolve()){
        return
    }
    const lines = arg.file.split('\n')
    for(let i=0;i<lines.length;i++){
        console.log(i)
        const line = lines[i]
        if(line === ''){
            if(msgId === ''){
                result += '\n'
                continue
            }
            if(signal.aborted || starterRefusalIn({ chaId: subject.origin.chaId, chatId: subject.origin.chatId }) !== null){
                // The job was stopped, or its own chat now has other work, a
                // native reply or a window: post nothing more. A job that has
                // already sent an entry still ends by handing over what it
                // has built.
                if(sentEntries === 0){
                    return
                }
                break
            }
            const target = subject.resolve()
            if(!target){
                // The chat is gone: post nothing more. A job that has already
                // sent an entry still ends by handing over what it has built.
                if(sentEntries === 0){
                    return
                }
                break
            }
            let text = msgId
            if(speaker !== ''){
                text = `Speaker: ${speaker}\n${text}`
            }
            if(note !== ''){
                text = `Note: ${note}\n${text}`
            }
            target.chat.message.push({
                role: 'user',
                data: text
            })
            subject.mark('chat')
            sentEntries++
            if(!(await sendModule.sendChat(-1, { origin: subject.origin, originHint: hint, signal }))){
                break
            }
            const res = subject.resolve()?.chat.message.at(-1)
            const msgStr = (res?.data ?? '').split('\n').filter((a) => {
                return a !== ''
            }).map((str) => {
                return `"${str.replaceAll('"', '\\"')}"`
            }).join('\n')
            result += `msgstr ""\n${msgStr}\n\n`
            note = ''
            speaker = ''
            msgId = ''
            if(isTauri && !isAndroidTransport()){
                await downloadFile('translated.po', result)
            }
            continue
        }
        if(line.startsWith('#. Note =')){
            note = line.replace('#. Note =', '').trim()
            continue
        }
        if(line.startsWith('#. Speaker =')){
            speaker = line.replace('#. Speaker =', '').trim()
            continue
        }
        if(line.startsWith('msgid')){
            parseMode = 0
            msgId = line.replace('msgid ', '').trim().replaceAll('\\"', '♠#').replaceAll('"', '').replaceAll('♠#', '\\"')
            if(msgId === ''){
                parseMode = 1
            }
            result += line + '\n'
            continue
        }
        if(parseMode === 1 && line.startsWith('"') && line.endsWith('"')){
            msgId += line.substring(1, line.length-1).replaceAll('\\"', '"')
            result += line + '\n'
            continue
        }
        if(line.startsWith('msgstr')){
            if(msgId === ''){
                result += line + '\n'
                parseMode = 0
            }
            else{
                parseMode = 2
            }
            continue
        }
        if(parseMode === 2 && line.startsWith('"') && line.endsWith('"')){
            continue
        }
        result += line + '\n'

    }
    await downloadFile('translated.po', result)
}

async function sendPDFFile(arg:sendFileArg) {
    const pdfjsLib = (await import('pdfjs-dist'));
    const pdfjsWorker = await import('pdfjs-dist/build/pdf.worker?worker&url');
    pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorker.default;
    const pdf = await pdfjsLib.getDocument({data: arg.file}).promise;
    const texts:string[] = []
    for(let i = 1; i<=pdf.numPages; i++){
        const page = await pdf.getPage(i);
        const content = await page.getTextContent();
        const items = content.items as {str:string}[];
        for(const item of items){
            texts.push(item.str)
        }
    }
    console.log(texts)
    const hypa = new HypaProcesser()
    hypa.addText(texts)
    const result = await hypa.similaritySearch(arg.query)
    let message = ''
    for(let i = 0; i<result.length; i++){
        message += "\n" + result[i]
        if(i>5){
            break
        }
    }
    console.log(message)
    return Buffer.from(`<File>\n${message}\n</File>\n`).toString('base64')
}

async function sendTxtFile(arg:sendFileArg) {
    const lines = arg.file.split('\n').filter((a) => {
        return a !== ''
    })
    const hypa = new HypaProcesser()
    hypa.addText(lines)
    const result = await hypa.similaritySearch(arg.query)
    let message = ''
    for(let i = 0; i<result.length; i++){
        message += "\n" + result[i]
        if(i>5){
            break
        }
    }
    console.log(message)
    return Buffer.from(`<File>\n${message}\n</File>\n`).toString('base64')
}

async function sendXMLFile(arg:sendFileArg) {
    const hypa = new HypaProcesser()
    let nodeTexts:string[] = []
    const parser = new DOMParser();
    const xmlDoc = parser.parseFromString(arg.file, "text/xml");
    const nodes = xmlDoc.getElementsByTagName('*')
    for(const node of nodes){
        nodeTexts.push(node.textContent)
    }
    hypa.addText(nodeTexts)
    const result = await hypa.similaritySearch(arg.query)
    let message = ''
    for(let i = 0; i<result.length; i++){
        message += "\n" + result[i]
        if(i>5){
            break
        }
    }
    console.log(message)
    return Buffer.from(`<File>\n${message}\n</File>\n`).toString('base64')    
}

type postFileResult = postFileResultAsset | postFileResultVoid | postFileResultText

type postFileResultAsset = {
    data: string,
    type: 'asset',
}

type postFileResultVoid = {
    type: 'void',
}

type postFileResultText = {
    data: string,
    type: 'text',
    name: string
}
export type PostChatFileOptions = {
    /** The text `.txt` and `.po` files are matched against; a picked file uses the draft, so a dropped or pasted one is handed the same. */
    queryText?: string
    /** Hears an over-limit audio or video file instead of the error dialog, so a batch can report all its skipped files at once. */
    onRefused?: (name: string, limitBytes: number) => void
}

/**
 * `key` is the composer record of the chat the caller was clicked in, and
 * `hint` the objects the caller read that chat through: a `.po` job sends into
 * that chat, whichever chat is on screen by the time each entry runs, and does
 * nothing without a key. The other file types do not touch a chat.
 * `onProgress` hears the write of each image, audio or video file and then `null` when that
 * file's write is over, whether it succeeded, was refused or failed.
 */
export async function postChatFile(query:string|{
    name:string,
    data:Uint8Array|Blob
}, key?:ComposerDraftKey|null, hint?:OriginHint|null, onProgress?:((progress:InlayWriteProgress|null) => void)|null, options?:PostChatFileOptions):Promise<postFileResult[]>{
    // A picked file stays a File, unread: an audio or video attachment goes to the store in slices, and a text
    // branch reads the file to text itself.
    const extensionOf = (name:string) => name.split('.').at(-1)?.toLowerCase() ?? ''
    // Picked files that cannot be taken, named in one warning. A dropped or pasted file's caller reports its own.
    const unsupported:SkippedFile[] = []
    const refuseType = (name:string) => { unsupported.push({ name, reason: 'type' }) }
    const files:{name:string, data:Uint8Array|Blob}[]|null = typeof(query) === 'string' ? (await selectMultipleFileObjects(chatFileExts, {
        onFiltered: (removed) => removed.forEach((file) => refuseType(file.name))
    }))?.map((file) => ({name: file.name, data: file})) : [query]

    if(typeof(query) === 'string'){
        // The extensions the switch below has a case for: the picker's types, plus `pdf` and `xml`.
        const taken = [...chatFileExts, 'pdf', 'xml']
        files?.filter((file) => !taken.includes(extensionOf(file.name))).forEach((file) => refuseType(file.name))
    }
    // Before any file is processed, so a file that throws cannot lose the warning.
    reportSkipped(unsupported)

    if(!files){
        return null
    }

    const textOf = async (data:Uint8Array|Blob) => BufferToText(data instanceof Blob ? new Uint8Array(await data.arrayBuffer()) : data)

    const xquery = typeof(query) === 'string' ? query : (options?.queryText ?? '')
    const results: postFileResult[] = []

    for(const file of files){
        const extention = extensionOf(file.name)

        switch(extention){
            case 'po':{
                if(key){
                    await sendPofile({
                        file: await textOf(file.data),
                        query: xquery
                    }, createSendSubject({ chaId: key.chaId, chatId: key.chatId }, hint ?? undefined), hint ?? undefined)
                }
                results.push({
                    type: 'void'
                })
                break
            }
            case 'pdf':{
                results.push({
                    type: 'text',
                    data: await sendPDFFile({
                        file: await textOf(file.data),
                        query: xquery
                    }),
                    name: file.name
                })
                break
            }
            case 'xml':{
                results.push({
                    type: 'text',
                    data: await sendXMLFile({
                        file: await textOf(file.data),
                        query: xquery
                    }),
                    name: file.name
                })
                break
            }

            //image format
            case 'jpg':
            case 'jpeg':
            case 'png':
            case 'webp':
            case 'gif':
            case 'avif':

            //audio format
            case 'wav':
            case 'mp3':
            case 'ogg':
            case 'flac':

            //video format
            case 'mp4':
            case 'webm':
            case 'mkv':{
                let postData: Awaited<ReturnType<typeof postInlayAsset>>
                try{
                    postData = await postInlayAsset(file, onProgress ?? undefined)
                }
                finally{
                    // The file's write is over, however it ended; a throwing callback must not replace its outcome or end the loop.
                    try{
                        onProgress?.(null)
                    }
                    catch{
                        // Ignored by design.
                    }
                }
                if(isInlayRefusal(postData) && options?.onRefused){
                    options.onRefused(postData.name, postData.limit)
                    continue
                }
                if(isInlayRefusal(postData)){
                    alertError(language.inlayFileTooLarge
                        .replace('{name}', postData.name)
                        .replace('{size}', limitInMegabytes(postData.limit).toString()))
                    continue
                }
                if(!postData){
                    continue
                }
                results.push({
                    data: postData,
                    type: 'asset'
                })
                break
            }
            case 'txt':{
                results.push({
                    type: 'text',
                    data: await sendTxtFile({
                        file: await textOf(file.data),
                        query: xquery
                    }),
                    name: file.name
                })
                break
            }
        }
    }

    return results
}