# International Draughts Grandmaster (`draughts-master`) — Project Knowledge

## 🎯 願景、憲法與真人原話
- 三版對齊全系列之「特級大師版（GPL-3.0）」：L1–L5 沿用校準輕量版，L6 與 `◎ 評估` 全火力跑 **Scan 3.1 WASM** 世界冠軍級引擎，滿版 10×10 棋盤。

## 💡 給人看的技術真相與決策依據
- `vendor/scan/scan_normal.wasm`（230 KB）＋ `scan_normal.wasm.js`（133 KB）＋ `scan_normal.data`（8.55 MB，含 `/data/eval` 與 `/data/bb/2/*`、`/data/bb/3/*` 殘局庫）直接以 Emscripten Web Worker 執行標準 Scan Hub 協定（`hub` → `init` → `pos pos=<51-char>` → `level move-time=...` → `go think`）。
- `offline.html` 不將 8.55 MB 權重檔轉 Base64 硬塞進單檔，而是於 `file://` 環境自動退回 `DraughtsLiteAI` 保持秒開可用；線上與 PWA 模式則完整跑 Scan 3.1 WASM。

## ⭐ 核心決策與踩坑解法
- `index.html` 的 `#levelSelect` 採 `<optgroup>` 清楚區隔 `L1–L5 輕量秒回` 與 `L6 特級大師（Scan 3.1）`（符合 R120）。
- `tools/verify.mjs` 授權檢查對齊 GPL-3.0（`GNU GENERAL PUBLIC LICENSE`）。

## 📥 近期收件區
- 初版 `v001` 建置中，待硬防線、實機 Scan 3.1 WASM 驗證與獨立唯讀評審團 2.1 驗收完成後補錄最終分數。
