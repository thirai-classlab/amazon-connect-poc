import { useEffect } from "react"
import { CalendarSection } from "@/components/calendar-section"
import { FaqSection } from "@/components/faq-section"
import { Hero } from "@/components/hero"
import { HowItWorks } from "@/components/how-it-works"
import { InquirySection } from "@/components/inquiry-section"
import { PropertySection } from "@/components/property-section"
import { SiteFooter } from "@/components/site-footer"
import { SiteHeader } from "@/components/site-header"
import { loadConnectWidget } from "@/lib/connect-widget"

function App() {
  useEffect(() => {
    loadConnectWidget()
  }, [])

  return (
    <div className="min-h-dvh">
      <SiteHeader />
      <main>
        <Hero />
        <PropertySection />
        <FaqSection />
        <CalendarSection />
        <InquirySection />
        <HowItWorks />
      </main>
      <SiteFooter />
    </div>
  )
}

export default App
