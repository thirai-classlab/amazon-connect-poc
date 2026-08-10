import { useEffect } from "react"
import { CrmSection } from "@/components/crm-section"
import { FaqSection } from "@/components/faq-section"
import { Hero } from "@/components/hero"
import { HowItWorks } from "@/components/how-it-works"
import { PropertySection } from "@/components/property-section"
import { SiteFooter } from "@/components/site-footer"
import { SiteHeader } from "@/components/site-header"
import { StatsBar } from "@/components/stats-bar"
import { UsageSteps } from "@/components/usage-steps"
import { loadConnectWidget } from "@/lib/connect-widget"
import { useRevealOnScroll } from "@/lib/use-reveal"

function App() {
  useEffect(() => {
    loadConnectWidget()
  }, [])
  useRevealOnScroll()

  return (
    <div className="min-h-dvh">
      <SiteHeader />
      <main>
        <Hero />
        <StatsBar />
        <UsageSteps />
        <PropertySection />
        <FaqSection />
        <CrmSection />
        <HowItWorks />
      </main>
      <SiteFooter />
    </div>
  )
}

export default App
