

export type GameMode = '1v1' | '2v2';

export type UnitType = 'Commander' | 'Assassin' | 'Knight' | 'Archer' | 'Support';

export type ThemeType = 'SNOW' | 'DESERT' | 'DARK' | 'FOREST' | 'VOLCANO' | 'TEST';

export interface Ability {
  name: string;
  description: string;
  range: number;
  apCost: number;
  cooldown: number; // Max cooldown
  effect: 'damage' | 'heal' | 'teleport_attack' | 'dash_attack' | 'buff_shield' | 'buff_damage' | 'push_stun' | 'debuff_slow' | 'debuff_extract' | 'lifesteal';
  value: number;
}

export interface UnitStats {
  cost: number;
  maxHp: number;
  movementRange: number;
  attackRange: number; // Standard attack range
  baseDamage: number;  // Standard attack damage
  icon: string;
  color: string;
  description: string;
  role: string;
  abilities: Ability[];
}

export interface ActiveBuff {
  type: 'shield' | 'damage_boost' | 'stun' | 'slow' | 'extract' | 'movement_boost';
  value: number;
  duration: number; // Turns remaining
}

export interface PlacedUnit {
  id: string;
  type: UnitType;
  ownerId: number;
  x: number;
  y: number;
  currentHp: number;
  maxHp: number;
  abilityCooldowns: number[]; // Array matching abilities index
  buffs: ActiveBuff[];
  lastMovementType?: 'walk' | 'dash' | 'jump' | 'teleport' | 'knockback' | 'perform_bash' | 'face_target' | 'perform_crimson_drain' | 'perform_commander_attack';
  lastRejuvenatedTurn?: number; // Turn number when last healed by Rejuvenate
  isDying?: boolean; // Flag for units that are dying (for death animation)
  faceTargetPosition?: { x: number; y: number }; // Target position to face when using face_target
  isPromoted?: boolean; // Flag for units that have been promoted
  hasBuffTilePromotion?: boolean; // Flag for units that have been promoted via buff tile
}

export interface Player {
  id: number;
  name: string;
  color: string;
  gold: number;
  inventory: UnitType[];
  isReady: boolean;
  coreDamage: number; // 0 to 4. 4 = Win for the attacker (Loss for owner)
}

export type TileType = 'floor' | 'wall' | 'hole' | 'promotion' | 'buff_tile_p1' | 'buff_tile_p2';

export interface Tile {
  x: number;
  y: number;
  type: TileType;
}

export interface SavedMap {
  id: string;
  name: string;
  width: number;
  height: number;
  layout: string[]; // Array of strings representing rows
  p1Core?: { x: number, y: number };
  p2Core?: { x: number, y: number };
  createdAt: number;
}

export interface GameConfig {
  mode: GameMode;
  width: number;
  height: number;
  usePreset?: boolean;
  customMapLayout?: string[];
  customCores?: { p1: { x: number, y: number }, p2: { x: number, y: number } };
  playerNames?: string[];
  theme?: ThemeType;
  isTestMode?: boolean;
  botPlayers?: number[]; // Array of player IDs that are bots
  botDifficulty?: 'easy' | 'medium' | 'hard';
  chessMode?: boolean; // Chess Mode: fixed top-down orthographic camera with 2D tiles
}

export interface VisualEffect {
  id: string;
  type: 'arrow' | 'shockwave' | 'spark' | 'heal' | 'energy_arrow' | 'light_burst' | 'lifesteal' | 'motion_trail' | 'impact_flash' | 'distortion_ripple' | 'promotion_glow' | 'promotion_burst' | 'buff_tile_promotion';
  startX: number;
  startY: number;
  endX: number;
  endY: number;
  color: string;
  delay?: number;
}

// --- LOGGING TYPES ---
export type LogStyle = 'normal' | 'p1' | 'p2' | 'unit' | 'damage' | 'heal' | 'kill' | 'ability';

export interface LogSegment {
  text: string;
  style?: LogStyle;
}

export interface LogEntry {
  id: string;
  turn: number;
  segments: LogSegment[];
}

export type GamePhase = 'SETUP' | 'MAP_EDITOR' | 'PLACEMENT' | 'READY' | 'INITIATIVE' | 'BATTLE' | 'GAME_OVER';