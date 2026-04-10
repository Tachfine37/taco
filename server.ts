
import express from 'express';
import { createServer } from 'http';
import { Server } from 'socket.io';
import { Game, GameState } from './game/Game.js';
import { GameConfig, UnitType, VisualEffect } from './types.js';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const httpServer = createServer(app);

// Serve static files from dist directory
app.use(express.static(path.join(__dirname, 'dist')));

// Serve index.html for all routes (SPA routing)
app.get('*', (req, res) => {
    res.sendFile(path.join(__dirname, 'dist', 'index.html'));
});

const io = new Server(httpServer, {
    cors: {
        origin: '*',
        methods: ['GET', 'POST']
    }
});

interface Room {
    id: string;
    hostId: string;
    game: Game;
    players: Map<string, { socketId: string; name: string; playerId: number }>;
    settings: GameConfig | null;
    isStarted: boolean;
    initiativeResolved: boolean; // Track if initiative has been resolved
}

const rooms = new Map<string, Room>();

// Generate a random room code
function generateRoomCode(): string {
    return Math.random().toString(36).substring(2, 8).toUpperCase();
}

// Normalize room code to uppercase for consistency
function normalizeRoomCode(roomCode: string): string {
    return roomCode.trim().toUpperCase();
}

io.on('connection', (socket) => {
    console.log(`Client connected: ${socket.id}`);

    // Create a new lobby
    socket.on('create-lobby', (playerName: string, callback) => {
        const roomCode = generateRoomCode();
        const game = new Game();

        const room: Room = {
            id: roomCode,
            hostId: socket.id,
            game,
            players: new Map(),
            settings: null,
            isStarted: false,
            initiativeResolved: false
        };

        // Add host as first player
        room.players.set(socket.id, {
            socketId: socket.id,
            name: playerName || 'Host',
            playerId: 0
        });

        rooms.set(roomCode, room);
        socket.join(roomCode);

        console.log(`Room ${roomCode} created by ${socket.id}`);

        callback({
            success: true,
            roomCode,
            isHost: true,
            playerId: 0, // Host is always player 0
            players: Array.from(room.players.values()).map(p => ({
                id: p.socketId,
                name: p.name,
                isReady: false
            }))
        });

        // Broadcast updated player list
        io.to(roomCode).emit('players-updated', Array.from(room.players.values()).map(p => ({
            id: p.socketId,
            name: p.name,
            isReady: false
        })));
    });

    // Join an existing lobby
    socket.on('join-lobby', (data: { roomCode: string; playerName: string }, callback) => {
        // Normalize room code to uppercase to handle case sensitivity
        const normalizedRoomCode = data.roomCode.trim().toUpperCase();
        const room = rooms.get(normalizedRoomCode);

        if (!room) {
            console.log(`Room lookup failed. Looking for: "${normalizedRoomCode}"`);
            console.log(`Available rooms: ${Array.from(rooms.keys()).join(', ')}`);
            callback({ success: false, error: 'Room not found' });
            return;
        }

        if (room.isStarted) {
            callback({ success: false, error: 'Game already started' });
            return;
        }

        if (room.players.size >= 4) {
            callback({ success: false, error: 'Room is full' });
            return;
        }

        // Add player to room
        const playerId = room.players.size;
        room.players.set(socket.id, {
            socketId: socket.id,
            name: data.playerName || `Player ${playerId + 1}`,
            playerId
        });

        socket.join(normalizedRoomCode);

        console.log(`${socket.id} joined room ${normalizedRoomCode}`);

        callback({
            success: true,
            roomCode: normalizedRoomCode,
            isHost: false,
            playerId: playerId,
            players: Array.from(room.players.values()).map(p => ({
                id: p.socketId,
                name: p.name,
                isReady: false
            }))
        });

        // Broadcast updated player list to all in room
        io.to(normalizedRoomCode).emit('players-updated', Array.from(room.players.values()).map(p => ({
            id: p.socketId,
            name: p.name,
            isReady: false
        })));
    });

    // Update lobby settings (host only)
    socket.on('update-settings', (data: { roomCode: string; settings: GameConfig }) => {
        const normalizedRoomCode = normalizeRoomCode(data.roomCode);
        const room = rooms.get(normalizedRoomCode);
        if (!room || room.hostId !== socket.id) return;

        room.settings = data.settings;
        io.to(normalizedRoomCode).emit('settings-updated', data.settings);
    });

    // Update player name (any player)
    socket.on('update-player-name', (data: { roomCode: string; playerName: string }) => {
        const normalizedRoomCode = normalizeRoomCode(data.roomCode);
        const room = rooms.get(normalizedRoomCode);
        if (!room) return;

        const player = room.players.get(socket.id);
        if (!player) return;

        // Update the player's name
        player.name = data.playerName || player.name;

        console.log(`${socket.id} updated name to ${player.name} in room ${normalizedRoomCode}`);

        // Broadcast updated player list to all in room
        io.to(normalizedRoomCode).emit('players-updated', Array.from(room.players.values()).map(p => ({
            id: p.socketId,
            name: p.name,
            isReady: false
        })));
    });

    // Start game (host only)
    socket.on('start-game', (data: { roomCode: string; config: GameConfig }, callback) => {
        const normalizedRoomCode = normalizeRoomCode(data.roomCode);
        const room = rooms.get(normalizedRoomCode);

        if (!room || room.hostId !== socket.id) {
            callback({ success: false, error: 'Not authorized' });
            return;
        }

        // Initialize the game
        room.game.initGame(data.config);
        room.isStarted = true;

        // Subscribe to game state changes and broadcast to all players
        room.game.subscribe((state: GameState) => {
            io.to(normalizedRoomCode).emit('game-state-update', state);
            
            // Automatically resolve initiative when all players are ready
            if (state.phase === 'READY' && !state.diceRolls && !room.initiativeResolved) {
                room.initiativeResolved = true;
                // Small delay to ensure all clients receive the READY phase update
                setTimeout(() => {
                    const winnerIdx = room.game.resolveInitiative();
                    // Delay before starting battle (show dice rolls)
                    setTimeout(() => {
                        room.game.startBattle(winnerIdx);
                    }, 3000);
                }, 100);
            }
        });

        console.log(`Game started in room ${normalizedRoomCode}`);

        callback({ success: true });

        // Send initial game state to all players
        io.to(normalizedRoomCode).emit('game-started', room.game.state);
    });

    // Game actions - all players can send these
    socket.on('game-action', (data: { roomCode: string; action: any }) => {
        const normalizedRoomCode = normalizeRoomCode(data.roomCode);
        const room = rooms.get(normalizedRoomCode);
        if (!room || !room.isStarted) return;

        const player = room.players.get(socket.id);
        if (!player) return;

        const { action } = data;
        const gameState = room.game.state;

        try {
            switch (action.type) {
                case 'PURCHASE_UNITS':
                    // All players can purchase during placement phase
                    if (gameState.phase === 'PLACEMENT') {
                        room.game.purchaseUnits(player.playerId, action.units);
                    }
                    break;

                case 'PLACE_UNIT':
                    // All players can place during placement phase
                    if (gameState.phase === 'PLACEMENT') {
                        room.game.placeUnit(
                            player.playerId,
                            action.unitType,
                            action.x,
                            action.y,
                            action.inventoryIndex
                        );
                    }
                    break;

                case 'REMOVE_UNIT':
                    // All players can remove during placement phase
                    if (gameState.phase === 'PLACEMENT') {
                        room.game.removeUnit(player.playerId, action.unitId);
                    }
                    break;

                case 'SET_PLAYER_READY':
                    // Player sets themselves as ready
                    if (gameState.phase === 'PLACEMENT') {
                        room.game.setPlayerReady(player.playerId);
                    }
                    break;

                case 'RESOLVE_INITIATIVE':
                    // Initiative is now automatically resolved by the server when phase becomes READY
                    // This action is kept for backward compatibility but is no longer needed
                    break;

                case 'END_TURN':
                    // Only current player can end their turn
                    if (gameState.phase === 'BATTLE' && gameState.currentPlayerIndex === player.playerId) {
                        room.game.endTurn();
                    }
                    break;

                case 'MOVE_UNIT':
                    // Only current player can move units
                    if (gameState.phase === 'BATTLE' && gameState.currentPlayerIndex === player.playerId) {
                        room.game.moveUnit(action.unitId, action.x, action.y);
                    }
                    break;

                case 'ATTACK_UNIT':
                    // Only current player can attack
                    if (gameState.phase === 'BATTLE' && gameState.currentPlayerIndex === player.playerId) {
                        const attackEffects = room.game.attackUnit(action.attackerId, action.targetX, action.targetY);
                        // Send visual effects to all clients
                        if (attackEffects.length > 0) {
                            io.to(normalizedRoomCode).emit('visual-effects', attackEffects);
                        }
                    }
                    break;

                case 'USE_ABILITY':
                    // Only current player can use abilities
                    if (gameState.phase === 'BATTLE' && gameState.currentPlayerIndex === player.playerId) {
                        const abilityEffects = room.game.useAbility(
                            action.attackerId,
                            action.abilityIndex,
                            action.targetX,
                            action.targetY
                        );
                        // Send visual effects to all clients
                        if (abilityEffects.length > 0) {
                            io.to(normalizedRoomCode).emit('visual-effects', abilityEffects);
                        }
                    }
                    break;

                case 'UNIT_DEATH_COMPLETE':
                    // This can be called by any player (it's just cleanup)
                    room.game.handleUnitDeathComplete(action.unitId);
                    break;

                default:
                    console.warn(`Unknown action type: ${action.type}`);
            }
        } catch (error) {
            console.error('Error processing game action:', error);
            socket.emit('game-error', { message: 'Failed to process action' });
        }
    });

    // Leave lobby
    socket.on('leave-lobby', (roomCode: string) => {
        const normalizedRoomCode = normalizeRoomCode(roomCode);
        const room = rooms.get(normalizedRoomCode);
        if (!room) return;

        room.players.delete(socket.id);
        socket.leave(normalizedRoomCode);

        // If host left, delete the room
        if (room.hostId === socket.id) {
            io.to(normalizedRoomCode).emit('room-closed', { reason: 'Host left the game' });
            rooms.delete(normalizedRoomCode);
            console.log(`Room ${normalizedRoomCode} closed (host left)`);
        } else {
            // Update remaining players
            io.to(normalizedRoomCode).emit('players-updated', Array.from(room.players.values()).map(p => ({
                id: p.socketId,
                name: p.name,
                isReady: false
            })));
        }
    });

    // Handle disconnect
    socket.on('disconnect', () => {
        console.log(`Client disconnected: ${socket.id}`);

        // Find and clean up any rooms this player was in
        for (const [roomCode, room] of rooms.entries()) {
            if (room.players.has(socket.id)) {
                room.players.delete(socket.id);

                // If host disconnected, close the room
                if (room.hostId === socket.id) {
                    io.to(roomCode).emit('room-closed', { reason: 'Host disconnected' });
                    rooms.delete(roomCode);
                    console.log(`Room ${roomCode} closed (host disconnected)`);
                } else {
                    // Update remaining players
                    io.to(roomCode).emit('players-updated', Array.from(room.players.values()).map(p => ({
                        id: p.socketId,
                        name: p.name,
                        isReady: false
                    })));
                }
            }
        }
    });
});

const PORT = parseInt(process.env.PORT || '3002', 10);
const HOST = process.env.HOST || '0.0.0.0';

httpServer.listen(PORT, HOST, () => {
    console.log(`🎮 Game server running on http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);
    console.log(`🌐 Accessible from network at: http://<your-ip>:${PORT}`);
});

