import { PlacedUnit, UnitType, Tile, GameConfig, Ability } from '../types';
import { GameState } from './Game';
import { getValidMoves, getValidTargets, getManhattanDistance, hasLineOfSight, findDashLanding, findTeleportLanding } from '../utils/battleLogic';
import { getValidSpawnZone, getCorePosition } from '../utils/boardGen';
import { UNIT_DATA, STARTING_GOLD, CORE_MAX_OVERLOAD } from '../constants';

export interface BotAction {
  type: 'MOVE' | 'ATTACK' | 'ABILITY' | 'END_TURN' | 'PURCHASE' | 'PLACE' | 'READY';
  unitId?: string;
  x?: number;
  y?: number;
  abilityIndex?: number;
  units?: UnitType[];
  unitType?: UnitType;
  inventoryIndex?: number;
}

interface ScoredAction {
  action: BotAction;
  score: number;
  priority: number;
}

interface BoardEvaluation {
  myCoreAccessTiles: Array<{ x: number; y: number }>;
  enemyCoreAccessTiles: Array<{ x: number; y: number }>;
  threatsToMyCore: PlacedUnit[];
  opportunitiesToEnemyCore: Array<{ unit: PlacedUnit; path: number }>;
  boardControl: number; // Positive = bot advantage
}

export class BotAI {
  private difficulty: 'easy' | 'medium' | 'hard';

  constructor(difficulty: 'easy' | 'medium' | 'hard' = 'medium') {
    this.difficulty = difficulty;
  }

  // ============================================================================
  // PUBLIC DECISION METHODS
  // ============================================================================

  /**
   * Decide what to do during PLACEMENT phase
   */
  decidePlacementAction(state: GameState, botPlayerId: number): BotAction | null {
    const player = state.players.find(p => p.id === botPlayerId);
    if (!player || !state.config) return null;

    // If player has units in inventory, place them strategically
    if (player.inventory.length > 0) {
      const unitType = player.inventory[0];
      const spawnZone = this.findBestSpawnPosition(state, botPlayerId, unitType);
      
      if (spawnZone) {
        return {
          type: 'PLACE',
          unitType,
          x: spawnZone.x,
          y: spawnZone.y,
          inventoryIndex: 0
        };
      }
    }

    // If no inventory but not ready, try to purchase units
    // Purchase if we have gold and can afford at least one unit
    if (player.inventory.length === 0 && !player.isReady) {
      if (player.gold > 0) {
        const purchase = this.decidePurchase(state, botPlayerId);
        if (purchase && purchase.units && purchase.units.length > 0) {
          return purchase;
        }
      }
      // If we can't purchase anything (no gold or can't afford), set ready
      // Only set ready if we have no units placed and no gold
      const myPlacedUnits = state.placedUnits.filter(u => u.ownerId === botPlayerId);
      if (myPlacedUnits.length === 0 && player.gold === 0) {
        return { type: 'READY' };
      } else if (myPlacedUnits.length > 0 && player.gold === 0) {
        // Have units placed but no more gold - set ready
        return { type: 'READY' };
      }
    }

    // If all units placed and not ready, set ready
    if (player.inventory.length === 0 && !player.isReady) {
      return { type: 'READY' };
    }

    return null;
  }

  /**
   * Decide what to do during BATTLE phase - Priority-based system
   */
  decideBattleAction(state: GameState, botPlayerId: number): BotAction | null {
    if (state.phase !== 'BATTLE' || state.currentPlayerIndex !== botPlayerId) return null;
    if (!state.config) return null;

    const myUnits = state.placedUnits.filter(u => u.ownerId === botPlayerId && !u.isDying);
    const enemyUnits = state.placedUnits.filter(u => u.ownerId !== botPlayerId && !u.isDying);
    
    if (myUnits.length === 0) {
      return { type: 'END_TURN' };
    }

    // Evaluate board state
    const boardEval = this.evaluateBoardState(state, botPlayerId, myUnits, enemyUnits);

    // Priority 1: Core Defense - Protect our core access tiles
    if (boardEval.threatsToMyCore.length > 0) {
      const defenseAction = this.findBestDefenseAction(state, botPlayerId, myUnits, enemyUnits, boardEval);
      if (defenseAction && defenseAction.score >= 500) {
        return defenseAction.action;
      }
    }

    // Priority 2: Core Offense - Pressure enemy core
    if (boardEval.opportunitiesToEnemyCore.length > 0 && state.resourcePM > 0) {
      const offenseAction = this.findBestOffenseAction(state, botPlayerId, myUnits, enemyUnits, boardEval);
      if (offenseAction && offenseAction.score >= 600) {
        return offenseAction.action;
      }
    }

    // Priority 3: Kill Opportunities - Eliminate low HP enemies
    const killAction = this.findKillOpportunity(state, botPlayerId, myUnits, enemyUnits);
    if (killAction && killAction.score >= 400) {
      return killAction.action;
    }

    // Priority 4: Strategic Ability Usage
    const abilityAction = this.findBestAbilityUse(state, botPlayerId, myUnits, enemyUnits, boardEval);
    if (abilityAction && abilityAction.score >= 200) {
      return abilityAction.action;
    }

    // Priority 5: Strategic Movement
    const moveAction = this.findBestMove(state, botPlayerId, myUnits, enemyUnits, boardEval);
    if (moveAction && moveAction.score >= 50) {
      return moveAction.action;
    }

    // Priority 6: Basic Attack
    const attackAction = this.findBestAttack(state, botPlayerId, myUnits, enemyUnits);
    if (attackAction && attackAction.score >= 100) {
      return attackAction.action;
    }

    // Priority 7: Any valid action (fallback to prevent getting stuck)
    // If we have resources but no high-scoring actions, do something useful
    if (state.resourcePA > 0) {
      // Try any attack or ability (lower threshold)
      if (attackAction && attackAction.score > 0) return attackAction.action;
      if (abilityAction && abilityAction.score > 0) return abilityAction.action;
    }
    
    if (state.resourcePM > 0) {
      // Try any movement (lower threshold)
      if (moveAction && moveAction.score > 0) return moveAction.action;
    }

    // No meaningful actions available, end turn
    if (state.resourcePA === 0 && state.resourcePM === 0) {
      return { type: 'END_TURN' };
    }

    return { type: 'END_TURN' };
  }

