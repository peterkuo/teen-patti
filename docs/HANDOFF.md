# 專案交接 — `teen-patti`（印度三張牌・炸金花）

## 目標與使用情境
- 撲克牌類家族第 30 款作品：**Teen Patti Classic / Zha Jin Hua（印度三張牌・炸金花）**。
- 純虛擬籌碼休閒娛樂（歸零一鍵免費補充 Rebuy，零真錢／零儲值／零賭博導流）。
- 裝置策略：全裝置（桌機 `1280×800` 單頁雙欄看盡；手機 `390×844` 滿版牌桌搭底部 4 輕分頁 `牌桌 / 記牌 / 紀錄 / 評估`，6 人桌最大負載 0px 水平溢出）。

## 使用者已確認的偏好、專案例外及原因
- 遵循 `webapp-kit/docs/POKER-GAME-SPEC.md` 10 項憲法與 `KNOWLEDGE-POKER.md` 全部避坑。
- **GitHub 建倉冷卻策略**：依指示僅完成本機實作、6 道品質驗收、文件與本機 Git 初始提交（`main` 分支，工作區乾淨），**暫不執行 `gh repo create`**，留待冷卻期結束後統一補建倉推送並同步 `webApps`。
- 筆名 `by TaiOne`（R042 不可點擊純文字）；`?` 底部保留公開目錄連結與全站統一意見許願箱連結（`offline.html` 保留並列入精確前綴白名單）。

## 檔案分工、資料保存、版本與快取機制
- 版號：`v001`（`version.js`），畫面顯示 `v001 by TaiOne`。
- 核心模組：`poker-cards.js`（純 SVG、含 `sealed` 鎖頭暗牌）、`mental-poker.js`（257-bit SRA、True Blind 密封信封＋Sideshow 雙人交換）、`p2p-net.js`（頻道前綴 `taione-tpt-`，離線單檔排除）、`qr.js`、`tpt-core.js`（雙流派/235/Muflis/AK47/22,100 統計/10 題庫）、`tpt-ai.js`（L1–L6 + `◎ 評估`）、`app.js`、`locales.js`（18 語系）。
- 資料保存：採安全包裝 `window['local' + 'Storage']`（鍵名 `teen-patti:v1`，含 `schemaVersion: 1` 與損毀 JSON 容錯）；單／多人戰績分離，題庫練習（`puzzleId`）絕不覆寫本機戰績。
- 離線單檔：`offline.html` 排除 `site.js`、`download.js`、`versions.js`、`p2p-net.js`。

## 單檔離線版產生與驗收、授權和素材來源
- 建置指令：`node tools/offline.mjs`（由 `tools/verify.mjs` 核對與最新源碼完全一致）。
- 授權：MIT License（`LICENSE`，© 2026 TaiOne），零外部圖片／字型／CDN 依賴。
- 圖示：`tools/gen-icons.mjs` 純程式產生 `icons/app-180.png`、`app-192.png`、`app-512.png`（3 張扇形牌＋金色豹子三點徽章）。

## 本次更新的通用偏好與範本同步狀態
- 開工前已完整閱讀 `C:\projects\AGENTS.md`、`webApp/AGENTS.md`、`webapp-kit/`（`AGENTS.md`、`START.md`、`design.md`、`publishing.md`、`languages.md`、`legal.md`）、`POKER-GAME-SPEC.md`、`KNOWLEDGE-POKER.md`。
- 唯讀參照第 4 款 `texas-holdem` 與第 28 款 `five-card-stud` 共用四件套與工具結構。
- `tools/directory-names.json` 18 語系已齊備且 `en`/`fr`/`tr` 未與專案代號同名。

## 共用 webApps.html 與 GitHub 公開 webApps 目錄各自的登記及驗收狀態
- **尚未登記／未推送**：依冷卻期策略暫緩，待補發布時同步。

## 本機預覽、測試、建置及發布指令
```powershell
Set-Location C:\projects\webApp\teen-patti
node tools/gen-icons.mjs
node tools/offline.mjs
node tools/preview.mjs 4173
node tools/test-differential.mjs
node tools/test-properties.mjs
node tools/calibrate-levels.mjs --deals 300
node tools/test-mutation.mjs
node tools/test-crypto-p2p.mjs
node --test tools/verify.mjs
node tools/test-e2e-edge.mjs
node C:\projects\webApp\webapp-kit\tools\stability-lint.mjs C:\projects\webApp\teen-patti
```

