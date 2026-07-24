export default class AsyncLock<T = void> {
  // eslint-disable-next-line @typescript-eslint/no-unsafe-function-type
  checkingAsyncQueue: Function[] = []
  isOk = false
  value: T | undefined = undefined

  waiting = (): Promise<T> => {
    if (this.isOk) return Promise.resolve(this.value as T)
    return new Promise((resolve) => {
      this.checkingAsyncQueue.push(resolve)
    })
  }

  ok = (value: T) => {
    this.isOk = true
    this.value = value
    this.checkingAsyncQueue.forEach((fn) => fn(value))
    this.checkingAsyncQueue.length = 0
  }

  reWaiting = () => {
    this.isOk = false
    this.value = undefined
  }
}
