import imgCourtyardEbisu from "@/assets/properties/courtyard-ebisu.jpg"
import imgGrandmaisonNakameguro from "@/assets/properties/grandmaison-nakameguro.jpg"
import imgMaisonDeSoleil from "@/assets/properties/maison-de-soleil.jpg"
import imgParksideYoyogi from "@/assets/properties/parkside-yoyogi.jpg"
import imgRiviereYokohamaTammachi from "@/assets/properties/riviere-yokohama-tammachi.jpg"
import imgStellaAsakusa from "@/assets/properties/stella-asakusa.jpg"
import imgSunriseShibuya from "@/assets/properties/sunrise-shibuya.jpg"
import imgVerdeMusashikosugi from "@/assets/properties/verde-musashikosugi.jpg"

/**
 * 物件外観写真(Salesforce org 登録済みのデモ用生成写真・静的同梱)。
 *
 * 出典: Property__c ごとに ContentVersion(区分=外観)として登録した
 * AI 生成写真(bfl/flux-2-pro・4:3)を幅 800px に縮小して同梱。
 * 8 物件すべて異なる外観写真を持つ。
 *
 * ライブ連携時はこのモジュールを ImageUrl__c ベースの URL 解決に差し替える。
 */
export const propertyImages: Record<string, string> = {
  "p-sunrise-shibuya": imgSunriseShibuya,
  "p-grandmaison-nakameguro": imgGrandmaisonNakameguro,
  "p-courtyard-ebisu": imgCourtyardEbisu,
  "p-parkside-yoyogi": imgParksideYoyogi,
  "p-stella-asakusa": imgStellaAsakusa,
  "p-verde-musashikosugi": imgVerdeMusashikosugi,
  "p-riviere-yokohama-tammachi": imgRiviereYokohamaTammachi,
  "p-maison-de-soleil": imgMaisonDeSoleil,
}