  // ============================================================================
  // BOARD EVALUATION SYSTEM
  // ============================================================================

  /**
   * Evaluates the current board state
   */
  private evaluateBoardState(
    state: GameState,
    botPlayerId: number,
    myUnits: PlacedUnit[],
    enemyUnits: PlacedUnit[]
  ): BoardEvaluation {
    if (!state.config) {
      return {
        myCoreAccessTiles: [],
        enemyCoreAccessTiles: [],
        threatsToMyCore: [],
        opportunitiesToEnemyCore: [],
        boardControl: 0
      };
    }

    const myCoreAccessTiles = this.getCoreAccessTiles(botPlayerId, state);
    const enemyId = (botPlayerId + 1) % state.players.length;
    const enemyCoreAccessTiles = this.getCoreAccessTiles(enemyId, state);
    
    const threatsToMyCore = this.evaluateThreats(state, botPlayerId, myCoreAccessTiles, enemyUnits);
    const opportunitiesToEnemyCore = this.evaluateOpportunities(state, botPlayerId, enemyCoreAccessTiles, myUnits);
    
    // Calculate board control (simplified: unit count and positioning)
    const boardControl = this.calculateBoardControl(state, botPlayerId, myUnits, enemyUnits);

    return {
      myCoreAccessTiles,
      enemyCoreAccessTiles,
      threatsToMyCore,
      opportunitiesToEnemyCore,
      boardControl
    };
  }

  /**
   * Get all core access tiles (tiles adjacent to core)
   */
  private getCoreAccessTiles(playerId: number, state: GameState): Array<{ x: number; y: number }> {
    if (!state.config) return [];
    
    const corePos = getCorePosition(
      playerId,
      state.config.width,
      state.config.height,
      state.config.usePreset || false,
      state.config.customCores
    );

    const accessTiles: Array<{ x: number; y: number }> = [];
    const directions = [[0, 1], [0, -1], [1, 0], [-1, 0]];

    for (const [dx, dy] of directions) {
      const x = corePos[0] + dx;
      const y = corePos[1] + dy;
      
      if (x >= 0 && x < state.config.width && y >= 0 && y < state.config.height) {
        const tile = state.tiles.find(t => t.x === x && t.y === y);
        if (tile && (tile.type === 'floor' || tile.type === 'promotion' || tile.type === 'buff_tile_p1' || tile.type === 'buff_tile_p2')) {
          accessTiles.push({ x, y });
        }
      }
    }

    return accessTiles;
  }

  /**
   * Evaluate threats to our core access tiles
   */
  private evaluateThreats(
    state: GameState,
    botPlayerId: number,
    coreAccessTiles: Array<{ x: number; y: number }>,
    enemyUnits: PlacedUnit[]
  ): PlacedUnit[] {
    const threats: PlacedUnit[] = [];

    for (const enemy of enemyUnits) {
      const enemyData = UNIT_DATA[enemy.type];
      
      // Check if enemy can reach any core access tile in 1-2 turns
      for (const accessTile of coreAccessTiles) {
        const dist = getManhattanDistance(enemy.x, enemy.y, accessTile.x, accessTile.y);
        const maxReach = enemyData.movementRange * 2; // Can move twice
        
        if (dist <= maxReach) {
          // Check if enemy can attack the core access tile
          const attackDist = getManhattanDistance(enemy.x, enemy.y, accessTile.x, accessTile.y);
          if (attackDist <= enemyData.attackRange || dist <= enemyData.movementRange + enemyData.attackRange) {
            threats.push(enemy);
            break;
          }
        }
      }
    }

    return threats;
  }

  /**
   * Evaluate opportunities to reach enemy core access tiles
   */
  private evaluateOpportunities(
    state: GameState,
    botPlayerId: number,
    enemyCoreAccessTiles: Array<{ x: number; y: number }>,
    myUnits: PlacedUnit[]
  ): Array<{ unit: PlacedUnit; path: number }> {
    const opportunities: Array<{ unit: PlacedUnit; path: number }> = [];

    for (const unit of myUnits) {
      const unitData = UNIT_DATA[unit.type];
      
      // Prioritize infiltrators (Assassin) for core pressure
      if (unit.type !== 'Assassin' && this.difficulty !== 'hard') continue;
      
      for (const accessTile of enemyCoreAccessTiles) {
        const dist = getManhattanDistance(unit.x, unit.y, accessTile.x, accessTile.y);
        const maxReach = unitData.movementRange * 2; // Can move twice
        
        if (dist <= maxReach) {
          opportunities.push({ unit, path: dist });
          break;
        }
      }
    }

    // Sort by distance (closest first)
    opportunities.sort((a, b) => a.path - b.path);
    return opportunities;
  }

  /**
   * Calculate board control score
   */
  private calculateBoardControl(
    state: GameState,
    botPlayerId: number,
    myUnits: PlacedUnit[],
    enemyUnits: PlacedUnit[]
  ): number {
    let control = 0;
    
    // Unit count advantage
    control += (myUnits.length - enemyUnits.length) * 10;
    
    // Unit value advantage
    const myValue = myUnits.reduce((sum, u) => sum + this.calculateUnitValue(u), 0);
    const enemyValue = enemyUnits.reduce((sum, u) => sum + this.calculateUnitValue(u), 0);
    control += (myValue - enemyValue) * 2;
    
    return control;
  }

  // ============================================================================
  // ACTION SCORING SYSTEM
  // ============================================================================

