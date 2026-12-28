# 國際跳棋特級大師 (International Draughts Grandmaster)

對標人類世界冠軍天花板的 **10×10 FMJD 國際跳棋特級大師版（GPL-3.0）**，搭載電腦奧林匹亞冠軍級 **Scan 3.1 WASM** 引擎（內含 8.55 MB 棋形評估權重與 2–3 子殘局庫）。

## 核心特色

- **世界冠軍級 Scan 3.1 WASM 引擎**：
  - `Lv.1–Lv.5` 採用經 `calibrate-levels.mjs` 校準的純 JS 輕量引擎，秒回零等待。
  - `Lv.6 特級大師` 與 `◎ 評估` 透過 Web Worker 執行 **Scan 3.1 WASM**（Hub 協定），提供深度 12+ 的世界冠軍級分析與即時後端標章（`Scan dXX`）。
- **滿版 10×10 FMJD 棋盤與完整棋類套件**：飛王、前後吃子、強制最多吃子、名局打譜（含猜著）、擺殘局、PDN/FEN 匯入匯出、賽後 3 大失誤覆盤、線上 P2P 4 碼開房＋8 人觀戰、護眼背景與 18 國語系。

## 授權

GNU General Public License v3.0 (GPL-3.0) — 包含 Scan 3.1 (Fabien Letouzey / RoepStoep `scan-wasm`)。
