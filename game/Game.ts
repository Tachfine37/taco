
import { GameMode, GamePhase, Player, Tile, PlacedUnit, UnitType, GameConfig, ActiveBuff, VisualEffect, LogEntry, LogSegment } from '../types';
import { createGrid, getValidSpawnZone, getCorePosition } from '../utils/boardGen';
import { getValidMoves, getValidTargets, getManhattanDistance, findTeleportLanding, findDashLanding, hasLineOfSight, findProjectileImpact } from '../utils/battleLogic';
import { STARTING_GOLD, UNIT_DATA, PLAYER_COLORS, CORE_MAX_OVERLOAD, SPELL_TEST_LAYOUT } from '../constants';

export interface GameState {
    phase: GamePhase;
    config: GameConfig | null;
    tiles: Tile[];
    players: Player[];
    currentPlayerIndex: number;
    placedUnits: PlacedUnit[];
    turnNumber: number;
    resourcePA: number;
    resourcePM: number;
    battleLogs: LogEntry[];
    winner: string | null;
    diceRolls: { p1: number, p2: number } | null;
    isTestMode: boolean;
}

export class Game {
    public state: GameState;
    private listeners: ((state: GameState) => void)[] = [];

    constructor() {
        this.state = {
            phase: 'SETUP',
            config: null,
            tiles: [],
            players: [],
            currentPlayerIndex: 0,
            placedUnits: [],
            turnNumber: 0,
            resourcePA: 0,
            resourcePM: 0,
            battleLogs: [],
            winner: null,
            diceRolls: null,
            isTestMode: false,
        };
    }

    subscribe(listener: (state: GameState) => void) {
        this.listeners.push(listener);
        return () => {
            this.listeners = this.listeners.filter(l => l !== listener);
        };
    }

    private notify() {
        this.listeners.forEach(l => l(this.state));
    }

    logEvent(segments: LogSegment[]) {
        const newEntry: LogEntry = {
            id: Math.random().toString(36).substr(2, 9),
            turn: this.state.turnNumber || 1,
            segments
        };
        this.state.battleLogs = [newEntry, ...this.state.battleLogs].slice(0, 50);
        this.notify();
    }

    addLog(msg: string) {
        this.logEvent([{ text: msg }]);
    }

    initGame(cfg: GameConfig) {
        let finalConfig = { ...cfg };
        
        // Check for Test Mode specific overrides
        if (cfg.isTestMode) {
            finalConfig.customMapLayout = SPELL_TEST_LAYOUT;
            finalConfig.theme = 'TEST';
            this.state.isTestMode = true;
        } else {
            this.state.isTestMode = false;
        }

        if (cfg.customMapLayout && !cfg.customCores && !cfg.isTestMode) {
            // Attempt to find the map in storage that matches this layout
            if (typeof window !== 'undefined') {
                const stored = localStorage.getItem('tactical_grid_maps');
                if (stored) {
                    try {
                        const maps = JSON.parse(stored);
                        const match = maps.find((m: any) => JSON.stringify(m.layout) === JSON.stringify(cfg.customMapLayout));
                        if (match) {
                            finalConfig.customCores = { p1: match.p1Core, p2: match.p2Core };
                        }
                    } catch(e) {}
                }
            }
        }

        const numPlayers = finalConfig.mode === '1v1' ? 2 : 4;
        const newPlayers: Player[] = Array.from({ length: numPlayers }, (_, i) => ({
            id: i,
            name: (cfg.playerNames && cfg.playerNames[i]) ? cfg.playerNames[i] : `Player ${i + 1}`,
            color: PLAYER_COLORS[i],
            gold: cfg.isTestMode ? 100 : STARTING_GOLD,
            inventory: ['Commander'],
            isReady: false,
            coreDamage: 0,
        }));

        this.state = {
            ...this.state,
            config: finalConfig,
            tiles: createGrid(finalConfig),
            placedUnits: [],
            battleLogs: [],
            players: newPlayers,
            phase: 'PLACEMENT',
            currentPlayerIndex: -1, // -1 for simultaneous placement in multiplayer
            turnNumber: 0,
            resourcePA: 0,
            resourcePM: 0,
            winner: null,
            diceRolls: null,
        };

        if (cfg.isTestMode) {
            this.addLog("ARENA MODE: High Gold, 5 PA & 5 PM per turn.");
        }

        this.notify();
    }

    purchaseUnits(playerId: number, units: UnitType[]) {
        const player = this.state.players.find(p => p.id === playerId);
        if (!player) return;

        // If player is ready, they can't purchase more units
        if (player.isReady) return;

        const cost = units.reduce((sum, u) => sum + UNIT_DATA[u].cost, 0);
        if (player.gold >= cost) {
            this.state.players = this.state.players.map(p =>
                p.id === playerId
                    ? { ...p, gold: p.gold - cost, inventory: [...p.inventory, ...units], isReady: false }
                    : p
            );
            this.notify();
        }
    }

    placeUnit(playerId: number, unitType: UnitType, x: number, y: number, inventoryIndex: number): boolean {
        if (!this.state.config) return false;
        const player = this.state.players.find(p => p.id === playerId);
        if (!player) return false;

        // If player is ready, they can't place more units
        if (player.isReady) return false;
        
        // In placement phase, only allow placing if it's this player's turn (or if all previous players are ready)
        // Check if any previous player (lower ID) is not ready
        if (this.state.phase === 'PLACEMENT') {
            for (let i = 0; i < playerId; i++) {
                const prevPlayer = this.state.players.find(p => p.id === i);
                if (prevPlayer && !prevPlayer.isReady) {
                    return false; // Previous player must be ready first
                }
            }
        }

        const isValidZone = getValidSpawnZone(x, y, this.state.config.width, this.state.config.height, playerId, this.state.config.mode, this.state.config.customCores);
        const isOccupied = this.state.placedUnits.some(u => u.x === x && u.y === y);
        const tile = this.state.tiles.find(t => t.x === x && t.y === y);
        const isFloor = tile?.type === 'floor';

        const myCore = getCorePosition(playerId, this.state.config.width, this.state.config.height, this.state.config.usePreset, this.state.config.customCores);
        const isNearCore = getManhattanDistance(x, y, myCore[0], myCore[1]) <= 1;

        if (isNearCore && !this.state.isTestMode) {
            return false;
        }

        if (!isValidZone || isOccupied || !isFloor) {
            return false;
        }

        const stats = UNIT_DATA[unitType];
        const newUnit: PlacedUnit = {
            id: Math.random().toString(36).substr(2, 9),
            type: unitType,
            ownerId: playerId,
            x,
            y,
            currentHp: stats.maxHp,
            maxHp: stats.maxHp,
            abilityCooldowns: new Array(stats.abilities.length).fill(0),
            buffs: []
        };

        this.state.placedUnits = [...this.state.placedUnits, newUnit];

        const newInventory = [...player.inventory];
        newInventory.splice(inventoryIndex, 1);

        this.state.players = this.state.players.map(p =>
            p.id === playerId ? { ...p, inventory: newInventory } : p
        );

        this.notify();
        return true;
    }

