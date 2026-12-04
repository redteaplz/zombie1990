export const MAP_SIZE = 96; // 96m x 96m town grid (world coords -48..+48)
export const HALF_MAP = MAP_SIZE / 2;

export enum GroundType {
  Grass = 0,
  Asphalt = 1,
  AsphaltLineH = 2,
  AsphaltLineV = 3,
  Sidewalk = 4,
  WoodFloor = 5,
  TileFloor = 6,
}

export enum WallType {
  None = 0,
  Brick = 1,
  Plaster = 2,
  Wood = 3,
  Door = 4,
  WindowBrick = 5,
  WindowPlaster = 6,
}

export type PropType =
  | 'shelf_food'
  | 'shelf_med'
  | 'crate'
  | 'sedan_blue'
  | 'sedan_red'
  | 'sedan_olive'
  | 'police_car'
  | 'streetlamp'
  | 'burn_barrel'
  | 'dumpster'
  | 'tree';

export interface MapProp {
  gx: number;
  gz: number;
  type: PropType;
  rot: number; // 0, 1, 2, 3 -> 0, 90, 180, 270 deg
}

export interface GridPoint {
  gx: number;
  gz: number;
}

export interface SerializedTownMap {
  version: 1;
  name: string;
  size: number;
  ground: string[];
  wall: string[];
  wallRot: string[];
  roofed: string[];
  props: MapProp[];
  playerSpawn: GridPoint;
  zombieSpawns: GridPoint[];
}

export class TownMap {
  public name = 'Rosewood 1990 District';
  public readonly size = MAP_SIZE;
  public ground = new Uint8Array(MAP_SIZE * MAP_SIZE);
  public wall = new Uint8Array(MAP_SIZE * MAP_SIZE);
  public wallRot = new Uint8Array(MAP_SIZE * MAP_SIZE); // 0 = E-W horizontal, 1 = N-S vertical
  public roofed = new Uint8Array(MAP_SIZE * MAP_SIZE);
  public props: MapProp[] = [];
  public playerSpawn: GridPoint = { gx: 48, gz: 54 };
  public zombieSpawns: GridPoint[] = [];

  public inBounds(gx: number, gz: number): boolean {
    return gx >= 0 && gx < this.size && gz >= 0 && gz < this.size;
  }

  public idx(gx: number, gz: number): number {
    return gz * this.size + gx;
  }

  public gridToWorldX(gx: number): number {
    return gx - HALF_MAP + 0.5;
  }

  public gridToWorldZ(gz: number): number {
    return gz - HALF_MAP + 0.5;
  }

  public worldToGridX(wx: number): number {
    return Math.floor(wx + HALF_MAP);
  }

  public worldToGridZ(wz: number): number {
    return Math.floor(wz + HALF_MAP);
  }

  public clone(): TownMap {
    const copy = new TownMap();
    copy.name = this.name;
    copy.ground.set(this.ground);
    copy.wall.set(this.wall);
    copy.wallRot.set(this.wallRot);
    copy.roofed.set(this.roofed);
    copy.props = this.props.map((p) => ({ ...p }));
    copy.playerSpawn = { ...this.playerSpawn };
    copy.zombieSpawns = this.zombieSpawns.map((z) => ({ ...z }));
    return copy;
  }

  public copyFrom(other: TownMap) {
    this.name = other.name;
    this.ground.set(other.ground);
    this.wall.set(other.wall);
    this.wallRot.set(other.wallRot);
    this.roofed.set(other.roofed);
    this.props = other.props.map((p) => ({ ...p }));
    this.playerSpawn = { ...other.playerSpawn };
    this.zombieSpawns = other.zombieSpawns.map((z) => ({ ...z }));
  }

  public toJSON(): SerializedTownMap {
    const encodeLayer = (arr: Uint8Array): string[] => {
      const rows: string[] = [];
      for (let z = 0; z < this.size; z++) {
        let s = '';
        const base = z * this.size;
        for (let x = 0; x < this.size; x++) {
          s += String(arr[base + x]);
        }
        rows.push(s);
      }
      return rows;
    };

    return {
      version: 1,
      name: this.name,
      size: this.size,
      ground: encodeLayer(this.ground),
      wall: encodeLayer(this.wall),
      wallRot: encodeLayer(this.wallRot),
      roofed: encodeLayer(this.roofed),
      props: this.props.map((p) => ({ ...p })),
      playerSpawn: { ...this.playerSpawn },
      zombieSpawns: this.zombieSpawns.map((z) => ({ ...z })),
    };
  }