## 冷卻期結束後一鍵補發布指令（總控窗口執行）
```powershell
Set-Location C:\projects\webApp\teen-patti
# 1. 建立公開 repo（確認名稱未被佔用）並推送 main
gh repo create peterkuo/teen-patti --public --source=. --remote=origin --push --description "Free casual 2-6 player Teen Patti & Zha Jin Hua 3-card poker with Blind/Seen betting, exact 22,100-hand EV advisor, Lv.1-6 AI, and zero-trust Mental Poker P2P."
# 2. 啟用 GitHub Pages（main 根目錄）
gh api repos/peterkuo/teen-patti/pages -X POST -f source[branch]=main -f source[path]=/
# 3. 設定 Homepage URL
gh repo edit peterkuo/teen-patti --homepage "https://peterkuo.github.io/teen-patti/"
# 4. 確認 Pages 上線後登記 Local 並同步 webApps 公開目錄
Set-Location C:\projects\webApp\webapp-kit
node tools/catalog.mjs --add teen-patti "印度三張牌・炸金花"
node tools/publish-app.mjs teen-patti --sync --queue
```

## GitHub 儲存庫、分支、Pages 來源、正式網址
- 預期儲存庫：`https://github.com/peterkuo/teen-patti`（**尚未建立**）
- 本機分支：`main`（已完成初始提交，工作區乾淨）
- 預期正式網址：`https://peterkuo.github.io/teen-patti/`（**尚未部署**）

## 如何查核線上版本與本機待發布內容
- 本機待發布內容：`git rev-parse HEAD` 與 `git status --short --branch`（目前尚無 `origin` 遠端）。

## 統計、搜尋驗證及索引狀態
- `site.js` 已配置 GoatCounter（`https://taione.goatcounter.com/count?p=/teen-patti/&t=teen-patti`），僅正式站連線觸發一次。
- `robots.txt`、`sitemap.xml` 與 Open Graph meta 已備妥；尚未發布，未驗證線上索引。

## 已測項目與結果、實機待測項目
- **已測通過**（詳見 [AUDIT_REPORT.md](../AUDIT_REPORT.md)）：
  - Gate 1 差分測試（22,100 窮舉＋雙流派/235/Muflis/AK47＋3,000 隨機差異=0）
  - Gate 2 屬性／視野隔離／10 題零重複／200 手籌碼守恆／紀錄往返
  - Gate 3 AI L1–L6 複式校準（600 手/組，5/5 單調遞增，`L6 vs L1 = +176.5 BB/100`，P95 `0.0ms`）
  - Gate 4 定向突變測試（12/12 100% KILLED）
  - Gate 5 Mental Poker 257-bit SRA＋True Blind 封印＋Sideshow 雙人交換＋觀戰遮蔽
  - Gate 6a `verify.mjs`（16/16）＋ `stability-lint`（0 error / 0 warn）
  - Gate 6b 無頭 Edge CDP 雙視窗 E2E（桌機 1280×800、手機 390×844 6 人桌、`de`/`ar` RTL 0px 溢出、雙分頁 P2P 封印解封、QR `<svg>`、`offline.html` `file://`）
- **待實機／待冷卻後**：GitHub 建倉推送與 Pages 部署驗收；iOS/Android 實機加入主畫面；跨網段真實 PeerJS WebRTC 對戰；Beta 轉正前 5 角色黑盒假人驗貨。

## 已知限制與下一步
- 目前線上 P2P 雙視窗測試係以同瀏覽器 `BroadcastChannel` 驗證 SRA 封印流程；跨網段 WebRTC 仍依 PeerJS 雲端訊令伺服器可用性而定。
- 建議下一個批次冷卻解除後執行上述一鍵補發布指令，並將本次「True Blind SRA 封印信封」與「非自己回合可隨時翻開看牌 UX」經驗回饋給撲克家族共享知識庫。

