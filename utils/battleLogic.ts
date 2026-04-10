import { Tile, PlacedUnit, UnitType } from '../types';
import { getCorePosition } from './boardGen';

/** Simple MinHeap for A* pathfinding - O(log n) insert/extract vs O(n log n) sort */
class MinHeap<T> {
  private data: T[] = [];
  private compareFn: (a: T, b: T) => number;

  constructor(compareFn: (a: T, b: T) => number) {
    this.compareFn = compareFn;
  }

  get length(): number { return this.data.length; }

  push(item: T): void {
    this.data.push(item);
    this._bubbleUp(this.data.length - 1);
  }

  pop(): T | undefined {
    if (this.data.length === 0) return undefined;
    const top = this.data[0];
    const last = this.data.pop()!;
    if (this.data.length > 0) {
      this.data[0] = last;
      this._sinkDown(0);
    }
    return top;
  }

  private _bubbleUp(i: number): void {
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (this.compareFn(this.data[i], this.data[parent]) < 0) {
        [this.data[i], this.data[parent]] = [this.data[parent], this.data[i]];
        i = parent;
      } else break;
    }
  }

  private _sinkDown(i: number): void {
    const n = this.data.length;
    while (true) {
      let smallest = i;
      const left = 2 * i + 1;
      const right = 2 * i + 2;
      if (left < n && this.compareFn(this.data[left], this.data[smallest]) < 0) smallest = left;
      if (right < n && this.compareFn(this.data[right], this.data[smallest]) < 0) smallest = right;
      if (smallest !== i) {
        [this.data[i], this.data[smallest]] = [this.data[smallest], this.data[i]];
        i = smallest;
      } else break;
    }
  }
}

export function getManhattanDistance(x1: number, y1: number, x2: number, y2: number): number {
  return Math.abs(x1 - x2) + Math.abs(y1 - y2);
}

/**
 * Checks if a tile is a Core Access Tile for a specific player.
 */
export function isCoreAccessTile(x: number, y: number, playerId: number, width: number, height: number): boolean {
  const [coreX, coreY] = getCorePosition(playerId, width, height);
  return getManhattanDistance(x, y, coreX, coreY) === 1;
}

/**
 * Checks Line of Sight between two tiles.
 * Simple raycasting.
 * HOLES do NOT block line of sight. WALLS do.
 * Units do NOT block line of sight.
 */
export function hasLineOfSight(
  x0: number, y0: number,
  x1: number, y1: number,
  tiles: Tile[],
  ignoreObstacles: boolean = false,
  precomputedWallSet?: Set<string>
): boolean {
  if (ignoreObstacles) return true;
  if (x0 === x1 && y0 === y1) return true;

  // Only WALLS block vision
  const wallSet = precomputedWallSet ?? new Set(tiles.filter(t => t.type === 'wall').map(t => `${t.x},${t.y}`));
  
  // Bresenham's Line Algorithm
  let x = x0;
  let y = y0;
  const dx = Math.abs(x1 - x0);
  const dy = Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx - dy;

  while (true) {
    if (x === x1 && y === y1) break;
    
    // Check wall (skip start tile)
    if ((x !== x0 || y !== y0) && wallSet.has(`${x},${y}`)) {
        return false;
    }

    const e2 = 2 * err;
    if (e2 > -dy) { err -= dy; x += sx; }
    if (e2 < dx) { err += dx; y += sy; }
  }
  
  return true;
}

/**
 * Traces a grid line between two points using Bresenham's algorithm.
 * Returns array of {x, y} coordinates including start and end.
 */
export function traceLine(x0: number, y0: number, x1: number, y1: number): {x:number, y:number}[] {
  const points = [];
  let x = x0;
  let y = y0;
  const dx = Math.abs(x1 - x0);
  const dy = Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx - dy;

  while (true) {
    points.push({x, y});
    if (x === x1 && y === y1) break;
    const e2 = 2 * err;
    if (e2 > -dy) { err -= dy; x += sx; }
    if (e2 < dx) { err += dx; y += sy; }
  }
  return points;
}

/**
 * Calculates the actual impact point of a projectile.
 * It stops at the first Unit or Obstacle (Wall) in the line of fire.
 * Returns the final coordinate and the unit hit (if any).
 */
export function findProjectileImpact(
  startX: number,
  startY: number,
  targetX: number,
  targetY: number,
  tiles: Tile[],
  units: PlacedUnit[]
): { x: number, y: number, hitUnit?: PlacedUnit, path: {x:number, y:number}[], blocked: boolean } {
  
  const path = traceLine(startX, startY, targetX, targetY);
  // Remove start point (the shooter)
  path.shift();

  // Pre-compute Maps for O(1) lookup instead of O(n) find() per point
  const tileMap = new Map(tiles.map(t => [`${t.x},${t.y}`, t]));
  const unitMap = new Map(units.map(u => [`${u.x},${u.y}`, u]));

  for (const point of path) {
    const key = `${point.x},${point.y}`;

    // 1. Check Terrain Obstacles (Walls block shots, Holes usually don't block projectiles but let's assume Walls only)
    const tile = tileMap.get(key);
    if (tile && tile.type === 'wall') {
        // Hit a wall
        return { x: point.x, y: point.y, path, blocked: true };
    }

    // 2. Check Units
    const unit = unitMap.get(key);
    if (unit) {
        // Hit a unit
        return { x: point.x, y: point.y, hitUnit: unit, path, blocked: false };
    }
  }

  // Reached target without hitting anything earlier
  return { x: targetX, y: targetY, path, blocked: false };
}

