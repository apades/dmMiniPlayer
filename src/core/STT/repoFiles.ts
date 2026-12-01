import {
  STT_PRESETS,
  STTLoadingPlatform,
  type STTModelJob,
} from '@root/shared/STT'

export type RepoFile = {
  path: string
  size: number
}

const README_FILE = /^readme\.md$/i
const TAR_GZ = /\.tar\.gz$/i

export function shouldDownloadRepoFile(path: string) {
  const name = path.split('/').pop() ?? path
  if (!name || name.startsWith('.')) return false
  if (README_FILE.test(name)) return false
  if (TAR_GZ.test(name)) return false
  return true
}

function repoOf(job: STTModelJob) {
  return STT_PRESETS[job.engine].repos[job.platform]
}

export function fileDownloadUrl(job: STTModelJob, path: string) {
  const encoded = path.split('/').map(encodeURIComponent).join('/')
  const { repoId } = repoOf(job)
  if (job.platform === STTLoadingPlatform.huggingface) {
    return `https://huggingface.co/${repoId}/resolve/main/${encoded}?download=true`
  }
  return `https://www.modelscope.cn/models/${repoId}/resolve/master/${encoded}`
}

async function readJson(url: string) {
  const res = await fetch(url, { headers: { Accept: 'application/json' } })
  if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`)
  return res.json()
}

async function listHuggingFace(repoId: string, path = ''): Promise<RepoFile[]> {
  const url = path
    ? `https://huggingface.co/api/models/${repoId}/tree/main/${path
        .split('/')
        .map(encodeURIComponent)
        .join('/')}`
    : `https://huggingface.co/api/models/${repoId}/tree/main`
  const items = await readJson(url)
  if (!Array.isArray(items)) throw new Error(`Bad file list from ${url}`)

  const files: RepoFile[] = []
  for (const item of items) {
    if (!item || typeof item !== 'object') continue
    const itemPath = String(item.path ?? '')
    if (item.type === 'directory' && itemPath) {
      files.push(...(await listHuggingFace(repoId, itemPath)))
      continue
    }
    if (item.type !== 'file' || !itemPath) continue
    const size = Number(item.lfs?.size ?? item.size ?? 0)
    files.push({ path: itemPath, size: Number.isFinite(size) ? size : 0 })
  }
  return files
}

async function listModelScope(repoId: string): Promise<RepoFile[]> {
  const url = `https://www.modelscope.cn/api/v1/models/${repoId}/repo/files?Revision=master&Recursive=true`
  const body = await readJson(url)
  const files = body?.Data?.Files
  if (!Array.isArray(files)) throw new Error(`Bad file list from ${url}`)
  return files
    .filter((file) => file?.Type === 'blob' && file.Path)
    .map((file) => ({
      path: String(file.Path),
      size: Number(file.Size) || 0,
    }))
}

export async function listModelFiles(job: STTModelJob) {
  const { repoId } = repoOf(job)
  const files =
    job.platform === STTLoadingPlatform.huggingface
      ? await listHuggingFace(repoId)
      : await listModelScope(repoId)
  return files
    .filter((file) => shouldDownloadRepoFile(file.path))
    .sort((a, b) => a.size - b.size || a.path.localeCompare(b.path))
}