  /**
   * Score an action based on multiple factors
   */
  private scoreAction(
    action: BotAction,
    state: GameState,
    botPlayerId: number,
    myUnits: PlacedUnit[],
    enemyUnits: PlacedUnit[],
    boardEval: BoardEvaluation
  ): number {
    let score = 0;

    if (action.type === 'MOVE' && action.unitId && action.x !== undefined && action.y !== undefined) {
      score = this.scoreMoveAction(action, state, botPlayerId, myUnits, enemyUnits, boardEval);
    } else if (action.type === 'ATTACK' && action.unitId && action.x !== undefined && action.y !== undefined) {
      score = this.scoreAttackAction(action, state, botPlayerId, myUnits, enemyUnits);
    } else if (action.type === 'ABILITY' && action.unitId && action.abilityIndex !== undefined && action.x !== undefined && action.y !== undefined) {
      score = this.scoreAbilityAction(action, state, botPlayerId, myUnits, enemyUnits, boardEval);
    }

    // Apply difficulty modifiers
    if (this.difficulty === 'easy') {
      score *= 0.9; // Slightly reduce scores (less optimal)
      if (Math.random() < 0.1) score *= 0.5; // 10% chance of suboptimal move
    } else if (this.difficulty === 'hard') {
      score *= 1.1; // Boost scores (more optimal)
    }

    return score;
  }

  /**
   * Score a move action
   */
  private scoreMoveAction(
    action: BotAction,
    state: GameState,
    botPlayerId: number,
    myUnits: PlacedUnit[],
    enemyUnits: PlacedUnit[],
    boardEval: BoardEvaluation
  ): number {
    if (!action.unitId || action.x === undefined || action.y === undefined || !state.config) return 0;

    const unit = myUnits.find(u => u.id === action.unitId);
    if (!unit) return 0;

    let score = 0;
    const unitData = UNIT_DATA[unit.type];

    // Core access tile protection: +1000 points
    for (const accessTile of boardEval.myCoreAccessTiles) {
      if (action.x === accessTile.x && action.y === accessTile.y) {
        // Check if this blocks an enemy threat
        const isThreatened = boardEval.threatsToMyCore.some(threat => {
          const dist = getManhattanDistance(threat.x, threat.y, accessTile.x, accessTile.y);
          return dist <= UNIT_DATA[threat.type].movementRange + UNIT_DATA[threat.type].attackRange;
        });
        if (isThreatened) {
          score += 1000;
        }
      }
    }

    // Core access tile capture: +800 points
    for (const accessTile of boardEval.enemyCoreAccessTiles) {
      if (action.x === accessTile.x && action.y === accessTile.y) {
        score += 800;
      }
    }

    // Distance to enemy core access tiles
    for (const accessTile of boardEval.enemyCoreAccessTiles) {
      const dist = getManhattanDistance(action.x, action.y, accessTile.x, accessTile.y);
      if (dist <= 2) {
        score += (3 - dist) * 100; // Closer = better
      }
    }

    // Promotion tile bonus: +300 points (if not already promoted)
    const targetTile = state.tiles.find(t => t.x === action.x && t.y === action.y);
    if (targetTile && targetTile.type === 'promotion' && !unit.isPromoted) {
      // Check if in enemy territory (required for promotion)
      if (!state.isTestMode && state.config) {
        const enemyId = (botPlayerId + 1) % state.players.length;
        const myCore = getCorePosition(botPlayerId, state.config.width, state.config.height, state.config.usePreset, state.config.customCores);
        const enemyCore = getCorePosition(enemyId, state.config.width, state.config.height, state.config.usePreset, state.config.customCores);
        const distToMyCore = getManhattanDistance(action.x, action.y, myCore[0], myCore[1]);
        const distToEnemyCore = getManhattanDistance(action.x, action.y, enemyCore[0], enemyCore[1]);
        if (distToEnemyCore < distToMyCore) {
          score += 300; // In enemy territory, can promote
        }
      } else {
        score += 300; // Test mode, always can promote
      }
    }

    // Buff tile bonus: +250 points (if not already buff tile promoted and it's our buff tile)
    if (targetTile && (targetTile.type === 'buff_tile_p1' || targetTile.type === 'buff_tile_p2')) {
      const isOwnBuffTile = (botPlayerId === 0 && targetTile.type === 'buff_tile_p1') || 
                            (botPlayerId === 1 && targetTile.type === 'buff_tile_p2');
      if (isOwnBuffTile && !unit.hasBuffTilePromotion) {
        score += 250;
      }
    }

    // Safety check: -200 points if ending in enemy kill range
    const isThreatened = this.isUnitThreatened(action.x, action.y, botPlayerId, state, enemyUnits);
    if (isThreatened) {
      score -= 200;
    }

    // Distance to nearest enemy (for positioning)
    if (enemyUnits.length > 0) {
      const nearestEnemy = enemyUnits.reduce((nearest, enemy) => {
        const distNearest = getManhattanDistance(action.x, action.y, nearest.x, nearest.y);
        const distEnemy = getManhattanDistance(action.x, action.y, enemy.x, enemy.y);
        return distEnemy < distNearest ? enemy : nearest;
      });

      const distToEnemy = getManhattanDistance(action.x, action.y, nearestEnemy.x, nearestEnemy.y);
      
      // If in attack range after move, bonus
      if (distToEnemy <= unitData.attackRange) {
        score += 50;
      }
      
      // Prefer getting closer to enemies (for melee units)
      if (unitData.attackRange === 1) {
        const currentDist = getManhattanDistance(unit.x, unit.y, nearestEnemy.x, nearestEnemy.y);
        if (distToEnemy < currentDist) {
          score += 20;
        }
      }
    }

    // Bonus for moving units that are currently threatened (retreat)
    const isCurrentlyThreatened = this.isUnitThreatened(unit.x, unit.y, botPlayerId, state, enemyUnits);
    if (isCurrentlyThreatened && !isThreatened) {
      score += 150; // Escaping danger is valuable
      // Saving valuable unit: +unit_value * 5
      const unitValue = this.calculateUnitValue(unit);
      score += unitValue * 5;
    }

    // Penalty for losing valuable unit: -unit_value * 10
    // If moving into a very dangerous position where unit will likely die
    if (isThreatened) {
      // Check if multiple enemies can kill this unit
      let canKillCount = 0;
      for (const enemy of enemyUnits) {
        const enemyData = UNIT_DATA[enemy.type];
        const dist = getManhattanDistance(action.x, action.y, enemy.x, enemy.y);
        if (dist <= enemyData.attackRange) {
          // Check if enemy can kill unit in one hit
          if (unit.currentHp <= enemyData.baseDamage) {
            canKillCount++;
          }
        }
      }
      if (canKillCount >= 2) {
        // Multiple enemies can kill - high risk of losing unit
        const unitValue = this.calculateUnitValue(unit);
        score -= unitValue * 10;
      }
    }

    return score;
  }

