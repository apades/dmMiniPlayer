import { dq, DqTarType } from '.'

export function getTopParent(el: HTMLElement) {
  let p = el
  while (true) {
    if (p.parentElement) p = p.parentElement
    else break
  }
  return p
}

export const dq1Parent: {
  <K extends keyof HTMLElementTagNameMap>(
    el: HTMLElement,
    selectors: K,
    deep?: HTMLElement,
  ): HTMLElementTagNameMap[K] | null
  <K extends keyof SVGElementTagNameMap>(
    el: HTMLElement,
    selectors: K,
    deep?: HTMLElement,
  ): SVGElementTagNameMap[K] | null
  <E extends Element = HTMLDivElement>(
    el: HTMLElement,
    selectors: string,
    deep?: HTMLElement,
  ): E | null
} = (el: HTMLElement, selectors: string, deep?: HTMLElement) => {
  if (!el) return null
  let p = el
  while (true) {
    const v = p.matches(selectors)
    if (v) break
    else {
      if (p.parentElement && (!deep || p.parentElement !== deep))
        p = p.parentElement
      else {
        p = null!
        break
      }
    }
  }

  return p
}

export const dqParents: {
  <K extends keyof HTMLElementTagNameMap>(
    el: HTMLElement,
    selectors: K,
  ): HTMLElementTagNameMap[K][]
  <K extends keyof SVGElementTagNameMap>(
    el: HTMLElement,
    selectors: K,
  ): SVGElementTagNameMap[K][]
  <E extends Element = HTMLDivElement>(el: HTMLElement, selectors: string): E[]
} = (el: HTMLElement, selectors: string) => {
  if (!el || !el.parentElement) return []
  const rs: HTMLElement[] = []
  let p = el.parentElement
  while (true) {
    const v = p.matches(selectors)
    if (v) rs.push(p)
    if (p.parentElement) p = p.parentElement
    else break
  }

  return rs
}

// TODO 测试，修改到了核心的选择功能
export function getTopParentsWithSameRect(
  el: HTMLElement,
  /**例如video,img标签会出现自身高度略小于容器高度 */
  offset = 3,
  /**如果有一个absolute+h-full挂在relative下，可能会使relative的height为0 */
  skipHeight0 = true,
) {
  const rs: HTMLElement[] = []
  let p = el
  while (true) {
    const pel = p.parentElement
    if (pel) {
      const isAbHeightFull = skipHeight0
        ? !pel.clientHeight &&
          (p?.computedStyleMap?.()?.get?.('position') as any)?.value ==
            'absolute'
        : false
      if (isAbHeightFull) {
        rs.push(p)
        rs.push(pel)
        p = pel.parentElement!
      } else if (
        Math.abs(pel.clientHeight - p.clientHeight) <= offset &&
        pel.clientWidth == p.clientWidth
      ) {
        rs.push(pel)
        p = pel
      } else break
    } else break
  }
  return rs
}

enum BackType {
  null = -1,
  false = 0,
  true = 1,
}
export function getTopParentWithCallback(
  el: HTMLElement,
  fn: (parent: HTMLElement, el: HTMLElement) => BackType,
) {
  let p = el
  while (true) {
    const pel = p.parentElement
    if (pel) {
      let rs = fn(pel, p)
      switch (rs) {
        case BackType.null: {
          p = null!
          break
        }
        case BackType.true: {
          p = pel
          break
        }
      }
      p = pel
    } else break
  }
  return p
}

export function hasParent(el: HTMLElement, parent: HTMLElement) {
  let p = el.parentElement
  while (true) {
    if (!p) return false
    if (p == parent) {
      return true
    }
    p = p.parentElement
  }
}

export function isElementInViewport(el: HTMLElement) {
  const rect = el.getBoundingClientRect()
  const win = el.ownerDocument.defaultView || window
  const document = el.ownerDocument

  return (
    rect.top >= 0 &&
    rect.left >= 0 &&
    rect.bottom <= (win.innerHeight || document.documentElement.clientHeight) &&
    rect.right <= (win.innerWidth || document.documentElement.clientWidth)
  )
}

export function getDomAbsolutePosition(el: HTMLElement) {
  const rect = el.getBoundingClientRect()
  return {
    left: rect.left + window.scrollX,
    top: rect.top - document.body.getBoundingClientRect().top,
  }
}

export function isInstanceofHtmlElement(node: any): node is HTMLElement {
  const tarWin = node?.ownerDocument?.defaultView ?? window
  return node instanceof tarWin.HTMLElement
}

export function isInstanceofShadowRoot(node: any): node is ShadowRoot {
  const tarWin = node?.ownerDocument?.defaultView ?? window
  return node instanceof tarWin.ShadowRoot
}

export function isDomQueryStringUnique(
  queryString: string,
  tar: DqTarType = document,
) {
  return dq(queryString, tar).length === 1
}

const defaultSkipKeys = [/check(ed)?/, /select(ed)?/, 'hidden']

export function getDomQueryString(
  el: HTMLElement,
  options?: Partial<{
    tar: DqTarType
    skipKeys: (RegExp | string)[]
  }>,
) {
  const { tar = document, skipKeys = defaultSkipKeys } = options ?? {}
  const { id, classList, tagName } = el

  let queryString = tagName.toLowerCase()
  if (id) queryString += `#${id}`
  if (classList.length > 0)
    queryString += `.${Array.from(classList)
      .filter((cls) => !skipKeys.some((key) => cls.match(key)))
      .join('.')}`

  if (isDomQueryStringUnique(queryString, tar)) return queryString

  const skipAttrKeys = new Set<string>(['class', 'id'])
  Array.from(el.attributes).forEach((attr) => {
    if (skipAttrKeys.has(attr.name)) return
    if (attr.name.startsWith('data-')) return

    queryString += `[${attr.name}="${attr.value}"]`
  })

  if (isDomQueryStringUnique(queryString, tar)) {
    console.warn(
      `Dom query string is still not unique with strict mode: ${queryString}`,
    )
  }

  return queryString
}