  public static fromJSON(data: SerializedTownMap): TownMap {
    const map = new TownMap();
    if (!data || data.size !== MAP_SIZE) {
      throw new Error(`Invalid map size: expected ${MAP_SIZE}`);
    }
    map.name = data.name || 'Custom 1990 Town';

    const decodeLayer = (rows: string[], target: Uint8Array) => {
      if (!Array.isArray(rows) || rows.length !== MAP_SIZE) return;
      for (let z = 0; z < MAP_SIZE; z++) {
        const row = rows[z] || '';
        const base = z * MAP_SIZE;
        for (let x = 0; x < MAP_SIZE; x++) {
          const v = row.charCodeAt(x) - 48;
          target[base + x] = v >= 0 && v <= 9 ? v : 0;
        }
      }
    };

    decodeLayer(data.ground, map.ground);
    decodeLayer(data.wall, map.wall);
    decodeLayer(data.wallRot, map.wallRot);
    decodeLayer(data.roofed, map.roofed);

    map.props = Array.isArray(data.props)
      ? data.props
          .filter((p) => map.inBounds(p.gx, p.gz))
          .map((p) => ({ gx: p.gx, gz: p.gz, type: p.type, rot: (p.rot ?? 0) & 3 }))
      : [];

    if (data.playerSpawn && map.inBounds(data.playerSpawn.gx, data.playerSpawn.gz)) {
      map.playerSpawn = { gx: data.playerSpawn.gx, gz: data.playerSpawn.gz };
    }
    map.zombieSpawns = Array.isArray(data.zombieSpawns)
      ? data.zombieSpawns
          .filter((z) => map.inBounds(z.gx, z.gz))
          .map((z) => ({ gx: z.gx, gz: z.gz }))
      : [];

    return map;
  }

  // Helper drawing methods used by both Default Town Builder & In-Game 3D Editor
  public fillGround(x0: number, z0: number, x1: number, z1: number, g: GroundType) {
    const minX = Math.max(0, Math.min(x0, x1));
    const maxX = Math.min(this.size - 1, Math.max(x0, x1));
    const minZ = Math.max(0, Math.min(z0, z1));
    const maxZ = Math.min(this.size - 1, Math.max(z0, z1));
    for (let z = minZ; z <= maxZ; z++) {
      for (let x = minX; x <= maxX; x++) {
        this.ground[this.idx(x, z)] = g;
      }
    }
  }

  public buildRoom(
    x0: number,
    z0: number,
    x1: number,
    z1: number,
    outerWall: WallType,
    floor: GroundType,
    addRoof = true
  ) {
    const minX = Math.max(0, Math.min(x0, x1));
    const maxX = Math.min(this.size - 1, Math.max(x0, x1));
    const minZ = Math.max(0, Math.min(z0, z1));
    const maxZ = Math.min(this.size - 1, Math.max(z0, z1));
    if (maxX - minX < 2 || maxZ - minZ < 2) return;

    for (let z = minZ; z <= maxZ; z++) {
      for (let x = minX; x <= maxX; x++) {
        const i = this.idx(x, z);
        this.ground[i] = floor;
        if (addRoof) this.roofed[i] = 1;
        const onPerimeter = x === minX || x === maxX || z === minZ || z === maxZ;
        if (onPerimeter) {
          this.wall[i] = outerWall;
          this.wallRot[i] = x === minX || x === maxX ? 1 : 0;
        } else if (this.wall[i] !== WallType.None && !this.roofed[i]) {
          this.wall[i] = WallType.None;
        }
      }
    }
  }

