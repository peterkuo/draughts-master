# 國際跳棋特級大師 (`draughts-master`) — Workspace Guide

- **授權**：**GNU GPL-3.0**（搭載 Fabien Letouzey 之世界冠軍級 **Scan 3.1 WASM** 引擎與 8.55 MB 棋形評估權重＋2/3 子殘局庫）。
- **分層架構（對齊 R120）**：
  - `L1–L5`：承繼已校準之 `lite-ai.js`（純 JS 零冷啟動秒回）。
  - `L6 特級大師` 與 `◎ 評估`：於背景 Web Worker 執行 `vendor/scan/scan_normal.wasm.js` + `scan_normal.wasm` + `scan_normal.data`（Scan Hub 協定），並於狀態列即時顯示 `Scan dXX` 後端標章；`file://` 單檔離線時優雅退回 `lite-ai.js`。
- **驗收命令**：
  - `node tools/offline.mjs`
  - `node --test tools/verify.mjs tests/draughts-master.test.mjs`
  - `node ../webapp-kit/tools/test-profile.mjs . --require-confirmed`
  - `node ../webapp-kit/tools/stability-lint.mjs . --strict`
  - `node ../webapp-kit/tools/stability-smoke.mjs .`