    removeUnit(playerId: number, unitId: string) {
        const unitToRemove = this.state.placedUnits.find(u => u.id === unitId);
        if (!unitToRemove || unitToRemove.ownerId !== playerId) return;

        const player = this.state.players.find(p => p.id === playerId);
        if (!player || player.isReady) return; // Can't remove units if ready
        
        // In placement phase, only allow removing if it's this player's turn
        if (this.state.phase === 'PLACEMENT') {
            for (let i = 0; i < playerId; i++) {
                const prevPlayer = this.state.players.find(p => p.id === i);
                if (prevPlayer && !prevPlayer.isReady) {
                    return; // Previous player must be ready first
                }
            }
        }

        this.state.players = this.state.players.map(p =>
            p.id === playerId ? { ...p, inventory: [...p.inventory, unitToRemove.type], isReady: false } : p
        );
        this.state.placedUnits = this.state.placedUnits.filter(u => u.id !== unitId);
        this.notify();
    }

    setPlayerReady(playerId: number): boolean {
        const player = this.state.players.find(p => p.id === playerId);
        if (!player) return false;

        // Must deploy all units before ready
        if (player.inventory.length > 0) return false;

        // Set player as ready
        this.state.players = this.state.players.map(p =>
            p.id === playerId ? { ...p, isReady: true } : p
        );

        // Check if all players are ready
        const allReady = this.state.players.every(p => p.isReady);
        if (allReady) {
            this.state.phase = 'READY';
            this.state.currentPlayerIndex = -1;
        }

        this.notify();
        return true;
    }

    resolveInitiative() {
        let p1Roll = 0, p2Roll = 0;
        do {
            p1Roll = Math.floor(Math.random() * 6) + 1 + Math.floor(Math.random() * 6) + 1;
            p2Roll = Math.floor(Math.random() * 6) + 1 + Math.floor(Math.random() * 6) + 1;
        } while (p1Roll === p2Roll);

        this.state.diceRolls = { p1: p1Roll, p2: p2Roll };
        const winnerIdx = p1Roll > p2Roll ? 0 : 1;
        this.notify();
        return winnerIdx;
    }

    startBattle(winnerIdx: number) {
        this.state.phase = 'BATTLE';
        this.state.turnNumber = 1;
        this.state.currentPlayerIndex = winnerIdx;
        const initialResources = this.state.isTestMode ? 5 : 2;
        this.state.resourcePA = initialResources;
        this.state.resourcePM = initialResources;
        
        this.logEvent([
            { text: "Game Start! " },
            { text: this.state.players[winnerIdx].name, style: winnerIdx === 0 ? 'p1' : 'p2' },
            { text: " wins initiative." }
        ]);
        
        this.notify();
    }

    endTurn() {
        if (!this.state.config) return;

        const currentPlayerIndex = this.state.currentPlayerIndex;
        const enemyId = (currentPlayerIndex + 1) % this.state.players.length;

        // --- WIN CONDITION LOGIC (Adjacent to Core) ---
        if (!this.state.isTestMode) {
            const enemyCorePos = getCorePosition(enemyId, this.state.config.width, this.state.config.height, this.state.config.usePreset, this.state.config.customCores);

            const isCapturing = this.state.placedUnits.filter(u => !u.isDying).some(u =>
                u.ownerId === currentPlayerIndex &&
                getManhattanDistance(u.x, u.y, enemyCorePos[0], enemyCorePos[1]) === 1
            );

            const updatedPlayers = [...this.state.players];
            const enemyPlayer = updatedPlayers[enemyId];

            if (isCapturing) {
                enemyPlayer.coreDamage += 1;
                this.logEvent([
                    { text: "⚠️ Core Breached! Charge: " },
                    { text: `${enemyPlayer.coreDamage}/${CORE_MAX_OVERLOAD}`, style: 'damage' }
                ]);
            } else {
                if (enemyPlayer.coreDamage < 2) enemyPlayer.coreDamage = 0;
                else if (enemyPlayer.coreDamage > 2 && enemyPlayer.coreDamage < 4) enemyPlayer.coreDamage = 2;
            }

            if (enemyPlayer.coreDamage >= CORE_MAX_OVERLOAD) {
                this.state.players = updatedPlayers;
                this.state.phase = 'GAME_OVER';
                this.state.winner = this.state.players[currentPlayerIndex].name;
                this.notify();
                return;
            }
            this.state.players = updatedPlayers;
        }

        // --- Process Buffs & Extraction ---
        let dyingUnitIds = new Set<string>();

        const processedUnits = this.state.placedUnits.map(u => {
            if (!u.isDying && u.ownerId === currentPlayerIndex) {
                const nextBuffs: ActiveBuff[] = [];
                for (const b of u.buffs) {
                    const nextDuration = b.duration - 1;
                    
                    if (!this.state.isTestMode && b.type === 'extract' && nextDuration <= 0) {
                        let isNearEnemyCore = false;
                        for (let pid = 0; pid < this.state.players.length; pid++) {
                            if (pid !== u.ownerId) {
                                const opponentCore = getCorePosition(pid, this.state.config!.width, this.state.config!.height, this.state.config!.usePreset, this.state.config!.customCores);
                                if (getManhattanDistance(u.x, u.y, opponentCore[0], opponentCore[1]) <= 1) {
                                    isNearEnemyCore = true;
                                    break;
                                }
                            }
                        }
                        if (isNearEnemyCore) {
                            dyingUnitIds.add(u.id);
                            this.logEvent([
                                { text: u.type, style: 'unit' },
                                { text: " evaporated by Extraction!", style: 'kill' }
                            ]);
                        }
                    }
                    
                    if (nextDuration > 0) nextBuffs.push({ ...b, duration: nextDuration });
                }
                return { ...u, buffs: nextBuffs };
            }
            return u;
        });

        const nextUnits = processedUnits.map(u => {
            if (dyingUnitIds.has(u.id)) return { ...u, isDying: true };
            return u;
        });
        this.state.placedUnits = nextUnits;

        // Setup Next Turn
        const nextPlayerIdx = (currentPlayerIndex + 1) % this.state.players.length;
        const nextTurnNum = this.state.turnNumber + 1;

        this.state.currentPlayerIndex = nextPlayerIdx;
        this.state.turnNumber = nextTurnNum;
        
        // Resource Refresh
        const refreshAmount = this.state.isTestMode ? 5 : 2;
        this.state.resourcePA = refreshAmount;
        this.state.resourcePM = refreshAmount;

        this.state.placedUnits = this.state.placedUnits.map(u =>
            u.ownerId === nextPlayerIdx
                ? { ...u, abilityCooldowns: u.abilityCooldowns.map(cd => Math.max(0, cd - 1)) }
                : u
        );

        this.logEvent([
            { text: `${this.state.players[nextPlayerIdx].name}'s`, style: nextPlayerIdx === 0 ? 'p1' : 'p2' },
            { text: " turn started." }
        ]);

        this.notify();
    }

