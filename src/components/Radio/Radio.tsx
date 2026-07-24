import { useSimpleUniqueId, useUniqueId } from '@root/hook'
import { isUndefined } from '@root/utils'
import classNames from 'classnames'
import { FC, ReactNode, useEffect, useState } from 'react'

type RadioItemValue = string | number

export type RadioItem<T extends RadioItemValue> = {
  label: ReactNode
  value: T
  disabled?: boolean
}

type Props<T extends RadioItemValue> = {
  value?: T
  onChange?: (value: T) => void
  defaultValue?: T
  /** @default 'horizontal' */
  orientation?: 'horizontal' | 'vertical'
  isBlock?: boolean
  items: RadioItem<T>[]
}
export function Radio<T extends RadioItemValue>(props: Props<T>) {
  const {
    value,
    onChange,
    defaultValue,
    orientation = 'horizontal',
    isBlock,
    items,
  } = props
  const id = useSimpleUniqueId('radio')

  const [innerValue, setInnerValue] = useState(defaultValue)
  useEffect(() => {
    if (isUndefined(value)) return
    setInnerValue(value)
  }, [value])

  const handleChange = (value: T) => {
    console.log('change', value)
    setInnerValue(value)
    onChange?.(value)
  }

  return (
    <div
      role="radiogroup"
      className={classNames(
        'f-i-center',
        orientation === 'vertical' && 'flex-col',
        isBlock && 'rounded-md',
        !isBlock && 'flex-wrap gap-4',
      )}
    >
      {items.map((item) => {
        const isChecked = innerValue === item.value
        return (
          <label
            key={item.value.toString()}
            className={classNames(
              'radio-item gap-2 f-i-center',
              innerValue === item.value && 'radio-checked',
              isBlock && 'flex-1 text-center',
            )}
          >
            <input
              type="radio"
              name={id}
              value={item.value}
              onChange={() => handleChange(item.value)}
              checked={isChecked}
              className={classNames(isBlock && 'hidden')}
            />
            {item.label}
          </label>
        )
      })}
    </div>
  )
}
