import { BoardPage } from "@/components/board/board-page"
import { CryptoDashboard } from "@/components/crypto-dashboard"

export const dynamic = "force-static"

export default function CryptoPage() {
  return (
    <BoardPage board="crypto">
      <CryptoDashboard />
    </BoardPage>
  )
}
