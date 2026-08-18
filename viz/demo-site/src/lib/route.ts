/**
 * 極小ルーティング(react-router 非依存)。
 *
 * 資料表示ページは `<base>/u/<unitId>` で開く。SPA のため実際の配信は
 * vercel.json の rewrite で index.html にフォールバックし、ここで pathname を解釈する。
 * クエリ `?unit=<id>` も後方互換のフォールバックとして許可する。
 */

/** SF レコード Id の許容文字(15/18 桁・英数字)。想定外の値でのルート誤爆を防ぐ */
const UNIT_ID_PATTERN = /^[A-Za-z0-9]{15,18}$/

function sanitizeUnitId(raw: string | null | undefined): string | null {
  if (!raw) return null
  const trimmed = raw.trim()
  return UNIT_ID_PATTERN.test(trimmed) ? trimmed : null
}

/**
 * 現在の URL が資料表示ページかを判定し、対象 unitId を返す。
 * `/u/<unitId>` を最優先し、無ければ `?unit=<unitId>` を見る。該当なしは null。
 */
export function getUnitIdFromLocation(): string | null {
  const { pathname, search } = window.location

  const match = pathname.match(/\/u\/([^/?#]+)/)
  if (match) {
    const fromPath = sanitizeUnitId(decodeURIComponent(match[1]))
    if (fromPath !== null) return fromPath
  }

  const fromQuery = new URLSearchParams(search).get("unit")
  return sanitizeUnitId(fromQuery)
}
