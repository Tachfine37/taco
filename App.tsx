

import React, { useState, useEffect, useRef } from 'react';
import SetupScreen from './components/SetupScreen';
import OnlineMenu from './components/OnlineMenu';
import JoinLobby from './components/JoinLobby';
import LobbyScreen from './components/LobbyScreen';
import Board from './components/Board';
import Shop from './components/Shop';
import MapEditor from './components/MapEditor';
import UnitsAlivePanel from './components/UnitsAlivePanel';
import TurnHistoryPanel from './components/TurnHistoryPanel';
import GameHUD from './components/GameHUD';
import { GameMode, GamePhase, Player, Tile, PlacedUnit, UnitType, GameConfig, ActiveBuff, VisualEffect, ThemeType, LogEntry, LogSegment } from './types';
import { createGrid, getValidSpawnZone, getCorePosition } from './utils/boardGen';
import { getValidMoves, getValidTargets, getManhattanDistance, findTeleportLanding, findDashLanding, hasLineOfSight, findProjectileImpact } from './utils/battleLogic';
import { STARTING_GOLD, UNIT_DATA, PLAYER_COLORS, CORE_MAX_OVERLOAD, MAP_THEMES, SPELL_TEST_LAYOUT } from './constants';
import { ArrowRight, Swords, Dices, Zap, Skull, Footprints, Sparkles, XCircle, AlertTriangle, ShieldAlert, CheckCircle, MousePointer2, RefreshCw, Snowflake, Scan, Users, Lock, Unlock, Eye, EyeOff } from 'lucide-react';
import CharacterGallery from './components/CharacterGallery';
import { Game } from './game/Game';
import { socketService } from './services/socketService';
import { BotAI } from './game/BotAI';

type OnlineScreen = 'menu' | 'join' | 'lobby' | null;

