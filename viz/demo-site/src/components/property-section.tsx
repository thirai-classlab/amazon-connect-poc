import { useState } from "react"
import { PropertyCard } from "@/components/property-card"
import { PropertyDetailDialog } from "@/components/property-detail-dialog"
import { SectionHeading } from "@/components/section-heading"
import { useProperties } from "@/lib/use-domain-data"
import type { Property } from "@/types"

/** 物件・空室一覧セクション(空室・賃料はスクロールだけで見える。詳細はモーダル) */
export function PropertySection() {
  const properties = useProperties()
  const [selectedProperty, setSelectedProperty] = useState<Property | null>(null)

  return (
    <section id="properties" className="mx-auto max-w-6xl scroll-mt-16 px-4 py-16 sm:px-6 md:py-24">
      <div className="reveal" data-reveal>
        <SectionHeading
          index="02"
          title="物件・空室一覧"
          lead="AI はこのデータを見て、空室や賃料を答えています。"
          description="管理物件 8 棟の空室状況(検証用サンプルデータ)。空室の号室・賃料はカードにそのまま表示しています。カードをクリックすると、全部屋の状況・内見予約状況(空き枠)・物件ルール・資料をモーダルで確認できます。"
          usedBy={[
            { num: 1, label: "空室確認(物確)" },
            { num: 2, label: "物件ルール" },
            { num: 5, label: "内見予約" },
            { num: 6, label: "資料案内" },
          ]}
        />
      </div>

      <div className="grid items-start gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {properties.map((property) => (
          <div key={property.id} className="reveal" data-reveal>
            <PropertyCard property={property} onOpenDetail={setSelectedProperty} />
          </div>
        ))}
      </div>

      <PropertyDetailDialog property={selectedProperty} onClose={() => setSelectedProperty(null)} />
    </section>
  )
}
