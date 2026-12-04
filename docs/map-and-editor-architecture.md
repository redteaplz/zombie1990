# ZOMBIE 1990 — 地圖系統與內建 3D 編輯器架構文件

本文件專門紀錄 **ZOMBIE 1990** 的固定城鎮地圖資料結構（`TownMap` / `town1990.json`）、資料驅動 3D 場景重建引擎（`src/world.ts`），以及內建網頁 3D 城鎮／建築編輯器（`src/editor.ts`）的完整設計與運作機制。

---

## 1. 設計目標與核心理念

為了在 **GitHub Pages 純前端靜態環境** 中實現類似《殭屍毀滅工程》（Project Zomboid）手工精心規劃的固定大城鎮地圖，地圖系統採用以下四項核心設計：

1. **100% 資料驅動（Data-Driven）**：程式碼不寫死任何建築或街道座標，所有地形、牆體、門窗、屋頂、搜刮容器、車輛與屍群出生點皆由 `public/maps/town1990.json`（或瀏覽器本地草稿）驅動。
2. **所見即所得（In-Browser 3D Editor）**：直接在遊戲內整合 3D 建築與城鎮編輯器，免安裝外部軟體即可一鍵拉房間、開門窗、擺放載具與路燈，並支援「一鍵切換實機試玩」。
3. **《模擬市民 / PZ》雙層智慧切面建築**：透過演算法自動識別相連的室內屋頂區域，玩家走入任何自建房屋時自動隱藏屋頂與上層牆體，保留矮牆輪廓避免室內視角遮擋。
4. **毫秒級重建與恆定高幀率**：結合平鋪 `Uint8Array` 記憶體結構、`THREE.InstancedMesh` 批次渲染與 2D 格點 DDA 射線演算法，編輯器塗抹重建耗時小於 `2ms`，遊玩時維持極低 Draw Calls。

---

## 2. 座標與格點系統（Grid & World Coordinates）

相關實作位於 `src/mapData.ts`：

* **最小格點單位（Tile）**：`1 格 = 1 公尺 × 1 公尺`（符合人物碰撞半徑、標準門寬與走廊比例）。
* **目前城鎮尺寸（`MAP_SIZE`）**：`96 × 96` 格（總計 `9,216` 格，涵蓋 `96m × 96m = 9,216 平方公尺`）。
* **格點座標 `(gx, gz)` 範圍**：`0 <= gx < 96`、`0 <= gz < 96`。
* **Three.js 世界座標 `(wx, wz)` 範圍**：`-48.0m ~ +48.0m`（地圖中心對齊世界原點 `(0, 0)`）：
  * **格點轉世界中心座標**：
    * `wx = gx - 48 + 0.5`
    * `wz = gz - 48 + 0.5`
  * **世界座標轉格點索引**：
    * `gx = Math.floor(wx + 48)`
    * `gz = Math.floor(wz + 48)`
    * 一維陣列索引：`idx = gz * 96 + gx`

---

## 3. 地圖 JSON 儲存格式（`SerializedTownMap`）

地圖檔案存放於 `public/maps/town1990.json`。為了兼顧 **檔案輕量化（96×96 全城鎮僅約 45 KB）** 與 **Git 文字可讀性**，四層格點資料皆編碼為「96 行 × 96 字元」的字串陣列（`string[]`）：

```json
{
  "version": 1,
  "name": "Rosewood 1990 District",
  "size": 96,
  "ground": ["000041111400...", "...共 96 行"],
  "wall":   ["000000000000...", "...共 96 行"],
  "wallRot":["000000000000...", "...共 96 行"],
  "roofed": ["000000000000...", "...共 96 行"],
  "props": [
    { "gx": 43, "gz": 52, "type": "sedan_blue", "rot": 1 },
    { "gx": 29, "gz": 35, "type": "shelf_food", "rot": 0 }
  ],
  "playerSpawn": { "gx": 48, "gz": 54 },
  "zombieSpawns": [
    { "gx": 36, "gz": 49 },
    { "gx": 30, "gz": 36 }
  ]
}
```

### 3.1 圖層代碼對照表

