

import { UnitStats, UnitType, ThemeType } from './types';

export const CORE_MAX_OVERLOAD = 4;

const EXTRACT_ABILITY = {
  name: 'Extract',
  description: 'Melee. Mark enemy. Evaporates if they stay near Core for 2 turns.',
  range: 1, // Changed to Melee range
  apCost: 1,
  cooldown: 1,
  effect: 'debuff_extract',
  value: 0
} as const;

export const UNIT_DATA: Record<UnitType, UnitStats> = {
  Commander: {
    role: 'Leader',
    cost: 0,
    maxHp: 24,
    movementRange: 2,
    attackRange: 1,
    baseDamage: 5,
    icon: '👑',
    color: 'bg-yellow-400',
    description: 'Central power piece. Buffs nearby allies.',
    abilities: [
      {
        name: 'Rally of War',
        description: 'Allies within 3 tiles gain +2 DMG next attack.',
        range: 0,
        apCost: 1,
        cooldown: 4,
        effect: 'buff_damage',
        value: 2
      },
      EXTRACT_ABILITY
    ]
  },
  Assassin: {
    role: 'Infiltrator',
    cost: 4,
    maxHp: 12,
    movementRange: 3,
    attackRange: 1,
    baseDamage: 3,
    icon: '🗡️',
    color: 'bg-purple-500',
    description: 'High mobility burst damage.',
    abilities: [
      {
        name: 'Shadow Step',
        description: 'Teleport 3 tiles, then deal 3 DMG to adjacent enemy.',
        range: 3,
        apCost: 1,
        cooldown: 3,
        effect: 'teleport_attack',
        value: 3
      },
      {
        name: 'Soul Drain',
        description: 'Melee. Deal 4 DMG and heal 2 HP.',
        range: 1,
        apCost: 1,
        cooldown: 3,
        effect: 'lifesteal', 
        value: 4
      },
      EXTRACT_ABILITY
    ]
  },
  Knight: {
    role: 'Bruiser',
    cost: 3,
    maxHp: 18,
    movementRange: 2,
    attackRange: 1,
    baseDamage: 3,
    icon: '⚔️',
    color: 'bg-blue-500',
    description: 'Frontline engager and controller.',
    abilities: [
      {
        name: 'Charge Strike',
        description: 'Dash 2 tiles and deal 4 DMG to adjacent enemies.',
        range: 2,
        apCost: 1,
        cooldown: 3,
        effect: 'dash_attack',
        value: 4
      },
      {
        name: 'Shield Bash',
        description: '2 DMG. Push 3 tiles. +3 Bonus DMG on wall slam.',
        range: 1,
        apCost: 1,
        cooldown: 3,
        effect: 'push_stun',
        value: 2
      },
      EXTRACT_ABILITY
    ]
  },
  Archer: {
    role: 'Ranged DPS',
    cost: 3,
    maxHp: 10,
    movementRange: 2,
    attackRange: 4,
    baseDamage: 2,
    icon: '🏹',
    color: 'bg-orange-400',
    description: 'Long range pressure and control.',
    abilities: [
      {
        name: 'Power Shot',
        description: 'Deal 4 DMG to target within 4 tiles.',
        range: 4,
        apCost: 1,
        cooldown: 3,
        effect: 'damage',
        value: 4
      },
      {
        name: 'Pinning Arrow',
        description: '2 DMG. Target -1 Move next turn. Root if Move < 1.',
        range: 4,
        apCost: 1,
        cooldown: 3,
        effect: 'debuff_slow',
        value: 2
      },
      EXTRACT_ABILITY
    ]
  },
  Support: {
    role: 'Guardian',
    cost: 4,
    maxHp: 16,
    movementRange: 2,
    attackRange: 3, // Increased from 1 to 3
    baseDamage: 2,
    icon: '⚕️',
    color: 'bg-teal-400',
    description: 'Healer and Protector.',
    abilities: [
      {
        name: 'Rejuvenate',
        description: 'Heal ally for 5 HP. Target cannot be healed again for 3 turns.',
        range: 2,
        apCost: 1,
        cooldown: 0, // 0 Cooldown, limited by target debounce
        effect: 'heal',
        value: 5
      },
      {
        name: 'Shield Wall',
        description: 'Grant adjacent ally +6 Temp HP.',
        range: 1,
        apCost: 1,
        cooldown: 3,
        effect: 'buff_shield',
        value: 6
      },
      EXTRACT_ABILITY
    ]
  },
};

