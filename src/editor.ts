import * as THREE from 'three';
import {
  TownMap,
  MAP_SIZE,
  GroundType,
  WallType,
  PropType,
  CUSTOM_MAP_STORAGE_KEY,
  SerializedTownMap,
} from './mapData';
import { WorldState } from './world';
import { SoundEngine } from './audio';

export type EditorCategory = 'rooms' | 'ground' | 'walls' | 'props' | 'spawns';

export interface PaletteEntry {
  id: string;
  category: EditorCategory;
  label: string;
  hint: string;
  dragMode: 'brush' | 'rect' | 'single';
  rotatable?: boolean;
  applyTile?: (map: TownMap, gx: number, gz: number, rot: number) => void;
  applyRect?: (map: TownMap, x0: number, z0: number, x1: number, z1: number) => void;
}

export const EDITOR_PALETTE: PaletteEntry[] = [
  // 1. Rooms & Eraser (Fastest way to build houses & stores!)
  {
    id: 'room_brick',
    category: 'rooms',
    label: '一鍵拉「紅磚建築」',
    hint: '左鍵拖曳矩形：自動鋪設棋盤地磚＋紅磚四面牆＋自動屋頂',
    dragMode: 'rect',
    applyRect: (map, x0, z0, x1, z1) =>
      map.buildRoom(x0, z0, x1, z1, WallType.Brick, GroundType.TileFloor, true),
  },
  {
    id: 'room_plaster',
    category: 'rooms',
    label: '一鍵拉「水泥民宅」',
    hint: '左鍵拖曳矩形：自動鋪設木地板＋水泥粉刷牆＋自動屋頂',
    dragMode: 'rect',
    applyRect: (map, x0, z0, x1, z1) =>
      map.buildRoom(x0, z0, x1, z1, WallType.Plaster, GroundType.WoodFloor, true),
  },
  {
    id: 'room_wood',
    category: 'rooms',
    label: '一鍵拉「木屋/隔間」',
    hint: '左鍵拖曳矩形：自動鋪設木地板＋木隔間牆＋自動屋頂',
    dragMode: 'rect',
    applyRect: (map, x0, z0, x1, z1) =>
      map.buildRoom(x0, z0, x1, z1, WallType.Wood, GroundType.WoodFloor, true),
  },
  {
    id: 'eraser',
    category: 'rooms',
    label: '橡皮擦（清除物件/牆）',
    hint: '點擊或拖曳清除該格牆壁、門窗、家具、車輛、屋頂與殭屍點',
    dragMode: 'brush',
    applyTile: (map, gx, gz) => map.eraseAt(gx, gz),
  },
  {
    id: 'eraser_rect',
    category: 'rooms',
    label: '矩形推土機（區域清空）',
    hint: '拖曳矩形一次清空範圍內所有建築、道具與屋頂並還原草地',
    dragMode: 'rect',
    applyRect: (map, x0, z0, x1, z1) => {
      const minX = Math.max(0, Math.min(x0, x1));
      const maxX = Math.min(MAP_SIZE - 1, Math.max(x0, x1));
      const minZ = Math.max(0, Math.min(z0, z1));
      const maxZ = Math.min(MAP_SIZE - 1, Math.max(z0, z1));
      for (let z = minZ; z <= maxZ; z++) {
        for (let x = minX; x <= maxX; x++) {
          map.eraseAt(x, z);
          map.ground[map.idx(x, z)] = GroundType.Grass;
        }
      }
    },
  },

  // 2. Ground Tiles (Supports Rect Fill toggle or Brush)
  {
    id: 'ground_asphalt_rect',
    category: 'ground',
    label: '矩形鋪柏油馬路',
    hint: '拖曳矩形快速鋪設整條馬路或停車場',
    dragMode: 'rect',
    applyRect: (map, x0, z0, x1, z1) => map.fillGround(x0, z0, x1, z1, GroundType.Asphalt),
  },
  {
    id: 'ground_sidewalk_rect',
    category: 'ground',
    label: '矩形鋪人行道磚',
    hint: '拖曳矩形鋪設水泥人行道與廣場',
    dragMode: 'rect',
    applyRect: (map, x0, z0, x1, z1) => map.fillGround(x0, z0, x1, z1, GroundType.Sidewalk),
  },
  {
    id: 'ground_asphalt',
    category: 'ground',
    label: '柏油路（單格筆刷）',
    hint: '點擊或拖曳塗抹柏油路面',
    dragMode: 'brush',
    applyTile: (map, gx, gz) => {
      map.ground[map.idx(gx, gz)] = GroundType.Asphalt;
    },
  },
  {
    id: 'ground_line_h',
    category: 'ground',
    label: '橫向黃虛線馬路',
    hint: '東西向道路中央黃虛線',
    dragMode: 'brush',
    applyTile: (map, gx, gz) => {
      map.ground[map.idx(gx, gz)] = GroundType.AsphaltLineH;
    },
  },
  {
    id: 'ground_line_v',
    category: 'ground',
    label: '縱向黃虛線馬路',
    hint: '南北向道路中央黃虛線',
    dragMode: 'brush',
    applyTile: (map, gx, gz) => {
      map.ground[map.idx(gx, gz)] = GroundType.AsphaltLineV;
    },
  },
  {
    id: 'ground_wood',
    category: 'ground',
    label: '室內木地板（筆刷）',
    hint: '塗抹溫暖的 1990 木質地板',
    dragMode: 'brush',
    applyTile: (map, gx, gz) => {
      map.ground[map.idx(gx, gz)] = GroundType.WoodFloor;
    },
  },
  {
    id: 'ground_tile',
    category: 'ground',
    label: '超商棋盤磚（筆刷）',
    hint: '塗抹超商／警局／餐廳復古黑白格地磚',
    dragMode: 'brush',
    applyTile: (map, gx, gz) => {
      map.ground[map.idx(gx, gz)] = GroundType.TileFloor;
    },
  },
  {
    id: 'ground_grass',
    category: 'ground',
    label: '還原草地（筆刷）',
    hint: '將地面還原為自然草地',
    dragMode: 'brush',
    applyTile: (map, gx, gz) => {
      map.ground[map.idx(gx, gz)] = GroundType.Grass;
    },
  },

  // 3. Walls, Doors, Windows & Roof Zones
  {
    id: 'wall_door',
    category: 'walls',
    label: '木門（自動對齊牆面）',
    hint: '點在牆壁上直接開出一扇可開關的門（亦可按 R 手動轉向）',
    dragMode: 'single',
    rotatable: true,
    applyTile: (map, gx, gz, rot) => {
      const hasNeighbor =
        (map.inBounds(gx - 1, gz) && map.wall[map.idx(gx - 1, gz)] !== WallType.None) ||
        (map.inBounds(gx + 1, gz) && map.wall[map.idx(gx + 1, gz)] !== WallType.None) ||
        (map.inBounds(gx, gz - 1) && map.wall[map.idx(gx, gz - 1)] !== WallType.None) ||
        (map.inBounds(gx, gz + 1) && map.wall[map.idx(gx, gz + 1)] !== WallType.None);
      map.setWall(gx, gz, WallType.Door, hasNeighbor ? undefined : rot & 1);
    },
  },
  {
    id: 'wall_win_brick',
    category: 'walls',
    label: '紅磚玻璃窗',
    hint: '阻擋角色與殭屍通行，但手電筒光線與視野可穿透窗戶！',
    dragMode: 'single',
    rotatable: true,
    applyTile: (map, gx, gz) => map.setWall(gx, gz, WallType.WindowBrick),
  },
  {
    id: 'wall_win_plaster',
    category: 'walls',
    label: '水泥玻璃窗',
    hint: '適合民宅與車庫的透光玻璃窗',
    dragMode: 'single',
    rotatable: true,
    applyTile: (map, gx, gz) => map.setWall(gx, gz, WallType.WindowPlaster),
  },
  {
    id: 'wall_brick',
    category: 'walls',
    label: '紅磚外牆（筆刷）',
    hint: '拖曳繪製厚實的紅磚牆面',
    dragMode: 'brush',
    applyTile: (map, gx, gz) => map.setWall(gx, gz, WallType.Brick),
  },
  {
    id: 'wall_plaster',
    category: 'walls',
    label: '水泥粉刷牆（筆刷）',
    hint: '拖曳繪製車庫與民宅水泥牆',
    dragMode: 'brush',
    applyTile: (map, gx, gz) => map.setWall(gx, gz, WallType.Plaster),
  },
  {
    id: 'wall_wood',
    category: 'walls',
    label: '室內木隔間牆（筆刷）',
    hint: '在建築內部隔出臥室、廚房、走廊與儲藏室',
    dragMode: 'brush',
    applyTile: (map, gx, gz) => map.setWall(gx, gz, WallType.Wood),
  },
  {
    id: 'roof_paint',
    category: 'walls',
    label: '標記室內屋頂區（矩形）',
    hint: '標記為室內屋頂的相連區域，玩家走入時會自動隱藏屋頂與上層牆',
    dragMode: 'rect',
    applyRect: (map, x0, z0, x1, z1) => {
      const minX = Math.max(0, Math.min(x0, x1));
      const maxX = Math.min(MAP_SIZE - 1, Math.max(x0, x1));
      const minZ = Math.max(0, Math.min(z0, z1));
      const maxZ = Math.min(MAP_SIZE - 1, Math.max(z0, z1));
      for (let z = minZ; z <= maxZ; z++) {
        for (let x = minX; x <= maxX; x++) map.roofed[map.idx(x, z)] = 1;
      }
    },
  },

  // 4. Props, Loot Containers & Vehicles (Press R to Rotate!)
  {
    id: 'prop_shelf_food',
    category: 'props',
    label: '超商食品貨架 [R轉向]',
    hint: '遊戲中可按 E 搜刮出豆子罐頭與電池',
    dragMode: 'single',
    rotatable: true,
    applyTile: (map, gx, gz, rot) => map.placeProp(gx, gz, 'shelf_food', rot),
  },
  {
    id: 'prop_shelf_med',
    category: 'props',
    label: '醫藥補給櫃 [R轉向]',
    hint: '遊戲中可按 E 搜刮出止血繃帶與電池',
    dragMode: 'single',
    rotatable: true,
    applyTile: (map, gx, gz, rot) => map.placeProp(gx, gz, 'shelf_med', rot),
  },
  {
    id: 'prop_crate',
    category: 'props',
    label: '軍用/工具木箱 [R轉向]',
    hint: '綜合補給木箱（含繃帶、罐頭、電池）',
    dragMode: 'single',
    rotatable: true,
    applyTile: (map, gx, gz, rot) => map.placeProp(gx, gz, 'crate', rot),
  },
  {
    id: 'prop_sedan_blue',
    category: 'props',
    label: '1990 藍灰轎車 (亮車燈)',
    hint: '附帶真實車頭聚光燈，後車廂可搜刮（按 R 旋轉車頭方向）',
    dragMode: 'single',
    rotatable: true,
    applyTile: (map, gx, gz, rot) => map.placeProp(gx, gz, 'sedan_blue', rot),
  },
  {
    id: 'prop_sedan_red',
    category: 'props',
    label: '1990 暗紅轎車 [R轉向]',
    hint: '復古低多邊形轎車，可搜刮物資',
    dragMode: 'single',
    rotatable: true,
    applyTile: (map, gx, gz, rot) => map.placeProp(gx, gz, 'sedan_red', rot),
  },
  {
    id: 'prop_police_car',
    category: 'props',
    label: '1990 警用巡邏車 [R轉向]',
    hint: '車頂帶紅藍警示燈條，內含較豐富醫療與電池補給',
    dragMode: 'single',
    rotatable: true,
    applyTile: (map, gx, gz, rot) => map.placeProp(gx, gz, 'police_car', rot),
  },
  {
    id: 'prop_streetlamp',
    category: 'props',
    label: '鈉氣街道路燈 [R轉向]',
    hint: '提供溫暖的 1990 橘黃色街道照明',
    dragMode: 'single',
    rotatable: true,
    applyTile: (map, gx, gz, rot) => map.placeProp(gx, gz, 'streetlamp', rot),
  },
  {
    id: 'prop_burn_barrel',
    category: 'props',
    label: '燃燒油桶（動態火光）',
    hint: '產生閃爍營火暖光與上升火星粒子',
    dragMode: 'single',
    applyTile: (map, gx, gz, rot) => map.placeProp(gx, gz, 'burn_barrel', rot),
  },
  {
    id: 'prop_dumpster',
    category: 'props',
    label: '巷弄垃圾子母車 [R轉向]',
    hint: '大型掩體與巷弄環境細節',
    dragMode: 'single',
    rotatable: true,
    applyTile: (map, gx, gz, rot) => map.placeProp(gx, gz, 'dumpster', rot),
  },
  {
    id: 'prop_tree',
    category: 'props',
    label: '街區樹木（筆刷）',
    hint: '點擊或拖曳種植外圍樹林與庭院樹木',
    dragMode: 'brush',
    applyTile: (map, gx, gz) => map.placeProp(gx, gz, 'tree', 0),
  },

  // 5. Spawns
  {
    id: 'spawn_player',
    category: 'spawns',
    label: '設定「玩家出生點」',
    hint: '綠色光柱標記：點擊地圖任意位置設定開局與試玩起點',
    dragMode: 'single',
    applyTile: (map, gx, gz) => {
      map.playerSpawn = { gx, gz };
    },
  },
  {
    id: 'spawn_zombie',
    category: 'spawns',
    label: '放置「殭屍出生點」',
    hint: '紅色圓盤標記：可在街道、暗巷或房間內配置屍群分佈',
    dragMode: 'single',
    applyTile: (map, gx, gz) => {
      const exists = map.zombieSpawns.some((z) => z.gx === gx && z.gz === gz);
      if (!exists) {
        map.zombieSpawns.push({ gx, gz });
      }
    },
  },
];

