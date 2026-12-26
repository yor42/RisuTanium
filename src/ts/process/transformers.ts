import type { SummarizationOutput, TextToAudioPipeline, FeatureExtractionPipeline, TextGenerationConfig, TextGenerationOutput, ImageToTextOutput } from '@huggingface/transformers';
import { unzip } from 'fflate';
import { loadAsset, saveAsset } from 'src/ts/globalApi.svelte';
import { selectSingleFile, asBuffer  } from 'src/ts/util';
import { v4 } from 'uuid';
import { beginClip, currentTTSSignal, releaseClip, startClip } from './ttsPlayback';
import { beginBusy } from './memory/busyActions';
import { beginInFlight, withInFlight } from './inFlightWork';
import { useBundledOnnxRuntime } from './onnxRuntimeSource';
import type { EmbeddingPooling } from './memory/embeddingModels';
const VITS_DECODE_MAX_AGE_MS = 30_000
let tfCache: Cache = null
let tfLoaded = false
let tfMap: { [key: string]: string } = {}
async function initTransformers() {
    if (tfLoaded) {
        return
    }
    const { env } = await import('@huggingface/transformers');
    useBundledOnnxRuntime(env)
    tfCache = await caches.open('tfCache')
    // Cache-key namespace only: tfCache entries written while this host answered, and imported-model tfMap keys, are keyed under this path, and
    // it is never fetched because local models are disabled below.
    env.localModelPath = "https://sv.risuai.xyz/transformers/"
    env.useBrowserCache = false
    env.useFSCache = false
    env.useCustomCache = true
    // Only env.remoteHost (huggingface.co) is fetched for a file that no cache holds.
    env.allowLocalModels = false
    env.customCache = {
        put: async (url: URL | string, response: Response) => {
            await tfCache.put(url, response)
        },
        match: async (url: URL | string) => {
            if (typeof url === 'string') {
                if (Object.keys(tfMap).includes(url)) {
                    const assetId = tfMap[url]
                    return new Response(asBuffer(await loadAsset(assetId)))
                }
            }
            return await tfCache.match(url)
        }
    }
    tfLoaded = true
    console.log('transformers loaded')
}

export const runTransformers = async (baseText: string, model: string, config: TextGenerationConfig, device: 'webgpu' | 'wasm' = 'wasm') => {
    await initTransformers()
    const { pipeline } = await import('@huggingface/transformers');
    let text = baseText
    let generator = await pipeline('text-generation', model, {
        device
    });
    let output = await generator(text, config) as TextGenerationOutput
    const outputOne = output[0]
    return outputOne
}

export const runSummarizer = (text: string) => withInFlight('embed', () => runSummarizerUntracked(text))

const runSummarizerUntracked = async (text: string) => {
    await initTransformers()
    const { pipeline } = await import('@huggingface/transformers');
    let classifier = await pipeline("summarization", "Xenova/distilbart-cnn-6-6")
    const v = await classifier(text) as SummarizationOutput
    return v[0].summary_text
}

/** A feature-extraction model (model plus device) and the calls that still need it. */
interface ExtractorRecord { query: string, uses: number, extractor: FeatureExtractionPipeline | null, pipe: Promise<FeatureExtractionPipeline> }
// The current record and every replaced one still in use. `uses === 0` means loaded and idle: a record is created with its
// first use and a failed load forgets it.
const liveExtractors = new Map<string, ExtractorRecord>()
let currentExtractor: ExtractorRecord | null = null

const forgetExtractor = (record: Omit<ExtractorRecord, 'pipe'>) => {
    if (liveExtractors.get(record.query) === record) {
        liveExtractors.delete(record.query)
    }
}

const releaseExtractor = async (record: ExtractorRecord) => {
    forgetExtractor(record)
    try {
        await record.extractor?.dispose()
    } catch (error) {
        console.warn('extractor dispose failed', error)
    }
}

const loadExtractor = async (record: Omit<ExtractorRecord, 'pipe'>, released: Promise<void> | undefined, load: () => Promise<FeatureExtractionPipeline>) => {
    // An idle model is disposed before the next one loads, so the two never add to the memory peak.
    await released
    try {
        record.extractor = await load()
        console.log('extractor loaded')
        return record.extractor
    } catch (error) {
        forgetExtractor(record)
        if (currentExtractor === record) {
            currentExtractor = null
        }
        throw error
    }
}

// Synchronous, so calls for one model cannot each start a load. The caller owns one use and must give it back.
const takeExtractor = (query: string, load: () => Promise<FeatureExtractionPipeline>): ExtractorRecord => {
    const previous = currentExtractor
    let record = liveExtractors.get(query)
    const released = previous && previous !== record && previous.uses === 0 ? releaseExtractor(previous) : undefined
    if (!record) {
        const base = { query, uses: 0, extractor: null as FeatureExtractionPipeline | null }
        record = Object.assign(base, { pipe: loadExtractor(base, released, load) })
        liveExtractors.set(query, record)
    }
    currentExtractor = record
    record.uses += 1
    return record
}

type EmbeddingModel = 'Xenova/all-MiniLM-L6-v2' | 'nomic-ai/nomic-embed-text-v1.5' | 'Xenova/multilingual-e5-small'
export const runEmbedding = (texts: string[], model: EmbeddingModel = 'Xenova/all-MiniLM-L6-v2', device: 'webgpu' | 'wasm', pooling: EmbeddingPooling): Promise<Float32Array[]> =>
    withInFlight('embed', () => runEmbeddingUntracked(texts, model, device, pooling))

