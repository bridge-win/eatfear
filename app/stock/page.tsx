import { BoardPage } from "@/components/board/board-page"
import { StockDashboard } from "@/components/stock-dashboard"

export const dynamic = "force-static"

export default function Page() {
  return (
    <BoardPage board="stock">
      <StockDashboard />
    </BoardPage>
  )
}