export class TownEditor {
  public active = false;
  public hideRoofs = true;
  public workLightOn = true;
  public currentRotation = 0; // 0..3
  public selectedEntry: PaletteEntry = EDITOR_PALETTE[0];
  public camTarget = new THREE.Vector3(0, 0, 2);
  public camZoom = 1.35;

  private gridHelper: THREE.GridHelper;
  private cursorBox: THREE.Mesh;
  private cursorOutline: THREE.LineSegments;
  private rotIndicator: THREE.Mesh;
  private workHemiLight: THREE.HemisphereLight;

  private raycaster = new THREE.Raycaster();
  private groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private hitPoint = new THREE.Vector3();
  private mouseNdc = new THREE.Vector2();

  private hoveredTile: { gx: number; gz: number } | null = null;
  private isPainting = false;
  private isPanning = false;
  private lastPanMouse = new THREE.Vector2();
  private dragStartTile: { gx: number; gz: number } | null = null;
  private lastPaintedTileKey = '';

  private undoStack: TownMap[] = [];
  private activeCategory: EditorCategory = 'rooms';

  // UI Elements
  private overlayEl = document.getElementById('editor-overlay')!;
  private catTabsEl = document.getElementById('editor-cat-tabs')!;
  private paletteListEl = document.getElementById('editor-palette-list')!;
  private hintTextEl = document.getElementById('editor-tool-hint')!;
  private statusCoordsEl = document.getElementById('editor-coords')!;
  private btnHideRoofs = document.getElementById('btn-ed-roofs')!;
  private btnWorkLight = document.getElementById('btn-ed-light')!;
  private btnRotate = document.getElementById('btn-ed-rotate')!;
  private btnUndo = document.getElementById('btn-ed-undo')!;
  private fileInput = document.getElementById('editor-file-input') as HTMLInputElement;