  public setWall(gx: number, gz: number, w: WallType, rot?: number) {
    if (!this.inBounds(gx, gz)) return;
    const i = this.idx(gx, gz);
    this.wall[i] = w;
    if (rot !== undefined) {
      this.wallRot[i] = rot & 1;
    } else {
      // Auto-detect orientation from neighbors!
      const hasVerticalNeighbors =
        (this.inBounds(gx, gz - 1) && this.wall[this.idx(gx, gz - 1)] !== WallType.None) ||
        (this.inBounds(gx, gz + 1) && this.wall[this.idx(gx, gz + 1)] !== WallType.None);
      const hasHorizNeighbors =
        (this.inBounds(gx - 1, gz) && this.wall[this.idx(gx - 1, gz)] !== WallType.None) ||
        (this.inBounds(gx + 1, gz) && this.wall[this.idx(gx + 1, gz)] !== WallType.None);
      if (hasVerticalNeighbors && !hasHorizNeighbors) {
        this.wallRot[i] = 1;
      } else if (hasHorizNeighbors && !hasVerticalNeighbors) {
        this.wallRot[i] = 0;
      }
    }
  }

  public placeProp(gx: number, gz: number, type: PropType, rot = 0) {
    if (!this.inBounds(gx, gz)) return;
    this.props = this.props.filter((p) => !(p.gx === gx && p.gz === gz));
    this.props.push({ gx, gz, type, rot: rot & 3 });
  }

  public eraseAt(gx: number, gz: number) {
    if (!this.inBounds(gx, gz)) return;
    const i = this.idx(gx, gz);
    this.wall[i] = WallType.None;
    this.roofed[i] = 0;
    this.props = this.props.filter((p) => !(p.gx === gx && p.gz === gz));
    this.zombieSpawns = this.zombieSpawns.filter((z) => !(z.gx === gx && z.gz === gz));
  }
}

export const CUSTOM_MAP_STORAGE_KEY = 'zombie1990_custom_map_v1';

/**
 * Generates the default hand-crafted 96m x 96m 1990 town district with 5 multi-room buildings:
 * 1. Corner Mart (Sales Floor + Storage Room)
 * 2. Auto Repair Safehouse Garage (Bay + Tool Room)
 * 3. County Sheriff Outpost (Lobby + Armory + Holding Cell)
 * 4. Suburban House A (Living Room + Kitchen + Bedroom)
 * 5. Suburban Cottage B (Living Room + Bedroom)
 */
