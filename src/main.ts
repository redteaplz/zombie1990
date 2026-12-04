import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { createProceduralTextures } from './textures';
import { loadModelAssets } from './models';
import { HD2DPostShader } from './shaders';
import { loadInitialTownMap } from './mapData';
import { buildWorld, DoorObject, LootContainer } from './world';
import { Player, ZombieManager } from './entities';
import { SoundEngine } from './audio';
import { TownEditor } from './editor';

type QualityLevel = 'low' | 'medium' | 'high';
type GameState = 'loading' | 'menu' | 'playing' | 'paused' | 'editor' | 'gameover';

interface GameSettings {
  quality: QualityLevel;
  brightness: number; // 60 - 165 (%)
  tiltShift: boolean;
  presetIndex: number; // 0: 黃昏, 1: 深夜, 2: 霧晨
  soundEnabled: boolean;
  volume: number; // 0 - 100 (%)
}

const DEFAULT_SETTINGS: GameSettings = {
  quality: 'medium',
  brightness: 100,
  tiltShift: true,
  presetIndex: 0,
  soundEnabled: true,
  volume: 80,
};

const SETTINGS_STORAGE_KEY = 'zombie1990_settings_v1';

function loadSavedSettings(): GameSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<GameSettings>;
    return {
      quality:
        parsed.quality === 'low' || parsed.quality === 'medium' || parsed.quality === 'high'
          ? parsed.quality
          : DEFAULT_SETTINGS.quality,
      brightness:
        typeof parsed.brightness === 'number'
          ? THREE.MathUtils.clamp(parsed.brightness, 60, 165)
          : DEFAULT_SETTINGS.brightness,
      tiltShift: typeof parsed.tiltShift === 'boolean' ? parsed.tiltShift : DEFAULT_SETTINGS.tiltShift,
      presetIndex:
        typeof parsed.presetIndex === 'number' && parsed.presetIndex >= 0 && parsed.presetIndex <= 2
          ? parsed.presetIndex
          : DEFAULT_SETTINGS.presetIndex,
      soundEnabled:
        typeof parsed.soundEnabled === 'boolean' ? parsed.soundEnabled : DEFAULT_SETTINGS.soundEnabled,
      volume:
        typeof parsed.volume === 'number'
          ? THREE.MathUtils.clamp(parsed.volume, 0, 100)
          : DEFAULT_SETTINGS.volume,
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

function saveSettings(s: GameSettings) {
  try {
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(s));
  } catch {
    // Ignore storage quota errors
  }
}

interface LightingPreset {
  name: string;
  skyColor: number;
  fogNear: number;
  fogFar: number;
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  dirColor: number;
  dirIntensity: number;
  dirPos: [number, number, number];
  exposure: number;
  warmth: number;
  saturation: number;
}

const LIGHTING_PRESETS: LightingPreset[] = [
  {
    name: '黃昏',
    skyColor: 0x2f252b,
    fogNear: 34,
    fogFar: 86,
    hemiSky: 0xd99b76,
    hemiGround: 0x3b353e,
    hemiIntensity: 1.05,
    dirColor: 0xffb37a,
    dirIntensity: 1.85,
    dirPos: [-22, 16, 10],
    exposure: 1.18,
    warmth: 0.06,
    saturation: 0.88,
  },
  {
    name: '深夜',
    skyColor: 0x131a28,
    fogNear: 30,
    fogFar: 78,
    hemiSky: 0x5c75a6,
    hemiGround: 0x262834,
    hemiIntensity: 0.88,
    dirColor: 0x9cb8e8,
    dirIntensity: 1.05,
    dirPos: [-16, 26, -12],
    exposure: 1.12,
    warmth: 0.02,
    saturation: 0.82,
  },
  {
    name: '霧晨',
    skyColor: 0x4b5661,
    fogNear: 28,
    fogFar: 72,
    hemiSky: 0xc2d0dc,
    hemiGround: 0x464a46,
    hemiIntensity: 1.25,
    dirColor: 0xe6eff5,
    dirIntensity: 1.45,
    dirPos: [18, 22, -14],
    exposure: 1.15,
    warmth: -0.02,
    saturation: 0.74,
  },
];

const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

// DOM References — Loading & Menus
const root = document.getElementById('game-root')!;
const loadingScreen = document.getElementById('loading-screen')!;
const loadingBarFill = document.getElementById('loading-bar-fill')!;
const loadingStatus = document.getElementById('loading-status')!;
const loadingPercent = document.getElementById('loading-percent')!;

