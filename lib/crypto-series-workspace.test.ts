import assert from "node:assert/strict"
import test from "node:test"

import {
  getCryptoSeriesScope,
  getCryptoWorkspaceIndicators,
  getCryptoWorkspaceSelectionId,
  getDefaultCryptoHistoryKeys,
  getDefaultCryptoWorkspaceSelections,
  normalizeCryptoHistorySeries,
} from "./crypto-series-workspace.ts"

test("workspace catalog exposes instrument, bitcoin, and global series in the correct domains", () => {
  const ethKeys = new Set(getCryptoWorkspaceIndicators("ETH").map((indicator) => indicator.key))
  const btcKeys = new Set(getCryptoWorkspaceIndicators("BTC").map((indicator) => indicator.key))
  const globalKeys = new Set(getCryptoWorkspaceIndicators("GLOBAL").map((indicator) => indicator.key))

  assert.equal(ethKeys.has("btcPrice"), true)
  assert.equal(ethKeys.has("oi"), true)
  assert.equal(ethKeys.has("circulatingSupply"), true)
  assert.equal(ethKeys.has("hashRate"), false)
  assert.equal(btcKeys.has("hashRate"), true)
  assert.equal(globalKeys.has("dxy"), true)
  assert.equal(globalKeys.has("oi"), false)
  assert.equal(getCryptoSeriesScope("dxy"), "global")
})

test("indexed comparison rebases each series to 100 without changing missing points", () => {
  const normalized = normalizeCryptoHistorySeries({
    key: "ETH:oi",
    i18nKey: "compare.s.oi",
    infoI18nKey: "compare.info.oi",
    order: 1,
    paneIndex: 0,
    color: "blue",
    source: "test",
    unit: "usd",
    data: [
      { time: 1, value: 200 },
      { time: 2, value: null },
      { time: 3, value: 250 },
    ],
  }, "indexed")

  assert.equal(normalized.unit, "raw")
  assert.deepEqual(normalized.data.map((point) => point.value), [100, null, 125])
})

test("z-score comparison centers a series in the selected window", () => {
  const normalized = normalizeCryptoHistorySeries({
    key: "GLOBAL:dxy",
    i18nKey: "compare.s.dxy",
    infoI18nKey: "compare.info.dxy",
    order: 1,
    paneIndex: 0,
    color: "blue",
    source: "test",
    unit: "raw",
    data: [
      { time: 1, value: 10 },
      { time: 2, value: 20 },
      { time: 3, value: 30 },
    ],
  }, "zscore")

  const values = normalized.data.map((point) => point.value ?? 0)
  assert.ok(Math.abs(values.reduce((sum, value) => sum + value, 0)) < 1e-12)
})

test("default workspace selections return unique top-20 price drivers for BTC", () => {
  const selections = getDefaultCryptoWorkspaceSelections("btc")
  const keys = getDefaultCryptoHistoryKeys("btc")
  const uniqueIds = new Set(selections.map(getCryptoWorkspaceSelectionId))

  assert.equal(selections.length, 20)
  assert.equal(uniqueIds.size, 20)
  assert.equal(keys.length, 20)
  assert.deepEqual(selections[0], { asset: "BTC", key: "btcPrice", scope: "instrument" })

  for (const expectedKey of [
    "stablecoinMcap",
    "nasdaq",
    "dxy",
    "us10y",
    "oi",
    "funding",
    "dvol",
    "mayerMultiple",
    "miningComprehensiveCost",
  ]) {
    assert.equal(keys.includes(expectedKey), true, `Expected ${expectedKey} in BTC top 20`)
  }
})

test("default workspace selections adapt non-BTC assets without bitcoin-only series", () => {
  const selections = getDefaultCryptoWorkspaceSelections("eth")
  const keys = getDefaultCryptoHistoryKeys("eth")
  const uniqueIds = new Set(selections.map(getCryptoWorkspaceSelectionId))

  assert.equal(selections.length, 20)
  assert.equal(uniqueIds.size, 20)
  assert.equal(keys.length, 20)
  assert.deepEqual(selections[0], { asset: "ETH", key: "btcPrice", scope: "instrument" })
  assert.equal(selections.some((item) => item.scope === "bitcoin"), false)
  assert.equal(keys.includes("mayerMultiple"), false)
  assert.equal(keys.includes("miningComprehensiveCost"), false)
  assert.equal(keys.includes("btcRealizedVol30d"), true)
  assert.equal(keys.includes("defiTvl"), true)
})
