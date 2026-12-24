import { BoardPage } from "@/components/board/board-page"
import { MacroDashboard } from "@/components/macro-dashboard"

export const dynamic = "force-static"

export default function Page() {
  return (
    <BoardPage board="macro">
      <MacroDashboard />
    </BoardPage>
  )
}