const mainMenuOverlay = document.getElementById('main-menu-overlay')!;
const menuHomeView = document.getElementById('menu-home-view')!;
const menuSettingsView = document.getElementById('menu-settings-view')!;
const menuKicker = document.getElementById('menu-kicker')!;
const btnMenuStart = document.getElementById('btn-menu-start')!;
const btnMenuEditor = document.getElementById('btn-menu-editor')!;
const btnMenuSettings = document.getElementById('btn-menu-settings')!;
const btnMenuRestart = document.getElementById('btn-menu-restart')!;

// Settings DOM
const segQuality = document.getElementById('seg-quality')!;
const sliderBrightness = document.getElementById('slider-brightness') as HTMLInputElement;
const valSettingBrightness = document.getElementById('val-setting-brightness')!;
const btnSettingTilt = document.getElementById('btn-setting-tilt')!;
const segTime = document.getElementById('seg-time')!;
const btnSettingSound = document.getElementById('btn-setting-sound')!;
const sliderVolume = document.getElementById('slider-volume') as HTMLInputElement;
const valSettingVolume = document.getElementById('val-setting-volume')!;
const btnSettingReset = document.getElementById('btn-setting-reset')!;
const btnSettingBack = document.getElementById('btn-setting-back')!;

// HUD DOM
const hudTopLeft = document.getElementById('hud-top-left')!;
const hudTopRight = document.getElementById('hud-top-right')!;
const hudBottom = document.getElementById('hud-bottom')!;
const barHp = document.getElementById('bar-hp')!;
const valHp = document.getElementById('val-hp')!;
const barStamina = document.getElementById('bar-stamina')!;
const valStamina = document.getElementById('val-stamina')!;
const barHunger = document.getElementById('bar-hunger')!;
const valHunger = document.getElementById('val-hunger')!;
const barBattery = document.getElementById('bar-battery')!;
const valBattery = document.getElementById('val-battery')!;
const badgeStance = document.getElementById('badge-stance')!;
const badgeBleed = document.getElementById('badge-bleed')!;
const badgeIndoor = document.getElementById('badge-indoor')!;
const valKills = document.getElementById('val-kills')!;
const valZombies = document.getElementById('val-zombies')!;
const valFps = document.getElementById('val-fps')!;
const countBandage = document.getElementById('count-bandage')!;
const countFood = document.getElementById('count-food')!;
const stateFlashlight = document.getElementById('state-flashlight')!;
const slotFlashlight = document.getElementById('slot-flashlight')!;
const slotBandage = document.getElementById('slot-bandage')!;
const slotFood = document.getElementById('slot-food')!;
const interactPrompt = document.getElementById('interact-prompt')!;
const toastContainer = document.getElementById('toast-container')!;
const gameoverOverlay = document.getElementById('gameover-overlay')!;
const gameoverStats = document.getElementById('gameover-stats')!;
const btnTime = document.getElementById('btn-time')!;
const btnTilt = document.getElementById('btn-tilt')!;
const btnOpenMenu = document.getElementById('btn-open-menu')!;
const btnRestart = document.getElementById('btn-restart')!;
const btnGameoverMenu = document.getElementById('btn-gameover-menu')!;

function setLoadingProgress(pct: number, text: string) {
  const clamped = Math.round(THREE.MathUtils.clamp(pct, 0, 100));
  loadingBarFill.style.width = `${clamped}%`;
  loadingPercent.textContent = `${clamped}%`;
  loadingStatus.textContent = text;
}

function showToast(message: string) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = message;
  toastContainer.appendChild(el);
  setTimeout(() => el.remove(), 2650);
}

