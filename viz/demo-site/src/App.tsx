import { useEffect } from "react"
import { CrmSection } from "@/components/crm-section"
import { FaqSection } from "@/components/faq-section"
import { Hero } from "@/components/hero"
import { HowItWorks } from "@/components/how-it-works"
import { MobileCtaBar } from "@/components/mobile-cta-bar"
import { PropertySection } from "@/components/property-section"
import { ScenarioSection } from "@/components/scenario-section"
import { SiteFooter } from "@/components/site-footer"
import { SiteHeader } from "@/components/site-header"
import { StatsBar } from "@/components/stats-bar"
import { UsageSteps } from "@/components/usage-steps"
import { loadConnectWidgetIfConfigOk } from "@/lib/connect-widget"
import { useRevealOnScroll } from "@/lib/use-reveal"

function App() {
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
        <FaqSection />
        <CrmSection />
        <HowItWorks />
      </main>
      <SiteFooter />
      <MobileCtaBar />
    </div>
  )
}

export default App