    moveUnit(unitId: string, x: number, y: number): VisualEffect[] {
        if (this.state.resourcePM <= 0) return [];

        const unitIndex = this.state.placedUnits.findIndex(u => u.id === unitId);
        if (unitIndex === -1) return [];

        const unit = this.state.placedUnits[unitIndex];
        if (unit.ownerId !== this.state.currentPlayerIndex) return [];

        const effects: VisualEffect[] = [];
        
        // Check if unit is stepping on a promotion tile and not already promoted
        // NOTE: Promotion tiles (yellow) are disabled - they have no effect
        const targetTile = this.state.tiles.find(t => t.x === x && t.y === y);
        const shouldPromote = false; // Disabled: targetTile?.type === 'promotion' && !unit.isPromoted;
        
        // Check if unit is stepping on a buff tile and not already buff tile promoted
        const isBuffTileP1 = targetTile?.type === 'buff_tile_p1';
        const isBuffTileP2 = targetTile?.type === 'buff_tile_p2';
        const isBuffTile = isBuffTileP1 || isBuffTileP2;
        const shouldBuffTilePromote = isBuffTile && !unit.hasBuffTilePromotion;
        
        // Determine which player owns this buff tile
        const buffTileOwnerId = isBuffTileP1 ? 0 : (isBuffTileP2 ? 1 : -1);
        const isOwnBuffTile = buffTileOwnerId !== -1 && buffTileOwnerId === unit.ownerId;
        
        if (shouldPromote) {
            // Check if tile is in enemy territory
            const config = this.state.config;
            if (config) {
                let isEnemyTerritory = false;
                
                if (config.mode === '2v2') {
                    // In 2v2: Team 1 (0,1) vs Team 2 (2,3)
                    if (unit.ownerId === 0 || unit.ownerId === 1) {
                        // Team 1 - enemy territory is Team 2's side (bottom half typically)
                        const midY = Math.floor(config.height / 2);
                        isEnemyTerritory = y >= midY;
                    } else {
                        // Team 2 - enemy territory is Team 1's side (top half typically)
                        const midY = Math.floor(config.height / 2);
                        isEnemyTerritory = y < midY;
                    }
                } else {
                    // 1v1 mode
                    const [myCoreX, myCoreY] = getCorePosition(
                        unit.ownerId,
                        config.width,
                        config.height,
                        config.usePreset || false,
                        config.customCores
                    );
                    const [enemyCoreX, enemyCoreY] = getCorePosition(
                        unit.ownerId === 0 ? 1 : 0,
                        config.width,
                        config.height,
                        config.usePreset || false,
                        config.customCores
                    );
                    
                    // Check if we're closer to enemy core than our own (enemy territory)
                    const distToMyCore = Math.abs(x - myCoreX) + Math.abs(y - myCoreY);
                    const distToEnemyCore = Math.abs(x - enemyCoreX) + Math.abs(y - enemyCoreY);
                    isEnemyTerritory = distToEnemyCore < distToMyCore;
                }
                
                if (isEnemyTerritory) {
                    // Apply promotion
                    const baseStats = UNIT_DATA[unit.type];
                    const promotionHpBonus = Math.floor(baseStats.maxHp * 0.5); // +50% HP
                    const promotionDamageBonus = Math.floor(baseStats.baseDamage * 0.5); // +50% damage
                    const promotionMovementBonus = 1; // +1 movement
                    
                    this.state.placedUnits = this.state.placedUnits.map(u => {
                        if (u.id === unitId) {
                            const newMaxHp = u.maxHp + promotionHpBonus;
                            const newCurrentHp = Math.min(u.currentHp + promotionHpBonus, newMaxHp);
                            return {
                                ...u,
                                x,
                                y,
                                maxHp: newMaxHp,
                                currentHp: newCurrentHp,
                                isPromoted: true,
                                lastMovementType: 'walk',
                                buffs: [
                                    ...u.buffs,
                                    {
                                        type: 'damage_boost',
                                        value: promotionDamageBonus,
                                        duration: 999 // Permanent
                                    }
                                ]
                            };
                        }
                        return u;
                    });
                    
                    // Create visual effects
                    effects.push({
                        id: `promotion_glow_${Math.random()}`,
                        type: 'promotion_glow',
                        startX: x,
                        startY: y,
                        endX: x,
                        endY: y,
                        color: '#FFD700', // Gold
                        delay: 0
                    });
                    
                    effects.push({
                        id: `promotion_burst_${Math.random()}`,
                        type: 'promotion_burst',
                        startX: x,
                        startY: y,
                        endX: x,
                        endY: y,
                        color: '#FFD700', // Gold
                        delay: 0.2
                    });
                    
                    this.logEvent([
                        { text: this.state.players[this.state.currentPlayerIndex].name, style: this.state.currentPlayerIndex === 0 ? 'p1' : 'p2' },
                        { text: ` - ` },
                        { text: unit.type, style: 'unit' },
                        { text: ` has been PROMOTED! +${promotionHpBonus} HP, +${promotionDamageBonus} DMG, +${promotionMovementBonus} MOV` }
                    ]);
                } else {
                    // Not in enemy territory, just move normally
                    this.state.placedUnits = this.state.placedUnits.map(u =>
                        u.id === unitId ? { ...u, x, y, lastMovementType: 'walk' } : u
                    );
                }
            } else {
                // No config, just move normally
                this.state.placedUnits = this.state.placedUnits.map(u =>
                    u.id === unitId ? { ...u, x, y, lastMovementType: 'walk' } : u
                );
            }
        } else if (shouldBuffTilePromote && isOwnBuffTile) {
            // Apply buff tile promotion when unit steps on their OWN buff tile
            const buffHpBonus = 5; // +5 max HP
            const buffDamageBonus = 2; // +2 attack damage
            const buffMovementBonus = 2; // +2 movement range
            
            this.state.placedUnits = this.state.placedUnits.map(u => {
                if (u.id === unitId) {
                    const newMaxHp = u.maxHp + buffHpBonus;
                    const newCurrentHp = Math.min(u.currentHp + buffHpBonus, newMaxHp);
                    return {
                        ...u,
                        x,
                        y,
                        maxHp: newMaxHp,
                        currentHp: newCurrentHp,
                        hasBuffTilePromotion: true,
                        lastMovementType: 'walk',
                        buffs: [
                            ...u.buffs,
                            {
                                type: 'damage_boost',
                                value: buffDamageBonus,
                                duration: 999 // Permanent
                            },
                            {
                                type: 'movement_boost',
                                value: buffMovementBonus,
                                duration: 999 // Permanent
                            }
                        ]
                    };
                }
                return u;
            });
            
            // Create visual effects for promotion
            effects.push({
                id: `buff_tile_promotion_${Math.random()}`,
                type: 'buff_tile_promotion',
                startX: x,
                startY: y,
                endX: x,
                endY: y,
                color: buffTileOwnerId === 0 ? '#3B82F6' : '#EF4444', // Blue for P1, Red for P2
                delay: 0
            });
            
            this.logEvent([
                { text: this.state.players[this.state.currentPlayerIndex].name, style: this.state.currentPlayerIndex === 0 ? 'p1' : 'p2' },
                { text: ` - ` },
                { text: unit.type, style: 'unit' },
                { text: ` has been PROMOTED via Buff Tile! +${buffHpBonus} HP, +${buffDamageBonus} DMG, +${buffMovementBonus} MOV` }
            ]);
        } else {
            // Not a promotion tile or already promoted, just move normally
            this.state.placedUnits = this.state.placedUnits.map(u =>
                u.id === unitId ? { ...u, x, y, lastMovementType: 'walk' } : u
            );
        }
        
        this.state.resourcePM -= 1;
        
        if (!shouldPromote && !shouldBuffTilePromote) {
            this.logEvent([
                { text: this.state.players[this.state.currentPlayerIndex].name, style: this.state.currentPlayerIndex === 0 ? 'p1' : 'p2' },
                { text: ` - ` },
                { text: unit.type, style: 'unit' },
                { text: ` moved from (${unit.x},${unit.y}) to (${x},${y})` }
            ]);
        }
        
        this.notify();
        return effects;
    }

