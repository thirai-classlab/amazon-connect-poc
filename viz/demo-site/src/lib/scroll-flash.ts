const FLASH_CLASS = "section-flash"
const FLASH_DURATION_MS = 2400

/**
 * 対象セクションへスムーズスクロールし、到着を示すハイライトを一瞬当てる。
 * シナリオカードの「関連データを見る」リンクから使用する。
 */
export function scrollToSectionWithFlash(sectionId: string): void {
  const el = document.getElementById(sectionId)
  if (el === null) return
  el.scrollIntoView({ behavior: "smooth", block: "start" })
  el.classList.remove(FLASH_CLASS)
  // reflow を挟んでアニメーションを再始動できるようにする
  void el.offsetWidth
  el.classList.add(FLASH_CLASS)
  window.setTimeout(() => el.classList.remove(FLASH_CLASS), FLASH_DURATION_MS)
}