| 圖層欄位 | 數值代碼 | 對應列舉 / 意義 | 渲染與物理行為 |
| :--- | :---: | :--- | :--- |
| **`ground`** | `0` | `Grass`（草地） | 由底層連續草地平面呈現 |
| | `1` | `Asphalt`（柏油馬路） | 1m 潮濕柏油路面 `InstancedMesh` |
| | `2` / `3` | `AsphaltLineH` / `V` | 東西向／南北向黃色中央虛線柏油路 |
| | `4` | `Sidewalk`（水泥人行道） | 微凸起 `0.10m` 之立體水泥磚方塊 |
| | `5` | `WoodFloor`（室內木地板） | 溫暖木紋拼接室內地板 |
| | `6` | `TileFloor`（棋盤地磚） | 1990 超商／警局復古雙色棋盤地磚 |
| **`wall`** | `0` | `None`（無牆體） | 可自由通行、視線暢通 |
| | `1` | `Brick`（紅磚外牆） | 帶凹凸法線貼圖；阻擋移動與視線 |
| | `2` | `Plaster`（水泥粉刷牆） | 民宅／車庫水泥牆；阻擋移動與視線 |
| | `3` | `Wood`（室內木隔間牆） | 壁紙＋木護牆板隔間；阻擋移動與視線 |
| | `4` | `Door`（可開關木門） | 建立獨立旋轉軸心 `DoorObject`；關門時阻擋移動與視線，按 `E` 開門後放行 |
| | `5` / `6` | `WindowBrick` / `Plaster` | 半高窗台＋半透明玻璃窗；**阻擋角色與殭屍通行，但允許手電筒光線與視野穿透** |
| **`wallRot`** | `0` / `1` | 牆門窗朝向 | `0` = 東西向（橫向）、`1` = 南北向（縱向） |
| **`roofed`** | `0` / `1` | 室內屋頂標記 | `1` 代表室內有屋頂覆蓋，供 Flood-Fill 自動歸納建築切面群組 |

### 3.2 物件與載具清單（`PropType`）

* **可搜刮容器**：`shelf_food`（食品貨架）、`shelf_med`（醫藥櫃）、`crate`（補給木箱）。
* **可搜刮 1990 載具**：`sedan_blue`（附車頭聚光燈）、`sedan_red`、`sedan_olive`、`police_car`（附紅藍車頂警示燈條與高價值補給）。
* **光源與環境道具**：`streetlamp`（鈉氣路燈＋動態暖光 `PointLight`）、`burn_barrel`（燃燒油桶＋火光閃爍＋上升火星粒子）、`dumpster`（垃圾子母車）、`tree`（實例化雙層樹木）。

---

## 4. 3D 世界建構與物理／視線引擎（`src/world.ts`）

```mermaid
flowchart TD
    Map["TownMap (96x96 Uint8Array + Props)"] --> BFS["Flood-Fill 相連屋頂分群 (buildingIdGrid)"]
    BFS --> StaticBatch["全域靜態 InstancedMesh (道路/地板/戶外牆/0.92m 矮牆基座/窗玻璃/樹木)"]
    BFS --> CutawayBatch["每棟建築獨立切面群組 (屋頂 + 0.92m~3.3m 上層牆)"]
    Map --> DynamicObjs["互動門軸 DoorObject + 可搜刮容器 LootContainer + 點光源上限控管"]
    Map --> Grids["物理阻擋網格 solidGrid + 視線遮擋網格 sightBlockGrid"]
```

### 4.1 Flood-Fill 自動建築分群與雙層切面牆
1. 每次載入或編輯地圖時，`computeBuildingZones()` 會對所有 `roofed === 1` 的格點執行廣度優先搜尋（BFS），將相連的室內格點自動編為同一個 `buildingId`（無論是矩形、L 型還是包含多個臥室／走廊的複雜民宅）。
2. 屬於建築內部的牆體會自動拆分為上下兩層：
   * **下層永久矮牆基座（`0m ~ 0.92m`）**：併入全域不透明 `InstancedMesh`，永遠保留在畫面上。
   * **上層切面牆（`0.92m ~ 3.30m`）＋ 屋頂板（`3.42m`）**：依 `buildingId` 打包成該建築專屬的半透明控制群組。
3. 當玩家踏入某棟建築的任一室內格點時，該棟建築的屋頂與所有上層隔間牆會同步平滑淡出，讓玩家能清楚看見走廊、房間門與躲在角落的殭屍，同時仍保有 `0.92m` 的房間牆線輪廓。