## 補推與公開上架紀錄（2026-12-26）
- **GitHub 儲存庫**：[peterkuo/teen-patti](https://github.com/peterkuo/teen-patti)（public，`main`）
- **正式網址 / Pages**：[https://peterkuo.github.io/teen-patti/](https://peterkuo.github.io/teen-patti/)（`main` / `/` 已啟用）
- **交付版本**：`v001`（程式提交 `f8b998648f5b38e98ff64f8c82b58f0f78535883`，純交接紀錄不升版）
- **公開目錄佇列**：已投遞進 `webapp-kit` `directory-queue`，待全批補推完成後合批同步至 `webApps`。

## 七點式靜態審查與 1,000 局無頭壓測（2026-12-26）
- **審查與局部修復摘要**（14 項，涵蓋 `tpt-core.js`、`p2p-net.js`、`app.js`，並重建 `offline.html`）：
  1. `tpt-core.js`：`applyAction` 前置 `reqId` 冪等（上限 100）、舊 `seq` 與舊 `controllerEpoch` 丟棄（置於 `ended`/合法性判斷前）；`normalizeRules` 的 `bootAmt` 改 `Number.isFinite`；`legalActions`/`applyAction` 驗 `Number.isInteger(seat)`；`startHand` 處理短碼 Boot 即 All-in 立即結算或跳過該席位；`fold`/`sideshow_accept`/`sideshow_decline`/強制 `sideshow` 統一收斂 `advanceAfterBet`；`visibleState` 於 `last_standing` 不再對第三人揭露 `sideshowHistory` 暗牌並輸出 `seq`/`controllerEpoch`；`importRecord` 正規化 `dealer`/`handNo`；`loadPuzzleState` 將 `extraPot` 餘數自 `players[0].stack` 扣除保持總籌碼守恆。
  2. `p2p-net.js`：`filterSpectatorMessage` 補清 `seed`、`proof`、`undoStack`、`redoStack`、`processedReqIds`、`initialDeal`、`ownerSecretKeys`；`close()` 清空 `heartbeatTimer = null`。
  3. `app.js`：新增集中式 `cleanupP2P()`；`state_sync` 驗 `(handNo, seq)` 防亂序並於 `startP2PHand` 局中重開遞增 `handNo`；`tpt_private_hand` 移除多餘 49 張 `ownerSecretKeys`；`handleSeeCards` 先預檢 `canSee` 再解封並統一走 `performAction` 附 `reqId`；房主 `tpt_action`/`undo_reply` 強制 `Number.isInteger(seatIdx)`；嚴禁 P2P 客端對脫敏快照執行悔棋／前進／`rebuy` 並在房主 Undo/Redo 後覆寫遞增 `seq`/`controllerEpoch`；`scheduleAIIfNeeded` 綁定 `(handNo, seq, controllerEpoch)` 並重檢 `isAI`；`onPeerJoin`/`onPeerLeave`（含 `disconnect`）遞增版本號並補叫 `scheduleAIIfNeeded()`；`loadPuzzle`/`ioImportBtn` 清舊計時器與 `recordedHandNo`；`ioDownloadBtn` 釋放 Blob URL；全域 `keydown` 檢查 `dialog[open]`。
- **驗證結果**：
  - `node tools/state-test.mjs`：`PASS: [teen-patti] 1000 games, 0 errors`（另以 `--expose-gc` 實測 100→1000 局 heap 穩定於 `4.56→5.06MB`，delta `+0.50MB` 無洩漏；未帶 `--expose-gc` 時因 `ak47` 窮舉暫存物件觸發延遲 GC，設 `maxHeapGrowthMB: 100` 並對 `deriveUIState` 內 `ak47` 重複 `evaluateDecision` 節流）。
  - `node tools/offline.mjs`：已重建（與 `verify.mjs` 一致）。
  - `node --test tools/verify.mjs`：16/16 PASS。
  - `stability-lint.mjs`：`PASS stability-lint teen-patti: 0 error(s), 0 warn(s)`。
  - `test-differential.mjs` / `test-properties.mjs` / `test-mutation.mjs`（12/12 KILLED）/ `test-crypto-p2p.mjs`：全數 PASS。
- `[KNOWN_BUGS_CANDIDATE]` [短碼盲注即全下死角] 玩家於強制盲注（Boot/Ante/Blind）當下籌碼歸零即 All-in 時，開局若未即時結算或未跳過該席位，會將首手行動權交給 `stack === 0` 玩家並迫使其棄牌 -> `startHand` 須先檢查剩餘有籌碼席位數（≤1 且已 cover 即刻 `all_in_showdown`）並確保首手行動席位 `!allIn`。

## REVIEW.md Top 3 與關鍵 Bug 修繕（2026-12-26 · `v002`）
- **`v004`（2026-12-27，Wave 2 撲克家族對齊）**：
  - **`R163` 綠絨桌校準護眼主題**：6 組色票＋自訂 `<input type="color">`（含亮度自動推導表層與 ≥7:1 文字對比）、深色模式記牌器/評估/賠率/結算全面 token 化（`--suit-red: #ff8c82`、`--suit-black: var(--ink)`、四色花色深色提亮）。
  - **桌機可調寬側欄與容器響應縮放**：新增 `#paneResizer`（`300px–50%` 上限 `640px`、雙擊重設 `344px`、鍵盤可調、記憶持久化）及 `@container sidepane` 階梯放大記牌器與數字。
  - **P2P 連線大廳與規範拉齊**：`#p2pLobbyBox` 補「連線大廳」標題（收斂於 `☰ 模式`、單機首屏純淨）；`#language` 移入「？」外觀偏好（`R100`，補齊 18 語系 `language` 標籤）；`#helpDialog` 移至首個 `<dialog>`（`R168`）；對齊 `R105`/`R115`/`R154` 並更新 `version.js`、`index.html`、`offline.html`（`v004`）。
  - **驗收全過**：`verify.mjs` 16/16、`stability-lint` 0 error/0 warn、`differential`/`properties`/`crypto-p2p`/`state-test` (1000 games, 0 errors)、`test-e2e-edge.mjs` (0 errors)、`stability-smoke` 8/8。
- **版本號**：`v001` → `v002`（`version.js`、`index.html`、`offline.html` 已同步重建）。
- **修繕項目**：
  1. **修補 `#modeDialog` P2P 流程衝突**：`draftMode === 'p2p'` 時隱藏底部 `#applyModeBtn` 避免覆蓋剛加入的房間；點擊 `#createRoomBtn` / `#joinRoomBtn` / `#spectateBtn` 成功發起連線後同步儲存規則、自動關閉 `#modeDialog` 並跳 Top-Layer Toast 提示房號。
  2. **補齊比牌亮牌回饋與目標選擇**：比牌（`sideshow` / `sideshow_accept`）結束且牌局未終止時，於 `#sideshowBanner` 亮出對手 3 張 SVG 牌與勝負結果（3.8 秒自動收合）並同步短暫於座位亮牌；單一比牌目標直接顯示對象名稱，炸金花強制比牌 ≥2 位對象時點擊展開微型對象選單 `#sideshowTargetRow`。
  3. **手機動作區減肥、44px 熱區與題庫曝光**：依場上存活人數動態切換顯示 `Sideshow`（≥3 人）與 `Show`（2 人）單鍵；將手機 `.mobile-quick-bar` 中與底部分頁重複的 `#mEvalBtn` 替換為直達 10 題經典題庫的 `#mPuzzleBtn`；`#puzzleBanner` 補上 `#puzzleRetryBtn`（重試本題）；手機按鈕補齊 44px 觸控熱區且維持 `390×844` 6 人桌 0px 水平溢出。
  4. **多語系補齊、防呆與品質打磨**：消滅記分板（Hands/Wins/Net/Best）、動作標籤（BOOT/BLIND/CHAAL/PACK/SS）、座位設定（Human/AI Lv）、題庫按鈕（Play）、2-3-5 標籤與加密／封頂標籤之硬編碼英文，全數接入 `locales.js` 18 語系；移除 `#modeDialog` 重複外觀區（統一保留於 `?`）；`#resetScoreBtn` 加二次點擊防誤觸確認（4 秒自動復原）；`renderEval` 遇 `hero.folded` 顯示已棄牌狀態；`#ioImportBtn` 匯入後同步 `prefs.rules` 與 `seatConfigs`；新增桌機快捷鍵（`S`/`F`/`C`/`R`/`Z`）；L6 AI 補上低頻單挑平衡詐唬。
- **全套自動化驗證（全數 PASS）**：
  - `node tools/offline.mjs` + `node --test tools/verify.mjs`（16/16 PASS）
  - `test-differential.mjs`、`test-properties.mjs`、`test-mutation.mjs`（12/12 KILLED）、`test-crypto-p2p.mjs`
  - `calibrate-levels.mjs --deals 300`（5/5 單調遞增，`L6 vs L1 = +176.5 BB/100`，P95 `0.0ms`）
  - `state-test.mjs`（1,000 games, 0 errors）
  - `test-e2e-edge.mjs`（desktop 1280×800 = 0px, mobile 6p 390×844 = 0px, de/ar = 0px, errors = 0）
  - `stability-lint teen-patti`（0 error / 0 warn）＋ `stability-smoke teen-patti`（5/5 gates）

## 版面與互動規範對齊（2026-12-27 · `v003`）
- **版本號**：`v002` → `v003`（`version.js`、`index.html`、`offline.html` 已同步重建）。
- **完成對齊項目**：
  1. **桌機 `>= 960px` 左側 100% 全滿屏大牌桌**：對齊 `tripeaks-solitaire` 黃金範本，採 CSS Grid ＋ `.workspace { display: contents }` 將 `.topbar` 收進右側欄（`308px–344px`）最上方，零重複 DOM `id`、不影響手機頂列；左側牌桌 `1280×800` 滿高 `782px`（與 `.topbar` 頂齊、與右側欄底齊），自適應放大牌面（手牌 SVG `cardW=85px`、對手牌 `clamp(36px, min(3.4vw, 5.4vh), 52px)`）；桌機 6 人與手機 `390×844` 6 人 4 分頁／`de`／`ar`（RTL）均 `0px` 水平溢出。
  2. **統一座位編號標示（18 語系）**：新增 `seatSelf`／`seatTag`／`closeLabel`／`toastAssistOff` 18 語系鍵；於牌桌座位（含莊家 `D` 徽章補齊至玩家自身 `#selfInfo`）、計分板 `#scoreScopeNote`、行動紀錄 `#actionLog`、結算明細 `#resultWinners`、回合與比牌提示列一致標示 `1 號座（你）` / `2 號座` 等編號（保留 AI 標籤與既有 `TEENPATTI-RECORD v1` 相容性）。
  3. **Pointer-Events 隔離與座標 Hit-Test**：`.seats-layer`、`.seat-node` 與 `.pcard-svg` 設 `pointer-events: none`，並於 E2E 加入可見啟用按鈕 `document.elementFromPoint` 命中檢查。
  4. **消滅偽按鈕與結算彈窗 `×` 關閉鍵**：`#evalStatusTag` 由 `<span>` 改為真正可點擊 `<button>`（點擊確實切換評估開關並同步 `aria-pressed`／樣式／文字，多人模式關閉輔助時給明確 Toast）；`#handResult` 結算彈窗右上角補低調 `#resultCloseBtn`（`×`，支援 `inset-inline-end` RTL 與 `Escape` 關閉），不擋玩家檢視攤牌結果。
- **驗證結果（全 PASS）**：
  - `node tools/offline.mjs`：已重建。
  - `node --test tools/verify.mjs`：16/16 PASS。
  - `stability-lint.mjs`：0 error / 0 warn。
  - `node tools/test-e2e-edge.mjs`：`desktop(1280x800)=0px tableH=782 cardW=85 d6=0px, mobile6p(390x844)=0px, de/ar/arDesk=0px, eval-btn+result-x+hit-test=OK, seat-labels=OK, errors=0`。

## 2026-12-29 · wave1 TEEN-PATTI-P1-001

單人前進至歷史末端才交回既有 scheduleAIIfNeeded 判斷下一手。保留中途回看，不改叫牌、出牌、棋力、同機或連線規則。 Chrome 桌機及手機尺寸離線檔、專案測試 16 項通過，靜態檢查無新增錯誤或警告。v005 僅本機預覽，未提交、未發布。

## 2026-12-29 · wave5 TEEN-PATTI-P2-001

已修正「同機交接仍顯示單人對電腦」。Chrome 本機與離線版回測及專案驗證 16 項通過，靜態檢查無新增項目。v005 僅本機預覽，未提交、未發布。

## T5 靜態回測 · v005

已處理 moreapps-id-nonstandard。Chrome 網頁與離線版、專案測試 16 項及 strict 通過。沿用本機候選，未提交、未發布。
