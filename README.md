# ZOMBIE 1990 — HD-2D × Low-Poly 末日生存原型

結合《歧路旅人》（HD-2D 光影景深與點陣質感）與《殭屍毀滅工程》（Project Zomboid 視野遮擋、搜刮、流血、門窗互動）的純前端 3D 原型，直接部署於 GitHub Pages 遊玩。

## 專案文件 (`docs/`)
- [系統架構文件 (`docs/architecture.md`)](docs/architecture.md)：紀錄技術棧、模組職責、Blender `.glb` 資產管線、狀態流程與渲染設計。
- [地圖與 3D 編輯器架構 (`docs/map-and-editor-architecture.md`)](docs/map-and-editor-architecture.md)：紀錄 `96x96` 城鎮 JSON 格式、雙層智慧切面牆、DDA 射線視線與內建 3D 建築編輯器工作流。
- [效能優化紀錄 (`docs/performance-optimization.md`)](docs/performance-optimization.md)：紀錄從 ~20 FPS 優化至高幀率的瓶頸診斷與六大優化實作。

## 核心特色
- **即時載入進度與主畫面／暫停選單**：非阻塞分段載入提示、實機街景背景主畫面、遊戲中隨時按 `ESC` 暫停與調整 **畫質等級（低/中/高）、畫面亮度、移軸景深、天色時段、音效與主音量**（自動記憶於 `localStorage`）。
- **Blender 3D 骨骼動畫與低模載具**：透過 Headless Blender 產製單一網格色票合併（1 Draw Call）角色與 1990 復古轎車／街頭道具。
- **PZ 生存機制切片**：滑鼠瞄準即時投影手電筒、扇形視野與牆壁遮擋、走入室內屋頂自動切面淡出、開關門、搜刮補給、噪音引怪與流血包紮。

## 操作說明
- `WASD` / 方向鍵：移動
- `Shift`：衝刺（消耗體力、產生較大噪音）
- `C`：切換潛行（降低噪音與被發現距離）
- `滑鼠`：瞄準方向與手電筒
- `左鍵`：生鏽鐵撬揮擊
- `空白鍵`：推開前方殭屍
- `E`：開關門 / 搜刮容器
- `F`：開關手電筒
- `1` / `2`：使用止血繃帶 / 吃豆子罐頭
- `T`：即時切換天色（黃昏 / 深夜 / 霧晨）
- `ESC`：開啟／關閉暫停主選單與遊戲設定
- `滾輪`：縮放視角

## 本地開發
```bash
npm install
npm run dev
```