export const STARTING_GOLD = 20;

export const PLAYER_COLORS = [
  'text-cyan-600 border-cyan-600',
  'text-rose-600 border-rose-600',
  'text-amber-600 border-amber-600',
  'text-purple-600 border-purple-600',
];

// 13x13 Map Preset
// P2 Core Top (6,0), P1 Core Bottom (6,12)
export const PRESET_MAP_LAYOUT = [
  "......C......", // 0
  ".............", // 1
  "....###.###..", // 2
  "....#.....#..", // 3
  "....#.....#..", // 4
  "....###.###..", // 5
  ".............", // 6 (Mid)
  "..###.###....", // 7
  "..#.....#....", // 8
  "..#.....#....", // 9
  "..###.###....", // 10
  ".............", // 11
  "......C......"  // 12
];

// 9x9 Spell Test Arena
export const SPELL_TEST_LAYOUT = [
  "#.......#",
  ".........",
  ".........",
  ".........",
  ".........",
  ".........",
  ".........",
  ".........",
  "#.......#"
];

export interface MapThemeData {
  id: ThemeType;
  name: string;
  floorEven: string;
  floorOdd: string;
  wallBase: string;
  wallFoliage: string;
  wallAccent: string;
  hole: string;
  background: string;
  ambientLight: number;
  dirLight: number;
  dirLightColor: string;
  hasStars: boolean;
}

export const MAP_THEMES: Record<ThemeType, MapThemeData> = {
  SNOW: {
    id: 'SNOW', name: 'Crystal Frost',
    floorEven: '#EEF2FF', floorOdd: '#E0E7FF',
    wallBase: '#94A3B8', wallFoliage: '#CBD5E1', wallAccent: '#BAE6FD',
    hole: '#1E293B', background: '#0F172A',
    ambientLight: 1.0, dirLight: 0.9, dirLightColor: '#E0F2FE', hasStars: true
  },
  DESERT: {
    id: 'DESERT', name: 'Golden Sands',
    floorEven: '#FEF3C7', floorOdd: '#FDE68A',
    wallBase: '#92400E', wallFoliage: '#B45309', wallAccent: '#FBBF24',
    hole: '#451A03', background: '#7C3AED',
    ambientLight: 1.3, dirLight: 0.7, dirLightColor: '#FFFBEB', hasStars: false
  },
  DARK: {
    id: 'DARK', name: 'Neon Abyss',
    floorEven: '#1E1B4B', floorOdd: '#272462',
    wallBase: '#0F0A2E', wallFoliage: '#4C1D95', wallAccent: '#C084FC',
    hole: '#030014', background: '#030014',
    ambientLight: 0.5, dirLight: 0.9, dirLightColor: '#E9D5FF', hasStars: true
  },
  FOREST: {
    id: 'FOREST', name: 'Meadow',
    floorEven: '#D1FAE5', floorOdd: '#A7F3D0',
    wallBase: '#78716C', wallFoliage: '#A8A29E', wallAccent: '#D6D3D1',
    hole: '#6B7280', background: '#ECFDF5',
    ambientLight: 1.4, dirLight: 0.6, dirLightColor: '#FFFFFF', hasStars: false
  },
  VOLCANO: {
    id: 'VOLCANO', name: 'Inferno',
    floorEven: '#44403C', floorOdd: '#57534E',
    wallBase: '#1C1917', wallFoliage: '#292524', wallAccent: '#FB923C',
    hole: '#0C0A09', background: '#1C0505',
    ambientLight: 0.6, dirLight: 1.0, dirLightColor: '#FDBA74', hasStars: true
  },
  TEST: {
    id: 'TEST', name: 'Test Arena',
    floorEven: '#F1F5F9', floorOdd: '#E2E8F0',
    wallBase: '#475569', wallFoliage: '#64748B', wallAccent: '#94A3B8',
    hole: '#0F172A', background: '#334155',
    ambientLight: 1.0, dirLight: 0.5, dirLightColor: '#FFFFFF', hasStars: false
  }
};