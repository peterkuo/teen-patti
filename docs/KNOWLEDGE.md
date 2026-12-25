# `teen-patti` 專案知識庫（印度三張牌・炸金花）

> 遵循四層黃金結構；跨撲克家族共通原則以 [KNOWLEDGE-POKER.md](../../webapp-kit/docs/KNOWLEDGE-POKER.md) 為準，本檔僅記錄本專案專屬決策與踩坑。

## 🎯 第一層：願景、憲法與真人原話

- 撲克牌類家族第 30 款作品：**Teen Patti / 3-Card Brag / 炸金花**，服務南亞與華人圈最受歡迎的三張牌博弈玩法。
- 純休閒虛擬籌碼娛樂，歸零一鍵免費補充（Rebuy），零真錢、零儲值、零賭博導流。
- 線上 P2P 盲打（Blind）玩家在未點「翻開看牌」前連自己端都不解開最後一把 SRA 加密鎖，忠實還原真實盲打體驗。
- 預設印度經典 Teen Patti（順子 > 金花、A-2-3 第二大、可拒絕比牌），一鍵切換華人炸金花（金花 > 順子、A-2-3 最小、強制比牌、可開 2-3-5 異花吃豹子），另支援 Muflis 低牌反轉與 AK47 萬用牌。

## 💡 第二層：給人看的技術真相與決策依據

1. **三張牌雙流派與循環剋制**：
   - 嚴禁 K-A-2 環繞；印度制 `A-K-Q > A-2-3 > K-Q-J`，炸金花制 `A-K-Q > K-Q-J > ... > 4-3-2 > A-2-3`。
   - `2-3-5` 僅限**異花散牌**（同花 2-3-5 為金花不吃豹子）；3 人以上同時攤牌若同場出現「豹子＋異花 2-3-5＋對子/順子/金花」，採「2-3-5 先淘汰所有豹子，剩餘非豹子牌依牌型大小決勝」避免非遞移死結。
   - **Muflis 低牌反轉**中，`2-3-5` 異花散牌反而是全場最強無敵牌（因為 `2-3-4` 構成順子！）。
2. **True Blind 數學核心（多人盲打 vs 單挑看牌）**：
   - `currentStake` 統一代表 Blind 1× 跟注額，Seen 永遠付 `2×`、加倍分別為 `2×` / `4×`（並把 `currentStake` 提升為 `2×`）。
   - 多人桌（3–6 人）早期底池賠率極高，Blind 半注省籌碼是正 EV 優勢；單挑（2 人）底池較小，過早盲打 `Show` 反而退化成 50/50 擲硬幣，看牌取得「棄弱壓強」資訊不對稱才是高手路線！
3. **True Blind SRA 加密封印**：
   - 使用 `partiallyDecryptSlot()` 移除他家所有單張鎖、刻意保留自己最後一把鎖在 `sealedClientHand`；只有點擊「翻開看牌」當下才呼叫 `unsealOwnBlindCard()` 解出真牌並渲染。

## ⭐ 第三層：核心決策與踩坑解法

- **變數命名避坑**：`tpt-core.js` 的 `normalizeRules` 原使用 `const src = raw || {}`，會命中 `offline.html` 靜態規則 `/(?:href|src)\s*=/`，改名為 `input` 後即零誤判。
- **非自己回合可看牌 UX**：實機 E2E 抓出原本 `legalActions` 在非自己回合回傳 `canSee: false`，導致按鈕看似可點卻無效；改為存活未看牌且非 `pendingSideshow` 狀態隨時允許 `canSee: true`（且不改變 `st.turn`），更符合實體牌桌體驗。
- **`JSON.parse` 護欄**：`importRecord()` 內 `JSON.parse` 包入 `try/catch` 拋出明確錯誤，`stability-lint` 達成 0 error / 0 warn。
- **手機 6 人桌零溢出**：桌機維持橢圓座位座標；手機（`<= 959px`）對 5 位對手（`.seats-layer.count-5`）切為 3 欄緊湊網格＋`compact: true` 25×35px SVG 牌，實測 `390×844` 4 分頁全 0px 水平溢出。

## 📥 第四層：近期收件區

- 2026-12-25：完成 `teen-patti` v001 全套 6 道品質驗收與本機 Git 初始提交；因 GitHub 建倉冷卻期暫緩 `gh repo create`，補發布指令已寫入 `docs/HANDOFF.md`。
