import { ComponentProps, Fragment, ReactNode, useRef, useState } from 'react'
import classNames from 'classnames'
import AsyncLock from '@root/utils/AsyncLock'
import { useMemoizedFn } from 'ahooks'
import { omit } from '@root/utils'
import { Dialog } from './Dialog'

export function useDialog(props: ComponentProps<typeof Dialog>) {
  const { children, ...rest } = props
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [openKey, setOpenKey] = useState(0)

  const openModal = useMemoizedFn(() => {
    setOpenKey((k) => k + 1)
    dialogRef.current?.showModal()
  })

  const closeModal = useMemoizedFn(() => {
    dialogRef.current?.close()
    setOpenKey(0)
  })

  return [
    {
      openModal,
      closeModal,
    },
    <Dialog {...rest} ref={dialogRef}>
      {openKey > 0 ? <Fragment key={openKey}>{children}</Fragment> : null}
    </Dialog>,
  ] as const
}

export function useDialogWithConfirm<T = any>(
  props: Omit<ComponentProps<typeof Dialog>, 'children'> & {
    title?: string
    containerClassName?: string
    children: (props: { onConfirm: (value: T) => void }) => ReactNode
  },
) {
  const Children = props.children
  const asyncLock = useRef(new AsyncLock<T | undefined>())
  const valueRef = useRef<T | undefined>(undefined)
  const onConfirm = useMemoizedFn((value: T) => {
    valueRef.current = value
  })

  const closeModal = useMemoizedFn(() => {
    dialog.closeModal()
  })
  const [dialog, root] = useDialog({
    ...omit(props, ['title', 'children', 'containerClassName']),
    children: (
      <div
        className={classNames(
          'f-center flex-col gap-2',
          props.containerClassName,
        )}
      >
        {props.title && (
          <div className="text-lg font-bold mb-2">{props.title}</div>
        )}
        <Children onConfirm={onConfirm} />
        <div className="f-i-center gap-4">
          <button
            onClick={() => {
              closeModal()
              asyncLock.current.ok(undefined)
            }}
            className="px-4 py-1 rounded-md text-sm"
          >
            取消
          </button>
          <button
            onClick={() => {
              closeModal()
              asyncLock.current.ok(valueRef.current)
            }}
            className="px-4 py-1 rounded-md bg-[var(--color-main)] text-white text-sm"
          >
            确定
          </button>
        </div>
      </div>
    ),
  })

  return [
    {
      ...dialog,
      openModal: async () => {
        asyncLock.current.reWaiting()
        valueRef.current = undefined
        dialog.openModal()
        return asyncLock.current.waiting()
      },
      closeModal,
    },
    root,
  ] as const
}

export function createDialogWithConfirmChildren<T = any>(
  props: Parameters<typeof useDialogWithConfirm<T>>[0]['children'],
) {
  return props
}