  /**
   * Score an attack action
   */
  private scoreAttackAction(
    action: BotAction,
    state: GameState,
    botPlayerId: number,
    myUnits: PlacedUnit[],
    enemyUnits: PlacedUnit[]
  ): number {
    if (!action.unitId || action.x === undefined || action.y === undefined) return 0;

    const unit = myUnits.find(u => u.id === action.unitId);
    const target = enemyUnits.find(e => e.x === action.x && e.y === action.y);
    
    if (!unit || !target) return 0;

    const unitData = UNIT_DATA[unit.type];
    let score = 0;

    // Base damage value
    score += unitData.baseDamage * 10;

    // Killing enemy: +500 points
    if (target.currentHp <= unitData.baseDamage) {
      score += 500;
    }

    // High damage to enemy: +damage * 10
    const damageDealt = Math.min(unitData.baseDamage, target.currentHp);
    score += damageDealt * 10;

    // Target value (killing valuable units is better)
    const targetValue = this.calculateUnitValue(target);
    score += targetValue * 5;

    // Prefer lower HP enemies (finish off weak enemies)
    score += (target.maxHp - target.currentHp) * 2;

    // Penalty if our unit will be in danger after attacking
    // Check if attacking puts us in enemy kill range
    const willBeThreatened = this.isUnitThreatened(unit.x, unit.y, botPlayerId, state, enemyUnits.filter(e => e.id !== target.id));
    if (willBeThreatened) {
      const unitValue = this.calculateUnitValue(unit);
      // If we're killing the enemy, the risk is worth it, but still apply some penalty
      if (target.currentHp > unitData.baseDamage) {
        // Not a kill, so we're putting ourselves at risk
        score -= unitValue * 5;
      }
    }

    return score;
  }

  /**
   * Score an ability action
   */
  private scoreAbilityAction(
    action: BotAction,
    state: GameState,
    botPlayerId: number,
    myUnits: PlacedUnit[],
    enemyUnits: PlacedUnit[],
    boardEval: BoardEvaluation
  ): number {
    if (!action.unitId || action.abilityIndex === undefined || action.x === undefined || action.y === undefined) return 0;

    const unit = myUnits.find(u => u.id === action.unitId);
    if (!unit) return 0;

    const unitData = UNIT_DATA[unit.type];
    const ability = unitData.abilities[action.abilityIndex];
    if (!ability) return 0;

    let score = 0;
    const targetUnit = state.placedUnits.find(u => u.x === action.x && u.y === action.y && !u.isDying);

    // Damage abilities
    if (ability.effect === 'damage' || ability.effect === 'dash_attack' || ability.effect === 'teleport_attack' || 
        ability.effect === 'push_stun' || ability.effect === 'debuff_slow' || ability.effect === 'lifesteal') {
      if (targetUnit && targetUnit.ownerId !== botPlayerId) {
        const damage = ability.value || 0;
        score += damage * 10;
        
        // Kill bonus
        if (targetUnit.currentHp <= damage) {
          score += 500;
        }
        
        // Target value
        score += this.calculateUnitValue(targetUnit) * 5;
      }
    }

    // Extract ability - mark enemies near core for extraction
    if (ability.effect === 'debuff_extract') {
      if (targetUnit && targetUnit.ownerId !== botPlayerId) {
        // Check if target is near any core (yours or theirs)
        if (!state.isTestMode && state.config) {
          for (let pid = 0; pid < state.players.length; pid++) {
            const corePos = getCorePosition(pid, state.config.width, state.config.height, state.config.usePreset, state.config.customCores);
            const distToCore = getManhattanDistance(targetUnit.x, targetUnit.y, corePos[0], corePos[1]);
            if (distToCore <= 1) {
              // Target is near a core - extraction is valuable
              score += 300;
              score += this.calculateUnitValue(targetUnit) * 10;
              break;
            }
          }
        } else {
          // In test mode, extraction is still valuable
          score += 200;
          score += this.calculateUnitValue(targetUnit) * 5;
        }
      }
    }

    // Heal abilities - saving valuable unit: +unit_value * 5
    if (ability.effect === 'heal' && targetUnit && targetUnit.ownerId === botPlayerId) {
      const missingHp = targetUnit.maxHp - targetUnit.currentHp;
      score += missingHp * 5;
      
      // Saving valuable unit: +unit_value * 5 (plus base value bonus)
      const unitValue = this.calculateUnitValue(targetUnit);
      score += unitValue * 5; // Saving unit bonus
      score += unitValue * 5; // Additional value for valuable units
      
      // Extra bonus if unit is in danger
      const isInDanger = this.isUnitThreatened(targetUnit.x, targetUnit.y, botPlayerId, state, enemyUnits);
      if (isInDanger) {
        score += unitValue * 3; // Extra bonus for saving unit in danger
      }
    }

    // Shield abilities
    if (ability.effect === 'buff_shield' && targetUnit && targetUnit.ownerId === botPlayerId) {
      score += ability.value * 3;
      score += this.calculateUnitValue(targetUnit) * 10;
    }

    // Buff damage abilities
    if (ability.effect === 'buff_damage') {
      const nearbyAllies = myUnits.filter(u => 
        getManhattanDistance(unit.x, unit.y, u.x, u.y) <= 3
      );
      score += nearbyAllies.length * 20;
    }

    // Movement abilities (teleport/dash) - escape or reach objectives
    if (ability.effect === 'teleport_attack' || ability.effect === 'dash_attack') {
      if (!state.config) return score;
      
      // Calculate actual landing position for dash/teleport
      let landingX = action.x;
      let landingY = action.y;
      
      if (ability.effect === 'dash_attack') {
        const landing = findDashLanding(
          unit.x, unit.y, action.x, action.y,
          state.config.width, state.config.height,
          state.tiles,
          state.placedUnits.filter(u => u.id !== unit.id && !u.isDying)
        );
        landingX = landing.x;
        landingY = landing.y;
      } else if (ability.effect === 'teleport_attack') {
        const targetUnit = state.placedUnits.find(u => u.x === action.x && u.y === action.y && !u.isDying);
        if (targetUnit && targetUnit.ownerId !== botPlayerId) {
          // Teleport behind enemy
          const landing = findTeleportLanding(
            action.x, action.y, unit.x, unit.y,
            state.config.width, state.config.height,
            state.tiles,
            state.placedUnits.filter(u => u.id !== unit.id && !u.isDying)
          );
          if (landing) {
            landingX = landing.x;
            landingY = landing.y;
          }
        }
      }
      
      // Check if landing position reaches enemy core access
      for (const accessTile of boardEval.enemyCoreAccessTiles) {
        const dist = getManhattanDistance(landingX, landingY, accessTile.x, accessTile.y);
        if (dist <= 1) {
          score += 400;
        }
      }
      
      // Check if this escapes danger
      const isCurrentlyThreatened = this.isUnitThreatened(unit.x, unit.y, botPlayerId, state, enemyUnits);
      const willBeThreatened = this.isUnitThreatened(landingX, landingY, botPlayerId, state, enemyUnits);
      
      if (isCurrentlyThreatened && !willBeThreatened) {
        score += 300; // Escaping danger
      } else if (!isCurrentlyThreatened && willBeThreatened) {
        score -= 200; // Moving into danger
      }
      
      // Bonus for movement abilities that hit multiple enemies
      if (ability.effect === 'dash_attack' || ability.effect === 'teleport_attack') {
        const nearbyEnemies = enemyUnits.filter(e => 
          getManhattanDistance(landingX, landingY, e.x, e.y) === 1
        );
        score += nearbyEnemies.length * 50; // Bonus for hitting multiple enemies
      }
    }

    return score;
  }

