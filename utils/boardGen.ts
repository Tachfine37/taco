
import { Tile, TileType, GameConfig } from '../types';
import { PRESET_MAP_LAYOUT } from '../constants';

/**
 * Returns the [x, y] coordinates of a player's Energy Core.
 * P1 (ID 0) = Bottom (for preset) or Top (for random)
 * P2 (ID 1) = Top (for preset) or Bottom (for random)
 */
export function getCorePosition(
  playerId: number, 
  width: number, 
  height: number, 
  isPreset: boolean = false,
  customCores?: { p1: { x: number, y: number }, p2: { x: number, y: number } }
): [number, number] {
  // Custom Map Cores
  if (customCores) {
    if (playerId === 0 && customCores.p1) return [customCores.p1.x, customCores.p1.y];
    if (playerId === 1 && customCores.p2) return [customCores.p2.x, customCores.p2.y];
  }

  if (isPreset && width === 13 && height === 13) {
    // Symmetrical Preset 13x13
    // P2 (ID 1) is at Top (6, 0)
    // P1 (ID 0) is at Bottom (6, 12)
    if (playerId === 0) return [6, 12];
    if (playerId === 1) return [6, 0];
    return [0, 0];
  }

  const midX = Math.floor(width / 2);
  if (playerId === 0) return [midX, 0];
  if (playerId === 1) return [midX, height - 1];
  // 2v2 Fallback
  if (playerId === 2) return [0, height - 1]; 
  if (playerId === 3) return [width - 1, height - 1];
  return [0, 0];
}

// Check if map is fully connected using BFS
function isMapConnected(terrain: Map<string, TileType>, width: number, height: number, cores: [number, number][]): boolean {
  // Use the first core as start point
  const start = cores[0];
  const startKey = `${start[0]},${start[1]}`;
  
  const queue: [number, number][] = [start];
  const visited = new Set<string>([startKey]);
  
  // Directions (Up, Down, Left, Right)
  const dirs = [[0, 1], [0, -1], [1, 0], [-1, 0]];
  
  while (queue.length > 0) {
    const [cx, cy] = queue.shift()!;
    
    for (const [dx, dy] of dirs) {
      const nx = cx + dx;
      const ny = cy + dy;
      const key = `${nx},${ny}`;
      
      // Boundary check
      if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
      
      // Obstacle check
      const type = terrain.get(key);
      if (type === 'wall' || type === 'hole') continue;
      
      if (!visited.has(key)) {
        visited.add(key);
        queue.push([nx, ny]);
      }
    }
  }
  
  // Check if all other cores are reachable
  for (let i = 1; i < cores.length; i++) {
    const target = cores[i];
    if (!visited.has(`${target[0]},${target[1]}`)) return false;
  }
  
  // Optional: Check if at least 40% of the map is reachable to avoid tiny closed rooms?
  // For now, just ensuring Cores can reach each other is sufficient.
  
  return true;
}

// A simple pathfinder to verify distinct paths exist
function findPath(
  start: [number, number], 
  end: [number, number], 
  blocked: Set<string>, 
  width: number, 
  height: number
): string[] | null {
  const q: {pos: [number, number], path: string[]}[] = [{pos: start, path: [`${start[0]},${start[1]}`]}];
  const visited = new Set<string>();
  visited.add(`${start[0]},${start[1]}`);
  
  while(q.length > 0) {
    const {pos: [cx, cy], path} = q.shift()!;
    if (cx === end[0] && cy === end[1]) return path;
    
    [[0,1], [0,-1], [1,0], [-1,0]].forEach(([dx, dy]) => {
      const nx = cx + dx;
      const ny = cy + dy;
      const k = `${nx},${ny}`;
      if (nx >= 0 && nx < width && ny >= 0 && ny < height && !blocked.has(k) && !visited.has(k)) {
        visited.add(k);
        q.push({pos: [nx, ny], path: [...path, k]});
      }
    });
  }
  return null;
}