const runEmbeddingUntracked = async (texts: string[], model: EmbeddingModel, device: 'webgpu' | 'wasm', pooling: EmbeddingPooling): Promise<Float32Array[]> => {
    // The library treats a missing pooling as 'none' and returns unpooled token vectors, so a bad value fails here instead.
    if (pooling !== 'mean' && pooling !== 'cls') {
        throw new Error(`Unsupported embedding pooling: ${String(pooling)}`)
    }
    await initTransformers()
    console.log('running embedding')
    let embeddingModelQuery = model + device
    const { pipeline } = await import('@huggingface/transformers');
    const record = takeExtractor(embeddingModelQuery, () => pipeline<"feature-extraction">('feature-extraction', model, {
        // Default dtype for webgpu is fp32, so we can use q8, which is the default dtype in wasm.
        dtype: "q8",
        device: device,
        progress_callback: (progress) => {
            console.log(progress)
        }
    }))
    try {
        const extractor = await record.pipe
        let result = await extractor(texts, { pooling, normalize: true });
        const data = result.data as Float32Array
        const lenPerText = data.length / texts.length
        let res: Float32Array[] = []
        for (let i = 0; i < texts.length; i++) {
            res.push(data.subarray(i * lenPerText, (i + 1) * lenPerText))
        }
        return res ?? [];
    } finally {
        record.uses -= 1
        if (record.uses === 0 && record !== currentExtractor) {
            void releaseExtractor(record)
        }
    }
}

export const runImageEmbedding = (dataurl: string) => withInFlight('embed', () => runImageEmbeddingUntracked(dataurl))

const runImageEmbeddingUntracked = async (dataurl: string) => {
    await initTransformers()
    const { pipeline } = await import('@huggingface/transformers');
    const captioner = await pipeline('image-to-text', 'Xenova/vit-gpt2-image-captioning');
    const output = await captioner(dataurl)
    return output as ImageToTextOutput
}

let synthesizer: TextToAudioPipeline = null
let lastSynth: string = null

export interface OnnxModelFiles {
    files: { [key: string]: string },
    id: string,
    name?: string
}

export const runVITS = async (text: string, modelData: string | OnnxModelFiles = 'Xenova/mms-tts-eng', signal: AbortSignal = currentTTSSignal()) => {
    await initTransformers()
    const { WaveFile } = await import('wavefile')
    const { pipeline, env } = await import('@huggingface/transformers');
    if (modelData === null) {
        return
    }
    if (typeof modelData === 'string') {
        if ((!synthesizer) || (lastSynth !== modelData)) {
            lastSynth = modelData
            synthesizer = await pipeline<"text-to-speech">('text-to-speech', modelData);
        }
    }
    else {
        if ((!synthesizer) || (lastSynth !== modelData.id)) {
            const files = modelData.files
            const keys = Object.keys(files)
            for (const key of keys) {
                const fileURL = env.localModelPath + modelData.id + '/' + key
                tfMap[fileURL] = files[key]
                tfMap[location.origin + fileURL] = files[key]
            }
            lastSynth = modelData.id
            synthesizer = await pipeline<"text-to-speech">('text-to-speech', modelData.id);
        }
    }
    if (signal.aborted) {
        return
    }
    let out = await synthesizer(text, {});
    if (signal.aborted) {
        return
    }
    const wav = new WaveFile();
    wav.fromScratch(1, out.sampling_rate, '32f', out.audio);
    const clip = beginClip(new AudioContext());
    // The decode finishes after this function returns, so it holds its own
    // token until a callback runs; the clip's token begins in startClip first.
    const endDecodeInFlight = beginInFlight('tts', { maxAgeMs: VITS_DECODE_MAX_AGE_MS });
    // The callbacks handle the outcome; the promise form must not surface a rejection as an unhandled one.
    const decoding = clip.context.decodeAudioData(asBuffer(wav.toBuffer().buffer), (decodedData) => {
        startClip(clip, decodedData, signal);
        endDecodeInFlight();
    }, () => {
        releaseClip(clip);
        endDecodeInFlight();
    });
    decoding?.catch(() => {});
}

export const registerOnnxModel = async (): Promise<OnnxModelFiles> => {
    const id = v4().replace(/-/g, '')

    const modelFile = await selectSingleFile(['zip'])

    if (!modelFile) {
        return
    }

    const busy = beginBusy('assetAdd')
    try {
        const unziped = await new Promise((res, rej) => {
            unzip(modelFile.data, {
                filter: (file) => {
                    return file.name.endsWith('.onnx') || file.size < 10_000_000 || file.name.includes('.git')
                }
            }, (err, unzipped) => {
                if (err) {
                    rej(err)
                }
                else {
                    res(unzipped)
                }
            })
        })

        console.log(unziped)

        let fileIdMapped: { [key: string]: string } = {}

        const keys = Object.keys(unziped)
        for (let i = 0; i < keys.length; i++) {
            const key = keys[i]
            const file = unziped[key]
            const fid = await saveAsset(file)
            let url = key
            if (url.startsWith('/')) {
                url = url.substring(1)
            }
            fileIdMapped[url] = fid
        }

        return {
            files: fileIdMapped,
            name: modelFile.name,
            id: id,
        }
    } finally {
        busy.end()
    }

}
