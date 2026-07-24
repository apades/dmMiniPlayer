import { dq } from '@root/utils'
import { hasParent } from '@root/utils/dom'

const isSubtitleFeatures = ['[class*="subtitle"]', '[id*="subtitle"]']
const isSubtitleBtnFeatures = ['[class*="btn"]', '[id*="btn"]']

export function getSubtitleFromAutoDomQuery() {
  const subtitleDoms = isSubtitleFeatures
    .map((feature) => dq(feature, top?.document))
    .flat()

  const validSubtitleDoms: HTMLElement[] = []

  for (const subtitleDom of subtitleDoms) {
    if (!subtitleDom.clientHeight || !subtitleDom.clientWidth) continue

    if (validSubtitleDoms.some((parent) => hasParent(subtitleDom, parent)))
      continue
    validSubtitleDoms.push(subtitleDom)
  }

  const filteredIsSubtitleBtnDoms = validSubtitleDoms.filter((dom) => {
    const isSubtitleBtn = isSubtitleBtnFeatures.some((feature) =>
      dom.matches(feature),
    )
    if (isSubtitleBtn) return false
    return true
  })

  return filteredIsSubtitleBtnDoms
}

export function monitorSubtitleChanges(
  dom: HTMLElement,
  onChanges: (texts: string[]) => void,
): () => void {
  if (!dom) return () => {}

  let lastTexts: string[] = getSubtitleTextsFromDom(dom)
  onChanges(lastTexts)

  const observer = new MutationObserver((mutations) => {
    const newTexts = getSubtitleTextsFromDom(dom)
    if (newTexts.join('') !== lastTexts.join('')) {
      lastTexts = newTexts
      onChanges(newTexts)
    }
  })

  observer.observe(dom, {
    childList: true,
    subtree: true,
  })

  return () => {
    observer.disconnect()
  }
}

export function getSubtitleTextsFromDom(dom: HTMLElement) {
  if (!dom) return []
  const textNodes: Text[] = []

  function traverse(node: Node) {
    if (node.nodeType === Node.TEXT_NODE && node.textContent?.trim()) {
      textNodes.push(node as Text)
    }
    for (const child of node.childNodes) {
      traverse(child)
    }
  }
  traverse(dom)

  return textNodes.map((node) => node.textContent)
}
