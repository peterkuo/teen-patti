# AUDIT REPORT — `teen-patti` (v001)

- **產品**：Teen Patti Classic（印度三張牌・炸金花）
- **版本**：`v001`（`v001 by TaiOne`）
- **驗收日期**：2026-12-25
- **範圍**：本機實作與全套 6 道品質驗收通過（依冷卻期策略暫未執行 `gh repo create` 與推送 Pages）。

## 6 道強制品質驗收總表

| 關卡 | 工具／腳本 | 結果 | 關鍵量化證據 |
| --- | --- | --- | --- |
| Gate 1｜獨立 Reference Model 差分測試 | `node tools/test-differential.mjs` | **PASS** | 全枚舉 $C(52,3)=22{,}100$ 手精確一致（豹子 52、純順 48、順子 720、金花 1,096、對子 3,744、散牌 16,440）；雙流派（IN `A-2-3` 第二大、`順子>金花` vs ZJH `A-2-3` 最小、`金花>順子`）、禁 `K-A-2` 環繞、2-3-5 異花吃豹子（含 3 人循環剋制淘汰豹子與同花不觸發）、Muflis 反轉、AK47 萬用牌、3,000 組隨機場景差異 = `0` |
| Gate 2｜Property-Based 不變量與視野隔離 | `node tools/test-properties.mjs` | **PASS** | 10/10 經典題庫牌面零重複且皆有可執行目標動作；200 局（2–6 人、4 流派、含短碼 All-In 邊池）籌碼 100% 守恆且零 `-0`；AI 視野零暗牌／零牌堆外洩（含盲打期間自身牌維持 `[]`）；`TEENPATTI-RECORD v1` 序列化往返精準一致；Blind `1×` vs Seen `2×` 及 Sideshow 平手發起者敗北確認 |
| Gate 3｜AI 強度、戰術回歸與 L1–L6 校準 | `node tools/calibrate-levels.mjs --deals 300` | **PASS** | Duplicate 複式輪換 600 手/組，5/5 單調遞增、`illegal = 0`、`L6 vs L1 = +176.5 BB/100`、全級 P95 `0.0ms` |
| Gate 4｜隔離環境定向 Mutation Testing | `node tools/test-mutation.mjs` | **PASS** | **12/12 (100%) KILLED**（`M01`–`M12`） |
| Gate 5｜Mental Poker SRA 加密與 P2P 對抗 | `node tools/test-crypto-p2p.mjs` | **PASS** | 257-bit SRA 加解密往返通過；True Blind 封印信封在未看牌前連自己端與他家都無法讀取；Sideshow 金鑰僅雙方交換；3/3 竄改偵測（洗牌/換鎖/偽造金鑰）拒絕；觀戰封包零暗牌/零 Sideshow 金鑰外洩與 `Array.isArray` 畸形防護 |
| Gate 6a｜靜態、18 語系與離線單檔驗證 | `node --test tools/verify.mjs`＋`stability-lint.mjs` | **PASS** | `verify.mjs` **16/16 PASS**；`stability-lint` **0 error(s), 0 warn(s)** |
| Gate 6b｜實機無頭 Edge CDP 雙視窗 E2E | `node tools/test-e2e-edge.mjs` | **PASS** | `1280×800` 雙欄 `0px` 溢出；`390×844` **6 人桌滿載** 4 分頁 `0px` 溢出；`de` / `ar`（RTL）`0px` 溢出；Blind 翻開看牌與 P2P 雙分頁 `sealed: true → false` 解封實測；4×13 記牌矩陣＋6 列 22,100 機率表；2-3-5 吃豹子結算；`◎ 評估` 自動切頁；`TEENPATTI-RECORD v1` 匯入匯出；Solo→Pass&Play 自動補真人；防偷窺遮罩隱藏記牌標記；QR `<svg>` `180×180` 渲染可見；`offline.html` (`file://`) 載入 3 張 SVG 零錯誤 |

## AI L1–L6 Duplicate 校準明細（300 pairs = 600 hands/pair）

| 對決 | 平均收益（BB/100） | 勝率 | P95 思考時間 |
| --- | ---: | ---: | ---: |
| L2 vs L1 | +266.2 | 76.2% | 0.0ms |
| L3 vs L2 | +41.5 | 50.3% | 0.0ms |
| L4 vs L3 | +379.7 | 43.8% | 0.0ms |
| L5 vs L4 | +98.7 | 48.3% | 0.0ms |
| L6 vs L5 | +2.2 | 49.7% | 0.0ms |
| **L6 vs L1 Anchor** | **+176.5** | — | **0.0ms** |

## 開發期間修復之實測問題

1. **`tpt-core.js` 變數名稱撞名**：`normalizeRules` 內 `const src = raw || {}` 觸發離線 `href/src =` 掃描，已更名為 `input`。
2. **`tpt-core.js` `importRecord` JSON 保護**：`stability-lint` 提醒 `JSON.parse()` 未包 `try/catch`，已補上友善錯誤拋出（達成 0 error / 0 warn）。
3. **E2E 抓出非自己回合「翻開看牌」不一致**：原 `legalActions` 於非自己回合設 `canSee: false` 導致看牌按鈕看似可點卻被擋掉；已改為存活未看牌且非 `pendingSideshow` 狀態隨時 `canSee: true`，符合真實牌桌體驗。
4. **AI 單挑 Blind Show 失真修復**：原 L5/L6 在單挑對 Blind 時過早盲打 `show` 導致 50/50 擲硬幣；已改為「多人大底池留 Blind 賺賠率、單挑看牌靠資訊優勢＋僅對 Seen 且膨脹底池行使盲打 Show 特權」，校準立即呈現 5/5 單調遞增。

## 撲克家族 10 項憲法核對

- [x] 2–6 人動態座位（預設 4 人桌），1–6 真人＋AI Lv.1–Lv.6 混搭補滿
- [x] 悔棋鐵律（電腦隨時同意／真人請求同意制）＋統一用語 `↶ 悔棋 │ ↷ 前進`（零「重做」）
- [x] Mental Poker 257-bit SRA 加密（盲打未看牌前不解密、Sideshow 僅雙方交換、攤牌驗牌）
- [x] 人類天花板 AI＋嚴禁偷窺暗牌＋`calibrate-levels.mjs` 通過
- [x] `◎ 評估`（Blind 半注 EV vs 看牌 EV、22,100 百分位、勝率、底池賠率、禁用「讓子」）
- [x] 雙流派與變體規則選項化＋全鏈路同步
- [x] `TEENPATTI-RECORD v1` 匯出／下載／貼上還原＋10 題經典題庫
- [x] 桌機 `1280×800` 單頁雙欄＋手機 `390×844` 4 分頁（牌桌/記牌/紀錄/評估）＋防偷窺遮罩
- [x] 純 SVG 大角標＋四色花色＋4 種護眼桌布＋單／多人分離累計戰績
- [x] 純休閒虛擬籌碼（歸零一鍵免費補充 Rebuy），零真錢、零賭博導流

## 待實機／待冷卻後項目

- GitHub 建倉與推送 Pages：依冷卻期策略暫未執行，待冷卻期結束後執行 `docs/HANDOFF.md` 內的一鍵補發布指令並同步 `webApps`。
- iOS/Android 實機加入主畫面、觸控手勢區、真實網際網路 WebRTC PeerJS 跨網段連線待補測。
