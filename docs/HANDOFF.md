# International Draughts Grandmaster (`draughts-master`) — Handoff

- **目前版本**：`v001`（GPL-3.0，Scan 3.1 WASM + 8.55 MB 權重與 2/3 子殘局庫）
- **狀態**：**已完成本機建置、全套硬防線驗收與獨立評審團 2.1（95/100 PASS，0 P0 / 0 P1），待 GH 發布員單線建倉與發布**
- **實測引擎驗證**：Chrome 實機跑通真 Scan 3.1 WASM（`Scan d19`，~450ms），Lv.1–5 由校準純 JS `DraughtsLiteAI` 零冷啟動負責，Lv.6 與 `◎ 評估` 由 Scan 3.1 WASM 負責（`file://` 自動降級 `DraughtsLiteAI`）
- **硬防線**：`offline.mjs` PASS、`verify.mjs`（19/19）+ `tests/draughts-master.test.mjs` PASS、`test-profile` PASS、`stability-lint --strict` 0 error / 0 warn、`stability-smoke` 8/8 PASS
- **本機預覽指令**：`node C:\projects\webApp\draughts-master\tools\preview.mjs`

## 2026-12-29 多語增量（v002）

修正網址語言優先和輪次、級別、評估選單用詞。依 R234 r2 核對 18 語入口、德語與阿語切換及已存偏好，已重建 offline.html。verify、嚴格 lint、smoke 通過。由 v001 升至 v002。僅複驗此變動及直接影響，未重評整款。

## 2026-12-29　R236 單庫驗證

以 10×10 國際跳棋規則、50 格記譜及目前 API 驗證 12 個變異、P2P 重播與非法著手。僅調整開發工具與測試，交付內容與版號不變。

## v003 回歸檢查

切桌時撤銷單人 AI，防止舊局干預新局。R252 檢查局面與控制權，保留正常單人回合。
