import { useEffect } from "react"
import { CapabilityMatrix } from "@/components/capability-matrix"
import { CrmSection } from "@/components/crm-section"
import { FaqSection } from "@/components/faq-section"
import { Hero } from "@/components/hero"
import { HowItWorks } from "@/components/how-it-works"
import { LineInlineSection } from "@/components/line-cta"
import { MobileCtaBar } from "@/components/mobile-cta-bar"
import { PhoneInlineSection } from "@/components/phone-cta"
import { PropertySection } from "@/components/property-section"
import { ScenarioSection } from "@/components/scenario-section"
import { SiteFooter } from "@/components/site-footer"
import { SiteHeader } from "@/components/site-header"
import { StatsBar } from "@/components/stats-bar"
import { UsageSteps } from "@/components/usage-steps"
import { loadConnectWidgetIfConfigOk } from "@/lib/connect-widget"
import { useRevealOnScroll } from "@/lib/use-reveal"

/** ランディング(既存 1 枚もの LP)。電話 QR はモーダルではなく専用セクションでインライン表示する */
export function LandingPage() {
  useEffect(() => {
    void loadConnectWidgetIfConfigOk()
  }, [])
  useRevealOnScroll()

  return (
    <div className="min-h-dvh pb-16 lg:pb-0">
      <SiteHeader />
      <main>
        <Hero />
        <StatsBar />
        <UsageSteps />
        <ScenarioSection />
        <PropertySection />
        <PhoneInlineSection />
        <LineInlineSection />
        <CapabilityMatrix />
        <FaqSection />
        <CrmSection />
        <HowItWorks />
      </main>
      <SiteFooter />
      <MobileCtaBar />
    </div>
  )
}