/**
 * Calculates valid movement tiles using BFS.
 */
export function getValidMoves(
  unit: PlacedUnit,
  range: number,
  width: number,
  height: number,
  tiles: Tile[],
  units: PlacedUnit[]
): Set<string> {
  const validMoves = new Set<string>();
  const queue: { x: number; y: number; dist: number }[] = [{ x: unit.x, y: unit.y, dist: 0 }];
  const visited = new Set<string>();
  visited.add(`${unit.x},${unit.y}`);

  // Both Walls and Holes block movement (promotion tiles and buff tiles are walkable like floor)
  const blockedMap = new Set(
    tiles.filter(t => t.type !== 'floor' && t.type !== 'promotion' && t.type !== 'buff_tile_p1' && t.type !== 'buff_tile_p2').map(t => `${t.x},${t.y}`)
  );
  // Units block movement
  const unitMap = new Set(
    units.map(u => `${u.x},${u.y}`)
  );

  const directions = [
    { dx: 0, dy: 1 },
    { dx: 0, dy: -1 },
    { dx: 1, dy: 0 },
    { dx: -1, dy: 0 },
  ];

  while (queue.length > 0) {
    const current = queue.shift()!;
    
    if (current.dist < range) {
      for (const dir of directions) {
        const nx = current.x + dir.dx;
        const ny = current.y + dir.dy;
        const key = `${nx},${ny}`;

        if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
        if (visited.has(key)) continue;

        if (blockedMap.has(key)) continue;
        if (unitMap.has(key)) continue; 

        visited.add(key);
        validMoves.add(key);
        queue.push({ x: nx, y: ny, dist: current.dist + 1 });
      }
    }
  }

  return validMoves;
}

/**
 * A* Pathfinding to get path from start to end.
 * Strictly treats units as obstacles.
 */
export function getPath(
  startX: number, 
  startY: number, 
  endX: number, 
  endY: number, 
  tiles: Tile[], 
  units: PlacedUnit[], 
  width: number, 
  height: number
): {x: number, y: number}[] {
  
  // Both Walls and Holes block pathfinding (promotion tiles and buff tiles are walkable like floor)
  const blockedMap = new Set(tiles.filter(t => t.type !== 'floor' && t.type !== 'promotion' && t.type !== 'buff_tile_p1' && t.type !== 'buff_tile_p2').map(t => `${t.x},${t.y}`));
  const unitMap = new Set(units.map(u => `${u.x},${u.y}`));

  const startNode = { x: startX, y: startY, g: 0, f: 0, parent: null as any };
  const openHeap = new MinHeap<any>((a, b) => a.f - b.f);
  openHeap.push(startNode);

  // Map from "x,y" -> node for O(1) lookup of existing open set entries
  const openMap = new Map<string, any>();
  openMap.set(`${startX},${startY}`, startNode);

  const closedSet = new Set<string>();

  while (openHeap.length > 0) {
    const current = openHeap.pop()!;
    const currentKey = `${current.x},${current.y}`;
    openMap.delete(currentKey);

    if (current.x === endX && current.y === endY) {
      const path = [];
      let curr = current;
      while (curr) {
        path.unshift({x: curr.x, y: curr.y});
        curr = curr.parent;
      }
      return path;
    }

    closedSet.add(currentKey);

    const directions = [{dx:0, dy:1}, {dx:0, dy:-1}, {dx:1, dy:0}, {dx:-1, dy:0}];

    for (const dir of directions) {
      const nx = current.x + dir.dx;
      const ny = current.y + dir.dy;
      const key = `${nx},${ny}`;

      if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
      if (closedSet.has(key)) continue;
      if (blockedMap.has(key)) continue;

      // Strict Check: Units are obstacles
      if (unitMap.has(key)) continue;

      const g = current.g + 1;
      const h = Math.abs(nx - endX) + Math.abs(ny - endY);
      const f = g + h;

      const existing = openMap.get(key);
      if (existing && g < existing.g) {
        existing.g = g;
        existing.f = f;
        existing.parent = current;
        // Re-insert with updated priority (old entry becomes stale and will be skipped via closedSet)
        openHeap.push(existing);
      } else if (!existing) {
        const node = { x: nx, y: ny, g, f, parent: current };
        openHeap.push(node);
        openMap.set(key, node);
      }
    }
  }
  return [];
}

/**
 * Calculates valid target tiles.
 */
