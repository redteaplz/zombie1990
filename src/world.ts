import * as THREE from 'three';
import { TextureBundle } from './textures';
import { ModelAssets } from './models';
import {
  TownMap,
  MAP_SIZE,
  HALF_MAP,
  GroundType,
  WallType,
} from './mapData';

export interface BoxCollider {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  blocksSight: boolean;
  active: boolean;
  gridIdx?: number; // For doors updating sightBlockGrid when opened/closed
}

export interface DoorObject {
  id: string;
  gx: number;
  gz: number;
  mesh: THREE.Mesh;
  pivot: THREE.Group;
  collider: BoxCollider;
  worldPos: THREE.Vector3;
  isOpen: boolean;
  targetAngle: number;
  currentAngle: number;
}

export interface LootContainer {
  id: string;
  label: string;
  mesh: THREE.Object3D;
  worldPos: THREE.Vector3;
  looted: boolean;
  contents: { bandages: number; food: number; battery: number };
}

export interface BuildingZone {
  id: number;
  cutawayMeshes: THREE.InstancedMesh[];
  currentOpacity: number;
}

export interface RebuildOptions {
  editorMode?: boolean;
  hideRoofs?: boolean;
}

export interface WorldState {
  map: TownMap;
  colliders: BoxCollider[];
  doors: DoorObject[];
  containers: LootContainer[];
  buildings: BuildingZone[];
  worldHalfSize: number;
  rebuild: (newMap: TownMap, opts?: RebuildOptions) => void;
  setEditorRoofHidden: (hidden: boolean) => void;
  setDoorOpen: (door: DoorObject, open: boolean) => void;
  update: (dt: number, elapsed: number, playerPos: THREE.Vector3) => boolean;
  resolveCircleCollision: (pos: THREE.Vector3, radius: number) => void;
  hasLineOfSight: (from: THREE.Vector3, to: THREE.Vector3) => boolean;
}

const MAX_DYNAMIC_POINT_LIGHTS = 7;

