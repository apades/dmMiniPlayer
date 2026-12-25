import type { STTDownloadSnapshot, STTModelJob } from '@root/shared/STT'

export const STT_MSG_SCOPE = 'stt-model'

export type STTCommandResult =
  { ok: true; snapshot?: STTDownloadSnapshot } | { ok: false; error: string }

export type STTRequest =
  | { scope: typeof STT_MSG_SCOPE; type: 'start'; job: STTModelJob }
  | { scope: typeof STT_MSG_SCOPE; type: 'stop' }
  | { scope: typeof STT_MSG_SCOPE; type: 'inspect'; job: STTModelJob }
  | { scope: typeof STT_MSG_SCOPE; type: 'pick-dir' }
  | { scope: typeof STT_MSG_SCOPE; type: 'grant-dir' }
  | { scope: typeof STT_MSG_SCOPE; type: 'run-start'; job: STTModelJob }
  | { scope: typeof STT_MSG_SCOPE; type: 'run-stop' }
  | { scope: typeof STT_MSG_SCOPE; type: 'run-inspect'; job: STTModelJob }
  | { scope: typeof STT_MSG_SCOPE; type: 'snapshot-read' }
  | {
      scope: typeof STT_MSG_SCOPE
      type: 'snapshot-write'
      snapshot: STTDownloadSnapshot
    }

export function isSTTRequest(msg: unknown): msg is STTRequest {
  return (
    !!msg &&
    typeof msg === 'object' &&
    (msg as STTRequest).scope === STT_MSG_SCOPE &&
    typeof (msg as STTRequest).type === 'string'
  )
}
