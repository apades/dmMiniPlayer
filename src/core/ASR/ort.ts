import { logBox } from '@root/utils/logbox'
import * as ort from 'onnxruntime-web/webgpu'

export { ort }

let configured = false
let webgpu: Promise<boolean> | null = null

const console = logBox('ort')
/**
 * Pthread workers are `new Worker(new URL(import.meta.url))`. The wasm glue has to stay
 * its own module, otherwise that URL is this extension bundle and the worker crashes on `chrome`.
 */
function configure() {
  if (configured) return
  configured = true
  ort.env.wasm.wasmPaths = chrome.runtime.getURL('ort/')
  ort.env.wasm.proxy = false
  // Threads need SharedArrayBuffer, which extension pages only get when cross-origin isolated.
  const numThreads = /* globalThis.crossOriginIsolated */ true
    ? Math.min(4, navigator.hardwareConcurrency || 1)
    : 1
  console.log('numThreads', numThreads)
  ort.env.wasm.numThreads = numThreads
}

export function hasWebGPU() {
  webgpu ??= (async () => {
    try {
      const gpu = (
        navigator as Navigator & {
          gpu?: { requestAdapter(): Promise<unknown> }
        }
      ).gpu
      return !!(await gpu?.requestAdapter())
    } catch {
      return false
    }
  })()
  return webgpu
}

export async function createSession(
  model: Uint8Array,
  options: {
    externalData?: { path: string; data: Uint8Array }[]
    /** Outputs kept on the GPU between runs, e.g. the KV cache */
    gpuOutputs?: string[]
  } = {},
) {
  configure()
  const useGpu = await hasWebGPU()
  const executionProviders = useGpu ? ['webgpu'] : ['wasm']
  console.log('executionProviders', executionProviders)

  const session = await ort.InferenceSession.create(model, {
    executionProviders,
    graphOptimizationLevel: 'all',
    externalData: options.externalData,
    preferredOutputLocation:
      useGpu && options.gpuOutputs
        ? Object.fromEntries(
            options.gpuOutputs.map((name) => [name, 'gpu-buffer' as const]),
          )
        : undefined,
  })
  return { session, useGpu }
}

export function int64Tensor(values: ArrayLike<number>, dims: number[]) {
  return new ort.Tensor(
    'int64',
    BigInt64Array.from(Array.from(values, BigInt)),
    dims,
  )
}