  // ============================================================================
  // MOVEMENT EVALUATION (Plan Section G)
  // ============================================================================

  /**
   * Evaluate a move action (wrapper for scoreMoveAction to match plan)
   * Scores movement options:
   * - Distance to enemy core access tiles
   * - Distance to nearest enemy
   * - Safety (not in kill range)
   * - Strategic positioning (choke points, flanks)
   * - Ability to attack after move
   */
  private evaluateMove(
    action: BotAction,
    state: GameState,
    botPlayerId: number,
    myUnits: PlacedUnit[],
    enemyUnits: PlacedUnit[],
    boardEval: BoardEvaluation
  ): number {
    return this.scoreMoveAction(action, state, botPlayerId, myUnits, enemyUnits, boardEval);
  }

  // ============================================================================
  // ABILITY EVALUATION (Plan Section H)
  // ============================================================================

  /**
   * Evaluate an ability action (wrapper for scoreAbilityAction to match plan)
   * Scores ability usage:
   * - Damage abilities: target value based on HP and kill potential
   * - Heal abilities: prioritize low HP valuable units
   * - Shield abilities: protect high-value units
   * - Buff abilities: use when multiple allies benefit
   * - Movement abilities: escape danger or reach objectives
   */
  private evaluateAbility(
    action: BotAction,
    state: GameState,
    botPlayerId: number,
    myUnits: PlacedUnit[],
    enemyUnits: PlacedUnit[],
    boardEval: BoardEvaluation
  ): number {
    return this.scoreAbilityAction(action, state, botPlayerId, myUnits, enemyUnits, boardEval);
  }

  // ============================================================================
  // THREAT ASSESSMENT
  // ============================================================================

  /**
   * Check if a unit is threatened (in enemy kill range)
   */
  private isUnitThreatened(
    x: number,
    y: number,
    botPlayerId: number,
    state: GameState,
    enemyUnits: PlacedUnit[]
  ): boolean {
    for (const enemy of enemyUnits) {
      const enemyData = UNIT_DATA[enemy.type];
      const dist = getManhattanDistance(x, y, enemy.x, enemy.y);
      const maxReach = enemyData.movementRange + enemyData.attackRange;
      
      if (dist <= maxReach) {
        // Check if enemy can actually attack this position
        const attackDist = getManhattanDistance(x, y, enemy.x, enemy.y);
        if (attackDist <= enemyData.attackRange) {
          return true;
        }
        // Check if enemy can move then attack
        if (dist <= enemyData.movementRange + enemyData.attackRange) {
          return true;
        }
      }
    }
    return false;
  }

  /**
   * Check if enemy can reach our core access tiles
   */
  private canEnemyReachCore(
    state: GameState,
    botPlayerId: number,
    coreAccessTiles: Array<{ x: number; y: number }>,
    enemyUnits: PlacedUnit[]
  ): boolean {
    for (const enemy of enemyUnits) {
      const enemyData = UNIT_DATA[enemy.type];
      
      for (const accessTile of coreAccessTiles) {
        const dist = getManhattanDistance(enemy.x, enemy.y, accessTile.x, accessTile.y);
        const maxReach = enemyData.movementRange * 2; // Can move twice
        
        if (dist <= maxReach) {
          return true;
        }
      }
    }
    return false;
  }

  /**
   * Calculate unit value for prioritization
   */
  private calculateUnitValue(unit: PlacedUnit): number {
    const baseValues: Record<UnitType, number> = {
      Commander: 10,
      Knight: 5,
      Assassin: 4,
      Archer: 3,
      Support: 4
    };

    let value = baseValues[unit.type] || 1;
    
    // Promoted units are more valuable
    if (unit.isPromoted) value *= 1.5;
    
    // Units with buffs are more valuable
    if (unit.buffs.length > 0) value *= 1.2;
    
    return value;
  }

