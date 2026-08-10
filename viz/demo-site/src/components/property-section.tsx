import { PropertyCard } from "@/components/property-card"
import { SectionHeading } from "@/components/section-heading"
import { properties } from "@/data/properties"

/** 物件・空室一覧セクション(空室・賃料はスクロールだけで見える) */
export function PropertySection() {
  return (
    <section id="properties" className="mx-auto max-w-6xl scroll-mt-16 px-4 py-16 sm:px-6 md:py-24">
      <div className="reveal" data-reveal>
        <SectionHeading
          index="01"
          title="物件・空室一覧"
          lead="AI はこのデータを見て、空室や賃料を答えています。"
          description="管理物件 8 棟の空室状況(検証用サンプルデータ)。空室の号室・賃料はカードにそのまま表示しています。「全 N 室…を見る」で全部屋の状況・物件ルール・資料も確認できます。"
        />
      </div>

      <div className="grid items-start gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {properties.map((property) => (
          <div key={property.id} className="reveal" data-reveal>
            <PropertyCard property={property} />
          </div>
        ))}
      </div>
    </section>
  )
}
