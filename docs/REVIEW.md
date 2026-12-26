# 產品評審團審查意見：`teen-patti`

> 修繕進度：已於 v002 完成 Top 3 與關鍵 Bug 修繕
> 審閱日期：2026-12-26｜審閱模式：多觀點產品評審團（唯讀審閱，未修改任何程式碼）
> 綜合評分：**78 / 100**（🟡 75-89 堪用待打磨）｜美學 84 · 介面合理性 72 · 極簡 70 · 傳播 78 · 護城河 83
> 一句總評：雙流派核心數學與防溢出工程紮實，但 P2P 房號確認流程相撞、比牌看不見對手牌，加上介面多處硬編碼英文與重複按鈕，把 80/20 質感拖進工程味。

---

## 1. 一句總評與五維短評

> **一句總評**：雙流派核心數學與手機 6 人桌防溢出工程紮實，但 `#modeDialog` 的 P2P 建房／加房與「套用並開始」邏輯衝突、比牌後看不到對手手牌，加上多處硬編碼英文與重複按鈕，讓原本接近無印精品的底子被工程味與半套互動拖累。

| 評審維度 | 分數 | 一句短評 |
| --- | ---: | --- |
| 🎨 美學與視覺質感 | **84** | 暖紙配松綠桌布、純 SVG 牌面與鎖頭暗牌極具質感，手機 6 人桌 0px 溢出，但底部動作列與狀態標籤過於擁擠。 |
| 🖐️ 介面合理性與流程 | **72** | Blind/Seen 非己回合看牌體驗佳，但模式對話框 P2P 建房會被確認鍵蓋掉、比牌不亮牌且多處字串未套用多語系。 |
| ✂️ KISS 與 80/20 極簡 | **70** | `#modeDialog` 塞入 25+ 個設定且與「？」重複；手機端同時存在快捷列與底部分頁，還把 `SRA 257-bit` 等術語端上主桌。 |
| 🚀 病毒傳播與分享 | **78** | 具備獨立 `#shareBtn` 與 QR 圖碼，但最吸睛的 10 題經典題庫被藏進「紀錄」頁小按鈕，結算分享也缺少精華牌局回放鉤子。 |
| 🎯 差異化護城河 | **83** | 把「印度 Teen Patti × 華人炸金花」放進同一套精確 22,100 組合與 Blind 半注 EV 引擎十分罕見，但 L6 AI 零詐唬削弱天花板感。 |

---

## 2. 七問直擊

### 2.1 賣點是什麼？
- **核心賣點**：讓南亞 Teen Patti 與華人炸金花玩家在同一個免下載、純虛擬籌碼的牌桌上，一鍵切換雙流派規則（順大於花 vs 花大於順、A-2-3 大小、2-3-5 吃豹子），並透過「未看牌（Blind）1× 半注 vs 看牌（Seen）2×」即時 EV 評估與 10 題實戰題庫練習盲打節奏。
- **誰最受益**：熟悉其中一種規則、想搞懂「何時該繼續悶牌賺賠率、何時該看牌抓單挑」的休閒玩家，或三五好友免裝 App 開房聚會打純籌碼娛樂局。
- **現況風險**：核心賣點在程式碼裡很強，但在首屏被淹沒——10 題題庫藏在 `Record` 分頁的小按鈕 `#puzzleBtn`，而「悶牌省半注」的趣味在首局沒有更直覺的視覺對比。

### 2.2 功能有達到宣稱嗎？（功能核實）
逐條核對 `README.md`、`docs/HANDOFF.md` 與實際 JS 實作，抓出以下落差與漏洞：
1. **🚨 真 Bug — `#modeDialog` 內 P2P 建房／加房與 `#applyModeBtn` 相撞**：
   - 在 `app.js` 中，點擊 `#createRoomBtn`、`#joinRoomBtn` 或 `#spectateBtn` 時會直接呼叫 `setupP2P(...)`，但**不會關閉 `#modeDialog`**。
   - 使用者加入房間或開好房後，若順手按下對話框底部的藍色主按鈕 `#applyModeBtn`（`Apply & Start`），`app.js` 第 1545 行會無條件執行 `setupP2P({ isHost: true, ... })`——**直接把剛加入的房間銷毀，另開一個全新的 Host 房號**；反而要按 `Cancel` 才能回到剛加入的房間，完全違反常理。
