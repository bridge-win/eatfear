import AnalysisFramework from "@/components/analysis-framework"
import { MarketPulse } from "@/components/board/market-pulse"

export const dynamic = "force-static"

export default function HomePage() {
  return (
    <>
      <div className="container mx-auto px-3 pt-5 sm:px-4">
        <MarketPulse />
      </div>
      <AnalysisFramework />
    </>
  )
}