export function buildWorld(
  scene: THREE.Scene,
  textures: TextureBundle,
  models: ModelAssets,
  initialMap: TownMap
): WorldState {
  const worldHalfSize = HALF_MAP - 1.0;
  const worldRoot = new THREE.Group();
  scene.add(worldRoot);

  // Base continuous grass plane (always stays in scene)
  const grassMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(MAP_SIZE + 32, MAP_SIZE + 32),
    new THREE.MeshStandardMaterial({
      map: textures.grass,
      roughness: 0.95,
      metalness: 0.0,
    })
  );
  grassMesh.rotation.x = -Math.PI / 2;
  grassMesh.position.y = -0.02;
  grassMesh.receiveShadow = true;
  scene.add(grassMesh);

  // Shared Geometries & Materials (reused across editor rebuilds — zero leaks!)
  const tilePlaneGeo = new THREE.PlaneGeometry(1.005, 1.005);
  tilePlaneGeo.rotateX(-Math.PI / 2);

  const sidewalkBoxGeo = new THREE.BoxGeometry(1.005, 0.10, 1.005);
  const fullWallGeo = new THREE.BoxGeometry(1.002, 3.3, 1.002);
  const lowerWallGeo = new THREE.BoxGeometry(1.002, 0.92, 1.002);
  const upperWallGeo = new THREE.BoxGeometry(1.002, 2.38, 1.002);
  const roofTileGeo = new THREE.BoxGeometry(1.02, 0.24, 1.02);
  const windowGlassHorizGeo = new THREE.BoxGeometry(0.96, 1.35, 0.12);
  const windowGlassVertGeo = new THREE.BoxGeometry(0.12, 1.35, 0.96);
  const windowHeaderGeo = new THREE.BoxGeometry(1.002, 0.95, 1.002);

  const crateGeo = new THREE.BoxGeometry(0.92, 0.95, 0.92);
  const shelfGeo = new THREE.BoxGeometry(0.96, 1.52, 0.58);
  const trunkGeo = new THREE.BoxGeometry(0.52, 2.8, 0.52);
  const crownGeo = new THREE.BoxGeometry(1, 1, 1);
  const fireCoreGeo = new THREE.BoxGeometry(0.42, 0.32, 0.42);
  const zMarkerGeo = new THREE.CylinderGeometry(0.32, 0.36, 0.14, 10);
  const pMarkerGeo = new THREE.CylinderGeometry(0.38, 0.42, 0.22, 12);

  const matAsphalt = new THREE.MeshStandardMaterial({ map: textures.asphalt, roughness: 0.85, metalness: 0.06 });
  const matAsphaltH = new THREE.MeshStandardMaterial({ map: textures.asphaltLineH, roughness: 0.85, metalness: 0.06 });
  const matAsphaltV = new THREE.MeshStandardMaterial({ map: textures.asphaltLineV, roughness: 0.85, metalness: 0.06 });
  const matSidewalk = new THREE.MeshStandardMaterial({ map: textures.sidewalk, roughness: 0.88 });
  const matWoodFloor = new THREE.MeshStandardMaterial({ map: textures.woodFloor, roughness: 0.82 });
  const matTileFloor = new THREE.MeshStandardMaterial({ map: textures.tileFloor, roughness: 0.72 });

  const matBrick = new THREE.MeshStandardMaterial({
    map: textures.brickWall,
    bumpMap: textures.brickBump,
    bumpScale: 0.05,
    roughness: 0.88,
  });
  const matPlaster = new THREE.MeshStandardMaterial({ map: textures.plasterWall, roughness: 0.9 });
  const matWoodWall = new THREE.MeshStandardMaterial({ map: textures.woodWall, roughness: 0.86 });
  const matGlass = new THREE.MeshStandardMaterial({
    color: 0x8bb8d8,
    roughness: 0.18,
    metalness: 0.35,
    transparent: true,
    opacity: 0.46,
  });
  const matRoofBase = new THREE.MeshStandardMaterial({ map: textures.roofTar, roughness: 0.92 });
  const matCrate = new THREE.MeshStandardMaterial({ map: textures.crate, roughness: 0.85 });
  const matShelfFood = new THREE.MeshStandardMaterial({ map: textures.shelf, roughness: 0.78 });
  const matShelfMed = new THREE.MeshStandardMaterial({ map: textures.shelfMed, roughness: 0.72 });
  const matDoor = new THREE.MeshStandardMaterial({ map: textures.doorWood, roughness: 0.85 });
  const matTrunk = new THREE.MeshStandardMaterial({ color: 0x3b2d23, roughness: 0.95 });
  const matLeaf = new THREE.MeshStandardMaterial({ color: 0x37422d, roughness: 0.92 });
  const matFire = new THREE.MeshStandardMaterial({
    color: 0xff9f38,
    emissive: 0xff6218,
    emissiveIntensity: 3.6,
  });
  const matZMarker = new THREE.MeshBasicMaterial({ color: 0xd93b3b, transparent: true, opacity: 0.78 });
  const matPMarker = new THREE.MeshBasicMaterial({ color: 0x42d674, transparent: true, opacity: 0.88 });

  // Fast Grid Lookup Arrays for O(1) tile collision & DDA Line-of-Sight
  const solidGrid = new Uint8Array(MAP_SIZE * MAP_SIZE);
  const sightBlockGrid = new Uint8Array(MAP_SIZE * MAP_SIZE);
  const buildingIdGrid = new Int16Array(MAP_SIZE * MAP_SIZE);

  const colliders: BoxCollider[] = [];
  const doors: DoorObject[] = [];
  const containers: LootContainer[] = [];
  const buildings: BuildingZone[] = [];
  const flickerLights: { light: THREE.PointLight; baseIntensity: number; speed: number; phase: number }[] = [];
  const disposablePerRebuild: { dispose: () => void }[] = [];

  let currentMap = initialMap;
  let editorMode = false;
  let editorHideRoofs = false;
  let fireEmbers: THREE.Points | null = null;
  let emberBasePositions: [number, number][] = [];
  let emberVelocities = new Float32Array(0);

  const dummy = new THREE.Object3D();

  function clearWorldGroup() {
    while (worldRoot.children.length > 0) {
      worldRoot.remove(worldRoot.children[worldRoot.children.length - 1]);
    }
    for (const d of disposablePerRebuild) {
      d.dispose();
    }
    disposablePerRebuild.length = 0;
    colliders.length = 0;
    doors.length = 0;
    containers.length = 0;
    buildings.length = 0;
    flickerLights.length = 0;
    fireEmbers = null;
    emberBasePositions = [];
  }

  function computeBuildingZones(map: TownMap): number {
    buildingIdGrid.fill(0);
    let nextId = 0;
    const queue = new Int32Array(MAP_SIZE * MAP_SIZE);

    for (let i = 0; i < MAP_SIZE * MAP_SIZE; i++) {
      if (map.roofed[i] === 1 && buildingIdGrid[i] === 0) {
        nextId++;
        let head = 0;
        let tail = 0;
        queue[tail++] = i;
        buildingIdGrid[i] = nextId;

        while (head < tail) {
          const cur = queue[head++];
          const cx = cur % MAP_SIZE;
          const cz = (cur / MAP_SIZE) | 0;

          const neighbors = [
            [cx - 1, cz],
            [cx + 1, cz],
            [cx, cz - 1],
            [cx, cz + 1],
          ];
          for (let n = 0; n < 4; n++) {
            const nx = neighbors[n][0];
            const nz = neighbors[n][1];
            if (nx >= 0 && nx < MAP_SIZE && nz >= 0 && nz < MAP_SIZE) {
              const ni = nz * MAP_SIZE + nx;
              if (map.roofed[ni] === 1 && buildingIdGrid[ni] === 0) {
                buildingIdGrid[ni] = nextId;
                queue[tail++] = ni;
              }
            }
          }
        }
      }
    }
    return nextId;
  }

  function makeInstancedFromCoords(
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    items: { x: number; y: number; z: number; ry?: number; sx?: number; sy?: number; sz?: number }[],
    castShadow: boolean,
    receiveShadow: boolean
  ): THREE.InstancedMesh | null {
    if (items.length === 0) return null;
    const inst = new THREE.InstancedMesh(geo, mat, items.length);
    inst.castShadow = castShadow;
    inst.receiveShadow = receiveShadow;
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      dummy.position.set(it.x, it.y, it.z);
      dummy.rotation.set(0, it.ry ?? 0, 0);
      dummy.scale.set(it.sx ?? 1, it.sy ?? 1, it.sz ?? 1);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    }
    inst.instanceMatrix.needsUpdate = true;
    worldRoot.add(inst);
    return inst;
  }

  function setDoorOpen(door: DoorObject, open: boolean) {
    door.isOpen = open;
    door.targetAngle = open ? Math.PI * 0.48 : 0;
    door.collider.active = !open;
    if (door.collider.gridIdx !== undefined) {
      solidGrid[door.collider.gridIdx] = open ? 0 : 1;
      sightBlockGrid[door.collider.gridIdx] = open ? 0 : 1;
    }
  }

  function rebuild(newMap: TownMap, opts?: RebuildOptions) {
    currentMap = newMap;
    state.map = newMap;
    if (opts?.editorMode !== undefined) editorMode = opts.editorMode;
    if (opts?.hideRoofs !== undefined) editorHideRoofs = opts.hideRoofs;

    clearWorldGroup();
    solidGrid.fill(0);
    sightBlockGrid.fill(0);

    const numBuildings = computeBuildingZones(currentMap);

    // 1. Collect Ground Tile Instances
    const asphaltList: { x: number; y: number; z: number }[] = [];
    const lineHList: { x: number; y: number; z: number }[] = [];
    const lineVList: { x: number; y: number; z: number }[] = [];
    const sidewalkList: { x: number; y: number; z: number }[] = [];
    const woodFloorList: { x: number; y: number; z: number }[] = [];
    const tileFloorList: { x: number; y: number; z: number }[] = [];

    // 2. Collect Wall, Window & Building Cutaway Instances
    const outdoorBrick: { x: number; y: number; z: number }[] = [];
    const outdoorPlaster: { x: number; y: number; z: number }[] = [];
    const outdoorWood: { x: number; y: number; z: number }[] = [];

    const lowerBrick: { x: number; y: number; z: number }[] = [];
    const lowerPlaster: { x: number; y: number; z: number }[] = [];
    const lowerWood: { x: number; y: number; z: number }[] = [];

    const glassHoriz: { x: number; y: number; z: number }[] = [];
    const glassVert: { x: number; y: number; z: number }[] = [];

    interface BuildingBuckets {
      roof: { x: number; y: number; z: number }[];
      upperBrick: { x: number; y: number; z: number }[];
      upperPlaster: { x: number; y: number; z: number }[];
      upperWood: { x: number; y: number; z: number }[];
      headersBrick: { x: number; y: number; z: number }[];
      headersPlaster: { x: number; y: number; z: number }[];
    }
    const bBuckets: BuildingBuckets[] = [];
    for (let b = 0; b <= numBuildings; b++) {
      bBuckets.push({
        roof: [],
        upperBrick: [],
        upperPlaster: [],
        upperWood: [],
        headersBrick: [],
        headersPlaster: [],
      });
    }

    for (let gz = 0; gz < MAP_SIZE; gz++) {
      const wz = currentMap.gridToWorldZ(gz);
      const rowBase = gz * MAP_SIZE;
      for (let gx = 0; gx < MAP_SIZE; gx++) {
        const i = rowBase + gx;
        const wx = currentMap.gridToWorldX(gx);

        // Ground
        const g = currentMap.ground[i] as GroundType;
        if (g === GroundType.Asphalt) asphaltList.push({ x: wx, y: 0.004, z: wz });
        else if (g === GroundType.AsphaltLineH) lineHList.push({ x: wx, y: 0.005, z: wz });
        else if (g === GroundType.AsphaltLineV) lineVList.push({ x: wx, y: 0.005, z: wz });
        else if (g === GroundType.Sidewalk) sidewalkList.push({ x: wx, y: 0.04, z: wz });
        else if (g === GroundType.WoodFloor) woodFloorList.push({ x: wx, y: 0.09, z: wz });
        else if (g === GroundType.TileFloor) tileFloorList.push({ x: wx, y: 0.09, z: wz });

        const bId = buildingIdGrid[i];
        if (bId > 0) {
          bBuckets[bId].roof.push({ x: wx, y: 3.42, z: wz });
        }

        // Walls, Doors & Windows
        const w = currentMap.wall[i] as WallType;
        const rot = currentMap.wallRot[i];
        if (w === WallType.None) continue;

        if (w === WallType.Brick || w === WallType.Plaster || w === WallType.Wood) {
          solidGrid[i] = 1;
          sightBlockGrid[i] = 1;
          if (bId > 0) {
            // Sims / PZ style two-tier cutaway wall!
            if (w === WallType.Brick) {
              lowerBrick.push({ x: wx, y: 0.46, z: wz });
              bBuckets[bId].upperBrick.push({ x: wx, y: 2.11, z: wz });
            } else if (w === WallType.Plaster) {
              lowerPlaster.push({ x: wx, y: 0.46, z: wz });
              bBuckets[bId].upperPlaster.push({ x: wx, y: 2.11, z: wz });
            } else {
              lowerWood.push({ x: wx, y: 0.46, z: wz });
              bBuckets[bId].upperWood.push({ x: wx, y: 2.11, z: wz });
            }
          } else {
            if (w === WallType.Brick) outdoorBrick.push({ x: wx, y: 1.65, z: wz });
            else if (w === WallType.Plaster) outdoorPlaster.push({ x: wx, y: 1.65, z: wz });
            else outdoorWood.push({ x: wx, y: 1.65, z: wz });
          }
        } else if (w === WallType.WindowBrick || w === WallType.WindowPlaster) {
          // Blocks walking, ALLOWS Line-of-Sight & Flashlight!
          solidGrid[i] = 1;
          sightBlockGrid[i] = 0;
          if (w === WallType.WindowBrick) {
            lowerBrick.push({ x: wx, y: 0.46, z: wz });
            if (bId > 0) bBuckets[bId].headersBrick.push({ x: wx, y: 2.82, z: wz });
          } else {
            lowerPlaster.push({ x: wx, y: 0.46, z: wz });
            if (bId > 0) bBuckets[bId].headersPlaster.push({ x: wx, y: 2.82, z: wz });
          }
          if (rot === 1) glassVert.push({ x: wx, y: 1.62, z: wz });
          else glassHoriz.push({ x: wx, y: 1.62, z: wz });
        } else if (w === WallType.Door) {
          solidGrid[i] = 1;
          sightBlockGrid[i] = 1;
          const isHoriz = rot === 0;
          const pivot = new THREE.Group();
          const doorWidth = 1.0;
          const doorHeight = 2.35;
          const thickness = 0.18;
          const dGeo = isHoriz
            ? new THREE.BoxGeometry(doorWidth, doorHeight, thickness)
            : new THREE.BoxGeometry(thickness, doorHeight, doorWidth);
          disposablePerRebuild.push(dGeo);

          const mesh = new THREE.Mesh(dGeo, matDoor);
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          if (isHoriz) {
            pivot.position.set(wx - doorWidth / 2, 0, wz);
            mesh.position.set(doorWidth / 2, doorHeight / 2, 0);
          } else {
            pivot.position.set(wx, 0, wz - doorWidth / 2);
            mesh.position.set(0, doorHeight / 2, doorWidth / 2);
          }
          pivot.add(mesh);
          worldRoot.add(pivot);

          if (bId > 0) {
            bBuckets[bId].headersPlaster.push({ x: wx, y: 2.82, z: wz });
          }

          const col: BoxCollider = {
            minX: wx - (isHoriz ? 0.5 : 0.12),
            maxX: wx + (isHoriz ? 0.5 : 0.12),
            minZ: wz - (isHoriz ? 0.12 : 0.5),
            maxZ: wz + (isHoriz ? 0.12 : 0.5),
            blocksSight: true,
            active: true,
            gridIdx: i,
          };
          colliders.push(col);
          doors.push({
            id: `door-${gx}-${gz}`,
            gx,
            gz,
            mesh,
            pivot,
            collider: col,
            worldPos: new THREE.Vector3(wx, 0, wz),
            isOpen: false,
            targetAngle: 0,
            currentAngle: 0,
          });
        }
      }
    }

    // Emit Ground InstancedMeshes
    makeInstancedFromCoords(tilePlaneGeo, matAsphalt, asphaltList, false, true);
    makeInstancedFromCoords(tilePlaneGeo, matAsphaltH, lineHList, false, true);
    makeInstancedFromCoords(tilePlaneGeo, matAsphaltV, lineVList, false, true);
    makeInstancedFromCoords(sidewalkBoxGeo, matSidewalk, sidewalkList, false, true);
    makeInstancedFromCoords(sidewalkBoxGeo, matWoodFloor, woodFloorList, false, true);
    makeInstancedFromCoords(sidewalkBoxGeo, matTileFloor, tileFloorList, false, true);

    // Emit Permanent Wall & Window InstancedMeshes
    makeInstancedFromCoords(fullWallGeo, matBrick, outdoorBrick, true, true);
    makeInstancedFromCoords(fullWallGeo, matPlaster, outdoorPlaster, true, true);
    makeInstancedFromCoords(fullWallGeo, matWoodWall, outdoorWood, true, true);

    makeInstancedFromCoords(lowerWallGeo, matBrick, lowerBrick, true, true);
    makeInstancedFromCoords(lowerWallGeo, matPlaster, lowerPlaster, true, true);
    makeInstancedFromCoords(lowerWallGeo, matWoodWall, lowerWood, true, true);

    makeInstancedFromCoords(windowGlassHorizGeo, matGlass, glassHoriz, false, false);
    makeInstancedFromCoords(windowGlassVertGeo, matGlass, glassVert, false, false);

    // Emit Per-Building Cutaway Meshes (Roof + Upper Walls)
    for (let b = 1; b <= numBuildings; b++) {
      const bk = bBuckets[b];
      const cutawayMeshes: THREE.InstancedMesh[] = [];

      const addCutaway = (
        geo: THREE.BufferGeometry,
        baseMat: THREE.MeshStandardMaterial,
        list: { x: number; y: number; z: number }[]
      ) => {
        if (list.length === 0) return;
        const m = baseMat.clone();
        m.transparent = true;
        disposablePerRebuild.push(m);
        const inst = makeInstancedFromCoords(geo, m, list, true, true);
        if (inst) cutawayMeshes.push(inst);
      };

      addCutaway(roofTileGeo, matRoofBase, bk.roof);
      addCutaway(upperWallGeo, matBrick, bk.upperBrick);
      addCutaway(upperWallGeo, matPlaster, bk.upperPlaster);
      addCutaway(upperWallGeo, matWoodWall, bk.upperWood);
      addCutaway(windowHeaderGeo, matBrick, bk.headersBrick);
      addCutaway(windowHeaderGeo, matPlaster, bk.headersPlaster);

      buildings.push({
        id: b,
        cutawayMeshes,
        currentOpacity: editorMode && editorHideRoofs ? 0 : 1,
      });
    }

    // 3. Props, Vehicles, Lights & Trees
    const treeTrunks: { x: number; y: number; z: number }[] = [];
    const treeCrowns: { x: number; y: number; z: number; sx: number; sy: number; sz: number }[] = [];
    let pointLightCount = 0;

    currentMap.props.forEach((p, idx) => {
      const wx = currentMap.gridToWorldX(p.gx);
      const wz = currentMap.gridToWorldZ(p.gz);
      const rotY = (p.rot & 3) * (Math.PI / 2);

      if (p.type === 'tree') {
        treeTrunks.push({ x: wx, y: 1.4, z: wz });
        treeCrowns.push({ x: wx, y: 3.4, z: wz, sx: 2.7, sy: 2.1, sz: 2.7 });
        treeCrowns.push({ x: wx + 0.18, y: 4.65, z: wz - 0.1, sx: 1.85, sy: 1.35, sz: 1.85 });
        colliders.push({
          minX: wx - 0.35,
          maxX: wx + 0.35,
          minZ: wz - 0.35,
          maxZ: wz + 0.35,
          blocksSight: false,
          active: true,
        });
      } else if (p.type === 'crate') {
        const m = new THREE.Mesh(crateGeo, matCrate);
        m.position.set(wx, 0.52, wz);
        m.rotation.y = rotY;
        m.castShadow = true;
        m.receiveShadow = true;
        worldRoot.add(m);
        colliders.push({
          minX: wx - 0.46,
          maxX: wx + 0.46,
          minZ: wz - 0.46,
          maxZ: wz + 0.46,
          blocksSight: false,
          active: true,
        });
        containers.push({
          id: `crate-${idx}`,
          label: '補給木箱',
          mesh: m,
          worldPos: new THREE.Vector3(wx, 0, wz),
          looted: false,
          contents: { bandages: 1, food: 1, battery: 1 },
        });
      } else if (p.type === 'shelf_food' || p.type === 'shelf_med') {
        const isMed = p.type === 'shelf_med';
        const m = new THREE.Mesh(shelfGeo, isMed ? matShelfMed : matShelfFood);
        m.position.set(wx, 0.84, wz);
        m.rotation.y = rotY;
        m.castShadow = true;
        m.receiveShadow = true;
        worldRoot.add(m);
        colliders.push({
          minX: wx - 0.48,
          maxX: wx + 0.48,
          minZ: wz - 0.48,
          maxZ: wz + 0.48,
          blocksSight: false,
          active: true,
        });
        containers.push({
          id: `shelf-${idx}`,
          label: isMed ? '醫藥補給櫃' : '超商食品貨架',
          mesh: m,
          worldPos: new THREE.Vector3(wx, 0, wz),
          looted: false,
          contents: isMed
            ? { bandages: 2, food: 0, battery: 1 }
            : { bandages: 0, food: 2, battery: 1 },
        });
      } else if (
        p.type === 'sedan_blue' ||
        p.type === 'sedan_red' ||
        p.type === 'sedan_olive' ||
        p.type === 'police_car'
      ) {
        const paintMap: Record<string, number> = {
          sedan_blue: 0x4b5c6b,
          sedan_red: 0x6b3a34,
          sedan_olive: 0x565b45,
          police_car: 0x202838,
        };
        const group = new THREE.Group();
        group.position.set(wx, 0, wz);
        group.rotation.y = rotY;

        const sedan = models.cloneSedan(paintMap[p.type]);
        group.add(sedan);

        if (p.type === 'police_car') {
          // Iconic 1990s Sheriff Red/Blue roof lightbar
          const barL = new THREE.Mesh(
            new THREE.BoxGeometry(0.45, 0.12, 0.22),
            new THREE.MeshBasicMaterial({ color: 0xd92b2b })
          );
          barL.position.set(-0.24, 1.56, -0.18);
          const barR = new THREE.Mesh(
            new THREE.BoxGeometry(0.45, 0.12, 0.22),
            new THREE.MeshBasicMaterial({ color: 0x2b6fd9 })
          );
          barR.position.set(0.24, 1.56, -0.18);
          group.add(barL, barR);
        }

        if (p.type === 'sedan_blue' && pointLightCount < MAX_DYNAMIC_POINT_LIGHTS) {
          const spot = new THREE.SpotLight(0xffe2a8, 11.0, 19, Math.PI / 4.2, 0.55, 1.35);
          spot.position.set(0, 0.72, -2.25);
          spot.target.position.set(0, 0, -11);
          group.add(spot, spot.target);
        }

        worldRoot.add(group);
        const isEW = (p.rot & 1) === 1;
        const hw = isEW ? 2.2 : 1.0;
        const hd = isEW ? 1.0 : 2.2;
        colliders.push({
          minX: wx - hw,
          maxX: wx + hw,
          minZ: wz - hd,
          maxZ: wz + hd,
          blocksSight: false,
          active: true,
        });
        containers.push({
          id: `car-${idx}`,
          label: p.type === 'police_car' ? '警用巡邏車後車廂' : '廢棄轎車後車廂',
          mesh: sedan,
          worldPos: new THREE.Vector3(wx, 0, wz),
          looted: false,
          contents:
            p.type === 'police_car'
              ? { bandages: 2, food: 1, battery: 2 }
              : { bandages: 1, food: 1, battery: 1 },
        });
      } else if (p.type === 'streetlamp') {
        const lamp = models.cloneProp('StreetLamp');
        lamp.position.set(wx, 0, wz);
        lamp.rotation.y = rotY;
        worldRoot.add(lamp);

        if (pointLightCount < MAX_DYNAMIC_POINT_LIGHTS) {
          pointLightCount++;
          const light = new THREE.PointLight(0xffa74d, 9.0, 19, 1.5);
          const armX = Math.cos(rotY) * 1.25;
          const armZ = -Math.sin(rotY) * 1.25;
          light.position.set(wx + armX, 5.05, wz + armZ);
          worldRoot.add(light);
          if (idx % 2 === 1) {
            flickerLights.push({ light, baseIntensity: 9.0, speed: 13.0, phase: idx });
          }
        }
        colliders.push({
          minX: wx - 0.25,
          maxX: wx + 0.25,
          minZ: wz - 0.25,
          maxZ: wz + 0.25,
          blocksSight: false,
          active: true,
        });
      } else if (p.type === 'burn_barrel') {
        const barrel = models.cloneProp('BurnBarrel');
        barrel.position.set(wx, 0, wz);
        worldRoot.add(barrel);

        const core = new THREE.Mesh(fireCoreGeo, matFire);
        core.position.set(wx, 1.06, wz);
        worldRoot.add(core);

        emberBasePositions.push([wx, wz]);

        if (pointLightCount < MAX_DYNAMIC_POINT_LIGHTS) {
          pointLightCount++;
          const fireLight = new THREE.PointLight(0xff7729, 7.5, 14, 1.5);
          fireLight.position.set(wx, 1.55, wz);
          worldRoot.add(fireLight);
          flickerLights.push({ light: fireLight, baseIntensity: 7.5, speed: 18.0, phase: idx * 1.3 });
        }
        colliders.push({
          minX: wx - 0.44,
          maxX: wx + 0.44,
          minZ: wz - 0.44,
          maxZ: wz + 0.44,
          blocksSight: false,
          active: true,
        });
      } else if (p.type === 'dumpster') {
        const d = models.cloneProp('Dumpster');
        d.position.set(wx, 0, wz);
        d.rotation.y = rotY;
        worldRoot.add(d);
        const isEW = (p.rot & 1) === 0;
        colliders.push({
          minX: wx - (isEW ? 1.08 : 0.68),
          maxX: wx + (isEW ? 1.08 : 0.68),
          minZ: wz - (isEW ? 0.68 : 1.08),
          maxZ: wz + (isEW ? 0.68 : 1.08),
          blocksSight: false,
          active: true,
        });
      }
    });

    makeInstancedFromCoords(trunkGeo, matTrunk, treeTrunks, true, false);
    makeInstancedFromCoords(crownGeo, matLeaf, treeCrowns, true, false);

    // Rising Embers for all Burn Barrels
    if (emberBasePositions.length > 0) {
      const perBarrel = 16;
      const total = emberBasePositions.length * perBarrel;
      const posArr = new Float32Array(total * 3);
      emberVelocities = new Float32Array(total * 3);
      for (let b = 0; b < emberBasePositions.length; b++) {
        const [bx, bz] = emberBasePositions[b];
        for (let k = 0; k < perBarrel; k++) {
          const idx3 = (b * perBarrel + k) * 3;
          posArr[idx3] = bx + (Math.random() - 0.5) * 0.35;
          posArr[idx3 + 1] = 1.1 + Math.random() * 2.2;
          posArr[idx3 + 2] = bz + (Math.random() - 0.5) * 0.35;
          emberVelocities[idx3] = (Math.random() - 0.5) * 0.25;
          emberVelocities[idx3 + 1] = 0.85 + Math.random() * 1.1;
          emberVelocities[idx3 + 2] = (Math.random() - 0.5) * 0.25;
        }
      }
      const emberGeo = new THREE.BufferGeometry();
      emberGeo.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
      disposablePerRebuild.push(emberGeo);
      const emberMat = new THREE.PointsMaterial({
        color: 0xffa63d,
        size: 0.14,
        transparent: true,
        opacity: 0.9,
      });
      disposablePerRebuild.push(emberMat);
      fireEmbers = new THREE.Points(emberGeo, emberMat);
      worldRoot.add(fireEmbers);
    }

    // 4. Editor Visual Markers (Player Spawn & Zombie Spawns)
    if (editorMode) {
      const px = currentMap.gridToWorldX(currentMap.playerSpawn.gx);
      const pz = currentMap.gridToWorldZ(currentMap.playerSpawn.gz);
      const pMesh = new THREE.Mesh(pMarkerGeo, matPMarker);
      pMesh.position.set(px, 0.22, pz);
      worldRoot.add(pMesh);

      const zCoords = currentMap.zombieSpawns.map((z) => ({
        x: currentMap.gridToWorldX(z.gx),
        y: 0.16,
        z: currentMap.gridToWorldZ(z.gz),
      }));
      makeInstancedFromCoords(zMarkerGeo, matZMarker, zCoords, false, false);
    }

    // Apply immediate roof visibility if in editor
    if (editorMode) {
      applyEditorRoofVisibility();
    }
  }

  function applyEditorRoofVisibility() {
    for (const b of buildings) {
      b.currentOpacity = editorHideRoofs ? 0.0 : 1.0;
      for (const m of b.cutawayMeshes) {
        const mat = m.material as THREE.MeshStandardMaterial;
        mat.opacity = b.currentOpacity;
        m.visible = !editorHideRoofs;
      }
    }
  }

  function setEditorRoofHidden(hidden: boolean) {
    editorHideRoofs = hidden;
    if (editorMode) {
      applyEditorRoofVisibility();
    }
  }

  // O(1) Grid + Prop AABB Circle Collision Resolution
  function resolveCircleCollision(pos: THREE.Vector3, radius: number) {
    pos.x = THREE.MathUtils.clamp(pos.x, -worldHalfSize, worldHalfSize);
    pos.z = THREE.MathUtils.clamp(pos.z, -worldHalfSize, worldHalfSize);

    for (let iter = 0; iter < 2; iter++) {
      // Check 3x3 grid tiles around position
      const cgx = currentMap.worldToGridX(pos.x);
      const cgz = currentMap.worldToGridZ(pos.z);
      for (let dz = -1; dz <= 1; dz++) {
        const gz = cgz + dz;
        if (gz < 0 || gz >= MAP_SIZE) continue;
        const minZ = gz - HALF_MAP;
        const maxZ = minZ + 1.0;
        for (let dx = -1; dx <= 1; dx++) {
          const gx = cgx + dx;
          if (gx < 0 || gx >= MAP_SIZE) continue;
          if (solidGrid[gz * MAP_SIZE + gx] === 0) continue;
          const minX = gx - HALF_MAP;
          const maxX = minX + 1.0;

          const closestX = THREE.MathUtils.clamp(pos.x, minX, maxX);
          const closestZ = THREE.MathUtils.clamp(pos.z, minZ, maxZ);
          const ox = pos.x - closestX;
          const oz = pos.z - closestZ;
          const dSq = ox * ox + oz * oz;
          if (dSq < radius * radius) {
            const d = Math.sqrt(dSq);
            if (d > 0.0001) {
              const overlap = radius - d;
              pos.x += (ox / d) * overlap;
              pos.z += (oz / d) * overlap;
            } else {
              pos.z += radius;
            }
          }
        }
      }

      // Check prop colliders (cars, shelves, crates, dumpsters, closed doors)
      for (let i = 0; i < colliders.length; i++) {
        const box = colliders[i];
        if (!box.active) continue;
        const closestX = THREE.MathUtils.clamp(pos.x, box.minX, box.maxX);
        const closestZ = THREE.MathUtils.clamp(pos.z, box.minZ, box.maxZ);
        const ox = pos.x - closestX;
        const oz = pos.z - closestZ;
        const dSq = ox * ox + oz * oz;
        if (dSq < radius * radius) {
          const d = Math.sqrt(dSq);
          if (d > 0.0001) {
            const overlap = radius - d;
            pos.x += (ox / d) * overlap;
            pos.z += (oz / d) * overlap;
          } else {
            pos.z += radius;
          }
        }
      }
    }
  }

  // Fast 2D Grid DDA Raycast for Line-of-Sight (checks walls & closed doors; windows let sight pass!)
  function hasLineOfSight(from: THREE.Vector3, to: THREE.Vector3): boolean {
    const x0 = from.x + HALF_MAP;
    const z0 = from.z + HALF_MAP;
    const x1 = to.x + HALF_MAP;
    const z1 = to.z + HALF_MAP;

    let gx = Math.floor(x0);
    let gz = Math.floor(z0);
    const endGx = Math.floor(x1);
    const endGz = Math.floor(z1);

    const dx = x1 - x0;
    const dz = z1 - z0;
    const stepX = dx >= 0 ? 1 : -1;
    const stepZ = dz >= 0 ? 1 : -1;

    const tDeltaX = Math.abs(dx) > 1e-6 ? Math.abs(1 / dx) : 1e6;
    const tDeltaZ = Math.abs(dz) > 1e-6 ? Math.abs(1 / dz) : 1e6;

    let tMaxX =
      Math.abs(dx) > 1e-6
        ? (dx >= 0 ? gx + 1 - x0 : x0 - gx) * tDeltaX
        : 1e6;
    let tMaxZ =
      Math.abs(dz) > 1e-6
        ? (dz >= 0 ? gz + 1 - z0 : z0 - gz) * tDeltaZ
        : 1e6;

    let maxSteps = 64;
    while (maxSteps-- > 0) {
      if (gx >= 0 && gx < MAP_SIZE && gz >= 0 && gz < MAP_SIZE) {
        if (sightBlockGrid[gz * MAP_SIZE + gx] === 1) {
          return false;
        }
      }
      if (gx === endGx && gz === endGz) break;
      if (tMaxX < tMaxZ) {
        tMaxX += tDeltaX;
        gx += stepX;
      } else {
        tMaxZ += tDeltaZ;
        gz += stepZ;
      }
    }
    return true;
  }

  function update(dt: number, elapsed: number, playerPos: THREE.Vector3): boolean {
    // Animate doors
    for (let i = 0; i < doors.length; i++) {
      const door = doors[i];
      door.currentAngle = THREE.MathUtils.lerp(door.currentAngle, door.targetAngle, Math.min(1, dt * 10));
      door.pivot.rotation.y = door.currentAngle;
    }

    // Building interior cutaway (based on exact connected roofed zone player stands in!)
    let activeBuildingId = 0;
    if (!editorMode) {
      const pgx = currentMap.worldToGridX(playerPos.x);
      const pgz = currentMap.worldToGridZ(playerPos.z);
      if (currentMap.inBounds(pgx, pgz)) {
        activeBuildingId = buildingIdGrid[pgz * MAP_SIZE + pgx];
      }

      for (let i = 0; i < buildings.length; i++) {
        const b = buildings[i];
        const inside = b.id === activeBuildingId;
        const targetOp = inside ? 0.0 : 1.0;
        b.currentOpacity = THREE.MathUtils.lerp(b.currentOpacity, targetOp, Math.min(1, dt * 9));
        const vis = b.currentOpacity > 0.06;
        for (let k = 0; k < b.cutawayMeshes.length; k++) {
          const m = b.cutawayMeshes[k];
          const mat = m.material as THREE.MeshStandardMaterial;
          mat.opacity = b.currentOpacity;
          m.visible = vis;
        }
      }
    }

    // Flicker lamps & barrel fires
    for (let i = 0; i < flickerLights.length; i++) {
      const fl = flickerLights[i];
      const wave =
        Math.sin(elapsed * fl.speed + fl.phase) * 0.12 +
        Math.sin(elapsed * fl.speed * 2.3 + fl.phase) * 0.08;
      fl.light.intensity = fl.baseIntensity * (1 + wave);
    }

    // Rising fire embers
    if (fireEmbers && emberBasePositions.length > 0) {
      const posAttr = fireEmbers.geometry.getAttribute('position') as THREE.BufferAttribute;
      const perBarrel = 16;
      const total = posAttr.count;
      for (let i = 0; i < total; i++) {
        let x = posAttr.getX(i) + emberVelocities[i * 3] * dt;
        let y = posAttr.getY(i) + emberVelocities[i * 3 + 1] * dt;
        let z = posAttr.getZ(i) + emberVelocities[i * 3 + 2] * dt;
        if (y > 3.6) {
          const [bx, bz] = emberBasePositions[(i / perBarrel) | 0];
          x = bx + (Math.random() - 0.5) * 0.35;
          y = 1.05;
          z = bz + (Math.random() - 0.5) * 0.35;
        }
        posAttr.setXYZ(i, x, y, z);
      }
      posAttr.needsUpdate = true;
    }

    return activeBuildingId > 0;
  }

  const state: WorldState = {
    map: currentMap,
    colliders,
    doors,
    containers,
    buildings,
    worldHalfSize,
    rebuild,
    setEditorRoofHidden,
    setDoorOpen,
    update,
    resolveCircleCollision,
    hasLineOfSight,
  };

  rebuild(initialMap, { editorMode: false, hideRoofs: false });
  return state;
}