2. **⚠️ 比牌（Sideshow / 強制比牌）缺目標選擇且看不見對手牌**：
   - `tpt-core.js` 的 `legalActions` 在炸金花 `forced` 模式下明明算出所有已看牌對手 `sideshowTargets`（可選任一位），但 `app.js` 第 1495 行 `$('#sideshowBtn').onclick` 寫死不傳 `targetSeat`，永遠只挑上家；按鈕文案 `#sideshowBtn` 甚至沒顯示要跟誰比（只寫 `Sideshow (20)`）。
   - 更嚴重的是，比牌結算後若牌局尚未結束（`!state.ended`），`renderSeats` 第 717 行寫死 `state.ended && p.revealed` 才亮牌，畫面上完全看不到對方剛比輸／比贏的 3 張牌與雙方比牌明細，只能自己切去 `Cards` 4×13 記牌矩陣猜哪三格變藍。
3. **⚠️ 宣稱「Zero-trust Mental Poker (257-bit SRA)」其實是 Host 權威＋客戶端未真正解封**：
   - `startP2PHand` 在 Host 端一次執行 `MP.runFullProtocol` 並持有全副 `fullDeck` 與所有 `cardKeys`；發給客戶端的 `tpt_private_hand` 雖然附帶了 `ownerSecretKeys`，但 `app.js` 第 1423 行接收後**根本沒儲存也沒呼叫 `unsealOwnBlindCard`**，客戶端按 `See Cards` 只是發訊給 Host 等 `state_sync` 傳明牌回來。且 Host 自己按 `See Cards`（`handleSeeCards` 第 398 行）直接改 `state` 沒進 `performAction`，導致漏進 `undoStack`。
4. **⚠️ 多語系（18 語系）在動態渲染區大量破功（硬編碼英文）**：
   - `renderScoreboard`（第 884 行）寫死 `'Hands'`, `'Wins'`, `'Net'`, `'Best'`。
   - `formatLastAction`（第 740 行）寫死 `'BOOT'`, `'BLIND'`, `'CHAAL'`, `'PACK'`, `'SS?'`, `'SS WIN'`, `'SS OUT'`, `'DECLINED'`。
   - `renderSeatConfig`（第 1277 行）寫死 `'Human'`, `'AI Lv.'`；`renderPuzzleList` 按鈕寫死 `'Play'`；`renderResult` 寫死 `' (killed by 235)'`；`renderEval` 寫死 `'★ 2-3-5 Trail Killer!'`；`renderMetaAndStatus` 寫死 `'SRA 257-bit'`, `'Host AI'`, `'MAX ...'`。
5. **⚠️ 短碼玩家（`0 < stack < bootAmt`）與題庫／匯入狀態連動瑕疵**：
   - `rebuyBtn` 僅在 `state.ended && hero.stack < bootAmt` 顯示，但 `startNewHand` 只對 `stack <= 0` 補滿，若玩家剩 `5` 籌碼沒按 Rebuy 就按 `Next Hand`，開局直接被迫全下；透過 `#ioImportBtn` 匯入 `TEENPATTI-RECORD v1` 時也未同步 `seatConfigs` 與 `prefs.rules`，按 `Next Hand` 會瞬間跳回舊人數與舊規則。
   - `renderEval` 未檢查 `hero.folded`，玩家蓋牌棄權後若別家還在打，`◎ Eval` 仍繼續顯示手牌建議與 EV。
6. **⚠️ L6 AI「零詐唬」與說明落差**：
   - `tpt-ai.js` 檔頭宣稱 `balanced bluff/value play`，但 L6 實作（第 246 行）加注條件寫死 `pRaw >= 0.62`，盲打或看牌皆無任何純詐唬或半詐唬頻率，這也解釋了為何 `AUDIT_REPORT.md` 中 `L6 vs L5` 僅勝 `+2.2 BB/100`。