  // ============================================================================
  // PRIORITY-BASED ACTION FINDERS
  // ============================================================================

  /**
   * Find best defense action (Priority 1)
   */
  private findBestDefenseAction(
    state: GameState,
    botPlayerId: number,
    myUnits: PlacedUnit[],
    enemyUnits: PlacedUnit[],
    boardEval: BoardEvaluation
  ): ScoredAction | null {
    if (!state.config || state.resourcePA === 0) return null;

    let bestAction: ScoredAction | null = null;

    // Try to kill threatening units
    for (const threat of boardEval.threatsToMyCore) {
      for (const unit of myUnits) {
        const unitData = UNIT_DATA[unit.type];
        
        // Check basic attack
        if (state.resourcePA >= 1 && unitData.attackRange > 0) {
          const validTargets = getValidTargets(unit, unitData.attackRange, state.config.width, state.config.height, state.tiles);
          if (validTargets.has(`${threat.x},${threat.y}`)) {
            const action: BotAction = {
              type: 'ATTACK',
              unitId: unit.id,
              x: threat.x,
              y: threat.y
            };
            const score = this.scoreAttackAction(action, state, botPlayerId, myUnits, enemyUnits);
            // Boost score for core defense
            const defenseScore = score + 1000;
            
            if (!bestAction || defenseScore > bestAction.score) {
              bestAction = { action, score: defenseScore, priority: 1 };
            }
          }
        }

        // Check abilities that can kill or push
        for (let i = 0; i < unitData.abilities.length; i++) {
          const ability = unitData.abilities[i];
          if (unit.abilityCooldowns[i] > 0) continue;
          if (state.resourcePA < ability.apCost) continue;

          const validTargets = getValidTargets(
            unit,
            ability.range,
            state.config.width,
            state.config.height,
            state.tiles,
            ability.effect
          );

          if (validTargets.has(`${threat.x},${threat.y}`)) {
            const action: BotAction = {
              type: 'ABILITY',
              unitId: unit.id,
              abilityIndex: i,
              x: threat.x,
              y: threat.y
            };
            const score = this.scoreAbilityAction(action, state, botPlayerId, myUnits, enemyUnits, boardEval);
            // Boost score for core defense
            const defenseScore = score + 1000;
            
            if (!bestAction || defenseScore > bestAction.score) {
              bestAction = { action, score: defenseScore, priority: 1 };
            }
          }
        }
      }
    }

    // Defense Logic: Shield/buff units protecting core
    // Check if we have units on core access tiles that need protection
    for (const accessTile of boardEval.myCoreAccessTiles) {
      const protectingUnit = myUnits.find(u => u.x === accessTile.x && u.y === accessTile.y);
      if (protectingUnit && boardEval.threatsToMyCore.length > 0) {
        // Unit is protecting core access tile, consider buffing/shielding it
        for (const unit of myUnits) {
          if (unit.id === protectingUnit.id) continue; // Can't buff itself
          const unitData = UNIT_DATA[unit.type];
          
          for (let i = 0; i < unitData.abilities.length; i++) {
            const ability = unitData.abilities[i];
            if (unit.abilityCooldowns[i] > 0) continue;
            if (state.resourcePA < ability.apCost) continue;
            
            // Check for shield or buff abilities
            if (ability.effect === 'buff_shield' || ability.effect === 'buff_damage') {
              const validTargets = getValidTargets(
                unit,
                ability.range,
                state.config.width,
                state.config.height,
                state.tiles,
                ability.effect
              );
              
              if (validTargets.has(`${protectingUnit.x},${protectingUnit.y}`)) {
                const action: BotAction = {
                  type: 'ABILITY',
                  unitId: unit.id,
                  abilityIndex: i,
                  x: protectingUnit.x,
                  y: protectingUnit.y
                };
                const score = this.scoreAbilityAction(action, state, botPlayerId, myUnits, enemyUnits, boardEval);
                // Boost score for protecting core defender
                const defenseScore = score + 500;
                
                if (!bestAction || defenseScore > bestAction.score) {
                  bestAction = { action, score: defenseScore, priority: 1 };
                }
              }
            }
          }
        }
      }
    }

    return bestAction;
  }

  /**
   * Find best offense action (Priority 2)
   */
  private findBestOffenseAction(
    state: GameState,
    botPlayerId: number,
    myUnits: PlacedUnit[],
    enemyUnits: PlacedUnit[],
    boardEval: BoardEvaluation
  ): ScoredAction | null {
    if (!state.config || state.resourcePM === 0) return null;

    let bestAction: ScoredAction | null = null;

    // Prioritize infiltrators (Assassin) for core pressure, but on hard difficulty use all units
    const infiltrators = myUnits.filter(u => u.type === 'Assassin');
    const unitsToCheck = this.difficulty === 'hard' 
      ? myUnits 
      : infiltrators.length > 0 
        ? infiltrators 
        : myUnits.filter(u => UNIT_DATA[u.type].movementRange >= 3); // Or high mobility units

    for (const unit of unitsToCheck) {
      const unitData = UNIT_DATA[unit.type];
      const isStunned = unit.buffs.some(b => b.type === 'stun');
      const slowAmount = unit.buffs.find(b => b.type === 'slow')?.value || 0;
      
      if (isStunned) continue;

      const moveRange = Math.max(0, unitData.movementRange - slowAmount);
      const validMoves = getValidMoves(unit, moveRange, state.config.width, state.config.height, state.tiles, state.placedUnits);

      // Find moves toward enemy core access tiles
      for (const accessTile of boardEval.enemyCoreAccessTiles) {
        for (const moveKey of Array.from(validMoves)) {
          const [mx, my] = moveKey.split(',').map(Number);
          const dist = getManhattanDistance(mx, my, accessTile.x, accessTile.y);
          
          // Prefer moves that get us closer to core access
          if (dist <= 2) {
            const action: BotAction = {
              type: 'MOVE',
              unitId: unit.id,
              x: mx,
              y: my
            };
            const score = this.scoreMoveAction(action, state, botPlayerId, myUnits, enemyUnits, boardEval);
            
            // Boost score for core offense priority
            const offenseScore = score + 600;
            
            if (!bestAction || offenseScore > bestAction.score) {
              bestAction = { action, score: offenseScore, priority: 2 };
            }
          }
        }
      }
    }

    return bestAction;
  }

