import { uuid } from '@root/utils'
import { OrPromise } from '@root/utils/typeUtils'
import { useMemoizedFn, useUnmount } from 'ahooks'
import { useEffect, useMemo, useState } from 'react'

export function useOnce(
  cb: (stats: {
    /**在async中可以通过这个判断await过后的代码要不要继续执行 */
    readonly isUnmounted: boolean
  }) => OrPromise<void | (() => void)>,
): void {
  return useEffect(() => {
    let isUnmounted = false
    const state = {
      get isUnmounted() {
        return isUnmounted
      },
    }

    const onUnmount = () => {
      isUnmounted = true
    }

    try {
      const res = cb(state)
      if (res instanceof Promise) {
        return () => {
          onUnmount()
        }
      } else {
        return () => {
          onUnmount()
          res?.()
        }
      }
    } catch (error) {}
  }, [])
}

export function useAction(fn: () => OrPromise<any>, defaultLoading = false) {
  const [isLoading, setLoading] = useState(defaultLoading)

  const action = useMemoizedFn(async () => {
    setLoading(true)
    try {
      await fn()
    } finally {
      console.log('finally')
      setLoading(false)
    }
  })

  return [isLoading, action] as const
}

export function useUniqueId() {
  return useMemo(() => uuid(), [])
}

let id = 0
export function useSimpleUniqueId(prefix = '') {
  const [nowId] = useState(() => id++)
  useUnmount(() => {
    id--
  })
  return `${prefix}-sid-${nowId}`
}