  constructor(
    private scene: THREE.Scene,
    private camera: THREE.PerspectiveCamera,
    private canvas: HTMLElement,
    private world: WorldState,
    private sound: SoundEngine,
    private defaultMap: TownMap,
    private onShowToast: (msg: string) => void,
    private onTestPlay: () => void,
    private onExitToMenu: () => void
  ) {
    // 96x96 Subtle Construction Grid
    this.gridHelper = new THREE.GridHelper(MAP_SIZE, MAP_SIZE, 0x6f8299, 0x2e3744);
    this.gridHelper.position.set(0, 0.03, 0);
    (this.gridHelper.material as THREE.Material).transparent = true;
    (this.gridHelper.material as THREE.Material).opacity = 0.36;
    this.gridHelper.visible = false;
    this.scene.add(this.gridHelper);

    // 3D Tile Selection / Rectangle Preview Box
    const boxGeo = new THREE.BoxGeometry(1, 0.25, 1);
    const boxMat = new THREE.MeshBasicMaterial({
      color: 0xf0c469,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
    });
    this.cursorBox = new THREE.Mesh(boxGeo, boxMat);
    this.cursorBox.visible = false;
    this.scene.add(this.cursorBox);

    const edges = new THREE.EdgesGeometry(boxGeo);
    this.cursorOutline = new THREE.LineSegments(
      edges,
      new THREE.LineBasicMaterial({ color: 0xffe094 })
    );
    this.cursorBox.add(this.cursorOutline);

    // Rotation Forward Arrow on Cursor
    const arrowGeo = new THREE.ConeGeometry(0.22, 0.5, 4);
    arrowGeo.rotateX(-Math.PI / 2); // Point toward -Z (rot=0 front)
    this.rotIndicator = new THREE.Mesh(
      arrowGeo,
      new THREE.MeshBasicMaterial({ color: 0x56e39f })
    );
    this.rotIndicator.position.set(0, 0.45, 0);
    this.rotIndicator.visible = false;
    this.scene.add(this.rotIndicator);

    // Optional Bright Construction Light so dark corners are easy to edit
    this.workHemiLight = new THREE.HemisphereLight(0xdce8f5, 0x565a62, 1.35);
    this.workHemiLight.visible = false;
    this.scene.add(this.workHemiLight);

    this.initUI();
    this.initPointerEvents();
  }