### 2.3 操作方式、任務流程與介面配置合理且最佳化了嗎？
- **端到端主流程診斷（「打開 → 看牌／下注 → 結算 → 分享／下一手」）**：
  - **開局（1 秒可用）**：首屏零遮罩直接發好 4 人桌第一手，做得極好。
  - **下注重複佔位（手機版）**：手機 `.self-zone` 下方依序塞了「自己狀態列 → 3 張牌＋`See Cards`＋倍率小字 → 主動作列 3 顆鍵 → 特規動作列 2 顆鍵（`Sideshow` / `Show`）→ 4 顆快捷列 `.mobile-quick-bar`（含 `◎ Eval`）→ 4 顆底部分頁 `.mobile-tabs`（也含 `Eval`）」。這導致兩個問題：
    1. `.mobile-quick-bar` 與 `.mobile-tabs` 緊貼在一起，`◎ Eval` 按鈕在 40px 距離內出現兩次，手指極易混淆。
    2. `Sideshow` 與 `Show` 在一局前 80% 時間都處於 `disabled` 灰掉狀態，卻永久佔據一整排 42px 高度，擠壓牌桌與對手座位區空間。
  - **危險鍵無防呆**：`#resetScoreBtn`（在 `#paneSide` 的 `Chips & Stats` 標題旁）一按即刻清空本地累積戰績，沒有二次確認也沒有 Toast 復原。
  - **題庫流程斷鏈**：進入題庫後，`#puzzleBanner` 只有 `Hint` 鈕，沒有「重試本題」或「下一題」按鈕；打完按結算卡 `Next Hand` 會直接退出題庫回到一般牌局。
  - **桌機鍵盤流貧乏**：`keydown` 監聽只有 `?` 鍵，沒有為高頻桌機操作提供快捷鍵（如 `S` 看牌、`F` 棄牌、`C` 跟注、`R` 加注、`Z` 悔棋）。

### 2.4 KISS 了嗎？最簡了嗎？
- **5 秒直覺度不足處**：
  - `#modeDialog` 變成「什麼都往裡面塞的雜物抽屜」：遊玩模式、桌人數、座位設定、AI 協助權限、P2P 連線、4 套流派預設、5 個下拉規則、4 個複選開關，最後還**重複放了一組與 `#helpDialog` 完全一樣的桌布與四色牌外觀設定**（`#feltSelect`、`#fourColorToggle`）。
  - 頂部 `.table-meta-bar` 常駐顯示 `TP Classic`、`#1`、`10 / 20`、`MAX 1280`、`Virtual chips only` 五個膠囊，視覺雜訊偏多。
  - 「工程師腔」殘留：`SRA 257-bit`、`SRA Sealed`、`Pot Limit (×Boot)`、`EvBlindCall` 等術語對一般撲克玩家過於生硬，應該翻譯成「加密暗牌鎖定中」「單局封頂 1280」「悶牌 vs 看牌期望差」。

### 2.5 有更好的做法嗎？
1. **情境化精簡動作列**：把 `Sideshow` 與 `Show` 設為「條件式或動態併列」——當局中完全不可能發生 `Sideshow`（例如 2 人局或無人看牌）或不可能 `Show`（3 人以上）時，只顯示當前階段真正會出現的按鈕，或將 `Sideshow` 與 `Show` 合併為同一位置隨人數切換（≥3 人顯示「比牌（對象名）」、2 人顯示「開牌」），立刻省下一整排垂直空間！
2. **移除手機版重複的 `.mobile-quick-bar` 評估鍵**：既然底部 4 分頁已經有「評估」，快捷列可改放「題庫（Puzzle）」或乾脆只保留「悔棋 / 重開 / 模式」3 顆，消滅雙重評估入口。
3. **重整 `#modeDialog` 與「？」職責邊界**：把「桌布與四色牌」集中留在「？」；把 P2P 獨立成清晰的「建房（直接進桌顯示房號與 QR）／輸入房號加入（獨立按鈕關閉視窗）」，徹底消滅「按了加入又按套用被踢去開新房」的結構性陷阱。

---

## 3. 六大評審犀利點評