export function generateTerrain(width: number, height: number): Map<string, TileType> {
  let terrain = new Map<string, TileType>();
  let attempts = 0;
  
  const cores = [
    getCorePosition(0, width, height, false),
    getCorePosition(1, width, height, false)
  ];

  // Try to generate a valid map up to 10 times
  while (attempts < 10) {
    terrain = new Map<string, TileType>();
    const totalTiles = width * height;
    
    const wallCount = Math.floor(totalTiles * 0.15);
    const holeCount = Math.floor(totalTiles * 0.05);

    const safeZones = new Set<string>();
    
    cores.forEach(([cx, cy]) => {
      safeZones.add(`${cx},${cy}`);
      safeZones.add(`${cx+1},${cy}`);
      safeZones.add(`${cx-1},${cy}`);
      safeZones.add(`${cx},${cy+1}`);
      safeZones.add(`${cx},${cy-1}`);
    });

    const addFeatures = (count: number, type: TileType) => {
      let current = 0;
      let fails = 0;
      while (current < count && fails < 1000) {
        fails++;
        const x = Math.floor(Math.random() * width);
        const y = Math.floor(Math.random() * height);
        const key = `${x},${y}`;

        if (safeZones.has(key)) continue;
        if (terrain.has(key)) continue;

        const symX = width - 1 - x;
        const symY = height - 1 - y;
        const symKey = `${symX},${symY}`;

        if (x === symX && y === symY) continue;
        
        if (safeZones.has(symKey)) continue;
        if (terrain.has(symKey)) continue;

        terrain.set(key, type);
        terrain.set(symKey, type);
        current += 2;
      }
    };

    addFeatures(wallCount, 'wall');
    addFeatures(holeCount, 'hole');

    // Validation: Check connectivity
    // 1. Basic reachability
    if (!isMapConnected(terrain, width, height, cores)) {
      attempts++;
      continue;
    }

    // 2. Double Path Check (Ensure no single choke points block the whole map)
    const blockedSet = new Set<string>();
    terrain.forEach((v, k) => { if(v !== 'floor') blockedSet.add(k); });
    
    // Find Path A
    const pathA = findPath(cores[0], cores[1], blockedSet, width, height);
    if (!pathA) { attempts++; continue; } // Should be caught by isMapConnected, but safe double check

    // Block Path A (except start/end) and try to find Path B
    const tempBlocked = new Set(blockedSet);
    for(let i=1; i<pathA.length-1; i++) tempBlocked.add(pathA[i]);
    
    const pathB = findPath(cores[0], cores[1], tempBlocked, width, height);
    
    if (pathB) {
      // Success! Two distinct paths found.
      return terrain;
    }
    
    attempts++;
  }

  // If we failed 10 times, return the last generated one (it might have 1 path, but better than crashing)
  console.warn("Could not generate 2-path map in 10 attempts, returning best effort.");
  return terrain;
}

/**
 * Places promotion tiles symmetrically in enemy territory
 * Returns array of [x, y] positions for promotion tiles
 */
