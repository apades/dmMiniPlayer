import { useUniqueId } from '@root/hook'
import {
  DialogHTMLAttributes,
  forwardRef,
  PropsWithChildren,
  useImperativeHandle,
  useRef,
} from 'react'

type Props = PropsWithChildren<
  {} & Omit<DialogHTMLAttributes<HTMLDialogElement>, 'id'>
>
export const Dialog = forwardRef<HTMLDialogElement, Props>((props, ref) => {
  const id = useUniqueId()
  const dialogId = `dialog-${id}`
  const dialogRef = useRef<HTMLDialogElement>(null)
  useImperativeHandle(ref, () => dialogRef.current as HTMLDialogElement)

  return <dialog id={dialogId} ref={dialogRef} {...props}></dialog>
})
