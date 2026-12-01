export type RequiredLiteralKeys<T> = keyof {
  [
    K in keyof T as string extends K
      ? never
      : number extends K
        ? never
        : object extends Pick<T, K>
          ? never
          : K
  ]: 0
}

export type OptionalLiteralKeys<T> = keyof {
  [
    K in keyof T as string extends K
      ? never
      : number extends K
        ? never
        : object extends Pick<T, K>
          ? K
          : never
  ]: 0
}

export type IndexKeys<T> = string extends keyof T
  ? string
  : number extends keyof T
    ? number
    : never

export type KeyOfType<T, V> = keyof {
  [P in keyof T as T[P] extends V ? P : never]: any
}

export type OrPromise<T> = Promise<T> | T
/** use for extract promise type from OrPromise */
export type ExtractPromise<T> =
  T extends Promise<infer U> ? Promise<U> : Promise<T>

export type Rec<T = any> = {
  [key: string]: T
}

export type ValueOf<T> = T[keyof T]

export type TransStringValToAny<
  T extends Record<string, any>,
  val = string | number,
> = {
  [K in keyof T]: T[K] extends string ? val : T[K]
}

export type AsyncFn<Args extends readonly unknown[] = any[], Return = any> = (
  ...args: Args
) => Promise<Awaited<Return>>

export type PartialIncludes<
  T extends Record<any, any>,
  Keys extends string | number | symbol,
> = Omit<T, Keys> & Partial<Pick<T, Keys>>

export type Omit<T, K extends keyof T> = Pick<T, Exclude<keyof T, K>>

export type Nullable<T> = T | null | undefined

type Concat<
  K extends string,
  P extends string,
> = `${K}${'' extends P ? '' : '.'}${P}`

export type DeepKeys<T> =
  T extends Record<string, unknown>
    ? {
        [K in keyof T]-?: `${K & string}` | Concat<K & string, DeepKeys<T[K]>>
      }[keyof T]
    : ''
