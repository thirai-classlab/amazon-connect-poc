// @ts-nocheck
/**
 * リレーション参照ヘルパー。
 *
 * viz/demo-site/scripts/snapshot/sf-client.mjs の `rel` を移植したもの。
 * mask.mjs の唯一の依存(スナップショット側は sf-client.mjs から import しているが、
 * Lambda では sf CLI ラッパを持ち込まないためこの小関数だけを切り出す)。
 */

/** リレーション参照を安全にたどる(null は undefined を返す) */
export function rel(record, path) {
  let cur = record
  for (const key of path) {
    if (cur === null || cur === undefined) return undefined
    cur = cur[key]
  }
  return cur === null ? undefined : cur
}