  public enter(map: TownMap) {
    this.active = true;
    this.overlayEl.classList.remove('hidden');
    this.gridHelper.visible = true;
    this.workHemiLight.visible = this.workLightOn;
    this.camTarget.set(
      map.gridToWorldX(map.playerSpawn.gx),
      0,
      map.gridToWorldZ(map.playerSpawn.gz)
    );
    this.world.rebuild(map, { editorMode: true, hideRoofs: this.hideRoofs });
    this.syncToolbarButtons();
    this.renderPalette();
  }

  public exit() {
    this.active = false;
    this.isPainting = false;
    this.isPanning = false;
    this.dragStartTile = null;
    this.overlayEl.classList.add('hidden');
    this.gridHelper.visible = false;
    this.cursorBox.visible = false;
    this.rotIndicator.visible = false;
    this.workHemiLight.visible = false;
  }

  private pushUndoSnapshot() {
    this.undoStack.push(this.world.map.clone());
    if (this.undoStack.length > 25) {
      this.undoStack.shift();
    }
    this.syncToolbarButtons();
  }

  public undo() {
    const prev = this.undoStack.pop();
    if (!prev) {
      this.onShowToast('沒有可復原的上一步動作');
      return;
    }
    this.world.map.copyFrom(prev);
    this.world.rebuild(this.world.map, { editorMode: true, hideRoofs: this.hideRoofs });
    this.saveDraftToLocalStorage();
    this.sound.playClick();
    this.syncToolbarButtons();
    this.onShowToast('已復原上一步變更');
  }

