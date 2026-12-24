import { BoardMethodology } from "@/components/board/board-methodology"
import { MethodologyDashboard } from "@/components/methodology-dashboard"

export const dynamic = "force-static"

export default function MethodologyPage() {
  return (
    <>
      <div className="container mx-auto px-3 pt-5 sm:px-4">
        <BoardMethodology />
      </div>
      <MethodologyDashboard />
    </>
  )
}
