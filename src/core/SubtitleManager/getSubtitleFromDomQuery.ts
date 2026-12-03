import { dq } from '@root/utils'
import { hasParent } from '@root/utils/dom'

const feat_maxSubtitleLine = 4
const feat_maxBtnCount = 4
const feat_maxInputCount = 4

const attr = ['class', 'id']
const isSubtitleFeatures = ['subtitle', 'caption']
  .map((name) => attr.map((attr) => `[${attr}*="${name}"]`))
  .flat()

const isSubtitleBtnFeatures = ['btn', 'button']
  .map((name) => attr.map((attr) => `[${attr}*="${name}"]`))
  .flat()

function checkingTaskQueue(
  tasks: (() => boolean)[],
  maxCount: number,
): boolean {
  let count = 0
  for (const task of tasks) {
    if (task()) count++
    if (count >= maxCount) return false
  }
  return true
}

export function getSubtitleFromAutoDomQuery() {
  const subtitleDoms = isSubtitleFeatures
    .map((feature) => dq(feature, top?.document))
    .flat()

  const validSubtitleDoms: HTMLElement[] = []

  for (const subtitleDom of subtitleDoms) {
    if (!subtitleDom.clientHeight || !subtitleDom.clientWidth) continue

    // checking if the subtitle container is the video container
    const texts = getSubtitleTextsFromDom(subtitleDom)
    const isValidSubtitleDom = checkingTaskQueue(
      [
        () => texts.length > feat_maxSubtitleLine,
        () => dq('button', subtitleDom).length > feat_maxBtnCount,
        () => dq('input', subtitleDom).length > feat_maxInputCount,
      ],
      2,
    )
    if (!isValidSubtitleDom) continue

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