- 🎨 **美學與視覺總監**：暖紙配松綠桌布與純 SVG 鎖頭暗牌很有無印高質感，但桌機與手機主牌桌同時塞滿了 5 個元數據膠囊、雙排動作鈕與 2 排底部控制列，呼吸感被壓扁；建議收掉常駐 `MAX 1280` 膠囊與重複外觀設定。
- 🖐️ **互動／流程與介面合理性審查員**：`#modeDialog` 裡按 `Join` 不關視窗、按底部 `Apply & Start` 卻覆蓋重開 Host 房是必修大雷；另外比牌（Sideshow）勝出或敗北後對手 3 張牌完全沒在牌桌呈現，強制人去翻記牌表反查，斷了牌桌爽感。
- ✂️ **80/20 減法極簡師**：手機畫面下方 45% 全是按鈕，光「Eval」就在 40px 內出現兩顆，且 `Sideshow` 和 `Show` 永遠不可能同時啟用卻佔了兩顆寬鈕；把「比牌（≥3 人）／開牌（2 人）」合為單一情境按鈕，就能砍掉整排冗餘。
- 🚀 **病毒傳播與分享顧問**：10 題經典殘局（像「2-3-5 吃掉 AAA 豹子」）其實是最強社群鉤子，但現在被藏進「紀錄」分頁的迷你按鈕裡，新用戶根本不知道有題庫；結算畫面若能一鍵產生「把這手牌變成考題／回放連結分享」，傳播率會翻倍。
- 😈 **魔鬼代言人**：別被測試報告的 `0px overflow` 沖昏頭——你們在多語系 App 裡留下了整排英文硬編碼（`Hands / Wins / BOOT / CHAAL / SS WIN / Play`），中文玩家打開記分板還是看英文；而且 L6 天花板 AI 寫死 `pRaw >= 0.62` 才加注、詐唬率是 0%，高手只要看它加注就蓋牌就能無腦剝削。
- 🎯 **領域／目標族群專家**：Blind 半注與雙流派（IN 順>花、A-2-3 第二大 vs ZJH 花>順、A-2-3 最小、2-3-5 吃豹子）規則考據非常精準，但炸金花強制比牌（`forced`）多人在場時不能自選比牌對象、只能悶頭點預設上家，會讓真實炸金花玩家覺得卡手。

*(觀點衝突標註：美學總監與極簡師強烈要求把手機底部按鈕與狀態膠囊大幅縮編騰出牌桌呼吸感；而領域專家強調炸金花多人在場比牌需能指定對象、且比牌完需短暫亮出對方 3 張牌。解法不在二選一，而是「**合併 Sideshow/Show 為單一情境鍵**＋**點比牌且有≥2對象時才彈出微型對象選單**＋**比牌結果用輕量 Toast/中央橫幅亮出對方 3 張牌 3 秒**」，既省常駐版面又滿足領域深度。)*

---

## 4. 🏆 Top 3 最該改的高槓桿升級建議

1. **【投入小 × 爽度極高】修補 `#modeDialog` P2P 流程衝突＋比牌亮牌回饋**
   - **哪裡改**：`app.js` 的 `#createRoomBtn`、`#joinRoomBtn`、`#spectateBtn`、`#applyModeBtn`，以及 `performAction` / `#sideshowBanner`。
   - **怎麼改**：
     - P2P 區按「建立房間／加入／觀戰」成功發起連線後直接關閉 `#modeDialog` 並切換到牌桌，且當 `draftMode === 'p2p'` 時隱藏或將 `#applyModeBtn` 改為僅關閉視窗，徹底杜絕誤觸覆蓋房間。
     - 當 `sideshow` 或 `sideshow_accept` 發生時，在 `#sideshowBanner`（或暫時浮層）用 `PokerCards.renderCardSVG` 亮出對手剛公開的 3 張牌 3 秒並寫明「你勝出／你出局」，不必切去記牌頁瞎猜；炸金花 `forced` 若有 ≥2 位可比牌對象，按鈕顯示目標名稱或彈出 2 秒可選座位清單。
2. **【投入小 × 爽度高】清理手機重複入口＋情境合併 `Sideshow / Show` 動作列**
   - **哪裡改**：`index.html` 的 `#betSpecialRow`、`.mobile-quick-bar`，`style.css` 的手機版樣式，以及 `app.js` 的 `renderActionButtons`。
   - **怎麼改**：
     - 把永遠不可能同時發生的 `Sideshow`（≥3 人）與 `Show`（2 人）合併成單一動態位置（或隨人數切換顯示，不可用時僅維持單顆提示），直接為手機省下一排高度或騰給更寬敞的手牌與座位區。
     - 把 `.mobile-quick-bar` 中與底部分頁重複的 `#mEvalBtn` 換成直達題庫的「🎯 題庫」，既消滅重複鍵，又讓高價值 10 題題庫從首頁一鍵可達。