    // Helper function to check and apply buff tile promotion
    private checkAndApplyBuffTilePromotion(unitId: string, x: number, y: number, effects: VisualEffect[]): void {
        const unit = this.state.placedUnits.find(u => u.id === unitId);
        if (!unit || unit.hasBuffTilePromotion) return;

        const targetTile = this.state.tiles.find(t => t.x === x && t.y === y);
        const isBuffTileP1 = targetTile?.type === 'buff_tile_p1';
        const isBuffTileP2 = targetTile?.type === 'buff_tile_p2';
        const isBuffTile = isBuffTileP1 || isBuffTileP2;
        
        if (!isBuffTile) return;

        // Determine which player owns this buff tile
        const buffTileOwnerId = isBuffTileP1 ? 0 : (isBuffTileP2 ? 1 : -1);
        const isOwnBuffTile = buffTileOwnerId !== -1 && buffTileOwnerId === unit.ownerId;

        // Only apply if unit steps on their OWN buff tile
        if (!isOwnBuffTile) return;

        // Apply buff tile promotion
        const buffHpBonus = 5; // +5 max HP
        const buffDamageBonus = 2; // +2 attack damage
        const buffMovementBonus = 2; // +2 movement range

        this.state.placedUnits = this.state.placedUnits.map(u => {
            if (u.id === unitId) {
                const newMaxHp = u.maxHp + buffHpBonus;
                const newCurrentHp = Math.min(u.currentHp + buffHpBonus, newMaxHp);
                return {
                    ...u,
                    maxHp: newMaxHp,
                    currentHp: newCurrentHp,
                    hasBuffTilePromotion: true,
                    buffs: [
                        ...u.buffs,
                        {
                            type: 'damage_boost',
                            value: buffDamageBonus,
                            duration: 999 // Permanent
                        },
                        {
                            type: 'movement_boost',
                            value: buffMovementBonus,
                            duration: 999 // Permanent
                        }
                    ]
                };
            }
            return u;
        });

        // Create visual effects for promotion
        effects.push({
            id: `buff_tile_promotion_${Math.random()}`,
            type: 'buff_tile_promotion',
            startX: x,
            startY: y,
            endX: x,
            endY: y,
            color: buffTileOwnerId === 0 ? '#3B82F6' : '#EF4444', // Blue for P1, Red for P2
            delay: 0
        });

        this.logEvent([
            { text: this.state.players[this.state.currentPlayerIndex].name, style: this.state.currentPlayerIndex === 0 ? 'p1' : 'p2' },
            { text: ` - ` },
            { text: unit.type, style: 'unit' },
            { text: ` has been PROMOTED via Buff Tile! +${buffHpBonus} HP, +${buffDamageBonus} DMG, +${buffMovementBonus} MOV` }
        ]);
    }

    private applyDamage(unit: PlacedUnit, amount: number): PlacedUnit {
        let damage = amount;
        let newBuffs = [...unit.buffs];
        const shieldBuffIndex = newBuffs.findIndex(b => b.type === 'shield');
        if (shieldBuffIndex >= 0) {
            const shield = newBuffs[shieldBuffIndex];
            if (shield.value >= damage) {
                newBuffs[shieldBuffIndex] = { ...shield, value: shield.value - damage };
                damage = 0;
            } else {
                damage -= shield.value;
                newBuffs.splice(shieldBuffIndex, 1);
            }
        }
        const newHp = Math.max(0, unit.currentHp - damage);
        return {
            ...unit,
            buffs: newBuffs,
            currentHp: newHp,
            isDying: newHp <= 0 ? true : undefined
        };
    }