export function getValidTargets(
  attacker: PlacedUnit,
  range: number,
  width: number,
  height: number,
  tiles: Tile[],
  effectType?: string,
  includeObstacles: boolean = false
): Set<string> {
  const validTargets = new Set<string>();

  // Pre-compute wallSet once and pass to hasLineOfSight to avoid recomputing per call
  const wallSet = new Set(tiles.filter(t => t.type === 'wall').map(t => `${t.x},${t.y}`));
  // Pre-compute tileMap for O(1) tile lookup
  const tileMap = new Map(tiles.map(t => [`${t.x},${t.y}`, t]));

  // Only iterate over tiles within range of the attacker
  const minX = Math.max(0, attacker.x - range);
  const maxX = Math.min(width - 1, attacker.x + range);
  const minY = Math.max(0, attacker.y - range);
  const maxY = Math.min(height - 1, attacker.y + range);

  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const dist = getManhattanDistance(attacker.x, attacker.y, x, y);

      // Special self-cast or immediate vicinity effects
      if (dist === 0) {
          if (effectType === 'buff_damage' || effectType === 'heal') {
              validTargets.add(`${x},${y}`);
              continue;
          }
      }

      if (dist <= range && dist > 0) {
        const tile = tileMap.get(`${x},${y}`);
        if (!tile) continue;

        // Target Logic:
        // - Cannot target WALLS unless special (Scout Sprint, Heal)
        // - Cannot target HOLES (unless it's a ranged attack passing through? No, can't attack empty space usually)

        if (tile.type === 'wall' && !includeObstacles) continue;
        if (tile.type === 'hole') continue;

        // Check Line of Sight (pass pre-computed wallSet)
        if (hasLineOfSight(attacker.x, attacker.y, x, y, tiles, includeObstacles, wallSet)) {
           validTargets.add(`${x},${y}`);
        }
      }
    }
  }

  return validTargets;
}

/**
 * Finds the nearest free adjacent tile to land on when targeting an enemy.
 * Priority: Behind > Orthogonal > Diagonal
 */
export function findTeleportLanding(
  targetX: number,
  targetY: number,
  casterX: number,
  casterY: number,
  width: number,
  height: number,
  tiles: Tile[],
  units: PlacedUnit[]
): {x: number, y: number} | null {
  const occupied = new Set(units.map(u => `${u.x},${u.y}`));
  const isBlocked = (x: number, y: number) => {
      if (x < 0 || x >= width || y < 0 || y >= height) return true;
      const t = tiles.find(tile => tile.x === x && tile.y === y);
      if (!t || t.type !== 'floor') return true;
      return occupied.has(`${x},${y}`);
  };

  // 1. Preferred: Behind the target (relative to caster)
  const dx = targetX - casterX;
  const dy = targetY - casterY;
  const dirX = Math.sign(dx);
  const dirY = Math.sign(dy);

  // Behind is target + dir
  const behindX = targetX + dirX;
  const behindY = targetY + dirY;

  if (!isBlocked(behindX, behindY)) return { x: behindX, y: behindY };

  // 2. Adjacent Orthogonal
  const ortho = [[0,1], [0,-1], [1,0], [-1,0]];
  for (const [ox, oy] of ortho) {
      const nx = targetX + ox;
      const ny = targetY + oy;
      if (!isBlocked(nx, ny)) return { x: nx, y: ny };
  }

  // 3. Diagonals
  const diag = [[1,1], [1,-1], [-1,1], [-1,-1]];
  for (const [ox, oy] of diag) {
      const nx = targetX + ox;
      const ny = targetY + oy;
      if (!isBlocked(nx, ny)) return { x: nx, y: ny };
  }

  return null;
}

/**
 * Traces a path and returns the last valid free tile before collision.
 */
export function findDashLanding(
  startX: number,
  startY: number,
  targetX: number,
  targetY: number,
  width: number,
  height: number,
  tiles: Tile[],
  units: PlacedUnit[]
): {x: number, y: number} {
   const occupied = new Set(units.map(u => `${u.x},${u.y}`));
   const isBlocked = (x: number, y: number) => {
      if (x < 0 || x >= width || y < 0 || y >= height) return true;
      const t = tiles.find(tile => tile.x === x && tile.y === y);
      if (!t || t.type !== 'floor') return true; 
      return occupied.has(`${x},${y}`);
   };

   let lastValidX = startX;
   let lastValidY = startY;

   const dist = Math.max(Math.abs(targetX - startX), Math.abs(targetY - startY));
   if (dist === 0) return {x: startX, y: startY};

   const dx = (targetX - startX) / dist;
   const dy = (targetY - startY) / dist;

   for(let i=1; i<=dist; i++) {
       const nextX = Math.round(startX + dx * i);
       const nextY = Math.round(startY + dy * i);

       if (isBlocked(nextX, nextY)) {
           return { x: lastValidX, y: lastValidY };
       }

       lastValidX = nextX;
       lastValidY = nextY;
   }

   return { x: lastValidX, y: lastValidY };
}