  /**
   * Find kill opportunity (Priority 3)
   */
  private findKillOpportunity(
    state: GameState,
    botPlayerId: number,
    myUnits: PlacedUnit[],
    enemyUnits: PlacedUnit[]
  ): ScoredAction | null {
    if (!state.config || state.resourcePA === 0) return null;

    // Find enemies with low HP (prioritize guaranteed kills)
    const weakEnemies = enemyUnits
      .filter(e => e.currentHp <= 10)
      .sort((a, b) => a.currentHp - b.currentHp);

    let bestAction: ScoredAction | null = null;

    for (const enemy of weakEnemies) {
      for (const unit of myUnits) {
        const unitData = UNIT_DATA[unit.type];
        
        // Check basic attack
        if (state.resourcePA >= 1 && unitData.attackRange > 0) {
          const validTargets = getValidTargets(unit, unitData.attackRange, state.config.width, state.config.height, state.tiles);
          if (validTargets.has(`${enemy.x},${enemy.y}`)) {
            const action: BotAction = {
              type: 'ATTACK',
              unitId: unit.id,
              x: enemy.x,
              y: enemy.y
            };
            const score = this.scoreAttackAction(action, state, botPlayerId, myUnits, enemyUnits);
            
            if (!bestAction || score > bestAction.score) {
              bestAction = { action, score, priority: 3 };
            }
          }
        }

        // Check abilities
        for (let i = 0; i < unitData.abilities.length; i++) {
          const ability = unitData.abilities[i];
          if (unit.abilityCooldowns[i] > 0) continue;
          if (state.resourcePA < ability.apCost) continue;

          const validTargets = getValidTargets(
            unit,
            ability.range,
            state.config.width,
            state.config.height,
            state.tiles,
            ability.effect
          );

          if (validTargets.has(`${enemy.x},${enemy.y}`)) {
            const boardEval = this.evaluateBoardState(state, botPlayerId, myUnits, enemyUnits);
            const action: BotAction = {
              type: 'ABILITY',
              unitId: unit.id,
              abilityIndex: i,
              x: enemy.x,
              y: enemy.y
            };
            const score = this.scoreAbilityAction(action, state, botPlayerId, myUnits, enemyUnits, boardEval);
            
            if (!bestAction || score > bestAction.score) {
              bestAction = { action, score, priority: 3 };
            }
          }
        }
      }
    }

    return bestAction;
  }

  /**
   * Find best ability use (Priority 4)
   */
  private findBestAbilityUse(
    state: GameState,
    botPlayerId: number,
    myUnits: PlacedUnit[],
    enemyUnits: PlacedUnit[],
    boardEval: BoardEvaluation
  ): ScoredAction | null {
    if (!state.config || state.resourcePA === 0) return null;

    let bestAction: ScoredAction | null = null;

    for (const unit of myUnits) {
      const unitData = UNIT_DATA[unit.type];
      
      for (let i = 0; i < unitData.abilities.length; i++) {
        const ability = unitData.abilities[i];
        if (unit.abilityCooldowns[i] > 0) continue;
        if (state.resourcePA < ability.apCost) continue;

        const validTargets = getValidTargets(
          unit,
          ability.range,
          state.config.width,
          state.config.height,
          state.tiles,
          ability.effect
        );

        // Find best target for this ability
        for (const targetKey of Array.from(validTargets)) {
          const [tx, ty] = targetKey.split(',').map(Number);
          const action: BotAction = {
            type: 'ABILITY',
            unitId: unit.id,
            abilityIndex: i,
            x: tx,
            y: ty
          };
          
          const score = this.scoreAbilityAction(action, state, botPlayerId, myUnits, enemyUnits, boardEval);
          
          if (score > 0 && (!bestAction || score > bestAction.score)) {
            bestAction = { action, score, priority: 4 };
          }
        }
      }
    }

    return bestAction;
  }

  /**
   * Find best move (Priority 5)
   */
  private findBestMove(
    state: GameState,
    botPlayerId: number,
    myUnits: PlacedUnit[],
    enemyUnits: PlacedUnit[],
    boardEval: BoardEvaluation
  ): ScoredAction | null {
    if (!state.config || state.resourcePM === 0) return null;

    let bestAction: ScoredAction | null = null;

    for (const unit of myUnits) {
      const unitData = UNIT_DATA[unit.type];
      const isStunned = unit.buffs.some(b => b.type === 'stun');
      const slowAmount = unit.buffs.find(b => b.type === 'slow')?.value || 0;
      
      if (isStunned) continue;

      const moveRange = Math.max(0, unitData.movementRange - slowAmount);
      const validMoves = getValidMoves(unit, moveRange, state.config.width, state.config.height, state.tiles, state.placedUnits);

      if (validMoves.size === 0) continue;

      for (const moveKey of Array.from(validMoves)) {
        const [mx, my] = moveKey.split(',').map(Number);
        const action: BotAction = {
          type: 'MOVE',
          unitId: unit.id,
          x: mx,
          y: my
        };
        
        const score = this.scoreMoveAction(action, state, botPlayerId, myUnits, enemyUnits, boardEval);
        
        if (score > 0 && (!bestAction || score > bestAction.score)) {
          bestAction = { action, score, priority: 5 };
        }
      }
    }

    return bestAction;
  }