3. **【投入小 × 質感躍升】消滅硬編碼英文＋移除冗餘外觀欄位與危險鍵防呆**
   - **哪裡改**：`app.js` 的 `renderScoreboard`、`formatLastAction`、`renderSeatConfig`、`renderPuzzleList`、`renderResult`、`renderEval`、`#resetScoreBtn`，以及 `index.html` 的 `#modeDialog`。
   - **怎麼改**：
     - 將 `'Hands / Wins / Net / Best'`、`'BOOT / BLIND / CHAAL / PACK / SS WIN'`、`'Human / AI Lv.'`、`'Play'`、`'killed by 235'` 全部接回多語系字典，並把 `SRA 257-bit` 改為白話標示（如「加密暗牌」）。
     - 移除 `#modeDialog` 最底部的重複外觀區（統一收在「？」內），並為 `#resetScoreBtn` 加上一次點擊確認（或二次點擊確認防誤觸），同時修正 `renderEval` 在 `hero.folded` 時停止顯示無意義建議。

---

## 5. 💎 最值得保留、千萬別改壞的原亮點

1. **雙流派精準核心引擎（`tpt-core.js`）與 `2-3-5` 循環剋制仲裁**：精確處理印度制（順>花、`A-2-3` 第二大、自願比牌）與炸金花制（花>順、`A-2-3` 最小、強制比牌、異花 `2-3-5` 吃豹子且同場先淘汰豹子避免非遞移死結），連 Muflis 與 AK47 邊界都全數過關，是本專案最硬核的護城河。
2. **「非己回合隨時翻開看牌」與防偷窺遮罩守衛**：`legalActions` 允許在非自己回合隨時按下「翻開看牌」切換狀態（貼近真實牌桌節奏），搭配 `renderHand` 優先同步 Pass & Play 遮罩並遮蔽記牌標記，安全與手感兼顧。
3. **手機 6 人桌 0px 水平溢出網格（`.seats-layer.count-5`）**：在 `390×844` 窄螢幕下把 5 位對手自動切換為 3 欄緊湊網格配 25×35px 精簡版 SVG 牌，完全不重疊、不撐爆捲軸，是撲克家族少見的高完成度 RWD 處理。

---

## 6. 📋 給開發窗口的討論起手式（精準改版指令）

> 請針對 `teen-patti` 執行一次「UX 收斂與多語系補齊」小改版（不動 `tpt-core.js` 核心計分邏輯）：
> 1. **修正 `#modeDialog` P2P 衝突**：點擊 `#createRoomBtn` / `#joinRoomBtn` / `#spectateBtn` 建立或加入後即同步關閉對話框；當 `draftMode === 'p2p'` 時將底部 `#applyModeBtn` 改為關閉或禁用，避免覆蓋剛加入的房間。
> 2. **補齊比牌視覺回饋與目標選擇**：比牌（`sideshow` / `sideshow_accept`）結束若牌局未終止，在 `#sideshowBanner` 或暫時浮層亮出對方 3 張 SVG 牌與勝負結果；按鈕顯示目標玩家名稱（如 `比牌 AI 2 (20)`），若炸金花有多位可比對象則提供選單。
> 3. **手機動作區減肥與題庫曝光**：檢視將 `Sideshow`／`Show` 依存活人數動態呈現（或合併單鍵），並把 `.mobile-quick-bar` 與底部分頁重複的 `#mEvalBtn` 替換為直達「10 題題庫」入口；在 `#puzzleBanner` 補上「重試本題」鈕。
> 4. **清掉硬編碼英文與防呆細節**：把 `renderScoreboard`、`formatLastAction`、`renderSeatConfig`、`renderPuzzleList`、`renderResult`、`renderEval` 的英文寫死字串接回 `locales.js`；移除 `#modeDialog` 重複的「外觀」區塊（保留在 `?` 內）；`#resetScoreBtn` 加防誤觸確認；`renderEval` 在 `hero.folded` 時顯示已棄牌狀態；匯入紀錄後同步 `seatConfigs` 與 `rules`；為 L6 AI 加入適量平衡詐唬與對戰測試驗證。
