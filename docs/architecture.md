# ZOMBIE 1990 — 遊戲系統架構文件

本文件紀錄 **ZOMBIE 1990** 的整體技術棧、模組職責、渲染管線、3D 美術資產產製流程與部署架構。本專案目標為在 **GitHub Pages 純前端靜態環境** 下，實現結合《歧路旅人》HD-2D 光影美學與《殭屍毀滅工程》（Project Zomboid）生存機制的末日沙盒遊戲。

---

## 1. 技術棧總覽

| 層級 | 採用技術 | 用途說明 |
| :--- | :--- | :--- |
| **建置與開發工具** | `Vite 6` + `TypeScript 5` | ES2022 模組打包、開發伺服器、相對路徑靜態輸出（`base: './'`） |
| **3D 渲染與後製** | `Three.js` + `EffectComposer` | 窄視角透視相機、即時動態光影、骨骼動畫（`AnimationMixer`）、自訂 GLSL 後製濾鏡 |
| **3D 資產與骨骼管線** | `Blender 4.0`（Headless Python `bpy`） | 程序化建模、色票貼圖（Palette UV）烘焙、網格合併與 NLA 骨骼動畫匯出 `.glb` |
| **UI 與選單系統** | 原生 HTML5 + CSS3 Overlay | 載入進度畫面、主選單／ESC 暫停選單、遊戲設定面板（`localStorage` 持久化）、生存 HUD |
| **音效引擎** | 原生 `Web Audio API` | 零外部音檔依賴的程序化合成音效（腳步、揮擊、推擊、開門、搜刮、殭屍低吼、主音量控制） |
| **自動化部署** | `GitHub Actions` (`deploy.yml`) | Push 至 `main` 分支時自動執行 `npm ci && npm run build` 並發佈至 GitHub Pages |

---

## 2. 目錄與模組結構

```text
zombie1990/
├── index.html                  # 網頁入口：載入畫面、主選單/設定面板、生存 HUD 與死亡結算層
├── vite.config.ts              # Vite 建置設定（支援 Top-level await 與 GitHub Pages 相對路徑）
├── src/
│   ├── main.ts                 # 系統進入點：載入流程、狀態機（載入/主選單/遊玩/暫停/編輯器/死亡）、渲染迴圈與設定
│   ├── mapData.ts              # 96x96 城鎮地圖 JSON 資料結構、房間/牆體建構 API 與預設 5 棟多房間建築街區
│   ├── editor.ts               # 內建網頁 3D 城鎮／建築編輯器：一鍵拉房間、地磚/門窗/載具擺放、復原堆疊與 JSON 匯出入
│   ├── world.ts                # 資料驅動 3D 世界引擎：動態 InstancedMesh 重建、相連屋頂自動切面、格點碰撞與 DDA 射線視線
│   ├── entities.ts             # 角色與 AI 邏輯：Player（移動/衝刺/潛行/近戰/生存數值）與 ZombieManager（感知/追逐/屍群分離）
│   ├── models.ts               # GLB 模型載入器：管理模型快取、SkeletonUtils 骨骼複製、共用不透明材質與受擊/淡出材質切換
│   ├── textures.ts             # 程序化像素貼圖生成器：1m 格點對齊之柏油路、人行道、棋盤磚、木地板、磚牆與室內壁紙貼圖
│   ├── shaders.ts              # 單通道整合型 HD-2D 後製 Shader（移軸景深 + ACES 色調映射 + sRGB + 1990 寫實冷暖調色）
│   ├── audio.ts                # Web Audio 程序化音效合成器與 Master Gain 音量控制
│   └── style.css               # 介面樣式：載入進度條、主畫面、3D 編輯器工具列與戰術生存 HUD
├── public/maps/
│   └── town1990.json           # 固定城鎮預設地圖資料檔（可由內建 3D 編輯器匯出覆蓋更新）
├── public/models/              # 供前端直接載入的輕量化執行期 3D 模型（.glb）
│   ├── survivor.glb            # 倖存者單一 SkinnedMesh + 5 組骨骼動作（Idle/Walk/Run/Attack/Shove）
│   ├── zombie.glb              # 殭屍單一 SkinnedMesh（內建 4 列服裝色票）+ 4 組骨骼動作（Idle/Walk/Attack/Die）
│   ├── sedan1990.glb           # 1990 復古轎車模型（車體烤漆 + 細節合併雙網格）
│   └── street_props.glb        # 街頭道具組（鈉氣路燈、工業垃圾子母車、燃燒油桶）
├── assets/blend/               # Blender 原始工程檔（.blend），方便後續手動精修模型與動畫
├── tools/blender/              # 無頭模式（Headless）Blender Python 自動建模與匯出腳本
│   ├── build_character.py      # 建立倖存者與殭屍骨架、錐形四肢、色票 UV 與關鍵影格動畫
│   ├── build_sedan.py          # 建立 1990 轎車切面車身與輪圈細節
│   └── build_props.py          # 建立路燈、垃圾桶與油桶道具
└── docs/                       # 專案技術文件
    ├── architecture.md         # 系統架構文件（本檔案）
    └── performance-optimization.md # 前端渲染與執行效能優化紀錄
```