const App: React.FC = () => {
  const [game] = useState(() => new Game());
  const [gameState, setGameState] = useState(game.state);

  // Online multiplayer state
  const [onlineScreen, setOnlineScreen] = useState<OnlineScreen>(null);
  const [roomCode, setRoomCode] = useState<string>('');
  const [isHost, setIsHost] = useState(false);
  const [lobbyPlayers, setLobbyPlayers] = useState<{ id: string; name: string; isReady: boolean }[]>([]);
  const [isOnlineMode, setIsOnlineMode] = useState(false);
  const [myPlayerId, setMyPlayerId] = useState<number | null>(null); // Track which player this client is

  // Derived: when true, server should be the authority for game state
  const isServerAuthoritative = isOnlineMode;

  // Connect to socket server on mount
  useEffect(() => {
    socketService.connect();
    return () => {
      socketService.disconnect();
    };
  }, []);

  // Subscribe to game state changes (local Game) - OFF in online mode
  useEffect(() => {
    if (isServerAuthoritative) {
      // When switching into server-authoritative mode, ensure we start from a clean server state.
      return;
    }
    return game.subscribe(setGameState);
  }, [game, isServerAuthoritative]);

  // Socket event listeners for multiplayer
  useEffect(() => {
    if (!isOnlineMode) return;

    // Listen for player list updates
    socketService.onPlayersUpdated((players) => {
      setLobbyPlayers(players);
    });

    // Listen for game start (initial server state)
    socketService.onGameStarted((newGameState) => {
      setGameState(newGameState);
      setOnlineScreen(null);
    });

    // Listen for game state updates (authoritative state)
    socketService.onGameStateUpdate((newGameState) => {
      setGameState(newGameState);
    });

    // Listen for visual effects from server
    socketService.onVisualEffects((effects) => {
      setVisualEffects(prev => [...prev, ...effects]);
    });

    // Listen for room closed
    socketService.onRoomClosed((data) => {
      alert(`Room closed: ${data.reason}`);
      handleLeaveLobby();
    });

    // Listen for game errors
    socketService.onGameError((error) => {
      showNotification(`Error: ${error.message}`);
    });

    // Cleanup listeners when leaving online mode
    return () => {
      socketService.offPlayersUpdated();
      socketService.offGameStarted();
      socketService.offGameStateUpdate();
      socketService.offVisualEffects();
      socketService.offRoomClosed();
      socketService.offGameError();
    };
  }, [isOnlineMode]);

  // Destructure state for easier access
  const { phase, config, tiles, players, currentPlayerIndex, placedUnits, turnNumber, resourcePA, resourcePM, battleLogs, winner, diceRolls, isTestMode } = gameState;

  // Placement State
  const [selectedInventoryIndex, setSelectedInventoryIndex] = useState<number | null>(null);
  const [selectedPlayerId, setSelectedPlayerId] = useState<number | null>(null); // For local mode: which player's inventory to show

  const [selectedUnitId, setSelectedUnitId] = useState<string | null>(null);
  const [hoveredHUDUnitId, setHoveredHUDUnitId] = useState<string | null>(null); // NEW: Track HUD Hover
  const [validMoveTiles, setValidMoveTiles] = useState<Set<string>>(new Set());
  const [validTargetTiles, setValidTargetTiles] = useState<Set<string>>(new Set());
  const [isCameraLocked, setIsCameraLocked] = useState(false); // Camera lock state
  const [showWalls, setShowWalls] = useState(true); // Show/hide walls/trees
  const [errorTiles, setErrorTiles] = useState<Set<string>>(new Set());
  const [aoePreviewTiles, setAoePreviewTiles] = useState<Set<string>>(new Set());

  const [isHistoryVisible, setIsHistoryVisible] = useState(false);

  // New Action State
  const [actionMode, setActionMode] = useState<'MOVE' | 'ATTACK' | 'ABILITY'>('MOVE');
  const [selectedAbilityIndex, setSelectedAbilityIndex] = useState<number | null>(null);

  // Pending Action (Confirmation Step)
  const [pendingAction, setPendingAction] = useState<{
    mode: 'ATTACK' | 'ABILITY';
    x: number;
    y: number;
    targetId?: string;
  } | null>(null);

  // Prediction State
  const [predictedDamage, setPredictedDamage] = useState<{ targetId: string; damage: number; heal?: number; isLethal: boolean; bonusHit: boolean; newHp: number } | null>(null);
  const [destinationPreview, setDestinationPreview] = useState<{ x: number, y: number, isValid: boolean, path?: { x: number, y: number }[] } | null>(null);

  // Visuals
  const [visualEffects, setVisualEffects] = useState<VisualEffect[]>([]);
  const [notification, setNotification] = useState<string | null>(null);
  const [turnBanner, setTurnBanner] = useState<{ msg: string, visible: boolean } | null>(null);
  const [isGalleryOpen, setIsGalleryOpen] = useState(false);
  const [isUnitsAlivePanelCollapsed, setIsUnitsAlivePanelCollapsed] = useState(false);

  // Test Mode State
  const [testEnemyFrozen, setTestEnemyFrozen] = useState(false);
  const [showHitboxes, setShowHitboxes] = useState(false);

  // Map Editor State
  const [isMapEditorOpen, setIsMapEditorOpen] = useState(false);

  // Bot State
  const [botAI, setBotAI] = useState<BotAI | null>(null);
  const [botPlayers, setBotPlayers] = useState<number[]>([]);
  const botActionInProgress = useRef(false);

  // Determine which player this client is (for placement phase)
  // In online mode, use myPlayerId; in local mode, use currentPlayerIndex or first player
  const myPlayer = phase === 'PLACEMENT'
    ? (isOnlineMode && myPlayerId !== null
      ? players.find(p => p.id === myPlayerId)
      : players[currentPlayerIndex >= 0 ? currentPlayerIndex : 0])
    : undefined;
  const currentPlayer = phase === 'PLACEMENT'
    ? (isOnlineMode ? myPlayer : (selectedPlayerId !== null ? players.find(p => p.id === selectedPlayerId) : myPlayer))
    : (currentPlayerIndex >= 0 && currentPlayerIndex < players.length ? players[currentPlayerIndex] : undefined);

  // Determine which player is clicking (not whose turn it is)
  // In online mode, use myPlayerId; in local mode, use currentPlayerIndex (the person playing is the one whose turn it is)
  const clickingPlayer = isOnlineMode && myPlayerId !== null
    ? players.find(p => p.id === myPlayerId)
    : (currentPlayerIndex >= 0 && currentPlayerIndex < players.length ? players[currentPlayerIndex] : undefined);

  const showNotification = (msg: string) => {
    setNotification(msg);
    setTimeout(() => setNotification(null), 2000);
  };

  const showTurnBanner = (msg: string) => {
    setTurnBanner({ msg, visible: true });
    setTimeout(() => setTurnBanner(prev => prev ? { ...prev, visible: false } : null), 2500);
  };

  const clearVisualEffect = (id: string) => {
    setVisualEffects(prev => prev.filter(e => e.id !== id));
  };

  // Keyboard Shortcuts for Confirmation
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!pendingAction) return;
      if (e.key === 'Enter') handleConfirmAction();
      if (e.key === 'Escape') handleCancelAction();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [pendingAction]);

  // Auto End Turn check
  useEffect(() => {
    if (phase === 'BATTLE' && resourcePA === 0 && resourcePM === 0 && !isTestMode) {
      // Optional: Auto end turn delay
    }
  }, [resourcePA, resourcePM, phase, isTestMode]);

  // Online multiplayer handlers
  const handleOnlineClick = () => {
    setOnlineScreen('menu');
  };

  const handleCreateLobby = async () => {
    const result = await socketService.createLobby('Host');
    if (result.success && result.roomCode) {
      setRoomCode(result.roomCode);
      setIsHost(true);
      setLobbyPlayers(result.players || []);
      setIsOnlineMode(true);
      setMyPlayerId((result as any).playerId ?? 0); // Host is always player 0
      setOnlineScreen('lobby');
    } else {
      alert(`Failed to create lobby: ${result.error}`);
    }
  };

  const handleJoinLobby = async (code: string) => {
    const result = await socketService.joinLobby(code, 'Player');
    if (result.success) {
      // Use the room code from the server response (normalized to uppercase)
      setRoomCode(result.roomCode || code.toUpperCase());
      setIsHost(false);
      setLobbyPlayers(result.players || []);
      setIsOnlineMode(true);
      setMyPlayerId((result as any).playerId ?? null);
      setOnlineScreen('lobby');
    } else {
      alert(`Failed to join lobby: ${result.error}`);
    }
  };

  const handleLeaveLobby = () => {
    socketService.leaveLobby();
    setOnlineScreen(null);
    setRoomCode('');
    setIsHost(false);
    setLobbyPlayers([]);
    setIsOnlineMode(false);
    setMyPlayerId(null);
  };

  const handleStartGameFromLobby = async (cfg: { mode: GameMode; width: number; height: number; usePreset: boolean; playerNames: string[]; chessMode?: boolean }) => {
    const configToSend: GameConfig = {
      mode: cfg.mode,
      width: cfg.width,
      height: cfg.height,
      usePreset: cfg.usePreset,
      playerNames: cfg.playerNames,
      chessMode: cfg.chessMode
    };

    const result = await socketService.startGame(configToSend);
    if (result.success) {
      // Game will start via onGameStarted event
    } else {
      alert(`Failed to start game: ${result.error}`);
    }
  };

  const handleUpdatePlayerName = (playerName: string) => {
    socketService.updatePlayerName(playerName);
  };

  const initGame = (cfg: GameConfig) => {
    // Local-only initialization
    if (isOnlineMode) return; // Don't allow local init in online mode

    game.initGame(cfg);
    setSelectedInventoryIndex(0);

    // Initialize bot if enabled
    if (cfg.botPlayers && cfg.botPlayers.length > 0) {
      const difficulty = cfg.botDifficulty || 'medium';
      setBotAI(new BotAI(difficulty));
      setBotPlayers(cfg.botPlayers);
    } else {
      setBotAI(null);
      setBotPlayers([]);
    }

    if (cfg.isTestMode) {
      setTestEnemyFrozen(false);
      setShowHitboxes(true);
    } else {
      setTestEnemyFrozen(false);
      setShowHitboxes(false);
    }
  };

  const resetTestArena = () => {
    if (config) {
      game.addLog("Resetting Arena...");
      initGame(config);
    }
  };

  // --- Logic ---

  const handleBulkPurchase = (units: UnitType[]) => {
    if (isOnlineMode) {
      if (!myPlayer) return;
      if (myPlayer.isReady) return; // Can't purchase if ready
      socketService.purchaseUnits(units);
    } else {
      // In local mode, use the selected player
      if (selectedPlayerId === null) {
        showNotification("Please select a player first!");
        return;
      }

      const targetPlayer = game.state.players.find(p => p.id === selectedPlayerId);
      if (!targetPlayer) {
        showNotification("Player not found!");
        return;
      }

      if (targetPlayer.isReady) {
        showNotification("This player is already ready!");
        return;
      }

      // Check if it's this player's turn (all previous players must be ready)
      const isPlayerTurn = (() => {
        for (let i = 0; i < targetPlayer.id; i++) {
          const prevPlayer = game.state.players.find(p => p.id === i);
          if (prevPlayer && !prevPlayer.isReady) {
            return false;
          }
        }
        return true;
      })();

      if (!isPlayerTurn) {
        const firstNotReady = game.state.players.find(p => p.id < targetPlayer.id && !p.isReady);
        if (firstNotReady) {
          showNotification(`Wait for ${firstNotReady.name} to finish deploying first!`);
        }
        return;
      }

      game.purchaseUnits(selectedPlayerId, units);
    }

    if (units.length > 0 && selectedInventoryIndex === null) {
      setSelectedInventoryIndex(0);
    }
    showNotification('Units Purchased');
  };

  const handlePlacementTileClick = (tile: Tile) => {
    if (!config) return;
    if (selectedInventoryIndex === null) return;

    if (isOnlineMode) {
      if (!myPlayer || myPlayer.isReady) return;
      const unitType = myPlayer.inventory[selectedInventoryIndex];
      if (!unitType) return;
      socketService.placeUnit(unitType, tile.x, tile.y, selectedInventoryIndex);
    } else {
      // In local mode, use the selected player (from inventory panel)
      if (selectedPlayerId === null) {
        showNotification("Please select a player's inventory first!");
        return;
      }

      const targetPlayer = players.find(p => p.id === selectedPlayerId);
      if (!targetPlayer) {
        showNotification("Invalid player selection!");
        return;
      }

      if (targetPlayer.isReady) {
        showNotification("This player is already ready!");
        return;
      }

      if (selectedInventoryIndex >= targetPlayer.inventory.length) {
        showNotification("Invalid unit selection!");
        return;
      }

      // Check if tile is in this player's spawn zone
      const isValidZone = getValidSpawnZone(
        tile.x,
        tile.y,
        config.width,
        config.height,
        targetPlayer.id,
        config.mode,
        config.customCores
      );

      if (!isValidZone) {
        showNotification(`Cannot place here - not in ${targetPlayer.name}'s spawn zone!`);
        return;
      }

      const unitType = targetPlayer.inventory[selectedInventoryIndex];
      if (!unitType) return;

      // Check if it's this player's turn (all previous players must be ready)
      const isPlayerTurn = (() => {
        for (let i = 0; i < targetPlayer.id; i++) {
          const prevPlayer = game.state.players.find(p => p.id === i);
          if (prevPlayer && !prevPlayer.isReady) {
            return false;
          }
        }
        return true;
      })();

      if (!isPlayerTurn) {
        const firstNotReady = game.state.players.find(p => p.id < targetPlayer.id && !p.isReady);
        if (firstNotReady) {
          showNotification(`Wait for ${firstNotReady.name} to finish deploying and click ready first!`);
        }
        return;
      }

      const success = game.placeUnit(targetPlayer.id, unitType, tile.x, tile.y, selectedInventoryIndex);

      if (success) {
        // Update selected inventory index based on the target player's new inventory
        const updatedPlayer = game.state.players.find(p => p.id === selectedPlayerId);
        if (updatedPlayer) {
          const newLen = updatedPlayer.inventory.length;
          if (newLen > 0) {
            setSelectedInventoryIndex(Math.min(selectedInventoryIndex, newLen - 1));
          } else {
            setSelectedInventoryIndex(null);
            // Auto-switch to next player with inventory (only if it's their turn)
            const nextPlayer = players.find(p => {
              if (p.id <= selectedPlayerId || p.isReady) return false;
              // Check if all previous players are ready
              for (let i = 0; i < p.id; i++) {
                const prevPlayer = game.state.players.find(gp => gp.id === i);
                if (prevPlayer && !prevPlayer.isReady) return false;
              }
              return p.inventory.length > 0;
            });
            if (nextPlayer) {
              setSelectedPlayerId(nextPlayer.id);
              showNotification(`${nextPlayer.name}'s turn to deploy!`);
            }
          }
        }
        showNotification(`${unitType} Placed for ${targetPlayer.name}`);
      } else {
        const targetCore = getCorePosition(targetPlayer.id, config.width, config.height, config.usePreset, config.customCores);
        const isNearCore = getManhattanDistance(tile.x, tile.y, targetCore[0], targetCore[1]) <= 1;
        if (isNearCore) {
          showNotification("Cannot place in Core Zone!");
        } else {
          // Check if it's because previous players aren't ready
          const firstNotReady = game.state.players.find(p => p.id < targetPlayer.id && !p.isReady);
          if (firstNotReady) {
            showNotification(`Wait for ${firstNotReady.name} to finish deploying first!`);
          } else {
            showNotification("Cannot place unit here!");
          }
        }
      }
    }
  };

  const handleRemoveUnit = (unitId: string) => {
    if (!myPlayer) return;
    if (myPlayer.isReady) return; // Can't remove if ready

    if (isOnlineMode) {
      socketService.removeUnit(unitId);
    } else {
      game.removeUnit(myPlayer.id, unitId);
    }
  };

  const handleSetReady = (playerId?: number) => {
    // In online mode, use myPlayer; in local mode, use the provided playerId or myPlayer
    const targetPlayerId = isOnlineMode
      ? (myPlayer?.id ?? null)
      : (playerId ?? myPlayer?.id ?? null);

    if (targetPlayerId === null) {
      console.error("Cannot set ready: player ID is undefined");
      return;
    }

    // Get the target player from current game state (most up-to-date)
    const targetPlayer = game.state.players.find(p => p.id === targetPlayerId);
    if (!targetPlayer) {
      console.error("Player not found:", targetPlayerId);
      return;
    }

    // Debug: log inventory status
    console.log(`Setting ready for player ${targetPlayerId}:`, {
      name: targetPlayer.name,
      inventory: targetPlayer.inventory,
      inventoryLength: targetPlayer.inventory.length,
      isReady: targetPlayer.isReady
    });

    if (targetPlayer.inventory.length > 0) {
      showNotification(`Deploy all units before ready! (${targetPlayer.inventory.length} unit(s) remaining: ${targetPlayer.inventory.join(', ')})`);
      return;
    }

    if (isOnlineMode) {
      // In online mode, only allow setting your own player as ready
      if (targetPlayerId !== myPlayer?.id) {
        return;
      }
      socketService.setPlayerReady();
    } else {
      // In local mode, allow setting any player as ready
      const success = game.setPlayerReady(targetPlayerId);
      if (!success) {
        // Double-check why it failed
        const checkPlayer = game.state.players.find(p => p.id === targetPlayerId);
        if (checkPlayer && checkPlayer.inventory.length > 0) {
          showNotification(`Deploy all units before ready! (${checkPlayer.inventory.length} unit(s) remaining)`);
        } else {
          showNotification("Cannot set ready - unknown error");
        }
      } else {
        // Auto-switch to next player who can deploy
        const nextPlayer = game.state.players.find(p => {
          if (p.id <= targetPlayerId || p.isReady) return false;
          // Check if all previous players are ready
          for (let i = 0; i < p.id; i++) {
            const prevPlayer = game.state.players.find(gp => gp.id === i);
            if (prevPlayer && !prevPlayer.isReady) return false;
          }
          return p.inventory.length > 0;
        });

        if (nextPlayer) {
          setSelectedPlayerId(nextPlayer.id);
          setSelectedInventoryIndex(null);
          showNotification(`${nextPlayer.name}'s turn to deploy!`);
        }

        // Check if all players are ready
        const allReady = game.state.players.every(p => p.isReady);
        if (allReady && game.state.phase === 'READY') {
          showNotification("All players ready! Starting battle...");
        }
      }
    }
  };

  useEffect(() => {
    if (phase === 'READY' && !isOnlineMode && diceRolls === null) {
      // In local mode, automatically resolve initiative
      // Check if we've already resolved initiative to avoid double-triggering
      const winnerIdx = game.resolveInitiative();
      setTimeout(() => {
        game.startBattle(winnerIdx);
        if (players[winnerIdx]) {
          showTurnBanner(`${players[winnerIdx].name} Start!`);
        }
      }, 2500);
    }
    // In online mode, the server automatically resolves initiative when phase becomes READY
  }, [phase, isOnlineMode, diceRolls, game, players]);

  // Initialize selectedPlayerId when entering placement phase in local mode
  // Also update when a player becomes ready to switch to next player
  useEffect(() => {
    if (phase === 'PLACEMENT' && !isOnlineMode) {
      // Find the current player (first player who is not ready and it's their turn)
      const currentPlayer = game.state.players.find(p => {
        if (p.isReady) return false;
        // Check if it's this player's turn (all previous players must be ready)
        for (let i = 0; i < p.id; i++) {
          const prevPlayer = game.state.players.find(gp => gp.id === i);
          if (prevPlayer && !prevPlayer.isReady) return false;
        }
        return p.inventory.length > 0;
      });

      if (currentPlayer) {
        // Only update if we don't have a selection or if current selection is not the current player
        if (selectedPlayerId === null || selectedPlayerId !== currentPlayer.id) {
          setSelectedPlayerId(currentPlayer.id);
          setSelectedInventoryIndex(null);
        }
      }
    }
  }, [phase, isOnlineMode, game.state.players, selectedPlayerId]);

  // Bot AI: Auto-play during PLACEMENT phase
  useEffect(() => {
    if (!botAI || isOnlineMode || phase !== 'PLACEMENT') {
      botActionInProgress.current = false;
      return;
    }
    if (!config) return;
    if (botActionInProgress.current) return; // Prevent multiple simultaneous actions

    // Find bot player who needs to act
    const botPlayer = players.find(p =>
      botPlayers.includes(p.id) && !p.isReady
    );

    if (!botPlayer) {
      botActionInProgress.current = false;
      return;
    }

    // Check if it's this bot's turn (all previous players must be ready)
    let isBotTurn = true;
    for (let i = 0; i < botPlayer.id; i++) {
      const prevPlayer = players.find(gp => gp.id === i);
      if (prevPlayer && !prevPlayer.isReady) {
        isBotTurn = false;
        break;
      }
    }

    if (!isBotTurn) {
      botActionInProgress.current = false;
      return;
    }

    botActionInProgress.current = true;

    // Delay bot action slightly for better UX
    const timer = setTimeout(() => {
      const action = botAI.decidePlacementAction(gameState, botPlayer.id);
      botActionInProgress.current = false;

      if (!action) {
        // If no action returned, check if we should still wait or if there's an issue
        return;
      }

      try {
        if (action.type === 'PURCHASE' && action.units && action.units.length > 0) {
          game.purchaseUnits(botPlayer.id, action.units);
        } else if (action.type === 'PLACE' && action.unitType && action.x !== undefined && action.y !== undefined && action.inventoryIndex !== undefined) {
          game.placeUnit(botPlayer.id, action.unitType, action.x, action.y, action.inventoryIndex);
        } else if (action.type === 'READY') {
          game.setPlayerReady(botPlayer.id);
        }
      } catch (error) {
        console.error('Bot action error:', error);
        botActionInProgress.current = false;
      }
    }, 500 + Math.random() * 500); // Random delay between 500-1000ms

    return () => {
      clearTimeout(timer);
      botActionInProgress.current = false;
    };
  }, [botAI, botPlayers, phase, players, placedUnits, config, isOnlineMode, gameState, game]);

  // Bot AI: Auto-play during BATTLE phase
  useEffect(() => {
    if (!botAI || isOnlineMode || phase !== 'BATTLE') {
      botActionInProgress.current = false;
      return;
    }
    if (!config) return;
    if (botActionInProgress.current) return; // Prevent multiple simultaneous actions

    // Check if current player is a bot
    if (currentPlayerIndex < 0 || currentPlayerIndex >= players.length) {
      botActionInProgress.current = false;
      return;
    }
    if (!botPlayers.includes(currentPlayerIndex)) {
      botActionInProgress.current = false;
      return;
    }

    botActionInProgress.current = true;

    // Delay bot action slightly for better UX
    const timer = setTimeout(() => {
      const action = botAI.decideBattleAction(gameState, currentPlayerIndex);
      botActionInProgress.current = false;

      if (!action) return;

      if (action.type === 'MOVE' && action.unitId && action.x !== undefined && action.y !== undefined) {
        const effects = game.moveUnit(action.unitId, action.x, action.y);
        if (effects.length > 0) {
          setVisualEffects(prev => [...prev, ...effects]);
        }
      } else if (action.type === 'ATTACK' && action.unitId && action.x !== undefined && action.y !== undefined) {
        const effects = game.attackUnit(action.unitId, action.x, action.y);
        if (effects.length > 0) {
          setVisualEffects(prev => [...prev, ...effects]);
        }
      } else if (action.type === 'ABILITY' && action.unitId && action.abilityIndex !== undefined && action.x !== undefined && action.y !== undefined) {
        const effects = game.useAbility(action.unitId, action.abilityIndex, action.x, action.y);
        if (effects.length > 0) {
          setVisualEffects(prev => [...prev, ...effects]);
        }
      } else if (action.type === 'END_TURN') {
        game.endTurn();
        resetSelection();
        const nextPlayerIdx = (currentPlayerIndex + 1) % players.length;
        if (players[nextPlayerIdx]) {
          showTurnBanner(`${players[nextPlayerIdx].name}'s Turn`);
        }
      }
    }, 800 + Math.random() * 700); // Random delay between 800-1500ms

    return () => {
      clearTimeout(timer);
      botActionInProgress.current = false;
    };
  }, [botAI, botPlayers, phase, currentPlayerIndex, resourcePA, resourcePM, config, isOnlineMode, players, gameState, game]);

  // --- Turn Logic ---

  const endTurn = () => {
    if (isOnlineMode) {
      socketService.endTurn();
      resetSelection();
      const nextPlayerIdx = (currentPlayerIndex + 1) % players.length;
      if (players[nextPlayerIdx]) {
        showTurnBanner(`${players[nextPlayerIdx].name}'s Turn`);
      }
    } else {
      game.endTurn();
      resetSelection();
      const nextPlayerIdx = (currentPlayerIndex + 1) % players.length;
      if (players[nextPlayerIdx]) {
        showTurnBanner(`${players[nextPlayerIdx].name}'s Turn`);
      }
    }
  };

  const resetSelection = () => {
    setSelectedUnitId(null);
    setSelectedAbilityIndex(null);
    setValidMoveTiles(new Set());
    setValidTargetTiles(new Set());
    setAoePreviewTiles(new Set());
    setActionMode('MOVE');
    setPredictedDamage(null);
    setPendingAction(null);
    setDestinationPreview(null);
  };

  const updateValidTiles = (unit: PlacedUnit, mode: 'MOVE' | 'ATTACK' | 'ABILITY', abilityIdx?: number) => {
    // ... (Validation logic unchanged, kept for brevity)
    // Note: Full content included in original file, maintaining existing logic here
    setValidMoveTiles(new Set());
    setValidTargetTiles(new Set());
    if (!config) return;

    if (mode === 'MOVE') {
      const isStunned = unit.buffs.some(b => b.type === 'stun');
      const slowAmount = unit.buffs.find(b => b.type === 'slow')?.value || 0;
      if (isStunned) return;

      const baseMoveRange = UNIT_DATA[unit.type].movementRange;
      const promotionBonus = unit.isPromoted ? 1 : 0;
      const buffTileBonus = unit.hasBuffTilePromotion ? 2 : 0;
      const moveRange = isTestMode ? 99 : Math.max(0, baseMoveRange + promotionBonus + buffTileBonus - slowAmount);
      const rawMoves = getValidMoves(unit, moveRange, config.width, config.height, tiles, placedUnits);

      const filteredMoves = new Set<string>();
      if (!isTestMode) {
        const myCore = getCorePosition(unit.ownerId, config.width, config.height, config.usePreset, config.customCores);
        rawMoves.forEach(key => {
          const [tx, ty] = key.split(',').map(Number);
          if (getManhattanDistance(tx, ty, myCore[0], myCore[1]) > 1) {
            filteredMoves.add(key);
          }
        });
      } else {
        rawMoves.forEach(key => filteredMoves.add(key));
      }
      setValidMoveTiles(filteredMoves);

      const blocked = new Set<string>();
      for (let y = 0; y < config.height; y++) {
        for (let x = 0; x < config.width; x++) {
          const key = `${x},${y}`;
          if (getManhattanDistance(unit.x, unit.y, x, y) <= moveRange && getManhattanDistance(unit.x, unit.y, x, y) > 0) {
            const isOccupied = placedUnits.some(u => u.x === x && u.y === y && u.id !== unit.id);
            if (isOccupied) {
              blocked.add(key);
            }
          }
        }
      }
      setErrorTiles(blocked);

    }
    else if (mode === 'ATTACK') {
      setErrorTiles(new Set());
      setValidTargetTiles(getValidTargets(unit, UNIT_DATA[unit.type].attackRange, config.width, config.height, tiles));
    }
    else if (mode === 'ABILITY' && abilityIdx !== undefined) {
      setErrorTiles(new Set());
      const ability = UNIT_DATA[unit.type].abilities[abilityIdx];
      const allowObstacles = (unit.type === 'Assassin' && ability.effect === 'dash_attack') || ability.effect === 'heal';

      let targets = getValidTargets(unit, ability.range, config.width, config.height, tiles, ability.effect, allowObstacles);

      if (ability.effect === 'heal') {
        // For heal abilities, show all tiles in range (not just tiles with allies)
        // This allows players to see the full range of Rejuvenate
        // The actual execution will still only work on allies
        // Keep all valid target tiles to show the full range
      }

      if (ability.effect === 'debuff_extract') {
        const validExtractTargets = new Set<string>();
        if (!isTestMode) {
          const myCore = getCorePosition(unit.ownerId, config.width, config.height, config.usePreset, config.customCores);
          placedUnits.forEach(u => {
            if (u.ownerId !== unit.ownerId && getManhattanDistance(u.x, u.y, myCore[0], myCore[1]) <= 1) {
              validExtractTargets.add(`${u.x},${u.y}`);
            }
          });
        } else {
          placedUnits.forEach(u => { if (u.ownerId !== unit.ownerId) validExtractTargets.add(`${u.x},${u.y}`); });
        }
        targets = validExtractTargets;
      }

      setValidTargetTiles(targets);
    } else {
      setErrorTiles(new Set());
    }
  };

  const handleUnitSelect = (unit: PlacedUnit) => {
    if (phase !== 'BATTLE') return;
    if (pendingAction) return;

    if (isTestMode && testEnemyFrozen && unit.ownerId !== 0) return;

    setSelectedUnitId(unit.id);
    setSelectedAbilityIndex(null);
    setAoePreviewTiles(new Set());
    setPredictedDamage(null);
    setDestinationPreview(null);

    // Default to move if possible, else just select
    if (unit.ownerId === currentPlayer.id) {
      setActionMode('MOVE');
      updateValidTiles(unit, 'MOVE');
    } else {
      setValidMoveTiles(new Set());
      setValidTargetTiles(new Set());
      setActionMode('MOVE');
    }
  };

  const switchActionMode = (mode: 'MOVE' | 'ATTACK' | 'ABILITY', abilityIdx?: number) => {
    if (!selectedUnitId || pendingAction) return;
    const unit = placedUnits.find(u => u.id === selectedUnitId);
    if (!unit) return;
    setAoePreviewTiles(new Set());
    setPredictedDamage(null);
    setDestinationPreview(null);

    if (mode === 'ABILITY') {
      if (abilityIdx === undefined) return;
      if (unit.abilityCooldowns[abilityIdx] > 0) return;
      setSelectedAbilityIndex(abilityIdx);
    } else {
      setSelectedAbilityIndex(null);
    }
    setActionMode(mode);
    updateValidTiles(unit, mode, abilityIdx);
  };

  // --- Helper: Predict Damage ---
  const calculatePrediction = (attacker: PlacedUnit, target: PlacedUnit, abilityType: string, baseDmg: number) => {
    // ... (Existing prediction logic)
    if (abilityType === 'heal') {
      const newHp = Math.min(target.maxHp, target.currentHp + baseDmg);
      return { targetId: target.id, damage: 0, heal: baseDmg, isLethal: false, bonusHit: false, newHp };
    }

    let finalDamage = baseDmg;
    const dmgBuff = attacker.buffs.find(b => b.type === 'damage_boost');
    const appliesBuff = (abilityType.includes('damage') || abilityType.includes('attack') || abilityType === 'push_stun') && dmgBuff;
    if (appliesBuff && dmgBuff) finalDamage += dmgBuff.value;

    if (abilityType === 'push_stun') { finalDamage = 0; }

    let bonusHit = false;
    if (abilityType === 'push_stun') {
      const dx = target.x - attacker.x;
      const dy = target.y - attacker.y;
      let collision = false;

      for (let i = 1; i <= 3; i++) {
        const tx = target.x + (dx * i);
        const ty = target.y + (dy * i);
        if (config) {
          const tile = tiles.find(t => t.x === tx && t.y === ty);
          const isWallOrHole = !tile || tile.type !== 'floor';
          const isOccupied = placedUnits.some(u => u.x === tx && u.y === ty && u.id !== target.id);
          const targetCore = getCorePosition(target.ownerId, config.width, config.height, config.usePreset, config.customCores);
          const isCoreZone = !isTestMode && getManhattanDistance(tx, ty, targetCore[0], targetCore[1]) <= 1;
          if (isWallOrHole || isOccupied || isCoreZone) { collision = true; break; }
        }
      }
      if (collision) {
        const rawPower = UNIT_DATA[attacker.type].abilities.find(a => a.effect === 'push_stun')?.value || 2;
        const buffVal = dmgBuff ? dmgBuff.value : 0;
        finalDamage = Math.floor((rawPower + buffVal) * 1.5);
        bonusHit = true;
      }
    }

    const shield = target.buffs.find(b => b.type === 'shield');
    if (shield) { finalDamage = Math.max(0, finalDamage - shield.value); }

    const newHp = Math.max(0, target.currentHp - finalDamage);

    return { targetId: target.id, damage: finalDamage, isLethal: newHp === 0 && finalDamage > 0, bonusHit, newHp };
  };

  // (Effect hooks for preview unchanged)
  useEffect(() => {
    if (actionMode === 'ABILITY' && selectedAbilityIndex !== null && selectedUnitId) {
      const unit = placedUnits.find(u => u.id === selectedUnitId);
      if (unit && config) {
        const ability = UNIT_DATA[unit.type].abilities[selectedAbilityIndex];
        if (ability.effect === 'buff_damage' && ability.range === 0) {
          const newPreview = new Set<string>();
          for (let y = 0; y < config.height; y++) {
            for (let x = 0; x < config.width; x++) {
              if (getManhattanDistance(unit.x, unit.y, x, y) <= 3) {
                newPreview.add(`${x},${y}`);
              }
            }
          }
          setAoePreviewTiles(newPreview);
        }
      }
    } else {
      if (!pendingAction) setAoePreviewTiles(new Set());
    }
  }, [selectedAbilityIndex, actionMode, selectedUnitId]);

  const handleTileHover = (tile: Tile) => {
    // ... (Existing hover logic unchanged)
    if (phase !== 'BATTLE' || !selectedUnitId || !config) return;
    if (pendingAction) return;

    const unit = placedUnits.find(u => u.id === selectedUnitId);
    if (!unit) return;

    const isRangedAttack = (actionMode === 'ATTACK' && UNIT_DATA[unit.type].attackRange > 1) ||
      (actionMode === 'ABILITY' && selectedAbilityIndex !== null &&
        ['damage', 'debuff_slow'].includes(UNIT_DATA[unit.type].abilities[selectedAbilityIndex].effect));

    if (isRangedAttack && validTargetTiles.has(`${tile.x},${tile.y}`)) {
      const impact = findProjectileImpact(unit.x, unit.y, tile.x, tile.y, tiles, placedUnits.filter(u => u.id !== unit.id));
      const isBlocked = impact.x !== tile.x || impact.y !== tile.y;
      setDestinationPreview({ x: impact.x, y: impact.y, isValid: !isBlocked, path: [{ x: unit.x, y: unit.y }, ...impact.path] });

      if (!isBlocked && impact.hitUnit && impact.hitUnit.ownerId !== unit.ownerId) {
        let dmg = 0;
        let effectType = '';
        if (actionMode === 'ATTACK') { dmg = UNIT_DATA[unit.type].baseDamage; effectType = 'attack'; }
        else if (actionMode === 'ABILITY' && selectedAbilityIndex !== null) {
          const ab = UNIT_DATA[unit.type].abilities[selectedAbilityIndex];
          dmg = ab.value;
          effectType = ab.effect;
        }
        setPredictedDamage(calculatePrediction(unit, impact.hitUnit, effectType, dmg));
      } else {
        setPredictedDamage(null);
      }
      return;
    }

    const target = placedUnits.find(u => u.x === tile.x && u.y === tile.y);
    if (target && validTargetTiles.has(`${tile.x},${tile.y}`) && !isRangedAttack) {
      let dmg = 0;
      let effectType = '';
      if (actionMode === 'ATTACK' && target.ownerId !== unit.ownerId) { dmg = UNIT_DATA[unit.type].baseDamage; effectType = 'attack'; }
      else if (actionMode === 'ABILITY' && selectedAbilityIndex !== null) {
        const ab = UNIT_DATA[unit.type].abilities[selectedAbilityIndex];
        if (ab.effect === 'heal' && target.ownerId === unit.ownerId) { dmg = ab.value; effectType = ab.effect; }
        else if (target.ownerId !== unit.ownerId) { dmg = ab.value; effectType = ab.effect; }
      }
      if (effectType) { setPredictedDamage(calculatePrediction(unit, target, effectType, dmg)); }
    } else {
      if (!isRangedAttack) setPredictedDamage(null);
    }
    if (actionMode !== 'ABILITY' || selectedAbilityIndex === null) {
      if (unit) {
        const ability = UNIT_DATA[unit.type].abilities[selectedAbilityIndex!];
        if (ability && !(ability.effect === 'buff_damage' && ability.range === 0)) { setAoePreviewTiles(new Set()); }
      }
      if (!isRangedAttack) setDestinationPreview(null);
      return;
    }

    const ability = UNIT_DATA[unit.type].abilities[selectedAbilityIndex];
    if (ability.effect === 'buff_damage' && ability.range === 0) return;
    const tileKey = `${tile.x},${tile.y}`;
    if (!validTargetTiles.has(tileKey)) {
      setAoePreviewTiles(new Set());
      setDestinationPreview(null);
      return;
    }
    const newPreview = new Set<string>();
    newPreview.add(tileKey);
    let destPreview = null;

    if (ability.effect === 'dash_attack' || ability.effect === 'teleport_attack') {
      let landing = { x: tile.x, y: tile.y };
      let isValid = true;
      let pathPoints: { x: number, y: number }[] = [];
      if (ability.effect === 'dash_attack') {
        const landingResult = findDashLanding(unit.x, unit.y, tile.x, tile.y, config.width, config.height, tiles, placedUnits.filter(u => u.id !== unit.id));
        landing = landingResult;
        pathPoints = [{ x: unit.x, y: unit.y }, { x: landing.x, y: landing.y }];
        if (landing.x === unit.x && landing.y === unit.y) isValid = false;
      } else if (ability.effect === 'teleport_attack') {
        const targetUnit = placedUnits.find(u => u.x === tile.x && u.y === tile.y);
        if (targetUnit) {
          const result = findTeleportLanding(tile.x, tile.y, unit.x, unit.y, config.width, config.height, tiles, placedUnits.filter(u => u.id !== unit.id));
          if (result) { landing = result; pathPoints = [{ x: unit.x, y: unit.y }, { x: landing.x, y: landing.y }]; }
          else isValid = false;
        } else {
          landing = { x: tile.x, y: tile.y };
          const isBlocked = placedUnits.some(u => u.x === tile.x && u.y === tile.y) || tiles.find(t => t.x === tile.x && t.y === tile.y)?.type !== 'floor';
          if (isBlocked) isValid = false;
          pathPoints = [{ x: unit.x, y: unit.y }, { x: landing.x, y: landing.y }];
        }
      }
      destPreview = { x: landing.x, y: landing.y, isValid, path: pathPoints };
      if (isValid) {
        [[0, 1], [0, -1], [1, 0], [-1, 0]].forEach(([dx, dy]) => {
          const nx = landing.x + dx;
          const ny = landing.y + dy;
          if (nx >= 0 && nx < config.width && ny >= 0 && ny < config.height) { newPreview.add(`${nx},${ny}`); }
        });
      }
    }
    else if (ability.effect === 'push_stun') {
      const dx = tile.x - unit.x;
      const dy = tile.y - unit.y;
      for (let i = 1; i <= 3; i++) {
        const nx = tile.x + (dx * i);
        const ny = tile.y + (dy * i);
        if (nx >= 0 && nx < config.width && ny >= 0 && ny < config.height) { newPreview.add(`${nx},${ny}`); }
      }
    }
    setAoePreviewTiles(newPreview);
    if (!destPreview && !isRangedAttack) setDestinationPreview(null);
    else if (destPreview) setDestinationPreview(destPreview);
  };


  const executeMove = (x: number, y: number) => {
    if (!selectedUnitId) return;
    if (resourcePM < 1) { showNotification("Not enough Movement Points (PM)!"); return; }

    if (isOnlineMode) {
      socketService.moveUnit(selectedUnitId, x, y);
      resetSelection();
    } else {
      const effects = game.moveUnit(selectedUnitId, x, y);
      if (effects.length > 0) {
        setVisualEffects(prev => [...prev, ...effects]);
      }
      resetSelection();
    }
  };

  const handleUnitDeathComplete = (unitId: string) => {
    if (isOnlineMode) {
      socketService.unitDeathComplete(unitId);
    } else {
      game.handleUnitDeathComplete(unitId);
    }
  };

  const executeAttack = (targetX: number, targetY: number) => {
    if (isOnlineMode) {
      socketService.attackUnit(selectedUnitId!, targetX, targetY);
      resetSelection();
    } else {
      const effects = game.attackUnit(selectedUnitId!, targetX, targetY);
      setVisualEffects(prev => [...prev, ...effects]);
      resetSelection();
    }
  };

  const executeAbility = (targetX: number, targetY: number) => {
    if (!selectedUnitId || selectedAbilityIndex === null || !config) return;

    const attacker = placedUnits.find(u => u.id === selectedUnitId);
    if (!attacker) return;
    const ability = UNIT_DATA[attacker.type].abilities[selectedAbilityIndex];

    // Client-side checks for UX (both local and online)
    if (ability.effect !== 'debuff_extract' && ability.effect !== 'buff_damage') {
      const dist = getManhattanDistance(attacker.x, attacker.y, targetX, targetY);
      if (dist > ability.range) { showNotification("Out of Range!"); return; }
    }

    const movesSelf = ability.effect === 'dash_attack' || ability.effect === 'teleport_attack';
    if (movesSelf) {
      const isOccupied = placedUnits.some(u => u.x === targetX && u.y === targetY && u.id !== attacker.id && !u.isDying);
      const tile = tiles.find(t => t.x === targetX && t.y === targetY);
      const isBlockedTerrain = tile?.type === 'wall' || tile?.type === 'hole';

      const myCore = getCorePosition(attacker.ownerId, config.width, config.height, config.usePreset, config.customCores);
      const isNearCore = getManhattanDistance(targetX, targetY, myCore[0], myCore[1]) <= 1;

      if (isOccupied || isBlockedTerrain) { showNotification("Destination Blocked!"); return; }
      if (isNearCore) { showNotification("Cannot enter own Core Zone!"); return; }
    }

    if (isOnlineMode) {
      socketService.useAbility(selectedUnitId, selectedAbilityIndex, targetX, targetY);
      resetSelection();
    } else {
      const effects = game.useAbility(selectedUnitId, selectedAbilityIndex, targetX, targetY);
      setVisualEffects(prev => [...prev, ...effects]);
      resetSelection();
    }
  };

  const handleBattleTileClick = (tile: Tile) => {
    // ... (Existing click logic unchanged)
    if (phase !== 'BATTLE' || !selectedUnitId) return;
    if (pendingAction) return;

    const tileKey = `${tile.x},${tile.y}`;
    if (actionMode === 'MOVE') {
      if (validMoveTiles.has(tileKey)) {
        if (resourcePM > 0) executeMove(tile.x, tile.y);
        else showNotification("No PM left!");
      }
    }
    else if (actionMode === 'ATTACK' && validTargetTiles.has(tileKey)) {
      if (resourcePA > 0) {
        setPendingAction({ mode: 'ATTACK', x: tile.x, y: tile.y, targetId: placedUnits.find(u => u.x === tile.x && u.y === tile.y)?.id });
      } else showNotification("No PA left!");
    }
    else if (actionMode === 'ABILITY' && validTargetTiles.has(tileKey) && selectedAbilityIndex !== null) {
      if (resourcePA >= UNIT_DATA[placedUnits.find(u => u.id === selectedUnitId)!.type].abilities[selectedAbilityIndex].apCost) {
        if (destinationPreview && !destinationPreview.isValid) {
          showNotification("Invalid Destination / Blocked!"); return;
        }
        setPendingAction({ mode: 'ABILITY', x: tile.x, y: tile.y, targetId: placedUnits.find(u => u.x === tile.x && u.y === tile.y)?.id });
      } else showNotification("Not enough PA!");
    }
  };

  const handleConfirmAction = () => {
    if (!pendingAction) return;
    if (pendingAction.mode === 'ATTACK') executeAttack(pendingAction.x, pendingAction.y);
    if (pendingAction.mode === 'ABILITY') executeAbility(pendingAction.x, pendingAction.y);
    setPendingAction(null);
  };

  const handleCancelAction = () => {
    setPendingAction(null);
    setPredictedDamage(null);
    setAoePreviewTiles(new Set());
    setDestinationPreview(null);
  };

  const getPendingActionName = () => {
    if (pendingAction?.mode === 'ATTACK') return 'Basic Attack';
    if (selectedUnit && selectedAbilityIndex !== null) {
      const ab = UNIT_DATA[selectedUnit.type].abilities[selectedAbilityIndex];
      return ab ? ab.name : 'Unknown Ability';
    }
    return 'Action';
  };

  const selectedUnit = selectedUnitId ? placedUnits.find(u => u.id === selectedUnitId) || null : null;
  const selectedUnitData = selectedUnit ? UNIT_DATA[selectedUnit.type] : null;

  // --- Render ---

  // Online multiplayer screens
  if (onlineScreen === 'menu') {
    return (
      <OnlineMenu
        onCreateLobby={handleCreateLobby}
        onJoinLobby={() => setOnlineScreen('join')}
        onBack={() => setOnlineScreen(null)}
      />
    );
  }

  if (onlineScreen === 'join') {
    return (
      <JoinLobby
        onJoin={handleJoinLobby}
        onBack={() => setOnlineScreen('menu')}
      />
    );
  }

  if (onlineScreen === 'lobby') {
    return (
      <LobbyScreen
        roomCode={roomCode}
        isHost={isHost}
        players={lobbyPlayers}
        onStartGame={handleStartGameFromLobby}
        onLeaveLobby={handleLeaveLobby}
        onUpdatePlayerName={handleUpdatePlayerName}
      />
    );
  }

  if (isMapEditorOpen) return <MapEditor onBack={() => setIsMapEditorOpen(false)} />;
  if (phase === 'SETUP') return <SetupScreen onStart={initGame} onEnterMapEditor={() => setIsMapEditorOpen(true)} onOnlineClick={handleOnlineClick} />;

  if (phase === 'GAME_OVER') {
    return (
      <div className="min-h-screen bg-slate-900 flex items-center justify-center">
        <div className="text-center animate-bounce">
          <Skull className="w-24 h-24 text-red-500 mx-auto mb-4" />
          <h1 className="text-6xl font-bold text-white mb-2">GAME OVER</h1>
          <p className="text-2xl text-emerald-400">{winner} Wins!</p>
          <p className="text-gray-500 mt-4">Sector Captured.</p>
        </div>
      </div>
    );
  }

  let mainBorderClass = "";
  if (phase === 'BATTLE' && currentPlayer) {
    if (currentPlayer.id === 0) mainBorderClass = "border-cyan-500 shadow-cyan-500/20";
    else if (currentPlayer.id === 1) mainBorderClass = "border-rose-500 shadow-rose-500/20";
  }

  return (
    <div className="h-screen w-full flex flex-col bg-slate-100 text-slate-900 overflow-hidden">

      {/* Top Center Scoreboard - Replaced by GameHUD */}

      {/* Test Arena Controls */}
      {isTestMode && phase === 'BATTLE' && (
        <div className="absolute top-4 left-1/2 -translate-x-1/2 z-40 flex items-center gap-2 bg-slate-900/90 backdrop-blur text-white p-2 rounded-xl shadow-xl border border-purple-500/50">
          <div className="px-3 font-bold text-purple-400 text-sm border-r border-slate-700 mr-1 uppercase tracking-widest">
            1v1 Spell Test
          </div>
          <button onClick={resetTestArena} className="p-2 hover:bg-slate-700 rounded-lg text-slate-300 hover:text-white transition-colors" title="Reset Arena"><RefreshCw className="w-5 h-5" /></button>
          <button onClick={() => setTestEnemyFrozen(!testEnemyFrozen)} className={`p-2 rounded-lg transition-colors ${testEnemyFrozen ? 'bg-blue-600 text-white shadow-lg' : 'hover:bg-slate-700 text-slate-300'}`} title="Freeze Enemy"><Snowflake className="w-5 h-5" /></button>
          <button onClick={() => setShowHitboxes(!showHitboxes)} className={`p-2 rounded-lg transition-colors ${showHitboxes ? 'bg-emerald-600 text-white shadow-lg' : 'hover:bg-slate-700 text-slate-300'}`} title="Toggle Hitboxes"><Scan className="w-5 h-5" /></button>
        </div>
      )}

      <header className={`h-20 bg-white border-b-4 flex items-center justify-between px-6 shrink-0 z-20 shadow-sm transition-colors duration-300 ${phase === 'BATTLE' && currentPlayer ? currentPlayer.color.replace('text-', 'border-') : 'border-slate-200'}`}>
        <div className="flex items-center gap-4">
          <div className="font-bold text-xl tracking-wider text-slate-800">TACTICAL<span className="text-emerald-500">GRID</span> v0.2</div>
          {(phase === 'BATTLE' || phase === 'READY' || phase === 'PLACEMENT') && players.map(p => (
            <div key={p.id} className={`flex items-center gap-2 px-3 py-1 rounded border transition-all duration-300 ${currentPlayer && p.id === currentPlayer.id ? 'bg-slate-100 border-emerald-400 ring-2 ring-emerald-100 shadow-md scale-105' : 'bg-white border-slate-200 opacity-70'}`}>
              <div className={`w-3 h-3 rounded-full ${p.color.replace('text-', 'bg-').split(' ')[0]}`} />
              <span className="text-xs text-slate-500 font-bold">{p.name}</span>
            </div>
          ))}
        </div>

        <div className="flex items-center gap-3">
          {(phase !== 'SETUP' && !isMapEditorOpen) && (
            <>
              <button
                onClick={() => setIsGalleryOpen(true)}
                aria-expanded={isGalleryOpen}
                aria-controls="character-gallery-panel"
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-slate-200 bg-white text-sm font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
              >
                <Users className="w-4 h-4 text-emerald-500" />
                Characters
              </button>
              <button
                onClick={() => setIsCameraLocked(!isCameraLocked)}
                title={isCameraLocked ? "Unlock Camera" : "Lock Camera"}
                className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg border text-sm font-semibold transition-colors ${isCameraLocked
                  ? 'border-amber-300 bg-amber-50 text-amber-700 hover:bg-amber-100'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
              >
                {isCameraLocked ? (
                  <>
                    <Lock className="w-4 h-4 text-amber-600" />
                    <span>Camera Locked</span>
                  </>
                ) : (
                  <>
                    <Unlock className="w-4 h-4 text-slate-500" />
                    <span>Camera Free</span>
                  </>
                )}
              </button>
              <button
                onClick={() => setShowWalls(!showWalls)}
                title={showWalls ? "Hide Trees/Walls" : "Show Trees/Walls"}
                className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg border text-sm font-semibold transition-colors ${showWalls
                  ? 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  : 'border-slate-300 bg-slate-100 text-slate-500 hover:bg-slate-200'
                  }`}
              >
                {showWalls ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
                <span>{showWalls ? 'Walls' : 'Hidden'}</span>
              </button>
            </>
          )}
          {phase === 'BATTLE' && (
            <div className="flex items-center gap-4">
              {/* Battle UI moved to GameHUD */}
            </div>
          )}
          {phase === 'PLACEMENT' && (
            <div className="flex items-center gap-4">
              {/* Show player status indicators */}
              {players.map(p => {
                // Use latest state from game to ensure inventory is up to date
                const latestPlayer = game.state.players.find(gp => gp.id === p.id) || p;

                return (
                  <div key={p.id} className="flex items-center gap-2 px-3 py-1 rounded border bg-white transition-all duration-300 hover:shadow-md">
                    <div className={`w-3 h-3 rounded-full transition-all duration-300 ${p.color.replace('text-', 'bg-').split(' ')[0]}`} />
                    <span className="text-xs font-bold text-slate-700">{p.name}</span>
                    {latestPlayer.isReady ? (
                      <span className="text-xs bg-emerald-500 text-white px-2 py-0.5 rounded-full font-bold animate-scale-in">Ready</span>
                    ) : latestPlayer.inventory.length > 0 ? (
                      <span className="text-xs bg-amber-100 text-amber-700 px-2 py-0.5 rounded-full font-bold animate-pulse">
                        {latestPlayer.inventory.length} unit{latestPlayer.inventory.length > 1 ? 's' : ''}
                      </span>
                    ) : (
                      <span className="text-xs bg-blue-100 text-blue-700 px-2 py-0.5 rounded-full font-bold animate-fade-in">Deploying</span>
                    )}
                  </div>
                );
              })}

              {/* Single ready button for current player */}
              {(() => {
                // Find the current player (first player who is not ready and it's their turn)
                let currentPlayer: Player | undefined = undefined;

                if (isOnlineMode) {
                  // In online mode, use myPlayer
                  currentPlayer = myPlayer;
                } else {
                  // In local mode, find the first player who is not ready and it's their turn
                  for (const p of game.state.players) {
                    if (p.isReady) continue;

                    // Check if it's this player's turn (all previous players must be ready)
                    let isPlayerTurn = true;
                    for (let i = 0; i < p.id; i++) {
                      const prevPlayer = game.state.players.find(gp => gp.id === i);
                      if (prevPlayer && !prevPlayer.isReady) {
                        isPlayerTurn = false;
                        break;
                      }
                    }

                    if (isPlayerTurn) {
                      currentPlayer = p;
                      break;
                    }
                  }
                }

                if (!currentPlayer) return null;

                const latestPlayer = game.state.players.find(gp => gp.id === currentPlayer!.id) || currentPlayer;
                const canSetReady = !latestPlayer.isReady && latestPlayer.inventory.length === 0;

                return (
                  <button
                    onClick={() => handleSetReady(currentPlayer!.id)}
                    disabled={!canSetReady}
                    className="bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-400 disabled:cursor-not-allowed text-white px-6 py-2 rounded-lg font-bold flex items-center gap-2 shadow-md transition-all duration-200 hover:shadow-lg active:scale-95"
                    type="button"
                    title={
                      latestPlayer.inventory.length > 0
                        ? `${currentPlayer.name}: Still have ${latestPlayer.inventory.length} unit(s) to deploy`
                        : `Click to set ${currentPlayer.name} as ready`
                    }
                  >
                    {latestPlayer.isReady ? 'Ready!' : `Ready (${currentPlayer.name})`}
                  </button>
                );
              })()}
            </div>
          )}
        </div>
      </header>

      <main className="flex-1 flex overflow-hidden">
        {/* Left Sidebar: Replaced Battle Log with new TurnHistoryPanel */}
        {phase === 'PLACEMENT' ? (
          <div className="w-80 border-r border-slate-200 bg-white flex flex-col shrink-0 z-10">
            {isOnlineMode ? (
              myPlayer ? (
                <div className="p-4 h-full"><Shop playerGold={myPlayer.gold} onPurchase={handleBulkPurchase} disabled={myPlayer.isReady} /></div>
              ) : null
            ) : (
              (() => {
                // In local mode, show shop for selected player
                const shopPlayer = selectedPlayerId !== null
                  ? game.state.players.find(p => p.id === selectedPlayerId)
                  : null;

                if (!shopPlayer) {
                  return (
                    <div className="p-4 h-full flex items-center justify-center text-slate-500">
                      <div className="text-center">
                        <p className="font-bold">Select a player to purchase units</p>
                      </div>
                    </div>
                  );
                }

                // Check if it's this player's turn
                const isPlayerTurn = (() => {
                  for (let i = 0; i < shopPlayer.id; i++) {
                    const prevPlayer = game.state.players.find(p => p.id === i);
                    if (prevPlayer && !prevPlayer.isReady) {
                      return false;
                    }
                  }
                  return true;
                })();

                return (
                  <div className="p-4 h-full">
                    <div className="mb-2 pb-2 border-b border-slate-200">
                      <p className="text-xs font-bold text-slate-600">{shopPlayer.name}'s Shop</p>
                    </div>
                    <Shop
                      key={selectedPlayerId}
                      playerGold={shopPlayer.gold}
                      onPurchase={handleBulkPurchase}
                      disabled={shopPlayer.isReady || !isPlayerTurn}
                    />
                  </div>
                );
              })()
            )}
          </div>
        ) : null}

        <div className={`flex-1 relative bg-[radial-gradient(#cbd5e1_1px,transparent_1px)] [background-size:20px_20px] transition-all duration-500 border-[12px] ${mainBorderClass || 'border-transparent'}`}>
          {/* Game HUD */}
          {phase === 'BATTLE' && (
            <GameHUD
              gameState={{
                turn: turnNumber,
                currentPlayerId: currentPlayerIndex,
                timeLeft: 0,
                isBattlePhase: true,
                winner: null
              }}
              players={players}
              selectedUnit={selectedUnit}
              onAbilityClick={(idx) => switchActionMode('ABILITY', idx)}
              onEndTurn={endTurn}
              units={placedUnits}
            />
          )}
          {/* Notifications, Banners, and 3D Board (Unchanged) */}
          {notification && (
            <div className="absolute top-20 left-1/2 -translate-x-1/2 z-50 animate-bounce">
              <div className="bg-slate-800 text-white px-6 py-2 rounded-full shadow-2xl flex items-center gap-2 font-bold"><Sparkles className="w-4 h-4 text-yellow-400" />{notification}</div>
            </div>
          )}

          {turnBanner && turnBanner.visible && (
            <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-50 pointer-events-none">
              <div className="bg-slate-900/90 backdrop-blur-md text-white px-12 py-8 rounded-2xl shadow-2xl flex flex-col items-center justify-center animate-[ping_0.5s_cubic-bezier(0,0,0.2,1)_1_reverse_forwards]">
                <div className="text-4xl font-black tracking-widest uppercase mb-2 text-emerald-400 drop-shadow-lg">{turnBanner.msg}</div>
                <div className="h-1 w-32 bg-emerald-500 rounded-full"></div>
              </div>
            </div>
          )}

          {pendingAction && (
            <div className="absolute bottom-32 left-1/2 -translate-x-1/2 z-50 animate-slide-in-bottom">
              <div className="bg-slate-900/95 backdrop-blur-xl border border-slate-600 text-white p-4 rounded-2xl shadow-2xl min-w-[320px]">
                <div className="flex justify-between items-start mb-4 pb-3 border-b border-slate-700">
                  <div>
                    <h3 className="font-bold text-lg flex items-center gap-2 text-emerald-400">
                      {getPendingActionName()}
                    </h3>
                    <div className="text-xs text-slate-400 font-mono mt-1 flex items-center gap-2">
                      Cost:
                      <span className={pendingAction.mode === 'ATTACK' || pendingAction.mode === 'ABILITY' ? "text-yellow-400" : "text-blue-400"}>
                        {pendingAction.mode === 'ATTACK' ? "1 PA" :
                          (selectedUnit && selectedAbilityIndex !== null ? `${UNIT_DATA[selectedUnit.type].abilities[selectedAbilityIndex].apCost} PA` : "0 PA")}
                      </span>
                      {pendingAction.mode === 'ABILITY' && (
                        <span>• CD: <span className="text-red-400">{selectedUnit ? UNIT_DATA[selectedUnit.type].abilities[selectedAbilityIndex!]?.cooldown || 0 : 0}T</span></span>
                      )}
                    </div>
                  </div>
                </div>

                {predictedDamage && (
                  <div className="bg-slate-800/50 rounded-lg p-3 mb-4 space-y-2">
                    {predictedDamage.heal ? (
                      <div className="flex justify-between text-sm">
                        <span className="text-slate-300">Predicted Heal</span>
                        <span className="font-bold font-mono text-green-400">+{predictedDamage.heal}</span>
                      </div>
                    ) : (
                      <div className="flex justify-between text-sm">
                        <span className="text-slate-300">Predicted Damage</span>
                        <span className="font-bold font-mono text-red-400">{predictedDamage.damage}</span>
                      </div>
                    )}

                    <div className="flex justify-between text-sm">
                      <span className="text-slate-300">Target HP</span>
                      <span className="font-mono text-emerald-400">{placedUnits.find(u => u.id === pendingAction.targetId)?.currentHp} → {predictedDamage.newHp}</span>
                    </div>
                    {predictedDamage.bonusHit && (
                      <div className="text-xs text-yellow-400 font-bold bg-yellow-400/10 px-2 py-1 rounded border border-yellow-400/20 text-center">
                        ⚠️ Wall Collision Bonus (+50%)
                      </div>
                    )}
                    {predictedDamage.isLethal && (
                      <div className="text-xs text-red-400 font-bold bg-red-400/10 px-2 py-1 rounded border border-red-400/20 text-center">
                        ☠️ LETHAL BLOW
                      </div>
                    )}
                  </div>
                )}

                {destinationPreview && (
                  <div className={`rounded-lg p-2 mb-4 flex items-center gap-2 border ${destinationPreview.isValid ? 'bg-cyan-900/40 border-cyan-700/50' : 'bg-red-900/40 border-red-700/50'}`}>
                    <div className={`w-2 h-2 rounded-full animate-pulse ${destinationPreview.isValid ? 'bg-cyan-400' : 'bg-red-400'}`}></div>
                    <span className={`text-xs ${destinationPreview.isValid ? 'text-cyan-200' : 'text-red-200'}`}>
                      {destinationPreview.isValid ? 'Target Acquired' : 'Shot Blocked / Invalid'}
                    </span>
                  </div>
                )}

                <div className="flex gap-2">
                  <button onClick={handleConfirmAction} className="flex-1 bg-emerald-600 hover:bg-emerald-500 text-white py-2 rounded-lg font-bold flex items-center justify-center gap-2 transition-all active:scale-95">
                    <CheckCircle className="w-4 h-4" /> Confirm <span className="text-[10px] opacity-70 font-mono bg-emerald-700 px-1.5 py-0.5 rounded ml-1">ENT</span>
                  </button>
                  <button onClick={handleCancelAction} className="flex-1 bg-slate-700 hover:bg-slate-600 text-white py-2 rounded-lg font-bold flex items-center justify-center gap-2 transition-all active:scale-95">
                    <XCircle className="w-4 h-4" /> Cancel <span className="text-[10px] opacity-70 font-mono bg-slate-800 px-1.5 py-0.5 rounded ml-1">ESC</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {config && (
            <Board
              tiles={tiles}
              width={config.width}
              height={config.height}
              placedUnits={placedUnits}
              currentPlayer={currentPlayer}
              players={players}
              mode={config.mode}
              usePreset={config.usePreset}
              selectedUnitType={phase === 'PLACEMENT' && selectedInventoryIndex !== null && myPlayer ? myPlayer.inventory[selectedInventoryIndex] : null}
              myPlayerId={phase === 'PLACEMENT' ? myPlayerId : null}
              onTileClick={phase === 'PLACEMENT' ? handlePlacementTileClick : handleBattleTileClick}
              onHoverTile={handleTileHover}
              onUnitRemove={handleRemoveUnit}
              isBattlePhase={phase === 'BATTLE'}
              highlightedTiles={actionMode === 'MOVE' ? validMoveTiles : undefined}
              targetTiles={actionMode !== 'MOVE' ? validTargetTiles : undefined}
              aoePreviewTiles={aoePreviewTiles}
              selectedUnitId={selectedUnitId}
              highlightedUnitId={hoveredHUDUnitId} // Pass Hovered HUD ID
              onUnitClick={handleUnitSelect}
              actionMode={actionMode}
              errorTiles={errorTiles}
              selectedAbilityIndex={selectedAbilityIndex}
              visualEffects={visualEffects}
              onEffectComplete={clearVisualEffect}
              predictedDamage={predictedDamage}
              destinationPreview={destinationPreview}
              customCores={config.customCores}
              theme={config.theme}
              showGridOutlines={showHitboxes}
              turnNumber={turnNumber}
              isReadOnly={isCameraLocked}
              showWalls={showWalls}
              chessMode={config.chessMode}
            />
          )}

          {/* NEW: Units Alive HUD Panel */}
          {phase === 'BATTLE' && !pendingAction && (
            <UnitsAlivePanel
              units={placedUnits}
              players={players}
              currentPlayerId={currentPlayerIndex}
              onHoverUnit={setHoveredHUDUnitId}
              onSelectUnit={handleUnitSelect}
            />
          )}

          {config && !config.chessMode && (
            <div className="absolute top-8 left-0 w-full flex justify-center z-0 pointer-events-none select-none">
              {(() => {
                const theme = config.theme || 'FOREST';
                const activeTheme = MAP_THEMES[theme] || MAP_THEMES['FOREST'];
                const getThemeStyles = (t: ThemeType) => {
                  switch (t) {
                    case 'SNOW': return { color: '#A3D8FF', glow: 'rgba(163, 216, 255, 0.5)' };
                    case 'DESERT': return { color: '#E0B35A', glow: 'rgba(224, 179, 90, 0.5)' };
                    case 'DARK': return { color: '#7D2EE6', glow: 'rgba(125, 46, 230, 0.6)' };
                    case 'FOREST': return { color: '#4CAF50', glow: 'rgba(76, 175, 80, 0.5)' };
                    case 'VOLCANO': return { color: '#E0432A', glow: 'rgba(224, 67, 42, 0.6)' };
                    case 'TEST': return { color: '#A855F7', glow: 'rgba(168, 85, 247, 0.5)' };
                    default: return { color: '#ffffff', glow: 'rgba(255,255,255,0.3)' };
                  }
                };
                const styles = getThemeStyles(theme);
                return (
                  <h1
                    className="text-4xl md:text-6xl font-black uppercase tracking-widest drop-shadow-xl transition-all duration-700"
                    style={{
                      color: styles.color,
                      textShadow: `0 0 20px ${styles.glow}, 0 2px 0px rgba(0,0,0,0.8)`
                    }}
                  >
                    {activeTheme.name}
                  </h1>
                );
              })()}
            </div>
          )}

          {/* Chess Mode Indicator */}
          {config && config.chessMode && (
            <div className="absolute top-4 right-4 z-50 pointer-events-none select-none">
              <div className="bg-black/80 text-white px-4 py-2 rounded-lg border-2 border-white/30 shadow-lg">
                <div className="text-sm font-bold uppercase tracking-wider">Chess Mode ON</div>
              </div>
            </div>
          )}

          {phase === 'READY' && diceRolls && (
            <div className="absolute inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-sm">
              <div className="bg-white p-8 rounded-2xl shadow-2xl border border-white/50 text-center min-w-[400px]">
                <Dices className="w-16 h-16 text-emerald-500 mx-auto mb-4 animate-bounce" />
                <h2 className="text-3xl font-bold text-slate-800 mb-6">Rolling for Initiative...</h2>
                <div className="grid grid-cols-2 gap-8">
                  <div className="bg-slate-100 p-4 rounded-xl border border-slate-200"><div className="text-cyan-600 font-bold mb-2">{players[0].name}</div><div className="text-5xl font-mono font-bold text-slate-800">{diceRolls.p1}</div></div>
                  <div className="bg-slate-100 p-4 rounded-xl border border-slate-200"><div className="text-rose-600 font-bold mb-2">{players[1].name}</div><div className="text-5xl font-mono font-bold text-slate-800">{diceRolls.p2}</div></div>
                </div>
              </div>
            </div>
          )}


        </div>

        {/* Right Info Panel */}
        <div className="w-72 bg-white border-l border-slate-200 p-4 flex flex-col shrink-0 z-10 shadow-lg">
          {phase === 'PLACEMENT' ? (
            <div className="flex-1 overflow-y-auto">
              {isOnlineMode ? (
                // Online mode: show only myPlayer's inventory
                myPlayer ? (
                  <div className="space-y-2">
                    {myPlayer.inventory.map((u, i) => (
                      <div key={i} onClick={() => setSelectedInventoryIndex(i)} className={`p-3 rounded-lg border cursor-pointer flex items-center gap-2 transition-all ${selectedInventoryIndex === i ? 'border-emerald-500 bg-emerald-50 shadow-sm' : 'border-slate-200 hover:border-slate-300'}`}>
                        <span className="text-xl">{UNIT_DATA[u].icon}</span>
                        <span className="font-bold text-sm text-slate-700">{u}</span>
                      </div>
                    ))}
                    {myPlayer.inventory.length === 0 && (
                      <div className="p-4 text-center text-slate-500 text-sm font-bold">
                        All Units Deployed
                      </div>
                    )}
                  </div>
                ) : null
              ) : (
                // Local mode: show all players' inventories with tabs
                <div className="space-y-2">
                  {/* Player selector tabs */}
                  <div className="flex gap-1 mb-3 border-b border-slate-200 pb-2">
                    {players.map(p => {
                      // Check if it's this player's turn (all previous players must be ready)
                      const isPlayerTurn = (() => {
                        for (let i = 0; i < p.id; i++) {
                          const prevPlayer = game.state.players.find(gp => gp.id === i);
                          if (prevPlayer && !prevPlayer.isReady) {
                            return false;
                          }
                        }
                        return true;
                      })();

                      const canInteract = !p.isReady && isPlayerTurn && p.inventory.length > 0;

                      return (
                        <button
                          key={p.id}
                          onClick={() => {
                            if (canInteract || p.isReady) {
                              setSelectedPlayerId(p.id);
                              setSelectedInventoryIndex(null);
                            }
                          }}
                          className={`flex-1 px-2 py-1 text-xs font-bold rounded transition-all duration-200 ${selectedPlayerId === p.id
                            ? 'bg-emerald-500 text-white scale-105 shadow-md'
                            : p.isReady
                              ? 'bg-green-100 text-green-700'
                              : !isPlayerTurn
                                ? 'bg-slate-100 text-slate-400'
                                : p.inventory.length === 0
                                  ? 'bg-slate-100 text-slate-400'
                                  : 'bg-slate-200 text-slate-700 hover:bg-slate-300 hover:shadow-sm active:scale-95'
                            }`}
                          disabled={!canInteract && !p.isReady}
                          title={
                            p.isReady
                              ? `${p.name} is ready!`
                              : !isPlayerTurn
                                ? `Wait for previous players to finish`
                                : p.inventory.length === 0
                                  ? `${p.name} has no units to deploy`
                                  : `${p.name}'s turn`
                          }
                        >
                          {p.name}
                        </button>
                      );
                    })}
                  </div>

                  {/* Show inventory for selected player */}
                  {selectedPlayerId !== null && (() => {
                    const displayPlayer = players.find(p => p.id === selectedPlayerId);
                    if (!displayPlayer) return null;

                    return (
                      <div className="space-y-2">
                        {displayPlayer.inventory.map((u, i) => (
                          <div
                            key={i}
                            onClick={() => setSelectedInventoryIndex(i)}
                            className={`p-3 rounded-lg border cursor-pointer flex items-center gap-2 transition-all duration-200 animate-fade-in ${selectedInventoryIndex === i
                              ? 'border-emerald-500 bg-emerald-50 shadow-sm scale-105'
                              : 'border-slate-200 hover:border-slate-300 hover:shadow-md hover:scale-102 active:scale-95'
                              }`}
                          >
                            <span className="text-xl">{UNIT_DATA[u].icon}</span>
                            <span className="font-bold text-sm text-slate-700">{u}</span>
                          </div>
                        ))}
                        {displayPlayer.inventory.length === 0 && (
                          <div className="p-4 text-center text-slate-500 text-sm font-bold">
                            All Units Deployed
                          </div>
                        )}
                      </div>
                    );
                  })()}

                </div>
              )}
            </div>
          ) : (
            <div className="flex flex-col h-full">
              {/* END TURN Button - BATTLE Phase */}
              {phase === 'BATTLE' && (
                <button
                  onClick={() => endTurn()}
                  disabled={pendingAction !== null}
                  className={`w-full py-3 px-4 rounded-lg font-bold text-white uppercase tracking-wider mb-4 transition-all duration-200 ${
                    pendingAction !== null
                      ? 'bg-slate-300 cursor-not-allowed opacity-60'
                      : 'bg-emerald-500 hover:bg-emerald-600 active:scale-95 shadow-md hover:shadow-lg'
                  }`}
                  title={pendingAction ? 'Wait for action to complete' : 'End your turn'}
                >
                  {pendingAction ? 'Wait...' : 'END TURN'}
                </button>
              )}

              {/* Unit Details - BATTLE Phase */}
              <div className="flex-1 overflow-y-auto">
            {selectedUnit ? (
              <div className="space-y-4">
                {selectedUnit.ownerId !== clickingPlayer?.id && (
                  <div className="bg-red-50 border border-red-200 text-red-600 p-3 rounded-lg flex items-center gap-2 mb-2 animate-pulse"><AlertTriangle className="w-5 h-5" /><span className="font-bold">ENEMY UNIT</span></div>
                )}
                <div className="flex justify-between items-center border-b border-slate-200 pb-3">
                  <h2 className="text-xl font-bold text-slate-800 flex items-center gap-2">{UNIT_DATA[selectedUnit.type]?.icon} {selectedUnit.type}</h2>
                </div>
                <div className="space-y-3 text-sm">
                  <div className="flex justify-between items-center p-2 bg-slate-50 rounded"><span className="text-slate-500 font-bold">HP</span><div className="flex items-center gap-2"><div className="w-24 h-2 bg-slate-200 rounded-full overflow-hidden"><div className="h-full bg-emerald-500" style={{ width: `${(selectedUnit.currentHp / selectedUnit.maxHp) * 100}%` }}></div></div><span className="font-mono font-bold">{selectedUnit.currentHp}/{selectedUnit.maxHp}</span></div></div>
                </div>
                <div className="space-y-2">
                  {UNIT_DATA[selectedUnit.type]?.abilities.map((ability, idx) => {
                    const cd = selectedUnit.abilityCooldowns[idx] || 0;
                    return (
                      <div key={idx} className="bg-amber-50 border border-amber-100 p-3 rounded-lg text-sm">
                        <div className="font-bold text-amber-700 mb-1 flex justify-between">{ability.name}<span className={`text-xs px-1 rounded ${cd > 0 ? 'bg-red-100 text-red-600' : 'bg-green-100 text-green-600'}`}>{cd > 0 ? `CD: ${cd}` : 'READY'}</span></div>
                        <p className="text-xs text-amber-600 mb-2 leading-relaxed">{ability.description}</p>
                      </div>
                    )
                  })}
                </div>
                {selectedUnit.buffs.length > 0 && (
                  <div className="border-t border-slate-200 pt-3">
                    <span className="text-xs font-bold text-blue-500 uppercase tracking-wider mb-2 block">Active Effects</span>
                    <div className="space-y-1">
                      {selectedUnit.buffs.map((b, i) => (
                        <div key={i} className="text-xs bg-blue-50 text-blue-700 px-2 py-1 rounded flex justify-between"><span>{b.type.replace('_', ' ')}</span><span className="font-mono font-bold">{b.value}</span></div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center h-full text-slate-400">
                <div className="w-16 h-16 border-2 border-dashed border-slate-300 rounded-full flex items-center justify-center mb-4"><span className="text-2xl">?</span></div>
                <p className="text-sm font-bold">Select a unit</p>
              </div>
            )}
              </div>
            </div>
          )}
        </div>
      </main>
      <CharacterGallery isOpen={isGalleryOpen} onRequestClose={() => setIsGalleryOpen(false)} />
    </div>
  );
};

export default App;