    attackUnit(attackerId: string, targetX: number, targetY: number): VisualEffect[] {
        if (this.state.resourcePA <= 0) return [];
        if (!this.state.config) return [];

        const attacker = this.state.placedUnits.find(u => u.id === attackerId);
        if (!attacker) return [];

        // Projectile collision check for ranged attacks
        let actualTarget: PlacedUnit | undefined;
        let impactX = targetX;
        let impactY = targetY;

        if (UNIT_DATA[attacker.type].attackRange > 1) {
            const impact = findProjectileImpact(attacker.x, attacker.y, targetX, targetY, this.state.tiles, this.state.placedUnits.filter(u => u.id !== attacker.id && !u.isDying));
            impactX = impact.x;
            impactY = impact.y;
            
            if (impact.x !== targetX || impact.y !== targetY) {
                // Shot blocked
                this.logEvent([
                    { text: this.state.players[this.state.currentPlayerIndex].name, style: this.state.currentPlayerIndex === 0 ? 'p1' : 'p2' },
                    { text: ` - ${attacker.type}'s attack was blocked!` }
                ]);
                this.state.resourcePA -= 1;
                this.notify();
                return [];
            }
            actualTarget = impact.hitUnit;
        } else {
            actualTarget = this.state.placedUnits.find(u => u.x === targetX && u.y === targetY && !u.isDying);
        }

        if (!actualTarget) {
            this.state.resourcePA -= 1;
            this.notify();
            return [];
        }

        let dmg = UNIT_DATA[attacker.type].baseDamage;
        const dmgBuff = attacker.buffs.find(b => b.type === 'damage_boost');
        if (dmgBuff) dmg = dmg + dmgBuff.value;

        // Special handling for Commander attack animation
        if (attacker.type === 'Commander') {
            // Trigger Commander attack animation
            this.state.placedUnits = this.state.placedUnits.map(u => {
                if (u.id === attacker.id) {
                    return { 
                        ...u, 
                        lastMovementType: 'perform_commander_attack',
                        faceTargetPosition: { x: actualTarget!.x, y: actualTarget!.y }
                    };
                }
                return u;
            });

            // Delay damage application to sync with animation (0.5s total animation)
            setTimeout(() => {
                const freshAttacker = this.state.placedUnits.find(u => u.id === attackerId);
                const freshTarget = this.state.placedUnits.find(u => u.x === impactX && u.y === impactY && !u.isDying);
                if (!freshAttacker || !freshTarget) return;

                const finalDmg = UNIT_DATA[freshAttacker.type].baseDamage;
                const finalDmgBuff = freshAttacker.buffs.find(b => b.type === 'damage_boost');
                const totalDmg = finalDmg + (finalDmgBuff ? finalDmgBuff.value : 0);

                this.state.placedUnits = this.state.placedUnits.map(u => {
                    if (u.id === freshTarget.id) return this.applyDamage(u, totalDmg);
                    if (u.id === freshAttacker.id && u.lastMovementType === 'perform_commander_attack') {
                        return { ...u, lastMovementType: undefined };
                    }
                    return u;
                });

                this.logEvent([
                    { text: this.state.players[this.state.currentPlayerIndex].name, style: this.state.currentPlayerIndex === 0 ? 'p1' : 'p2' },
                    { text: ` - ` },
                    { text: freshAttacker.type, style: 'unit' },
                    { text: ` attacked ` },
                    { text: freshTarget.type, style: 'unit' },
                    { text: ` for ` },
                    { text: `${totalDmg} DMG`, style: 'damage' }
                ]);

                // Check death
                const victim = this.state.placedUnits.find(u => u.id === freshTarget.id);
                if (victim && victim.currentHp === 0) {
                    this.logEvent([
                        { text: freshTarget.type, style: 'unit' },
                        { text: " was destroyed!", style: 'kill' }
                    ]);
                }

                // Filter dead units
                this.state.placedUnits = this.state.placedUnits.filter(u => u.currentHp > 0);
                this.notify();
            }, 500); // Animation duration

            this.state.resourcePA -= 1;
            
            const effects: VisualEffect[] = [
                // Motion trail on weapon (bright arc/slash)
                {
                    id: `trail_${Math.random()}`,
                    type: 'motion_trail',
                    startX: attacker.x,
                    startY: attacker.y,
                    endX: impactX,
                    endY: impactY,
                    color: '#FF6B35', // Red-orange
                    delay: 0.15 // Start after anticipation
                },
                // Impact flash
                {
                    id: `flash_${Math.random()}`,
                    type: 'impact_flash',
                    startX: impactX,
                    startY: impactY,
                    endX: impactX,
                    endY: impactY,
                    color: '#FF6B35', // Red-orange
                    delay: 0.3 // On impact
                },
                // Shockwave ring
                {
                    id: `shock_${Math.random()}`,
                    type: 'shockwave',
                    startX: impactX,
                    startY: impactY,
                    endX: impactX,
                    endY: impactY,
                    color: '#FFFFFF', // White
                    delay: 0.3
                }
            ];

            this.notify();
            return effects;
        }

        // Regular attack handling for non-Commander units
        // Make attacker face the target
        this.state.placedUnits = this.state.placedUnits.map(u => {
            if (u.id === attacker.id) {
                return { 
                    ...u, 
                    lastMovementType: 'face_target',
                    faceTargetPosition: { x: actualTarget!.x, y: actualTarget!.y }
                };
            }
            if (u.id === actualTarget!.id) return this.applyDamage(u, dmg);
            return u;
        });

        this.state.resourcePA -= 1;
        
        this.logEvent([
            { text: this.state.players[this.state.currentPlayerIndex].name, style: this.state.currentPlayerIndex === 0 ? 'p1' : 'p2' },
            { text: ` - ` },
            { text: attacker.type, style: 'unit' },
            { text: ` attacked ` },
            { text: actualTarget.type, style: 'unit' },
            { text: ` for ` },
            { text: `${dmg} DMG`, style: 'damage' }
        ]);

        // Check death
        const victim = this.state.placedUnits.find(u => u.id === actualTarget!.id);
        if (victim && victim.currentHp === 0) {
            this.logEvent([
                { text: actualTarget.type, style: 'unit' },
                { text: " was destroyed!", style: 'kill' }
            ]);
        }

        const effects: VisualEffect[] = [];
        if (attacker.type === 'Archer') {
            effects.push({ id: Math.random().toString(), type: 'arrow', startX: attacker.x, startY: attacker.y, endX: impactX, endY: impactY, color: '#f59e0b' });
        }

        // Filter dead units
        this.state.placedUnits = this.state.placedUnits.filter(u => u.currentHp > 0);

        this.notify();
        return effects;
    }