export function createDefaultTownMap(): TownMap {
  const m = new TownMap();
  m.name = 'Rosewood 1990 District';

  // 1. Main Crossroad & Residential Side Street
  // East-West Main Avenue (z: 46..53)
  m.fillGround(2, 45, 93, 54, GroundType.Sidewalk);
  m.fillGround(2, 46, 93, 53, GroundType.Asphalt);
  for (let x = 4; x < 92; x += 3) {
    if (x >= 44 && x <= 55) continue;
    m.ground[m.idx(x, 49)] = GroundType.AsphaltLineH;
  }

  // North-South Main Street (x: 46..53)
  m.fillGround(45, 2, 54, 93, GroundType.Sidewalk);
  m.fillGround(46, 2, 53, 93, GroundType.Asphalt);
  // Re-clear intersection sidewalks
  m.fillGround(46, 46, 53, 53, GroundType.Asphalt);
  for (let z = 4; z < 92; z += 3) {
    if (z >= 44 && z <= 55) continue;
    m.ground[m.idx(49, z)] = GroundType.AsphaltLineV;
  }

  // Southern Residential Lane (z: 74..79, x: 10..86)
  m.fillGround(10, 73, 86, 80, GroundType.Sidewalk);
  m.fillGround(10, 74, 86, 79, GroundType.Asphalt);
  m.fillGround(46, 73, 53, 80, GroundType.Asphalt);

  // Parking aprons
  m.fillGround(24, 39, 44, 45, GroundType.Sidewalk); // In front of Corner Mart
  m.fillGround(55, 34, 62, 45, GroundType.Asphalt);  // Garage driveway
  m.fillGround(26, 55, 44, 60, GroundType.Sidewalk); // Sheriff walkway

  // 2. BUILDING 1: "90s CORNER MART" (NW Quadrant: x 26..41, z 28..39)
  m.buildRoom(26, 28, 41, 39, WallType.Brick, GroundType.TileFloor, true);
  // Back storage room partition wall (z = 32)
  for (let x = 27; x <= 40; x++) m.setWall(x, 32, WallType.Wood, 0);
  m.setWall(33, 32, WallType.Door, 0); // Interior door to storage
  m.setWall(33, 39, WallType.Door, 0); // Front main entrance
  m.setWall(29, 28, WallType.Door, 0); // Rear alley exit door
  // Storefront windows
  m.setWall(29, 39, WallType.WindowBrick, 0);
  m.setWall(30, 39, WallType.WindowBrick, 0);
  m.setWall(36, 39, WallType.WindowBrick, 0);
  m.setWall(37, 39, WallType.WindowBrick, 0);
  // Store shelves & back crates
  m.placeProp(29, 35, 'shelf_food', 0);
  m.placeProp(31, 35, 'shelf_food', 0);
  m.placeProp(36, 35, 'shelf_med', 0);
  m.placeProp(38, 35, 'shelf_food', 0);
  m.placeProp(28, 30, 'crate', 0);
  m.placeProp(39, 30, 'crate', 1);

  // 3. BUILDING 2: "AUTO REPAIR GARAGE" (NE Quadrant: x 58..71, z 30..40)
  m.buildRoom(58, 30, 71, 40, WallType.Plaster, GroundType.Sidewalk, true);
  // Side office/tool room partition (x = 66)
  for (let z = 31; z <= 39; z++) m.setWall(66, z, WallType.Wood, 1);
  m.setWall(66, 36, WallType.Door, 1);
  m.setWall(58, 35, WallType.Door, 1); // West door facing street
  m.setWall(62, 40, WallType.Door, 0); // South service door
  m.setWall(68, 40, WallType.WindowPlaster, 0);
  m.setWall(71, 35, WallType.WindowPlaster, 1);
  m.placeProp(69, 32, 'crate', 0);
  m.placeProp(69, 38, 'shelf_med', 1);
  m.placeProp(61, 32, 'crate', 0);

  // 4. BUILDING 3: "COUNTY SHERIFF OUTPOST" (SW of Main Crossroad: x 28..41, z 60..69)
  m.buildRoom(28, 60, 41, 69, WallType.Brick, GroundType.TileFloor, true);
  for (let z = 61; z <= 68; z++) m.setWall(36, z, WallType.Brick, 1); // Evidence/Cell room
  m.setWall(36, 65, WallType.Door, 1);
  m.setWall(32, 60, WallType.Door, 0); // North entrance facing avenue
  m.setWall(29, 60, WallType.WindowBrick, 0);
  m.setWall(35, 60, WallType.WindowBrick, 0);
  m.setWall(28, 65, WallType.WindowBrick, 1);
  m.placeProp(39, 62, 'crate', 0);
  m.placeProp(39, 67, 'shelf_med', 0);
  m.placeProp(30, 67, 'shelf_food', 0);

  // 5. BUILDING 4: "SUBURBAN HOUSE A" (SE Quadrant: x 59..73, z 59..70)
  m.buildRoom(59, 59, 73, 70, WallType.Plaster, GroundType.WoodFloor, true);
  // Living / Kitchen / Bedroom partitions
  for (let x = 60; x <= 72; x++) m.setWall(x, 64, WallType.Wood, 0);
  for (let z = 60; z <= 64; z++) m.setWall(66, z, WallType.Wood, 1);
  m.setWall(63, 64, WallType.Door, 0);
  m.setWall(69, 64, WallType.Door, 0);
  m.setWall(66, 62, WallType.Door, 1);
  m.setWall(64, 70, WallType.Door, 0); // South front door facing residential lane
  m.setWall(59, 67, WallType.Door, 1); // West porch door
  m.setWall(61, 70, WallType.WindowPlaster, 0);
  m.setWall(69, 70, WallType.WindowPlaster, 0);
  m.setWall(73, 62, WallType.WindowPlaster, 1);
  m.setWall(62, 59, WallType.WindowPlaster, 0);
  m.placeProp(71, 61, 'shelf_med', 0);
  m.placeProp(61, 61, 'crate', 0);
  m.placeProp(71, 67, 'shelf_food', 1);

  // 6. BUILDING 5: "SUBURBAN COTTAGE B" (South Residential: x 14..24, z 61..70)
  m.buildRoom(14, 61, 24, 70, WallType.Wood, GroundType.WoodFloor, true);
  for (let z = 62; z <= 69; z++) m.setWall(19, z, WallType.Wood, 1);
  m.setWall(19, 66, WallType.Door, 1);
  m.setWall(17, 70, WallType.Door, 0);
  m.setWall(15, 70, WallType.WindowPlaster, 0);
  m.setWall(22, 70, WallType.WindowPlaster, 0);
  m.placeProp(16, 63, 'shelf_food', 0);
  m.placeProp(22, 63, 'crate', 0);

  // 7. Vehicles, Streetlamps, Burn Barrels, Dumpsters & Perimeter Woods
  m.placeProp(43, 52, 'sedan_blue', 1);   // Headlights shining across intersection!
  m.placeProp(52, 41, 'sedan_red', 2);
  m.placeProp(33, 57, 'police_car', 1);   // Sheriff cruiser outside outpost
  m.placeProp(65, 76, 'sedan_olive', 3);
  m.placeProp(21, 48, 'sedan_red', 1);

  // Streetlamps
  m.placeProp(44, 44, 'streetlamp', 0);
  m.placeProp(55, 55, 'streetlamp', 2);
  m.placeProp(25, 44, 'streetlamp', 0);
  m.placeProp(72, 55, 'streetlamp', 2);
  m.placeProp(44, 72, 'streetlamp', 0);

  // Burn Barrels & Alley Dumpsters
  m.placeProp(43, 45, 'burn_barrel', 0);
  m.placeProp(56, 72, 'burn_barrel', 0);
  m.placeProp(42, 29, 'dumpster', 1);
  m.placeProp(57, 31, 'dumpster', 0);
  m.placeProp(27, 67, 'dumpster', 1);

  // Trees around town outskirts & yards
  const treeSpots: [number, number][] = [
    [15, 22], [20, 18], [32, 16], [62, 18], [76, 22], [82, 34],
    [14, 38], [10, 56], [82, 62], [84, 72], [18, 84], [36, 85],
    [60, 85], [78, 84], [76, 42], [16, 56],
  ];
  for (const [tx, tz] of treeSpots) {
    m.placeProp(tx, tz, 'tree', 0);
  }

  // Player Spawn (Near main intersection)
  m.playerSpawn = { gx: 48, gz: 54 };

  // Zombie Spawns (Streets, alleys, and inside buildings!)
  const zSpots: [number, number][] = [
    // Main streets
    [36, 49], [31, 51], [24, 49], [18, 50],
    [59, 49], [65, 51], [73, 48], [79, 50],
    [49, 38], [51, 32], [48, 25], [50, 19],
    [49, 64], [51, 70], [48, 77], [52, 82],
    // Residential lane & yards
    [34, 76], [22, 76], [62, 76], [72, 77],
    [22, 32], [43, 33], [74, 35], [76, 65],
    // Inside buildings for tense room-clearing!
    [30, 36], [38, 30], // Corner Mart & back storage
    [62, 35], [69, 35], // Garage
    [32, 65], [39, 65], // Sheriff outpost
    [63, 67], [70, 62], // Suburban House A
    [16, 66], [22, 66], // Cottage B
  ];
  m.zombieSpawns = zSpots.map(([gx, gz]) => ({ gx, gz }));

  return m;
}

export async function loadInitialTownMap(): Promise<{ defaultMap: TownMap; activeMap: TownMap }> {
  let defaultMap: TownMap;
  try {
    const resp = await fetch('./maps/town1990.json');
    if (resp.ok) {
      const json = (await resp.json()) as SerializedTownMap;
      defaultMap = TownMap.fromJSON(json);
    } else {
      defaultMap = createDefaultTownMap();
    }
  } catch {
    defaultMap = createDefaultTownMap();
  }

  // Check if user saved a custom map draft in localStorage
  let activeMap = defaultMap.clone();
  try {
    const saved = localStorage.getItem(CUSTOM_MAP_STORAGE_KEY);
    if (saved) {
      activeMap = TownMap.fromJSON(JSON.parse(saved) as SerializedTownMap);
    }
  } catch {
    activeMap = defaultMap.clone();
  }

  return { defaultMap, activeMap };
}