export function getPromotionTilePositions(
  width: number,
  height: number,
  mode: '1v1' | '2v2',
  usePreset?: boolean,
  customCores?: { p1: { x: number, y: number }, p2: { x: number, y: number } }
): Array<{ x: number; y: number }> {
  const positions: Array<{ x: number; y: number }> = [];
  
  if (mode === '2v2') {
    // In 2v2, place promotion tiles for both teams
    // Team 1 (players 0,1) - promotion tiles in Team 2's territory (bottom)
    // Team 2 (players 2,3) - promotion tiles in Team 1's territory (top)
    
    // Team 1's promotion tiles (in enemy territory - bottom half)
    const team1Left = { x: Math.floor(width * 0.25), y: Math.floor(height * 0.75) };
    const team1Right = { x: Math.floor(width * 0.75), y: Math.floor(height * 0.75) };
    positions.push(team1Left, team1Right);
    
    // Team 2's promotion tiles (in enemy territory - top half)
    const team2Left = { x: Math.floor(width * 0.25), y: Math.floor(height * 0.25) };
    const team2Right = { x: Math.floor(width * 0.75), y: Math.floor(height * 0.25) };
    positions.push(team2Left, team2Right);
  } else {
    // 1v1 mode: Place promotion tiles in enemy territory
    // P1 (ID 0) is typically at top, P2 (ID 1) at bottom
    // Promotion tiles should be in the opponent's half
    
    if (usePreset && width === 13 && height === 13) {
      // Preset map: P1 at bottom (y=12), P2 at top (y=0)
      // P1's promotion tiles: in top half (left and right corridors)
      positions.push({ x: 3, y: 3 }, { x: 9, y: 3 });
      // P2's promotion tiles: in bottom half (left and right corridors)
      positions.push({ x: 3, y: 9 }, { x: 9, y: 9 });
    } else {
      // Default 1v1: P1 at top (y=0), P2 at bottom (y=height-1)
      // P1's promotion tiles: in bottom half (left and right corridors)
      const p1Left = { x: Math.floor(width * 0.25), y: Math.floor(height * 0.75) };
      const p1Right = { x: Math.floor(width * 0.75), y: Math.floor(height * 0.75) };
      positions.push(p1Left, p1Right);
      
      // P2's promotion tiles: in top half (left and right corridors)
      const p2Left = { x: Math.floor(width * 0.25), y: Math.floor(height * 0.25) };
      const p2Right = { x: Math.floor(width * 0.75), y: Math.floor(height * 0.25) };
      positions.push(p2Left, p2Right);
    }
  }
  
  return positions;
}

/**
 * Places buff tiles in enemy territory, near enemy spawn side, at far end
 * Player 1's buff tile: in Player 2's territory, near Player 2's spawn side, far end
 * Player 2's buff tile: in Player 1's territory, near Player 1's spawn side, far end
 * Must NOT be on core tile or core access tiles (Manhattan distance <= 1)
 */
export function getBuffTilePositions(
  width: number,
  height: number,
  mode: '1v1' | '2v2',
  usePreset?: boolean,
  customCores?: { p1: { x: number, y: number }, p2: { x: number, y: number } }
): Array<{ x: number; y: number; ownerId: number }> {
  const positions: Array<{ x: number; y: number; ownerId: number }> = [];
  
  // Helper function to check if a position is a core or core access tile
  const isCoreOrAccess = (x: number, y: number, playerId: number): boolean => {
    const [coreX, coreY] = getCorePosition(playerId, width, height, usePreset || false, customCores);
    const distance = Math.abs(x - coreX) + Math.abs(y - coreY);
    return distance <= 1; // Core tile (distance 0) or core access (distance 1)
  };
  
  // Helper function to find a valid buff tile position in enemy territory
  const findValidBuffTilePosition = (
    enemyPlayerId: number,
    ownerId: number,
    preferredX: number,
    preferredY: number
  ): { x: number; y: number } | null => {
    // Try the preferred position first
    if (!isCoreOrAccess(preferredX, preferredY, enemyPlayerId)) {
      return { x: preferredX, y: preferredY };
    }
    
    // Try nearby positions (spiral search)
    const offsets = [
      [0, 0], [1, 0], [-1, 0], [0, 1], [0, -1],
      [2, 0], [-2, 0], [0, 2], [0, -2],
      [1, 1], [-1, 1], [1, -1], [-1, -1]
    ];
    
    for (const [dx, dy] of offsets) {
      const x = preferredX + dx;
      const y = preferredY + dy;
      if (x >= 0 && x < width && y >= 0 && y < height) {
        if (!isCoreOrAccess(x, y, enemyPlayerId)) {
          return { x, y };
        }
      }
    }
    
    return null;
  };
  
  if (mode === '2v2') {
    // In 2v2: Team 1 (0,1) vs Team 2 (2,3)
    // Team 1 spawns at top (y < 2), Team 2 spawns at bottom (y >= height - 2)
    // Each player's buff tile is in the enemy team's territory, at the far end
    
    // Player 0's buff tile: in Team 2's territory (bottom), far end
    const p0Pos = findValidBuffTilePosition(2, 0, Math.floor(width * 0.25), height - 1);
    if (p0Pos) positions.push({ ...p0Pos, ownerId: 0 });
    
    // Player 1's buff tile: in Team 2's territory (bottom), far end
    const p1Pos = findValidBuffTilePosition(2, 1, Math.floor(width * 0.75), height - 1);
    if (p1Pos) positions.push({ ...p1Pos, ownerId: 1 });
    
    // Player 2's buff tile: in Team 1's territory (top), far end
    const p2Pos = findValidBuffTilePosition(0, 2, Math.floor(width * 0.25), 0);
    if (p2Pos) positions.push({ ...p2Pos, ownerId: 2 });
    
    // Player 3's buff tile: in Team 1's territory (top), far end
    const p3Pos = findValidBuffTilePosition(0, 3, Math.floor(width * 0.75), 0);
    if (p3Pos) positions.push({ ...p3Pos, ownerId: 3 });
  } else {
    // 1v1 mode
    if (usePreset && width === 13 && height === 13) {
      // Preset map: P1 (ID 0) at bottom (y=12), P2 (ID 1) at top (y=0)
      // P1's buff tile: in P2's territory (top), near spawn (y 0-2), far end
      const p1Pos = findValidBuffTilePosition(1, 0, 6, 0);
      if (p1Pos) positions.push({ ...p1Pos, ownerId: 0 });
      
      // P2's buff tile: in P1's territory (bottom), near spawn (y 10-12), far end
      const p2Pos = findValidBuffTilePosition(0, 1, 6, height - 1);
      if (p2Pos) positions.push({ ...p2Pos, ownerId: 1 });
    } else {
      // Default 1v1: P1 (ID 0) at top (y=0), P2 (ID 1) at bottom (y=height-1)
      // P1's buff tile: in P2's territory (bottom), near spawn, far end
      const p1Pos = findValidBuffTilePosition(1, 0, Math.floor(width / 2), height - 1);
      if (p1Pos) positions.push({ ...p1Pos, ownerId: 0 });
      
      // P2's buff tile: in P1's territory (top), near spawn, far end
      const p2Pos = findValidBuffTilePosition(0, 1, Math.floor(width / 2), 0);
      if (p2Pos) positions.push({ ...p2Pos, ownerId: 1 });
    }
  }
  
  return positions;
}