    useAbility(attackerId: string, abilityIndex: number, targetX: number, targetY: number): VisualEffect[] {
        if (this.state.resourcePA <= 0 || !this.state.config) return [];

        const attacker = this.state.placedUnits.find(u => u.id === attackerId);
        if (!attacker) return [];

        const ability = UNIT_DATA[attacker.type].abilities[abilityIndex];
        if (attacker.abilityCooldowns[abilityIndex] > 0) return [];
        if (this.state.resourcePA < ability.apCost) return [];

        let targetUnit = this.state.placedUnits.find(u => u.x === targetX && u.y === targetY && !u.isDying);
        let impactX = targetX;
        let impactY = targetY;

        // Ranged ability collision check
        if (['damage', 'debuff_slow'].includes(ability.effect) && ability.range > 1) {
            const impact = findProjectileImpact(attacker.x, attacker.y, targetX, targetY, this.state.tiles, this.state.placedUnits.filter(u => u.id !== attacker.id && !u.isDying));
            impactX = impact.x;
            impactY = impact.y;
            
            if (impact.x !== targetX || impact.y !== targetY) {
                // Shot blocked
                this.logEvent([
                    { text: this.state.players[this.state.currentPlayerIndex].name, style: this.state.currentPlayerIndex === 0 ? 'p1' : 'p2' },
                    { text: ` - ` },
                    { text: ability.name, style: 'ability' },
                    { text: ` blocked by obstacle/unit` }
                ]);
                this.state.resourcePA -= ability.apCost;
                this.state.placedUnits = this.state.placedUnits.map(u => {
                    if (u.id === attacker.id) {
                        const newCooldowns = [...u.abilityCooldowns];
                        newCooldowns[abilityIndex] = ability.cooldown + 1;
                        return { ...u, abilityCooldowns: newCooldowns };
                    }
                    return u;
                });
                this.notify();
                return [];
            }
            targetUnit = impact.hitUnit;
        }

        const dmgBuff = attacker.buffs.find(b => b.type === 'damage_boost');
        const bonusDmg = (ability.effect.includes('damage') || ability.effect.includes('attack') || ability.effect === 'push_stun') && dmgBuff ? dmgBuff.value : 0;
        const totalEffectValue = ability.value + bonusDmg;

        let newUnits = [...this.state.placedUnits];
        let logSegments: LogSegment[] = [
            { text: this.state.players[this.state.currentPlayerIndex].name, style: this.state.currentPlayerIndex === 0 ? 'p1' : 'p2' },
            { text: ` - ` },
            { text: attacker.type, style: 'unit' },
            { text: ` used ` },
            { text: ability.name, style: 'ability' }
        ];

        const effects: VisualEffect[] = [];

        if (ability.effect === 'dash_attack') {
            const landing = findDashLanding(attacker.x, attacker.y, targetX, targetY, this.state.config.width, this.state.config.height, this.state.tiles, newUnits.filter(u => u.id !== attacker.id && !u.isDying));
            newUnits = newUnits.map(u => u.id === attacker.id ? { ...u, x: landing.x, y: landing.y, lastMovementType: 'dash' } : u);
            logSegments.push({ text: ` (moved to ${landing.x},${landing.y})` });
            
            // Check for buff tile promotion after dash
            this.state.placedUnits = newUnits;
            this.checkAndApplyBuffTilePromotion(attacker.id, landing.x, landing.y, effects);
            newUnits = this.state.placedUnits;
            
            if (ability.value > 0) {
                const neighbors = newUnits.filter(u => u.ownerId !== attacker.ownerId && !u.isDying && getManhattanDistance(landing.x, landing.y, u.x, u.y) === 1);
                neighbors.forEach(n => {
                    newUnits = newUnits.map(u => u.id === n.id ? this.applyDamage(u, totalEffectValue) : u);
                });
                if (neighbors.length > 0) {
                    logSegments.push({ text: `, hitting ${neighbors.length} enemies` });
                    logSegments.push({ text: ` (${totalEffectValue} DMG)`, style: 'damage' });
                }
            }
        }
        else if (ability.effect === 'teleport_attack') {
            let finalX = targetX;
            let finalY = targetY;
            
            const isTargetingUnit = newUnits.some(u => u.x === targetX && u.y === targetY && !u.isDying);
            if (isTargetingUnit) {
                const landing = findTeleportLanding(targetX, targetY, attacker.x, attacker.y, this.state.config.width, this.state.config.height, this.state.tiles, newUnits.filter(u => u.id !== attacker.id && !u.isDying));
                if (!landing) {
                    this.notify();
                    return [];
                }
                finalX = landing.x;
                finalY = landing.y;
            }

            newUnits = newUnits.map(u => u.id === attacker.id ? { ...u, x: finalX, y: finalY, lastMovementType: 'teleport' } : u);
            logSegments.push({ text: ` → Teleported to (${finalX},${finalY})` });

            // Check for buff tile promotion after teleport
            this.state.placedUnits = newUnits;
            this.checkAndApplyBuffTilePromotion(attacker.id, finalX, finalY, effects);
            newUnits = this.state.placedUnits;

            const nearbyEnemies = newUnits.filter(u => u.ownerId !== attacker.ownerId && !u.isDying && getManhattanDistance(finalX, finalY, u.x, u.y) === 1);
            nearbyEnemies.forEach(v => {
                newUnits = newUnits.map(u => u.id === v.id ? this.applyDamage(u, totalEffectValue) : u);
            });
            
            if (nearbyEnemies.length > 0) {
                logSegments.push({ text: `, hit ${nearbyEnemies.map(e => e.type).join(', ')}` });
                logSegments.push({ text: ` (${totalEffectValue} DMG)`, style: 'damage' });
            }
        }
        else if (ability.effect === 'damage' && targetUnit) {
            newUnits = newUnits.map(u => u.id === targetUnit!.id ? this.applyDamage(u, totalEffectValue) : u);
            logSegments.push({ text: ` on ` }, { text: targetUnit.type, style: 'unit' });
            logSegments.push({ text: ` (${totalEffectValue} DMG)`, style: 'damage' });
            
            if (attacker.type === 'Archer') {
                effects.push({ id: Math.random().toString(), type: 'arrow', startX: attacker.x, startY: attacker.y, endX: impactX, endY: impactY, color: '#f59e0b' });
            }
        }
        else if (ability.effect === 'heal' && targetUnit) {
            // Validate target is an ally
            if (targetUnit.ownerId !== attacker.ownerId) {
                this.notify();
                return [];
            }
            if (targetUnit.lastRejuvenatedTurn !== undefined && this.state.turnNumber - targetUnit.lastRejuvenatedTurn < 3) {
                this.notify();
                return [];
            }
            newUnits = newUnits.map(u => u.id === targetUnit!.id ? {
                ...u,
                currentHp: Math.min(u.maxHp, u.currentHp + ability.value),
                lastRejuvenatedTurn: this.state.turnNumber
            } : u);
            
            logSegments.push({ text: ` on ` }, { text: targetUnit.type, style: 'unit' });
            logSegments.push({ text: ` (+${ability.value} HP)`, style: 'heal' });

            effects.push({
                id: Math.random().toString(),
                type: 'heal',
                startX: targetUnit!.x,
                startY: targetUnit!.y,
                endX: targetUnit!.x,
                endY: targetUnit!.y,
                color: '#6CFF7A'
            });
        }
        else if (ability.effect === 'buff_shield' && targetUnit) {
            newUnits = newUnits.map(u => u.id === targetUnit!.id ? { ...u, buffs: [...u.buffs, { type: 'shield', value: ability.value, duration: 2 }] } : u);
            logSegments.push({ text: ` on ` }, { text: targetUnit.type, style: 'unit' }, { text: ` (+${ability.value} Shield)`, style: 'heal' });
        }
        else if (ability.effect === 'buff_damage') {
            const affectedUnits = newUnits.filter(u => u.ownerId === attacker.ownerId && !u.isDying && getManhattanDistance(u.x, u.y, targetX, targetY) <= 3);
            newUnits = newUnits.map(u => affectedUnits.find(au => au.id === u.id) ? { ...u, buffs: [...u.buffs, { type: 'damage_boost', value: ability.value, duration: 2 }] } : u);
            logSegments.push({ text: ` boosted ${affectedUnits.length} allies` });
        }
        else if (ability.effect === 'push_stun' && targetUnit) {
            // Special handling for Knight bash animation
            if (attacker.type === 'Knight') {
                // Trigger bash animation
                newUnits = newUnits.map(u => {
                    if (u.id === attacker.id) {
                        return { ...u, lastMovementType: 'perform_bash' };
                    }
                    return u;
                });
                this.state.placedUnits = newUnits;

                // Delay push/damage application to sync with animation (0.4s total animation)
                setTimeout(() => {
                    const freshAttacker = this.state.placedUnits.find(u => u.id === attackerId);
                    const freshTarget = this.state.placedUnits.find(u => u.x === targetX && u.y === targetY && !u.isDying);
                    if (!freshAttacker || !freshTarget) return;

                    const freshDmgBuff = freshAttacker.buffs.find(b => b.type === 'damage_boost');
                    const freshBonusDmg = freshDmgBuff ? freshDmgBuff.value : 0;
                    const freshTotalEffectValue = ability.value + freshBonusDmg;

                    let updatedUnits = [...this.state.placedUnits];
                    updatedUnits = updatedUnits.map(u => u.id === freshTarget.id ? this.applyDamage(u, freshTotalEffectValue) : u);
                    
                    const dx = freshTarget.x - freshAttacker.x;
                    const dy = freshTarget.y - freshAttacker.y;
                    let finalX = freshTarget.x;
                    let finalY = freshTarget.y;
                    let collision = false;
                    
                    for (let i = 1; i <= 3; i++) {
                        const testX = freshTarget.x + (dx * i);
                        const testY = freshTarget.y + (dy * i);
                        const tile = this.state.tiles.find(t => t.x === testX && t.y === testY);
                        const isWallOrHole = !tile || tile.type !== 'floor';
                        const isOccupied = updatedUnits.some(u => u.x === testX && u.y === testY && u.id !== freshTarget.id && !u.isDying);
                        const targetCore = getCorePosition(freshTarget.ownerId, this.state.config.width, this.state.config.height, this.state.config.usePreset, this.state.config.customCores);
                        const isCoreZone = !this.state.isTestMode && getManhattanDistance(testX, testY, targetCore[0], targetCore[1]) <= 1;
                        if (isWallOrHole || isOccupied || isCoreZone) {
                            collision = true;
                            break;
                        }
                        finalX = testX;
                        finalY = testY;
                    }

                    if (collision) {
                        const colBonus = Math.floor(freshTotalEffectValue * 1.5);
                        const tIndex = updatedUnits.findIndex(u => u.id === freshTarget.id);
                        if (tIndex !== -1) {
                            updatedUnits[tIndex] = this.applyDamage(updatedUnits[tIndex], colBonus);
                        }
                        this.logEvent([
                            { text: this.state.players[this.state.currentPlayerIndex].name, style: this.state.currentPlayerIndex === 0 ? 'p1' : 'p2' },
                            { text: ` - ` },
                            { text: freshAttacker.type, style: 'unit' },
                            { text: ` used ` },
                            { text: ability.name, style: 'ability' },
                            { text: ` on ` },
                            { text: freshTarget.type, style: 'unit' },
                            { text: ` slammed into obstacle! ` },
                            { text: `+${colBonus} DMG`, style: 'damage' }
                        ]);
                    } else {
                        const tIndexPos = updatedUnits.findIndex(u => u.id === freshTarget.id);
                        if (tIndexPos !== -1) {
                            updatedUnits[tIndexPos] = { ...updatedUnits[tIndexPos], x: finalX, y: finalY, lastMovementType: 'knockback' };
                        }
                    }

                    // Reset animation
                    updatedUnits = updatedUnits.map(u => {
                        if (u.id === freshAttacker.id && u.lastMovementType === 'perform_bash') {
                            return { ...u, lastMovementType: undefined };
                        }
                        return u;
                    });

                    this.state.placedUnits = updatedUnits.filter(u => u.currentHp > 0);
                    this.notify();
                }, 400); // Animation duration

                // Set cooldown immediately
                newUnits = newUnits.map(u => {
                    if (u.id === attacker.id) {
                        const newCooldowns = [...u.abilityCooldowns];
                        newCooldowns[abilityIndex] = ability.cooldown + 1;
                        return { ...u, abilityCooldowns: newCooldowns };
                    }
                    return u;
                });
                this.state.placedUnits = newUnits;
                this.state.resourcePA -= ability.apCost;
                this.logEvent([
                    { text: this.state.players[this.state.currentPlayerIndex].name, style: this.state.currentPlayerIndex === 0 ? 'p1' : 'p2' },
                    { text: ` - ` },
                    { text: attacker.type, style: 'unit' },
                    { text: ` used ` },
                    { text: ability.name, style: 'ability' }
                ]);
                this.notify();
                return effects;
            }

            // Regular push_stun handling for non-Knight units
            newUnits = newUnits.map(u => u.id === targetUnit!.id ? this.applyDamage(u, totalEffectValue) : u);
            
            const dx = targetUnit.x - attacker.x;
            const dy = targetUnit.y - attacker.y;
            let finalX = targetUnit.x;
            let finalY = targetUnit.y;
            let collision = false;
            
            for (let i = 1; i <= 3; i++) {
                const testX = targetUnit.x + (dx * i);
                const testY = targetUnit.y + (dy * i);
                const tile = this.state.tiles.find(t => t.x === testX && t.y === testY);
                const isWallOrHole = !tile || tile.type !== 'floor';
                const isOccupied = newUnits.some(u => u.x === testX && u.y === testY && u.id !== targetUnit.id && !u.isDying);
                const targetCore = getCorePosition(targetUnit.ownerId, this.state.config.width, this.state.config.height, this.state.config.usePreset, this.state.config.customCores);
                const isCoreZone = !this.state.isTestMode && getManhattanDistance(testX, testY, targetCore[0], targetCore[1]) <= 1;
                if (isWallOrHole || isOccupied || isCoreZone) {
                    collision = true;
                    break;
                }
                finalX = testX;
                finalY = testY;
            }

            if (collision) {
                const colBonus = Math.floor(totalEffectValue * 1.5);
                const tIndex = newUnits.findIndex(u => u.id === targetUnit.id);
                if (tIndex !== -1) {
                    newUnits[tIndex] = this.applyDamage(newUnits[tIndex], colBonus);
                }
                logSegments.push({ text: ` slammed into obstacle! ` }, { text: `+${colBonus} DMG`, style: 'damage' });
            } else {
                const tIndexPos = newUnits.findIndex(u => u.id === targetUnit.id);
                if (tIndexPos !== -1) {
                    newUnits[tIndexPos] = { ...newUnits[tIndexPos], x: finalX, y: finalY, lastMovementType: 'knockback' };
                }
            }
        }
        else if (ability.effect === 'debuff_slow' && targetUnit) {
            newUnits = newUnits.map(u => {
                if (u.id === targetUnit!.id) {
                    let updatedUnit = this.applyDamage(u, totalEffectValue);
                    return { ...updatedUnit, buffs: [...updatedUnit.buffs, { type: 'slow', value: 1, duration: 1 }] };
                }
                return u;
            });
            logSegments.push({ text: ` slowed ` }, { text: targetUnit.type, style: 'unit' }, { text: ` (${totalEffectValue} DMG)`, style: 'damage' });
            if (attacker.type === 'Archer') {
                effects.push({ id: 'pin_' + Math.random(), type: 'arrow', startX: attacker.x, startY: attacker.y, endX: impactX, endY: impactY, color: '#a855f7' });
            }
        }
        else if (ability.effect === 'debuff_extract' && targetUnit) {
            newUnits = newUnits.map(u => u.id === targetUnit!.id ? { ...u, buffs: [...u.buffs, { type: 'extract', value: 0, duration: 2 }] } : u);
            logSegments.push({ text: ` marked ` }, { text: targetUnit.type, style: 'unit' }, { text: ` for extraction` });
        }
        else if (ability.effect === 'lifesteal' && targetUnit) {
            // Special handling for Assassin crimson drain animation
            if (attacker.type === 'Assassin') {
                // Trigger crimson drain animation
                newUnits = newUnits.map(u => {
                    if (u.id === attacker.id) {
                        return { ...u, lastMovementType: 'perform_crimson_drain' };
                    }
                    return u;
                });
                this.state.placedUnits = newUnits;

                // Delay damage/heal application to sync with animation (0.8s total animation)
                setTimeout(() => {
                    const freshAttacker = this.state.placedUnits.find(u => u.id === attackerId);
                    const freshTarget = this.state.placedUnits.find(u => u.x === targetX && u.y === targetY && !u.isDying);
                    if (!freshAttacker || !freshTarget) return;

                    const freshDmgBuff = freshAttacker.buffs.find(b => b.type === 'damage_boost');
                    const freshBonusDmg = freshDmgBuff ? freshDmgBuff.value : 0;
                    const freshTotalEffectValue = ability.value + freshBonusDmg;

                    let updatedUnits = [...this.state.placedUnits];
                    // Deal damage to target
                    updatedUnits = updatedUnits.map(u => u.id === freshTarget.id ? this.applyDamage(u, freshTotalEffectValue) : u);
                    
                    // Heal attacker for 2 HP
                    const healAmount = 2;
                    updatedUnits = updatedUnits.map(u => u.id === freshAttacker.id ? {
                        ...u,
                        currentHp: Math.min(u.maxHp, u.currentHp + healAmount)
                    } : u);

                    this.logEvent([
                        { text: this.state.players[this.state.currentPlayerIndex].name, style: this.state.currentPlayerIndex === 0 ? 'p1' : 'p2' },
                        { text: ` - ` },
                        { text: freshAttacker.type, style: 'unit' },
                        { text: ` used ` },
                        { text: ability.name, style: 'ability' },
                        { text: ` on ` },
                        { text: freshTarget.type, style: 'unit' },
                        { text: ` (${freshTotalEffectValue} DMG)`, style: 'damage' },
                        { text: ` (+${healAmount} HP)`, style: 'heal' }
                    ]);

                    // Reset animation
                    updatedUnits = updatedUnits.map(u => {
                        if (u.id === freshAttacker.id && u.lastMovementType === 'perform_crimson_drain') {
                            return { ...u, lastMovementType: undefined };
                        }
                        return u;
                    });

                    this.state.placedUnits = updatedUnits.filter(u => u.currentHp > 0);
                    this.notify();
                }, 800); // Animation duration

                // Set cooldown immediately
                newUnits = newUnits.map(u => {
                    if (u.id === attacker.id) {
                        const newCooldowns = [...u.abilityCooldowns];
                        newCooldowns[abilityIndex] = ability.cooldown + 1;
                        return { ...u, abilityCooldowns: newCooldowns };
                    }
                    return u;
                });
                this.state.placedUnits = newUnits;
                this.state.resourcePA -= ability.apCost;
                this.logEvent([
                    { text: this.state.players[this.state.currentPlayerIndex].name, style: this.state.currentPlayerIndex === 0 ? 'p1' : 'p2' },
                    { text: ` - ` },
                    { text: attacker.type, style: 'unit' },
                    { text: ` used ` },
                    { text: ability.name, style: 'ability' }
                ]);

                // Add visual effects for crimson drain
                effects.push(
                    // Target shake effect (damage indicator)
                    { 
                        id: `shake_${Math.random()}`, 
                        type: 'shockwave', 
                        startX: targetUnit.x, 
                        startY: targetUnit.y, 
                        endX: targetUnit.x, 
                        endY: targetUnit.y, 
                        color: '#8B0000', // Dark red
                        delay: 0
                    },
                    // Red energy vortex between Assassin and target
                    { 
                        id: `vortex_${Math.random()}`, 
                        type: 'lifesteal', 
                        startX: targetUnit.x, 
                        startY: targetUnit.y, 
                        endX: attacker.x, 
                        endY: attacker.y, 
                        color: '#8B0000', // Dark red
                        delay: 0.1
                    },
                    // Red flash effect on Assassin (healing indicator)
                    { 
                        id: `flash_${Math.random()}`, 
                        type: 'light_burst', 
                        startX: attacker.x, 
                        startY: attacker.y, 
                        endX: attacker.x, 
                        endY: attacker.y, 
                        color: '#DC143C', // Bright red for flash
                        delay: 0.4
                    }
                );

                this.notify();
                return effects;
            }

            // Regular lifesteal handling for non-Assassin units
            newUnits = newUnits.map(u => u.id === targetUnit!.id ? this.applyDamage(u, totalEffectValue) : u);
            logSegments.push({ text: ` on ` }, { text: targetUnit.type, style: 'unit' });
            logSegments.push({ text: ` (${totalEffectValue} DMG)`, style: 'damage' });
            
            // Heal attacker for 2 HP
            const healAmount = 2;
            newUnits = newUnits.map(u => u.id === attacker.id ? {
                ...u,
                currentHp: Math.min(u.maxHp, u.currentHp + healAmount)
            } : u);
            logSegments.push({ text: ` (+${healAmount} HP)`, style: 'heal' });
        }

        this.state.placedUnits = newUnits.filter(u => u.currentHp > 0);

        // Set cooldown and make attacker face target (for non-movement abilities)
        // Movement abilities (dash_attack, teleport_attack) already set their own movement type
        // Animation abilities (perform_bash, perform_crimson_drain) already set their own movement type
        const isMovementAbility = ability.effect === 'dash_attack' || ability.effect === 'teleport_attack';
        const isAnimationAbility = (attacker.type === 'Knight' && ability.effect === 'push_stun') || 
                                     (attacker.type === 'Assassin' && ability.effect === 'lifesteal');
        
        // Determine target position for facing
        let targetPosForFacing: { x: number; y: number } | undefined = undefined;
        if (targetUnit) {
            // For abilities that target a specific unit
            targetPosForFacing = { x: targetUnit.x, y: targetUnit.y };
        } else if (ability.effect === 'buff_damage') {
            // For area abilities, use the target location
            targetPosForFacing = { x: targetX, y: targetY };
        } else {
            // For other abilities, use impact position or target location
            targetPosForFacing = { x: impactX, y: impactY };
        }
        
        this.state.placedUnits = this.state.placedUnits.map(u => {
            if (u.id === attacker.id) {
                const newCooldowns = [...u.abilityCooldowns];
                newCooldowns[abilityIndex] = ability.cooldown + 1;
                // Make unit face target for all abilities except movement and animation abilities
                if (!isMovementAbility && !isAnimationAbility && targetPosForFacing) {
                    return { 
                        ...u, 
                        abilityCooldowns: newCooldowns, 
                        lastMovementType: 'face_target',
                        faceTargetPosition: targetPosForFacing
                    };
                }
                return { ...u, abilityCooldowns: newCooldowns };
            }
            return u;
        });

        this.state.resourcePA -= ability.apCost;
        this.logEvent(logSegments);

        this.notify();
        return effects;
    }

    handleUnitDeathComplete(unitId: string) {
        this.state.placedUnits = this.state.placedUnits.filter(u => u.id !== unitId);
        this.notify();
    }
}

