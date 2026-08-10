import imgSoleilExt from "@/assets/properties/PropImg_SoleilExt.jpg"
import imgSunriseExt from "@/assets/properties/PropImg_SunriseExt.jpg"

/**
 * 物件外観写真(Salesforce org からの一回書き出し・静的同梱)。
 *
 * 出典: Property__c.ImageUrl__c が参照する静的リソース
 *   - PropImg_SunriseExt(RC マンション外観)
 *   - PropImg_SoleilExt(木造 2 階建て外観)
 * org には現状この 2 枚しか登録されておらず、各物件の ImageUrl__c の
 * 参照どおりにマッピングしている(そのため複数物件で同一写真になる)。
 *
 * ライブ連携時はこのモジュールを ImageUrl__c ベースの URL 解決に差し替える。
 */
export const propertyImages: Record<string, string> = {
  "p-sunrise-shibuya": imgSunriseExt,
  "p-grandmaison-nakameguro": imgSunriseExt,
  "p-courtyard-ebisu": imgSunriseExt,
  "p-parkside-yoyogi": imgSunriseExt,
  "p-stella-asakusa": imgSunriseExt,
  "p-verde-musashikosugi": imgSoleilExt,
  "p-riviere-yokohama-tammachi": imgSoleilExt,
  "p-maison-de-soleil": imgSoleilExt,
}