  /**
   * Find best attack (Priority 6)
   */
  private findBestAttack(
    state: GameState,
    botPlayerId: number,
    myUnits: PlacedUnit[],
    enemyUnits: PlacedUnit[]
  ): ScoredAction | null {
    if (!state.config || state.resourcePA === 0) return null;

    let bestAction: ScoredAction | null = null;

    for (const unit of myUnits) {
      const unitData = UNIT_DATA[unit.type];
      if (unitData.attackRange === 0) continue;

      const validTargets = getValidTargets(
        unit,
        unitData.attackRange,
        state.config.width,
        state.config.height,
        state.tiles
      );

      for (const enemy of enemyUnits) {
        if (!validTargets.has(`${enemy.x},${enemy.y}`)) continue;

        const action: BotAction = {
          type: 'ATTACK',
          unitId: unit.id,
          x: enemy.x,
          y: enemy.y
        };
        
        const score = this.scoreAttackAction(action, state, botPlayerId, myUnits, enemyUnits);
        
        if (!bestAction || score > bestAction.score) {
          bestAction = { action, score, priority: 6 };
        }
      }
    }

    return bestAction;
  }

  // ============================================================================
  // DEPLOYMENT LOGIC
  // ============================================================================

  /**
   * Find best spawn position for a unit (role-based)
   */
  private findBestSpawnPosition(state: GameState, playerId: number, unitType: UnitType): { x: number; y: number } | null {
    if (!state.config) return null;

    const { width, height, mode, customCores } = state.config;
    const corePos = getCorePosition(playerId, width, height, state.config.usePreset, customCores);
    
    // Get valid spawn zone tiles
    const validTiles: Array<{ tile: Tile; score: number }> = [];
    
    for (const tile of state.tiles) {
      if (tile.type !== 'floor' && tile.type !== 'promotion' && tile.type !== 'buff_tile_p1' && tile.type !== 'buff_tile_p2') continue;
      
      const isValidZone = getValidSpawnZone(tile.x, tile.y, width, height, playerId, mode, customCores);
      if (!isValidZone) continue;
      
      const isOccupied = state.placedUnits.some(u => u.x === tile.x && u.y === tile.y);
      if (isOccupied) continue;

      if (!state.isTestMode) {
        const isNearCore = getManhattanDistance(tile.x, tile.y, corePos[0], corePos[1]) <= 1;
        if (isNearCore) continue;
      }

      // Score based on unit role
      let score = 0;
      const distFromCore = getManhattanDistance(tile.x, tile.y, corePos[0], corePos[1]);
      const centerX = Math.floor(width / 2);
      const centerY = Math.floor(height / 2);
      const distFromCenter = getManhattanDistance(tile.x, tile.y, centerX, centerY);

      if (unitType === 'Commander' || unitType === 'Knight') {
        // Tanks: place near center/forward
        score = 100 - distFromCenter; // Closer to center = better
        score += distFromCore * 2; // Further from core = better (forward deployment)
      } else if (unitType === 'Archer' || unitType === 'Support') {
        // Ranged: place behind tanks
        score = 50 - distFromCenter; // Near center but not too forward
        score += distFromCore; // Some forward deployment
      } else if (unitType === 'Assassin') {
        // Infiltrators: place on flanks
        const isFlank = Math.abs(tile.x - centerX) > width / 4;
        score = isFlank ? 100 : 20;
        score += distFromCore * 3; // Very forward for infiltration
      }

      validTiles.push({ tile, score });
    }

    if (validTiles.length === 0) return null;

    // Sort by score (highest first)
    validTiles.sort((a, b) => b.score - a.score);

    return { x: validTiles[0].tile.x, y: validTiles[0].tile.y };
  }

  /**
   * Decide what units to purchase (difficulty-based)
   */
  private decidePurchase(state: GameState, playerId: number): BotAction | null {
    const player = state.players.find(p => p.id === playerId);
    if (!player || !state.config) return null;

    const myUnits = state.placedUnits.filter(u => u.ownerId === playerId);
    const unitCounts: Record<UnitType, number> = {
      Commander: 0,
      Assassin: 0,
      Knight: 0,
      Archer: 0,
      Support: 0
    };

    myUnits.forEach(u => unitCounts[u.type]++);

    const purchases: UnitType[] = [];
    let remainingGold = player.gold;

    if (this.difficulty === 'easy') {
      // Easy: Basic balanced team - buy as many as possible
      const priorities: UnitType[] = ['Knight', 'Archer', 'Support'];
      let madePurchase = true;
      while (madePurchase && remainingGold > 0) {
        madePurchase = false;
        for (const unitType of priorities) {
          if (remainingGold >= UNIT_DATA[unitType].cost && unitCounts[unitType] < 2) {
            purchases.push(unitType);
            remainingGold -= UNIT_DATA[unitType].cost;
            unitCounts[unitType]++;
            madePurchase = true;
          }
        }
      }
    } else if (this.difficulty === 'medium') {
      // Medium: Balanced with 1 Assassin - buy as many as possible
      const priorities: UnitType[] = ['Knight', 'Archer', 'Support', 'Assassin'];
      let madePurchase = true;
      while (madePurchase && remainingGold > 0) {
        madePurchase = false;
        for (const unitType of priorities) {
          if (remainingGold >= UNIT_DATA[unitType].cost) {
            if (unitType === 'Assassin' && unitCounts[unitType] >= 1) continue;
            if (unitCounts[unitType] < 2) {
              purchases.push(unitType);
              remainingGold -= UNIT_DATA[unitType].cost;
              unitCounts[unitType]++;
              madePurchase = true;
            }
          }
        }
      }
    } else {
      // Hard: Optimized composition - buy as many as possible
      const targetComposition: Array<{ type: UnitType; max: number }> = [
        { type: 'Knight', max: 2 },
        { type: 'Archer', max: 1 },
        { type: 'Support', max: 1 },
        { type: 'Assassin', max: 1 }
      ];

      let madePurchase = true;
      while (madePurchase && remainingGold > 0) {
        madePurchase = false;
        for (const { type, max } of targetComposition) {
          if (remainingGold >= UNIT_DATA[type].cost && unitCounts[type] < max) {
            purchases.push(type);
            remainingGold -= UNIT_DATA[type].cost;
            unitCounts[type]++;
            madePurchase = true;
          }
        }
      }
    }

    if (purchases.length > 0) {
      return { type: 'PURCHASE', units: purchases };
    }

    return null;
  }
}