export function createGrid(config: GameConfig): Tile[] {
  const tiles: Tile[] = [];

  // 1. Custom Map
  if (config.customMapLayout) {
    const layout = config.customMapLayout;
    for (let y = 0; y < layout.length; y++) {
      const row = layout[y];
      for (let x = 0; x < row.length; x++) {
        const char = row[x] || '.';
        let type: TileType = 'floor';
        if (char === '#') type = 'wall';
        if (char === 'O') type = 'hole';
        tiles.push({ x, y, type });
      }
    }
    // Add promotion tiles for custom maps
    const promotionPositions = getPromotionTilePositions(
      config.width,
      config.height,
      config.mode,
      false,
      config.customCores
    );
    promotionPositions.forEach(pos => {
      const tileIndex = tiles.findIndex(t => t.x === pos.x && t.y === pos.y);
      if (tileIndex !== -1 && tiles[tileIndex].type === 'floor') {
        tiles[tileIndex].type = 'promotion';
      }
    });
    
    // Add buff tiles for custom maps
    const buffTilePositions = getBuffTilePositions(
      config.width,
      config.height,
      config.mode,
      false,
      config.customCores
    );
    buffTilePositions.forEach(pos => {
      const tileIndex = tiles.findIndex(t => t.x === pos.x && t.y === pos.y);
      if (tileIndex !== -1 && tiles[tileIndex].type === 'floor') {
        tiles[tileIndex].type = pos.ownerId === 0 ? 'buff_tile_p1' : 'buff_tile_p2';
      }
    });
    
    return tiles;
  }

  // 2. Preset
  if (config.usePreset) {
    const layout = PRESET_MAP_LAYOUT;
    for (let y = 0; y < layout.length; y++) {
      const row = layout[y];
      for (let x = 0; x < row.length; x++) {
        const char = row[x] || '.';
        let type: TileType = 'floor';
        if (char === '#') type = 'wall';
        // 'C' acts as floor for movement
        tiles.push({ x, y, type });
      }
    }
    // Add promotion tiles for preset maps
    const promotionPositions = getPromotionTilePositions(
      config.width,
      config.height,
      config.mode,
      true,
      config.customCores
    );
    promotionPositions.forEach(pos => {
      const tileIndex = tiles.findIndex(t => t.x === pos.x && t.y === pos.y);
      if (tileIndex !== -1 && tiles[tileIndex].type === 'floor') {
        tiles[tileIndex].type = 'promotion';
      }
    });
    
    // Add buff tiles for preset maps
    const buffTilePositions = getBuffTilePositions(
      config.width,
      config.height,
      config.mode,
      true,
      config.customCores
    );
    buffTilePositions.forEach(pos => {
      const tileIndex = tiles.findIndex(t => t.x === pos.x && t.y === pos.y);
      if (tileIndex !== -1 && tiles[tileIndex].type === 'floor') {
        tiles[tileIndex].type = pos.ownerId === 0 ? 'buff_tile_p1' : 'buff_tile_p2';
      }
    });
    
    return tiles;
  }

  // 3. Random Generation
  const terrainMap = generateTerrain(config.width, config.height);
  for (let y = 0; y < config.height; y++) {
    for (let x = 0; x < config.width; x++) {
      tiles.push({
        x,
        y,
        type: terrainMap.get(`${x},${y}`) || 'floor',
      });
    }
  }
  
  // Add promotion tiles for random maps
  const promotionPositions = getPromotionTilePositions(
    config.width,
    config.height,
    config.mode,
    false,
    config.customCores
  );
  promotionPositions.forEach(pos => {
    const tileIndex = tiles.findIndex(t => t.x === pos.x && t.y === pos.y);
    if (tileIndex !== -1 && tiles[tileIndex].type === 'floor') {
      tiles[tileIndex].type = 'promotion';
    }
  });
  
  // Add buff tiles for random maps
  const buffTilePositions = getBuffTilePositions(
    config.width,
    config.height,
    config.mode,
    false,
    config.customCores
  );
  buffTilePositions.forEach(pos => {
    const tileIndex = tiles.findIndex(t => t.x === pos.x && t.y === pos.y);
    if (tileIndex !== -1 && tiles[tileIndex].type === 'floor') {
      tiles[tileIndex].type = pos.ownerId === 0 ? 'buff_tile_p1' : 'buff_tile_p2';
    }
  });

  return tiles;
}