async function bootstrap() {
  const settings = loadSavedSettings();
  let gameState: GameState = 'loading';
  let hasStartedSession = false;

  setLoadingProgress(10, '正在初始化 WebGL 3D 渲染管線……');
  await nextFrame();

  const sound = new SoundEngine();
  sound.enabled = settings.soundEnabled;
  sound.setVolume(settings.volume / 100);

  // Renderer & Scene Setup
  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  root.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(26, window.innerWidth / window.innerHeight, 0.5, 160);
  let cameraZoom = 1.0;

  // Lighting
  const hemiLight = new THREE.HemisphereLight(0xd99b76, 0x3b353e, 1.05);
  scene.add(hemiLight);

  const dirLightOffset = new THREE.Vector3(-22, 16, 10);
  const dirLight = new THREE.DirectionalLight(0xffb37a, 1.85);
  dirLight.castShadow = true;
  dirLight.shadow.mapSize.set(1024, 1024);
  dirLight.shadow.camera.near = 2;
  dirLight.shadow.camera.far = 75;
  const shadowHalf = 21;
  dirLight.shadow.camera.left = -shadowHalf;
  dirLight.shadow.camera.right = shadowHalf;
  dirLight.shadow.camera.top = shadowHalf;
  dirLight.shadow.camera.bottom = -shadowHalf;
  dirLight.shadow.bias = -0.0012;
  scene.add(dirLight);
  scene.add(dirLight.target);

  // Post-processing Pipeline
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));

  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(Math.floor(window.innerWidth * 0.5), Math.floor(window.innerHeight * 0.5)),
    0.26,
    0.45,
    0.84
  );
  composer.addPass(bloomPass);

  const hd2dPass = new ShaderPass(HD2DPostShader);
  composer.addPass(hd2dPass);

  // Stage 2: Procedural Pixel Textures
  setLoadingProgress(24, '正在生成 1990 街區像素材質與法線貼圖……');
  await nextFrame();
  const textures = createProceduralTextures();

  // Stage 3: Blender GLB Models
  setLoadingProgress(34, '正在載入 3D 角色骨骼與載具模型 (0/4)……');
  await nextFrame();
  const models = await loadModelAssets((loaded, total, label) => {
    const pct = 34 + (loaded / total) * 44;
    setLoadingProgress(pct, `已載入 ${label} (${loaded}/${total})……`);
  });

  // Stage 4: Load Fixed Town JSON Map + Build 3D World & Editor
  setLoadingProgress(84, '正在讀取 1990 城鎮地圖資料 (town1990.json)……');
  await nextFrame();
  const { defaultMap, activeMap } = await loadInitialTownMap();

  setLoadingProgress(93, '正在建構城鎮街區、多房間建築與屍群 AI……');
  await nextFrame();
  const world = buildWorld(scene, textures, models, activeMap);
  const player = new Player(scene, models);
  player.reset(activeMap);
  const zombies = new ZombieManager(scene, models, activeMap);

  function getMaxDprForQuality(q: QualityLevel): number {
    if (q === 'low') return 1.0;
    if (q === 'medium') return 1.25;
    return 1.75;
  }

  function applyAllSettings() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const maxDpr = getMaxDprForQuality(settings.quality);
    const curDpr = Math.min(window.devicePixelRatio || 1, maxDpr);

    renderer.setPixelRatio(curDpr);
    renderer.setSize(w, h);
    composer.setPixelRatio(curDpr);
    composer.setSize(w, h);

    const enableShadows = settings.quality !== 'low';
    renderer.shadowMap.enabled = enableShadows;
    const desiredShadowType =
      settings.quality === 'high' ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
    if (renderer.shadowMap.type !== desiredShadowType) {
      renderer.shadowMap.type = desiredShadowType;
      scene.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.isMesh && mesh.material) {
          if (Array.isArray(mesh.material)) mesh.material.forEach((m) => (m.needsUpdate = true));
          else mesh.material.needsUpdate = true;
        }
      });
    }
    dirLight.castShadow = enableShadows;
    player.flashlight.castShadow =
      enableShadows && gameState !== 'editor' && player.flashlightOn && player.battery > 0;

    bloomPass.enabled = settings.quality !== 'low';
    const bloomScale = settings.quality === 'high' ? 1.0 : 0.5;
    bloomPass.resolution.set(Math.floor(w * bloomScale), Math.floor(h * bloomScale));

    hd2dPass.uniforms.uResolution.value.set(w * curDpr, h * curDpr);
    hd2dPass.uniforms.uTiltShiftStrength.value =
      settings.tiltShift && gameState !== 'editor' ? 1.0 : 0.0;

    const p = LIGHTING_PRESETS[settings.presetIndex];
    scene.background = new THREE.Color(p.skyColor);
    scene.fog = new THREE.Fog(p.skyColor, gameState === 'editor' ? 70 : p.fogNear, gameState === 'editor' ? 150 : p.fogFar);
    hemiLight.color.setHex(p.hemiSky);
    hemiLight.groundColor.setHex(p.hemiGround);
    hemiLight.intensity = p.hemiIntensity;
    dirLight.color.setHex(p.dirColor);
    dirLight.intensity = p.dirIntensity;
    dirLightOffset.set(p.dirPos[0], p.dirPos[1], p.dirPos[2]);
    hd2dPass.uniforms.uExposure.value = p.exposure * (settings.brightness / 100);
    hd2dPass.uniforms.uWarmth.value = p.warmth;
    hd2dPass.uniforms.uSaturation.value = p.saturation;

    sound.enabled = settings.soundEnabled;
    sound.setVolume(settings.volume / 100);

    btnTime.textContent = `時段: ${p.name}`;
    btnTilt.textContent = `景深: ${settings.tiltShift ? '開' : '關'}`;
    btnTilt.classList.toggle('active', settings.tiltShift);

    segQuality.querySelectorAll('.seg-btn').forEach((btn) => {
      const el = btn as HTMLElement;
      el.classList.toggle('active', el.dataset.quality === settings.quality);
    });

    sliderBrightness.value = `${settings.brightness}`;
    valSettingBrightness.textContent = `${settings.brightness}%`;

    btnSettingTilt.textContent = settings.tiltShift ? '開啟' : '關閉';
    btnSettingTilt.classList.toggle('active', settings.tiltShift);

    segTime.querySelectorAll('.seg-btn').forEach((btn) => {
      const el = btn as HTMLElement;
      el.classList.toggle('active', Number(el.dataset.preset) === settings.presetIndex);
    });

    btnSettingSound.textContent = settings.soundEnabled ? '開啟' : '靜音';
    btnSettingSound.classList.toggle('active', settings.soundEnabled);

    sliderVolume.value = `${settings.volume}`;
    valSettingVolume.textContent = `${settings.volume}%`;

    saveSettings(settings);
  }

  // Input & Session State
  const keys = new Set<string>();
  const mouseNdc = new THREE.Vector2(0, 0);
  const raycaster = new THREE.Raycaster();
  const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const aimPoint = new THREE.Vector3(0, 0, 0);

  let cameraShake = 0;
  let survivedSeconds = 0;
  let gameOverShown = false;

  function setHudVisible(vis: boolean) {
    hudTopLeft.classList.toggle('hidden', !vis);
    hudTopRight.classList.toggle('hidden', !vis);
    hudBottom.classList.toggle('hidden', !vis);
    if (!vis) interactPrompt.classList.add('hidden');
  }

  function showMenuHomeView() {
    menuSettingsView.classList.add('hidden');
    menuHomeView.classList.remove('hidden');
    if (hasStartedSession) {
      menuKicker.textContent = 'GAME PAUSED · 遊戲暫停';
      btnMenuStart.textContent = '繼續遊戲 (ESC)';
      btnMenuRestart.classList.remove('hidden');
    } else {
      menuKicker.textContent = 'AUTUMN 1990 · EXCLUSION ZONE';
      btnMenuStart.textContent = '開始遊戲';
      btnMenuRestart.classList.add('hidden');
    }
  }

  function enterEditorMode() {
    sound.unlock();
    sound.playClick();
    keys.clear();
    gameState = 'editor';
    mainMenuOverlay.classList.add('hidden');
    gameoverOverlay.classList.add('hidden');
    setHudVisible(false);
    player.setVisible(false);
    zombies.clear();
    editor.enter(activeMap);
    applyAllSettings();
    showToast('已進入 3D 城鎮編輯器！左鍵拉框蓋房，完成後點右上「▶ 立即試玩」');
  }

  function exitEditorToPlay() {
    editor.exit();
    world.rebuild(activeMap, { editorMode: false, hideRoofs: false });
    player.reset(activeMap);
    zombies.reset(activeMap);
    survivedSeconds = 0;
    gameOverShown = false;
    hasStartedSession = true;
    gameState = 'playing';
    mainMenuOverlay.classList.add('hidden');
    gameoverOverlay.classList.add('hidden');
    setHudVisible(true);
    camTarget.set(player.position.x, 0.7, player.position.z);
    applyAllSettings();
    showToast('已載入你的自訂城鎮！按 ESC 可隨時返回選單或繼續編輯');
  }

  function exitEditorToMenu() {
    editor.exit();
    hasStartedSession = false;
    world.rebuild(activeMap, { editorMode: false, hideRoofs: false });
    player.reset(activeMap);
    zombies.reset(activeMap);
    openPauseOrMainMenu(false);
    applyAllSettings();
  }

  const editor = new TownEditor(
    scene,
    camera,
    renderer.domElement,
    world,
    sound,
    defaultMap,
    showToast,
    exitEditorToPlay,
    exitEditorToMenu
  );

  function openPauseOrMainMenu(asPause: boolean) {
    keys.clear();
    gameState = asPause ? 'paused' : 'menu';
    setHudVisible(false);
    gameoverOverlay.classList.add('hidden');
    showMenuHomeView();
    mainMenuOverlay.classList.remove('hidden');
    applyAllSettings();
  }

  function startOrResumeGame() {
    sound.unlock();
    sound.playClick();
    const firstStart = !hasStartedSession;
    hasStartedSession = true;
    gameState = 'playing';
    mainMenuOverlay.classList.add('hidden');
    gameoverOverlay.classList.add('hidden');
    setHudVisible(true);
    player.setVisible(true);
    applyAllSettings();
    if (firstStart) {
      camTarget.set(player.position.x, 0.7, player.position.z);
      showToast('歡迎來到 1990 城鎮街區——探索超商、車庫、警局與民宅搜刮補給！');
    }
  }

  function resetSessionAndPlay() {
    sound.unlock();
    sound.playClick();
    world.rebuild(activeMap, { editorMode: false, hideRoofs: false });
    player.reset(activeMap);
    zombies.reset(activeMap);
    survivedSeconds = 0;
    gameOverShown = false;
    hasStartedSession = true;
    gameState = 'playing';
    mainMenuOverlay.classList.add('hidden');
    gameoverOverlay.classList.add('hidden');
    setHudVisible(true);
    camTarget.set(player.position.x, 0.7, player.position.z);
    applyAllSettings();
    showToast('1990 年的夜晚重新開始了……');
  }

  applyAllSettings();

  // Warm up initial render frame before hiding loading screen
  setLoadingProgress(100, '載入完成，正在進入主畫面……');
  composer.render();
  await nextFrame();

  gameState = 'menu';
  mainMenuOverlay.classList.remove('hidden');
  loadingScreen.classList.add('fade-out');
  setTimeout(() => loadingScreen.classList.add('hidden'), 480);

  // Gameplay Actions
  function useBandage() {
    if (gameState !== 'playing' || player.isDead) return;
    if (player.bandages <= 0) {
      showToast('沒有止血繃帶了！去超商、警局或民宅搜刮看看');
      return;
    }
    if (!player.bleeding && player.hp >= 99) {
      showToast('目前沒有受傷或流血');
      return;
    }
    player.bandages--;
    player.bleeding = false;
    player.hp = Math.min(100, player.hp + 32);
    sound.playLoot();
    showToast('包紮傷口完畢 (+32 HP)');
  }

  function eatFood() {
    if (gameState !== 'playing' || player.isDead) return;
    if (player.food <= 0) {
      showToast('沒有罐頭了！');
      return;
    }
    player.food--;
    player.hunger = Math.min(100, player.hunger + 40);
    player.stamina = Math.min(100, player.stamina + 25);
    sound.playLoot();
    showToast('吃了一罐豆子罐頭 (+40 飽食, +25 體力)');
  }

  function toggleFlashlight() {
    if (gameState !== 'playing' || player.isDead) return;
    player.flashlightOn = !player.flashlightOn;
    sound.playClick();
  }

  function findNearestInteractable():
    | { type: 'door'; obj: DoorObject }
    | { type: 'loot'; obj: LootContainer }
    | null {
    let bestDist = 2.4;
    let result: { type: 'door'; obj: DoorObject } | { type: 'loot'; obj: LootContainer } | null = null;

    for (const door of world.doors) {
      const d = player.position.distanceTo(door.worldPos);
      if (d < bestDist) {
        bestDist = d;
        result = { type: 'door', obj: door };
      }
    }
    for (const c of world.containers) {
      if (c.looted) continue;
      const d = player.position.distanceTo(c.worldPos);
      if (d < bestDist) {
        bestDist = d;
        result = { type: 'loot', obj: c };
      }
    }
    return result;
  }

  function triggerInteract() {
    if (gameState !== 'playing' || player.isDead) return;
    const target = findNearestInteractable();
    if (!target) return;

    if (target.type === 'door') {
      const door = target.obj;
      world.setDoorOpen(door, !door.isOpen);
      sound.playDoor();
      zombies.alertNoise(door.worldPos, 7.0);
    } else {
      const c = target.obj;
      c.looted = true;
      const found: string[] = [];
      if (c.contents.bandages > 0) {
        player.bandages += c.contents.bandages;
        found.push(`繃帶 x${c.contents.bandages}`);
      }
      if (c.contents.food > 0) {
        player.food += c.contents.food;
        found.push(`罐頭 x${c.contents.food}`);
      }
      if (c.contents.battery > 0) {
        player.battery = Math.min(100, player.battery + c.contents.battery * 35);
        found.push(`電池 (+${c.contents.battery * 35}%)`);
      }
      sound.playLoot();
      showToast(`搜刮「${c.label}」獲得：${found.join('、')}`);
    }
  }

  // Menu & Settings Event Listeners
  btnMenuStart.addEventListener('click', startOrResumeGame);
  btnMenuEditor.addEventListener('click', enterEditorMode);
  btnMenuRestart.addEventListener('click', resetSessionAndPlay);

  btnMenuSettings.addEventListener('click', () => {
    sound.unlock();
    sound.playClick();
    menuHomeView.classList.add('hidden');
    menuSettingsView.classList.remove('hidden');
  });

  btnSettingBack.addEventListener('click', () => {
    sound.playClick();
    showMenuHomeView();
  });

  btnSettingReset.addEventListener('click', () => {
    Object.assign(settings, DEFAULT_SETTINGS);
    applyAllSettings();
    sound.playClick();
    showToast('已恢復預設遊戲設定');
  });

  segQuality.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest('.seg-btn') as HTMLElement | null;
    if (!btn || !btn.dataset.quality) return;
    settings.quality = btn.dataset.quality as QualityLevel;
    applyAllSettings();
    sound.playClick();
  });

  sliderBrightness.addEventListener('input', () => {
    settings.brightness = Number(sliderBrightness.value);
    applyAllSettings();
  });

  btnSettingTilt.addEventListener('click', () => {
    settings.tiltShift = !settings.tiltShift;
    applyAllSettings();
    sound.playClick();
  });

  segTime.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest('.seg-btn') as HTMLElement | null;
    if (!btn || btn.dataset.preset === undefined) return;
    settings.presetIndex = Number(btn.dataset.preset);
    applyAllSettings();
    sound.playClick();
  });

  btnSettingSound.addEventListener('click', () => {
    settings.soundEnabled = !settings.soundEnabled;
    applyAllSettings();
    if (settings.soundEnabled) {
      sound.unlock();
      sound.playClick();
    }
  });

  sliderVolume.addEventListener('input', () => {
    settings.volume = Number(sliderVolume.value);
    if (settings.volume > 0 && !settings.soundEnabled) {
      settings.soundEnabled = true;
    }
    applyAllSettings();
  });
  sliderVolume.addEventListener('change', () => {
    sound.unlock();
    sound.playClick();
  });

  // Keyboard & Mouse Listeners
  window.addEventListener('keydown', (e) => {
    const code = e.code;

    if (code === 'Escape') {
      e.preventDefault();
      if (gameState === 'editor') {
        editor.saveDraftToLocalStorage();
        sound.playClick();
        exitEditorToMenu();
      } else if (gameState === 'playing') {
        sound.playClick();
        openPauseOrMainMenu(true);
      } else if (gameState === 'paused' || gameState === 'menu') {
        if (!menuSettingsView.classList.contains('hidden')) {
          sound.playClick();
          showMenuHomeView();
        } else if (gameState === 'paused' && hasStartedSession) {
          startOrResumeGame();
        }
      }
      return;
    }

    if (gameState === 'editor') {
      keys.add(code);
      editor.handleKeyDown(e);
      return;
    }

    if (gameState !== 'playing') return;

    sound.unlock();
    keys.add(code);

    if (code === 'KeyF') toggleFlashlight();
    if (code === 'KeyC') player.crouching = !player.crouching;
    if (code === 'KeyE') triggerInteract();
    if (code === 'Digit1') useBandage();
    if (code === 'Digit2') eatFood();
    if (code === 'KeyT') {
      settings.presetIndex = (settings.presetIndex + 1) % LIGHTING_PRESETS.length;
      applyAllSettings();
      showToast(`已切換時段：${LIGHTING_PRESETS[settings.presetIndex].name}`);
    }
    if (code === 'Space') {
      e.preventDefault();
      if (player.triggerShove()) {
        const hits = zombies.handlePlayerAttack(player, sound, true, () => {});
        if (hits > 0) cameraShake = Math.max(cameraShake, 0.14);
        zombies.alertNoise(player.position, 8);
      }
    }
  });

  window.addEventListener('keyup', (e) => {
    keys.delete(e.code);
  });

  window.addEventListener('mousemove', (e) => {
    mouseNdc.x = (e.clientX / window.innerWidth) * 2 - 1;
    mouseNdc.y = -(e.clientY / window.innerHeight) * 2 + 1;
  });

  renderer.domElement.addEventListener('mousedown', (e) => {
    if (gameState !== 'playing') return;
    sound.unlock();
    if (e.button === 0 && player.triggerAttack()) {
      const hits = zombies.handlePlayerAttack(player, sound, false, () => {
        player.kills++;
      });
      if (hits > 0) {
        cameraShake = Math.max(cameraShake, 0.24);
      }
      zombies.alertNoise(player.position, 11);
    }
  });

  window.addEventListener(
    'wheel',
    (e) => {
      if (gameState !== 'playing') return;
      cameraZoom = THREE.MathUtils.clamp(cameraZoom + e.deltaY * 0.0008, 0.72, 1.45);
    },
    { passive: true }
  );

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    applyAllSettings();
  });

  // In-game HUD Button Listeners
  btnTime.addEventListener('click', () => {
    sound.unlock();
    settings.presetIndex = (settings.presetIndex + 1) % LIGHTING_PRESETS.length;
    applyAllSettings();
  });

  btnTilt.addEventListener('click', () => {
    settings.tiltShift = !settings.tiltShift;
    applyAllSettings();
  });

  btnOpenMenu.addEventListener('click', () => {
    sound.playClick();
    openPauseOrMainMenu(true);
  });

  slotBandage.addEventListener('click', useBandage);
  slotFood.addEventListener('click', eatFood);
  slotFlashlight.addEventListener('click', toggleFlashlight);

  btnRestart.addEventListener('click', resetSessionAndPlay);
  btnGameoverMenu.addEventListener('click', () => {
    hasStartedSession = false;
    world.rebuild(activeMap, { editorMode: false, hideRoofs: false });
    player.reset(activeMap);
    zombies.reset(activeMap);
    survivedSeconds = 0;
    gameOverShown = false;
    openPauseOrMainMenu(false);
  });

  // Main Render & Simulation Loop
  const clock = new THREE.Clock();
  const camTarget = new THREE.Vector3(player.position.x, 0.7, player.position.z);
  const desiredCamTarget = new THREE.Vector3();
  const menuOutPos = new THREE.Vector3(999, 0, 999);
  const menuFocusPos = new THREE.Vector3(-2.0, 0, 1.0);
  const moveInput = new THREE.Vector2();
  let fpsAccum = 0;
  let fpsFrames = 0;

  function animate() {
    requestAnimationFrame(animate);
    const dt = Math.min(clock.getDelta(), 0.05);
    const elapsed = clock.elapsedTime;

    if (gameState === 'editor') {
      editor.update(dt, elapsed, keys);
    } else if (gameState === 'playing') {
      raycaster.setFromCamera(mouseNdc, camera);
      if (raycaster.ray.intersectPlane(groundPlane, aimPoint)) {
        const dx = aimPoint.x - player.position.x;
        const dz = aimPoint.z - player.position.z;
        const len = Math.hypot(dx, dz);
        if (len > 0.05) {
          player.aimDir.set(dx / len, 0, dz / len);
        }
      }

      moveInput.set(0, 0);
      if (keys.has('KeyW') || keys.has('ArrowUp')) moveInput.y -= 1;
      if (keys.has('KeyS') || keys.has('ArrowDown')) moveInput.y += 1;
      if (keys.has('KeyA') || keys.has('ArrowLeft')) moveInput.x -= 1;
      if (keys.has('KeyD') || keys.has('ArrowRight')) moveInput.x += 1;
      const wantSprint = keys.has('ShiftLeft') || keys.has('ShiftRight');

      player.update(dt, moveInput, wantSprint, world, sound, (noisePos, r) => {
        zombies.alertNoise(noisePos, r);
      });
      if (settings.quality === 'low') {
        player.flashlight.castShadow = false;
      }

      const isIndoors = world.update(dt, elapsed, player.position);

      zombies.update(dt, player, world, sound, () => {
        showToast('你被抓傷流血了！快按 [1] 使用止血繃帶');
        cameraShake = Math.max(cameraShake, 0.3);
      });

      if (!player.isDead) {
        survivedSeconds += dt;
      } else if (!gameOverShown) {
        gameOverShown = true;
        gameState = 'gameover';
        setHudVisible(false);
        gameoverStats.textContent = `擊殺殭屍：${player.kills} 隻 · 存活時間：${Math.floor(survivedSeconds)} 秒`;
        gameoverOverlay.classList.remove('hidden');
      }

      const lookAhead = 1.6;
      desiredCamTarget.set(
        player.position.x + player.aimDir.x * lookAhead,
        0.7,
        player.position.z + player.aimDir.z * lookAhead
      );
      camTarget.lerp(desiredCamTarget, Math.min(1, dt * 6.5));

      cameraShake = Math.max(0, cameraShake - dt * 1.4);
      const shakeX = (Math.random() - 0.5) * cameraShake;
      const shakeY = (Math.random() - 0.5) * cameraShake;

      const camDistZ = 18.5 * cameraZoom;
      const camHeightY = 17.5 * cameraZoom;
      camera.position.set(camTarget.x + shakeX, camHeightY + shakeY, camTarget.z + camDistZ);
      camera.lookAt(camTarget.x, 0.65, camTarget.z);

      // Update HUD
      barHp.style.width = `${player.hp}%`;
      valHp.textContent = `${Math.ceil(player.hp)}`;
      barStamina.style.width = `${player.stamina}%`;
      valStamina.textContent = `${Math.ceil(player.stamina)}`;
      barHunger.style.width = `${player.hunger}%`;
      valHunger.textContent = `${Math.ceil(player.hunger)}`;
      barBattery.style.width = `${player.battery}%`;
      valBattery.textContent = `${Math.ceil(player.battery)}%`;

      badgeStance.textContent = player.crouching ? '潛行中' : player.sprinting ? '衝刺中' : '站立';
      badgeBleed.classList.toggle('hidden', !player.bleeding);
      badgeIndoor.classList.toggle('hidden', !isIndoors);

      valKills.textContent = `${player.kills}`;
      valZombies.textContent = `${zombies.getAliveCount()}`;
      countBandage.textContent = `x${player.bandages}`;
      countFood.textContent = `x${player.food}`;
      const lightActive = player.flashlightOn && player.battery > 0;
      stateFlashlight.textContent = lightActive ? 'ON' : 'OFF';
      slotFlashlight.classList.toggle('active', lightActive);

      const nearest = findNearestInteractable();
      if (nearest && !player.isDead) {
        interactPrompt.classList.remove('hidden');
        if (nearest.type === 'door') {
          interactPrompt.textContent = nearest.obj.isOpen ? '[E] 關門' : '[E] 開門';
        } else {
          interactPrompt.textContent = `[E] 搜刮 ${nearest.obj.label}`;
        }
      } else {
        interactPrompt.classList.add('hidden');
      }
    } else if (gameState === 'menu') {
      world.update(dt, elapsed, menuOutPos);
      player.rig.mixer.update(dt);
      const swayX = -2.0 + Math.sin(elapsed * 0.22) * 3.5;
      const swayZ = 1.0 + Math.cos(elapsed * 0.18) * 2.2;
      camera.position.set(swayX + 3.5, 17.5, swayZ + 20.0);
      camera.lookAt(swayX, 0.9, swayZ);
    }

    // Snap directional shadow frustum around active focus
    const focusPos =
      gameState === 'editor'
        ? editor.camTarget
        : gameState === 'menu'
          ? menuFocusPos
          : player.position;
    const snapX = Math.round(focusPos.x * 2) * 0.5;
    const snapZ = Math.round(focusPos.z * 2) * 0.5;
    dirLight.target.position.set(snapX, 0, snapZ);
    dirLight.position.set(snapX + dirLightOffset.x, dirLightOffset.y, snapZ + dirLightOffset.z);

    hd2dPass.uniforms.uTime.value = elapsed;
    composer.render();

    fpsAccum += dt;
    fpsFrames++;
    if (fpsAccum >= 0.5) {
      valFps.textContent = `${Math.round(fpsFrames / fpsAccum)} FPS`;
      fpsAccum = 0;
      fpsFrames = 0;
    }
  }

  animate();
}

bootstrap().catch((err) => {
  console.error(err);
  loadingStatus.textContent = '資源載入失敗，請重新整理頁面再試一次。';
});
