import {
  normalizePlatform,
  sttModelFiles,
  STTLoadingPlatform,
  type STTModelFile,
  type STTModelJob,
} from '@root/shared/STT'

export type RepoFile = STTModelFile & {
  size: number
}

const HOSTS: Record<STTLoadingPlatform, string> = {
  [STTLoadingPlatform.huggingface]: 'https://huggingface.co',
  [STTLoadingPlatform.hfMirror]: 'https://hf-mirror.com',
}

function hostOf(job: STTModelJob) {
  return HOSTS[normalizePlatform(job.platform)]
}

function encodePath(path: string) {
  return path.split('/').map(encodeURIComponent).join('/')
}

export function fileDownloadUrl(job: STTModelJob, file: STTModelFile) {
  return `${hostOf(job)}/${file.repoId}/resolve/main/${encodePath(file.repoPath)}?download=true`
}

async function readJson(url: string) {
  const res = await fetch(url, { headers: { Accept: 'application/json' } })
  if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`)
  return res.json()
}

/** Size of every top-level file in a repo, keyed by repo path. */
async function repoSizes(job: STTModelJob, repoId: string) {
  const url = `${hostOf(job)}/api/models/${repoId}/tree/main`
  const items = await readJson(url)
  if (!Array.isArray(items)) throw new Error(`Bad file list from ${url}`)
  const sizes = new Map<string, number>()
  for (const item of items) {
    if (item?.type !== 'file' || !item.path) continue
    const size = Number(item.lfs?.size ?? item.size ?? 0)
    sizes.set(String(item.path), Number.isFinite(size) ? size : 0)
  }
  return sizes
}

export async function listModelFiles(job: STTModelJob): Promise<RepoFile[]> {
  const files = sttModelFiles(job.engine)
  const repoIds = [...new Set(files.map((file) => file.repoId))]
  const sizesByRepo = new Map(
    await Promise.all(
      repoIds.map(
        async (repoId) => [repoId, await repoSizes(job, repoId)] as const,
      ),
    ),
  )
  return files
    .map((file) => {
      const size = sizesByRepo.get(file.repoId)?.get(file.repoPath)
      if (size === undefined) {
        throw new Error(`MISSING_REPO_FILE ${file.repoId}/${file.repoPath}`)
      }
      return { ...file, size }
    })
    .sort((a, b) => a.size - b.size || a.storePath.localeCompare(b.storePath))
}