export function getValidSpawnZone(
  x: number,
  y: number,
  width: number,
  height: number,
  playerId: number,
  mode: '1v1' | '2v2',
  customCores?: { p1: {x:number, y:number}, p2: {x:number, y:number} }
): boolean {
  // Custom Map Spawn Logic
  if (customCores) {
      const core = playerId === 0 ? customCores.p1 : customCores.p2;
      // If core is in top half (y < height/2), spawn top rows (0,1)
      // If core is in bottom half (y >= height/2), spawn bottom rows (h-1, h-2)
      // Fallback: spawn near core?
      
      const isTop = core.y < height / 2;
      
      if (mode === '1v1') {
          if (isTop) return y < 2;
          else return y >= height - 2;
      }
      // Simple 2v2 fallback for custom maps not fully supported yet, fallback to 1v1 style
      if (isTop) return y < 2;
      else return y >= height - 2;
  }

  // Preset Map Spawning
  if (width === 13 && height === 13) {
      // P1 (ID 0) Bottom Area
      if (playerId === 0) return y >= 10 && y <= 12;
      // P2 (ID 1) Top Area
      if (playerId === 1) return y >= 0 && y <= 2;
  }

  // Random / Default Spawning
  if (mode === '1v1') {
    if (playerId === 0) return y < 2;
    if (playerId === 1) return y >= height - 2;
  }

  if (mode === '2v2') {
    const halfW = Math.floor(width / 2);
    if (playerId === 0) return x < halfW && y < 2; 
    if (playerId === 1) return x >= halfW && y < 2;
    if (playerId === 2) return x < halfW && y >= height - 2;
    if (playerId === 3) return x >= halfW && y >= height - 2;
  }

  return false;
}
