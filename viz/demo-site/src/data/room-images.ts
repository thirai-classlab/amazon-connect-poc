import imgCourtyardEbisu101 from "@/assets/rooms/courtyard-ebisu-101.jpg"
import imgCourtyardEbisu301 from "@/assets/rooms/courtyard-ebisu-301.jpg"
import imgGrandmaisonNakameguro201 from "@/assets/rooms/grandmaison-nakameguro-201.jpg"
import imgGrandmaisonNakameguro202 from "@/assets/rooms/grandmaison-nakameguro-202.jpg"
import imgGrandmaisonNakameguro501 from "@/assets/rooms/grandmaison-nakameguro-501.jpg"
import imgMaisonDeSoleil102 from "@/assets/rooms/maison-de-soleil-102.jpg"
import imgParksideYoyogi101 from "@/assets/rooms/parkside-yoyogi-101.jpg"
import imgParksideYoyogi301 from "@/assets/rooms/parkside-yoyogi-301.jpg"
import imgRiviereYokohamaTammachi101 from "@/assets/rooms/riviere-yokohama-tammachi-101.jpg"
import imgRiviereYokohamaTammachi303 from "@/assets/rooms/riviere-yokohama-tammachi-303.jpg"
import imgStellaAsakusa101 from "@/assets/rooms/stella-asakusa-101.jpg"
import imgStellaAsakusa302 from "@/assets/rooms/stella-asakusa-302.jpg"
import imgSunriseShibuya101 from "@/assets/rooms/sunrise-shibuya-101.jpg"
import imgVerdeMusashikosugi101 from "@/assets/rooms/verde-musashikosugi-101.jpg"
import imgVerdeMusashikosugi301 from "@/assets/rooms/verde-musashikosugi-301.jpg"

/**
 * 空室 15 室の内装写真(Salesforce org 登録済みのデモ用生成写真・静的同梱)。
 *
 * 出典: Room__c(空室)ごとに ContentVersion(区分=内装)として登録した
 * AI 生成写真(bfl/flux-2-pro・4:3)を幅 640px に縮小して同梱。
 * キーは "<propertyId>/<roomNo>"。入居中の部屋は写真を持たない。
 *
 * ライブ連携時はこのモジュールを ContentVersion ベースの URL 解決に差し替える。
 */
const roomImages: Record<string, string> = {
  "p-sunrise-shibuya/101": imgSunriseShibuya101,
  "p-grandmaison-nakameguro/201": imgGrandmaisonNakameguro201,
  "p-grandmaison-nakameguro/202": imgGrandmaisonNakameguro202,
  "p-grandmaison-nakameguro/501": imgGrandmaisonNakameguro501,
  "p-courtyard-ebisu/101": imgCourtyardEbisu101,
  "p-courtyard-ebisu/301": imgCourtyardEbisu301,
  "p-parkside-yoyogi/101": imgParksideYoyogi101,
  "p-parkside-yoyogi/301": imgParksideYoyogi301,
  "p-stella-asakusa/101": imgStellaAsakusa101,
  "p-stella-asakusa/302": imgStellaAsakusa302,
  "p-verde-musashikosugi/101": imgVerdeMusashikosugi101,
  "p-verde-musashikosugi/301": imgVerdeMusashikosugi301,
  "p-riviere-yokohama-tammachi/101": imgRiviereYokohamaTammachi101,
  "p-riviere-yokohama-tammachi/303": imgRiviereYokohamaTammachi303,
  "p-maison-de-soleil/102": imgMaisonDeSoleil102,
}

/** 内装写真を返す。未登録(入居中など)は undefined */
export function roomImage(propertyId: string, roomNo: string): string | undefined {
  return roomImages[`${propertyId}/${roomNo}`]
}