  public saveDraftToLocalStorage() {
    try {
      localStorage.setItem(CUSTOM_MAP_STORAGE_KEY, JSON.stringify(this.world.map.toJSON()));
    } catch {
      // Ignore quota issues
    }
  }

  private syncToolbarButtons() {
    this.btnHideRoofs.textContent = `屋頂透視 [H]: ${this.hideRoofs ? '隱藏屋頂' : '顯示屋頂'}`;
    this.btnHideRoofs.classList.toggle('active', this.hideRoofs);

    this.btnWorkLight.textContent = `施工照明 [L]: ${this.workLightOn ? '開' : '實機夜景'}`;
    this.btnWorkLight.classList.toggle('active', this.workLightOn);

    const deg = this.currentRotation * 90;
    this.btnRotate.textContent = `旋轉方向 [R]: ${deg}°`;
    this.btnUndo.textContent = `復原 (${this.undoStack.length})`;
  }

  private renderPalette() {
    this.catTabsEl.querySelectorAll('.ed-tab').forEach((el) => {
      const btn = el as HTMLElement;
      btn.classList.toggle('active', btn.dataset.cat === this.activeCategory);
    });

    this.paletteListEl.innerHTML = '';
    const items = EDITOR_PALETTE.filter((p) => p.category === this.activeCategory);
    for (const item of items) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ed-item-btn' + (this.selectedEntry.id === item.id ? ' active' : '');
      const modeBadge =
        item.dragMode === 'rect' ? '矩形' : item.dragMode === 'brush' ? '筆刷' : '單點';
      btn.innerHTML = `<span class="ed-item-name">${item.label}</span><span class="ed-item-tag">${modeBadge}</span>`;
      btn.addEventListener('click', () => {
        this.selectedEntry = item;
        this.hintTextEl.textContent = item.hint;
        this.sound.playClick();
        this.renderPalette();
      });
      this.paletteListEl.appendChild(btn);
    }
    this.hintTextEl.textContent = this.selectedEntry.hint;
  }

  private initUI() {
    this.catTabsEl.addEventListener('click', (e) => {
      const tab = (e.target as HTMLElement).closest('.ed-tab') as HTMLElement | null;
      if (!tab || !tab.dataset.cat) return;
      this.activeCategory = tab.dataset.cat as EditorCategory;
      if (!EDITOR_PALETTE.some((p) => p.category === this.activeCategory && p.id === this.selectedEntry.id)) {
        const first = EDITOR_PALETTE.find((p) => p.category === this.activeCategory);
        if (first) this.selectedEntry = first;
      }
      this.sound.playClick();
      this.renderPalette();
    });

    this.btnHideRoofs.addEventListener('click', () => this.toggleRoofs());
    this.btnWorkLight.addEventListener('click', () => this.toggleWorkLight());
    this.btnRotate.addEventListener('click', () => this.rotateSelection());
    this.btnUndo.addEventListener('click', () => this.undo());

    document.getElementById('btn-ed-play')!.addEventListener('click', () => {
      this.saveDraftToLocalStorage();
      this.sound.playClick();
      this.onTestPlay();
    });

    document.getElementById('btn-ed-save')!.addEventListener('click', () => {
      this.saveDraftToLocalStorage();
      this.sound.playLoot();
      this.onShowToast('地圖已儲存至瀏覽器本地記憶！開始遊戲即會自動套用');
    });

    document.getElementById('btn-ed-export')!.addEventListener('click', () => {
      const jsonStr = JSON.stringify(this.world.map.toJSON(), null, 2);
      const blob = new Blob([jsonStr], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'town1990.json';
      a.click();
      URL.revokeObjectURL(url);
      this.sound.playLoot();
      this.onShowToast('已匯出 town1990.json（可放入 public/maps/ 作為預設小鎮）');
    });

    document.getElementById('btn-ed-import')!.addEventListener('click', () => {
      this.fileInput.click();
    });

    this.fileInput.addEventListener('change', async () => {
      const file = this.fileInput.files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        const parsed = JSON.parse(text) as SerializedTownMap;
        const imported = TownMap.fromJSON(parsed);
        this.pushUndoSnapshot();
        this.world.map.copyFrom(imported);
        this.world.rebuild(this.world.map, { editorMode: true, hideRoofs: this.hideRoofs });
        this.saveDraftToLocalStorage();
        this.sound.playLoot();
        this.onShowToast(`成功匯入地圖：${imported.name}`);
      } catch {
        this.onShowToast('匯入失敗：JSON 檔案格式不符');
      }
      this.fileInput.value = '';
    });

    document.getElementById('btn-ed-reset')!.addEventListener('click', () => {
      if (!window.confirm('確定要將地圖重置回官方預設的 1990 街區小鎮嗎？（可使用復原按鈕退回）')) {
        return;
      }
      this.pushUndoSnapshot();
      this.world.map.copyFrom(this.defaultMap);
      localStorage.removeItem(CUSTOM_MAP_STORAGE_KEY);
      this.world.rebuild(this.world.map, { editorMode: true, hideRoofs: this.hideRoofs });
      this.sound.playClick();
      this.onShowToast('已重置回官方預設 1990 小鎮');
    });

    document.getElementById('btn-ed-exit')!.addEventListener('click', () => {
      this.saveDraftToLocalStorage();
      this.sound.playClick();
      this.onExitToMenu();
    });
  }

  public toggleRoofs() {
    this.hideRoofs = !this.hideRoofs;
    this.world.setEditorRoofHidden(this.hideRoofs);
    this.sound.playClick();
    this.syncToolbarButtons();
  }

  public toggleWorkLight() {
    this.workLightOn = !this.workLightOn;
    this.workHemiLight.visible = this.active && this.workLightOn;
    this.sound.playClick();
    this.syncToolbarButtons();
  }

  public rotateSelection() {
    this.currentRotation = (this.currentRotation + 1) & 3;
    this.sound.playClick();
    this.syncToolbarButtons();
  }

  private updateHoveredTile(clientX: number, clientY: number) {
    this.mouseNdc.x = (clientX / window.innerWidth) * 2 - 1;
    this.mouseNdc.y = -(clientY / window.innerHeight) * 2 + 1;
    this.raycaster.setFromCamera(this.mouseNdc, this.camera);
    if (this.raycaster.ray.intersectPlane(this.groundPlane, this.hitPoint)) {
      const gx = this.world.map.worldToGridX(this.hitPoint.x);
      const gz = this.world.map.worldToGridZ(this.hitPoint.z);
      if (this.world.map.inBounds(gx, gz)) {
        this.hoveredTile = { gx, gz };
        return;
      }
    }
    this.hoveredTile = null;
  }

  private applySingleOrBrushAt(gx: number, gz: number) {
    const key = `${gx},${gz}`;
    if (this.lastPaintedTileKey === key) return;
    this.lastPaintedTileKey = key;

    if (this.selectedEntry.applyTile) {
      this.selectedEntry.applyTile(this.world.map, gx, gz, this.currentRotation);
      this.world.rebuild(this.world.map, { editorMode: true, hideRoofs: this.hideRoofs });
    }
  }

  private initPointerEvents() {
    this.canvas.addEventListener('contextmenu', (e) => {
      if (this.active) e.preventDefault();
    });

    this.canvas.addEventListener('mousedown', (e) => {
      if (!this.active) return;
      this.sound.unlock();

      // Right-click or Middle-click pans the camera!
      if (e.button === 2 || e.button === 1) {
        this.isPanning = true;
        this.lastPanMouse.set(e.clientX, e.clientY);
        return;
      }

      if (e.button === 0) {
        this.updateHoveredTile(e.clientX, e.clientY);
        if (!this.hoveredTile) return;

        this.pushUndoSnapshot();
        this.isPainting = true;
        this.lastPaintedTileKey = '';

        if (this.selectedEntry.dragMode === 'rect') {
          this.dragStartTile = { ...this.hoveredTile };
        } else {
          this.applySingleOrBrushAt(this.hoveredTile.gx, this.hoveredTile.gz);
          this.sound.playClick();
          if (this.selectedEntry.dragMode === 'single') {
            this.isPainting = false;
            this.saveDraftToLocalStorage();
          }
        }
      }
    });

    window.addEventListener('mousemove', (e) => {
      if (!this.active) return;

      if (this.isPanning) {
        const dx = e.clientX - this.lastPanMouse.x;
        const dy = e.clientY - this.lastPanMouse.y;
        this.lastPanMouse.set(e.clientX, e.clientY);
        const panScale = 0.032 * this.camZoom;
        const half = MAP_SIZE / 2 - 2;
        this.camTarget.x = THREE.MathUtils.clamp(this.camTarget.x - dx * panScale, -half, half);
        this.camTarget.z = THREE.MathUtils.clamp(this.camTarget.z - dy * panScale, -half, half);
        return;
      }

      this.updateHoveredTile(e.clientX, e.clientY);
      if (this.isPainting && this.hoveredTile && this.selectedEntry.dragMode === 'brush') {
        this.applySingleOrBrushAt(this.hoveredTile.gx, this.hoveredTile.gz);
      }
    });

    window.addEventListener('mouseup', (e) => {
      if (!this.active) return;

      if (e.button === 2 || e.button === 1) {
        this.isPanning = false;
        return;
      }

      if (e.button === 0 && this.isPainting) {
        if (this.selectedEntry.dragMode === 'rect' && this.dragStartTile && this.hoveredTile) {
          this.selectedEntry.applyRect?.(
            this.world.map,
            this.dragStartTile.gx,
            this.dragStartTile.gz,
            this.hoveredTile.gx,
            this.hoveredTile.gz
          );
          this.world.rebuild(this.world.map, { editorMode: true, hideRoofs: this.hideRoofs });
          this.sound.playDoor();
        }
        this.isPainting = false;
        this.dragStartTile = null;
        this.saveDraftToLocalStorage();
      }
    });

    window.addEventListener(
      'wheel',
      (e) => {
        if (!this.active) return;
        // Don't zoom map if scrolling inside the left palette panel
        if ((e.target as HTMLElement).closest('.ed-sidebar')) return;
        this.camZoom = THREE.MathUtils.clamp(this.camZoom + e.deltaY * 0.0012, 0.48, 2.85);
      },
      { passive: true }
    );
  }

  public handleKeyDown(e: KeyboardEvent): boolean {
    if (!this.active) return false;
    if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ') {
      e.preventDefault();
      this.undo();
      return true;
    }
    if (e.code === 'KeyR') {
      this.rotateSelection();
      return true;
    }
    if (e.code === 'KeyH') {
      this.toggleRoofs();
      return true;
    }
    if (e.code === 'KeyL') {
      this.toggleWorkLight();
      return true;
    }
    if (e.code === 'KeyG') {
      this.gridHelper.visible = !this.gridHelper.visible;
      return true;
    }
    return false;
  }

  public update(dt: number, elapsed: number, heldKeys: Set<string>) {
    if (!this.active) return;

    // WASD / Arrow camera pan
    const panSpeed = 22 * this.camZoom * dt;
    const half = MAP_SIZE / 2 - 2;
    if (heldKeys.has('KeyW') || heldKeys.has('ArrowUp')) this.camTarget.z -= panSpeed;
    if (heldKeys.has('KeyS') || heldKeys.has('ArrowDown')) this.camTarget.z += panSpeed;
    if (heldKeys.has('KeyA') || heldKeys.has('ArrowLeft')) this.camTarget.x -= panSpeed;
    if (heldKeys.has('KeyD') || heldKeys.has('ArrowRight')) this.camTarget.x += panSpeed;
    this.camTarget.x = THREE.MathUtils.clamp(this.camTarget.x, -half, half);
    this.camTarget.z = THREE.MathUtils.clamp(this.camTarget.z, -half, half);

    // Position camera above target
    this.camera.position.set(
      this.camTarget.x,
      22.0 * this.camZoom,
      this.camTarget.z + 17.5 * this.camZoom
    );
    this.camera.lookAt(this.camTarget.x, 0.4, this.camTarget.z);

    // Update 3D Cursor & Drag Rectangle Preview
    if (this.hoveredTile) {
      this.cursorBox.visible = true;
      const map = this.world.map;

      if (this.isPainting && this.selectedEntry.dragMode === 'rect' && this.dragStartTile) {
        const minX = Math.min(this.dragStartTile.gx, this.hoveredTile.gx);
        const maxX = Math.max(this.dragStartTile.gx, this.hoveredTile.gx);
        const minZ = Math.min(this.dragStartTile.gz, this.hoveredTile.gz);
        const maxZ = Math.max(this.dragStartTile.gz, this.hoveredTile.gz);
        const w = maxX - minX + 1;
        const d = maxZ - minZ + 1;
        const cx = ( map.gridToWorldX(minX) + map.gridToWorldX(maxX) ) * 0.5;
        const cz = ( map.gridToWorldZ(minZ) + map.gridToWorldZ(maxZ) ) * 0.5;

        const previewH = this.selectedEntry.category === 'rooms' ? 3.2 : 0.25;
        this.cursorBox.scale.set(w, previewH / 0.25, d);
        this.cursorBox.position.set(cx, previewH * 0.5, cz);
        this.rotIndicator.visible = false;
        this.statusCoordsEl.textContent = `格點 (${this.hoveredTile.gx}, ${this.hoveredTile.gz}) · 選取範圍: ${w}m × ${d}m`;
      } else {
        const wx = map.gridToWorldX(this.hoveredTile.gx);
        const wz = map.gridToWorldZ(this.hoveredTile.gz);
        this.cursorBox.scale.set(1, 1, 1);
        this.cursorBox.position.set(wx, 0.14, wz);

        if (this.selectedEntry.rotatable) {
          this.rotIndicator.visible = true;
          const rotY = this.currentRotation * (Math.PI / 2);
          this.rotIndicator.rotation.y = rotY;
          this.rotIndicator.position.set(
            wx - Math.sin(rotY) * 0.42,
            0.55 + Math.sin(elapsed * 5) * 0.05,
            wz - Math.cos(rotY) * 0.42
          );
        } else {
          this.rotIndicator.visible = false;
        }
        this.statusCoordsEl.textContent = `格點 (${this.hoveredTile.gx}, ${this.hoveredTile.gz}) · 世界座標 (${wx.toFixed(0)}, ${wz.toFixed(0)})`;
      }
    } else {
      this.cursorBox.visible = false;
      this.rotIndicator.visible = false;
    }

    this.world.update(dt, elapsed, this.camTarget);
  }
}
