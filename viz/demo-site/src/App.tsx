import { LandingPage } from "@/components/landing-page"
import { UnitMaterialPage } from "@/components/unit-material-page"
import { getUnitIdFromLocation } from "@/lib/route"

/**
 * 軽量ルーティング(react-router 非依存)。
 * `/u/<unitId>`(または `?unit=<id>`)は資料表示ページ、それ以外は従来のランディング。
 * クライアント内遷移は無いため、初回ロード時の URL で描画先を確定する。
 */
function App() {
  const unitId = getUnitIdFromLocation()
  if (unitId !== null) return <UnitMaterialPage unitId={unitId} />
  return <LandingPage />
}

export default App