### 4.2 雙網格分離碰撞與 2D DDA 射線視線
* **`solidGrid`（移動阻擋）** 與 **`sightBlockGrid`（視線阻擋）** 各自獨立為 `Uint8Array(9216)`：
  * **實體牆與關上的門**：`solidGrid = 1`、`sightBlockGrid = 1`。
  * **打開的門**：動態更新為 `solidGrid = 0`、`sightBlockGrid = 0`。
  * **玻璃窗**：`solidGrid = 1`（人與殭屍過不去，未來可擴充破窗翻越）、`sightBlockGrid = 0`（手電筒與視野可看進屋內）。
* **碰撞解算（`resolveCircleCollision`）**：只需檢查角色腳下周圍 `3×3` 格點與鄰近道具碰撞框，時間複雜度為 `O(1)`。
* **視線檢測（`hasLineOfSight`）**：採用 **2D Grid DDA（Amanatides & Woo 格點步進演算法）**，沿射線逐格查表 `sightBlockGrid`，比傳統逐一檢測數百個牆壁矩形快上數倍。

---

## 5. 內建網頁 3D 城鎮／建築編輯器（`src/editor.ts`）

### 5.1 編輯器操作模式
* **一鍵拉房間（`dragMode: 'rect'`）**：拖曳出 `W × D` 矩形後放開，自動執行 `map.buildRoom()`——一次完成「鋪設室內地板 ＋ 四周外牆自動轉向 ＋ 標記 `roofed = 1` 屋頂區」。在既有建築內再拉小矩形或用「室內木隔間牆」即可隔出多房間格局。
* **連續筆刷（`dragMode: 'brush'`）**：按住左鍵拖曳連續鋪路、砌牆、種樹或用橡皮擦清除。
* **單點旋轉擺放（`dragMode: 'single'`）**：支援按 **`R`** 切換 `0° / 90° / 180° / 270°` 四方向（游標上方顯示綠色朝向箭頭），用於擺放轎車、警車、路燈、貨架與門窗。

### 5.2 儲存與正式地圖發佈流程

```mermaid
sequenceDiagram
    participant Designer as 開發者 / 玩家
    participant Editor as 內建 3D 編輯器
    participant LS as 瀏覽器 localStorage
    participant Repo as public/maps/town1990.json

    Designer->>Editor: 拉框蓋房、鋪路、擺放載具與殭屍點
    Editor->>LS: 自動寫入草稿 (zombie1990_custom_map_v1)
    Designer->>Editor: 點擊「▶ 立即試玩」
    Editor->>Designer: 立即於玩家出生點載入實機生存測試
    Designer->>Editor: 確認定稿後點擊「匯出 JSON」
    Editor->>Designer: 下載 town1990.json
    Designer->>Repo: 覆蓋 public/maps/town1990.json 並 git push
```

1. **日常設計與測試**：所有修改都會即時自動存入瀏覽器 `localStorage`，並支援 `Ctrl + Z`（最多 25 步快照復原）；隨時點右上角 **`▶ 立即試玩`** 就能立刻進場測試動線與屍群難度。
2. **發佈為預設官方城鎮**：點擊編輯器上方 **`匯出 JSON`** 下載 `town1990.json`，放入專案 `public/maps/town1990.json` 提交至 GitHub，所有打開 GitHub Pages 的玩家就會直接玩到最新設計的城鎮。

---

## 6. 後續擴充演進路線

當未來城鎮規模需要從目前的 `96m × 96m` 進一步擴大至 **`512m × 512m` 以上的完整肯塔基州小鎮** 時，現有架構可直接平滑升級：
1. **多區塊地圖分片（Chunked Map JSON）**：將單一 `TownMap` 拆為 `chunks/chunk_x_z.json`，只載入玩家周圍 `3×3` 區塊。
2. **窗戶互動深化**：在 `WallType.Window*` 上掛載互動狀態（開關窗、鐵撬破窗聲響引怪、按 `E` 翻窗進入、消耗木板釘死窗戶）。
3. **二樓建築支援**：將 `ground / wall` 擴展為 `floors: FloorLayer[]`（`level 0` 與 `level 1`），搭配樓梯格點切換角色高度 `y` 與二樓切面隱藏。