---

## 3. 核心子系統設計

### 3.1 遊戲狀態與生命週期（Game State Flow）

```mermaid
stateDiagram-v2
    [*] --> Loading: 開啟網頁
    Loading --> MainMenu: 貼圖、GLB 模型與 town1990.json 載入完成
    MainMenu --> Playing: 點擊「開始遊戲」
    MainMenu --> Editor: 點擊「3D 城鎮／建築編輯器」
    Editor --> Playing: 點擊「立即試玩」直接載入自訂地圖
    Editor --> MainMenu: 按 ESC 或點擊「返回選單」
    MainMenu --> Settings: 點擊「遊戲設定」
    Settings --> MainMenu: 儲存並返回 / 按 ESC
    Playing --> PausedMenu: 按下 ESC 或點擊右上角選單
    PausedMenu --> Playing: 點擊「繼續遊戲」或再按 ESC
    PausedMenu --> Editor: 點擊「3D 城鎮／建築編輯器」即時修改地圖
    PausedMenu --> Settings: 點擊「遊戲設定」
    PausedMenu --> Playing: 點擊「重新開始」
    Playing --> GameOver: 角色 HP 歸零
    GameOver --> Playing: 點擊「重新開始這一夜」
    GameOver --> MainMenu: 返回主選單
```

* **非阻塞式載入體驗**：HTML 初始即渲染 `#loading-screen`，JavaScript 依序執行「渲染器初始化 → 程序化像素貼圖生成 → 非同步載入 4 個 `.glb` 模型並回報進度 → 建構街區與屍群」，各階段之間透過 `requestAnimationFrame` 讓出主執行緒重繪進度條，避免畫面凍結。
* **主選單背景實機預覽**：進入主選單或按 `ESC` 暫停時，遊戲邏輯（殭屍追擊、飢餓扣血、電池消耗）完全凍結，但 3D 渲染器持續繪製街區光影背景，讓玩家在調整「畫質、亮度、景深、天色」時能**即時預覽畫面變化**。

### 3.2 HD-2D × 復古低模混合渲染管線

1. **窄視角透視相機（`FOV = 26°`）**：兼顧《歧路旅人》微縮模型般的遠近立體感，以及《殭屍毀滅工程》看清四周屍群所需的俯角視野。
2. **像素材質與低多邊形 3D 融合**：
   * 地表與建築採用 `THREE.NearestFilter` 點陣貼圖並搭配 `bumpMap` 與 `roughnessMap`，在手電筒與路燈照射下呈現真實凹凸與潮濕反光。
   * 3D 角色與車輛採用 `NearestFilter` 色票貼圖（Palette UV），維持銳利像素色塊邊緣。
3. **後製管線（`EffectComposer`）**：
   * `RenderPass`（主場景與動態陰影）
   * `UnrealBloomPass`（路燈、火桶、霓虹招牌與車頭燈柔和泛光）
   * `HD2DPostShader`（5 點快速移軸景深模糊 + ACES Filmic 色調映射 + Linear-to-sRGB 轉換 + 1990 冷暗部/暖亮部調色 + 暗角與底片顆粒）

### 3.3 《殭屍毀滅工程》核心玩法機制

* **扇形視野與視線遮擋（Line of Sight）**：以 2D 射線對建築牆體 AABB 進行遮擋檢測（`world.hasLineOfSight`）。躲在牆後、屋內未開門處或玩家背後的殭屍會平滑淡出隱藏，轉角照過去才會現形。
* **室內自動切面（Roof & South-Wall Cutaway）**：當玩家進入超商或車庫座標範圍內，屋頂與南側遮擋牆面會自動淡出，離開後恢復實體外觀。
* **聲音感知與屍群 AI**：衝刺腳步、開關門、近戰揮擊與推擊都會產生不同半徑的噪音圈（`alertNoise`），吸引周圍殭屍進入 `investigate`（前往聲源調查）或 `chase`（直線追擊並保持個體分離）狀態。
* **生存資源循環**：包含生命（HP）、體力（Stamina）、飽食（Hunger）、手電筒電量（Battery）與抓傷流血（Bleeding）狀態，需探索建築與廢棄車輛搜刮止血繃帶、罐頭與電池。

---

## 4. 後續擴充方向建議

1. **區塊化大地圖（Chunk Streaming）與 IndexedDB 存檔**：將目前單一街區擴展為多區塊城鎮，結合 `Dexie.js` 儲存搜刮過的容器、門窗破壞與釘木板狀態。
2. **網格背包與紙娃娃武器切換**：將下方快捷列擴展為完整背包拖曳面板，並在角色 `forearm_R` 骨骼掛載點支援切換球棒、消防斧、手槍等武器模型。
3. **流場尋路（Flow Field Pathfinding）與 Web Worker**：當同場殭屍擴展至數百隻且建築格局更複雜時，將尋路計算移入背景執行緒確保主畫面恆定 60 FPS。
