/**
 * don't use Object.entries, it will return string[] instead of keyof T[]
 * @example
 * ```ts
 * const o = {
 *   a: 1,
 *   b: 2,
 * } as const
 * entries(o).map(([key, value]) => {
 *   // key is keyof T
 * })
 *
 * Object.entries(o).map(([key, value]) => {
 *   // key is string
 * })
 * ```
 */
export function entries<
  T extends {
    [K in keyof T]: T[K]
  },
>(o: T): [keyof T, T[keyof T]][] {
  return Object.entries(o) as [keyof T, T[keyof T]][]
}

export function values<
  T extends {
    [K in keyof T]: T[K]
  },
>(o: T): T[keyof T][] {
  return Object.values(o) as T[keyof T][]
}

export function keys<
  T extends {
    [K in keyof T]: T[K]
  },
>(o: T): (keyof T)[] {
  return Object.keys(o) as (keyof T)[]
}
