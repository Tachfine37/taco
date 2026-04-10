
import { io, Socket } from 'socket.io-client';
import { GameConfig, VisualEffect, UnitType } from '../types';
import { GameState } from '../game/Game';

// Get server URL from environment variable or use current hostname
const getServerUrl = (): string => {
    // Check if VITE_SERVER_URL is set (for production/build)
    if (import.meta.env.VITE_SERVER_URL) {
        return import.meta.env.VITE_SERVER_URL;
    }
    
    // In development, use the current window location's hostname
    // This allows other devices on the network to connect
    if (typeof window !== 'undefined') {
        const hostname = window.location.hostname;
        // If accessing via localhost, try to detect the local IP
        // Otherwise use the current hostname (which might be an IP address)
        return `http://${hostname}:3002`;
    }
    
    // Fallback to localhost
    return 'http://localhost:3002';
};

const SERVER_URL = getServerUrl();

class SocketService {
    private socket: Socket | null = null;
    private roomCode: string | null = null;

    connect() {
        if (this.socket?.connected) return;

        this.socket = io(SERVER_URL, {
            transports: ['websocket', 'polling'], // Fallback to polling if websocket fails
            autoConnect: true,
            reconnection: true,
            reconnectionDelay: 1000,
            reconnectionAttempts: 5
        });

        this.socket.on('connect', () => {
            console.log('Connected to game server');
        });

        this.socket.on('disconnect', () => {
            console.log('Disconnected from game server');
        });

        this.socket.on('connect_error', (error) => {
            console.error('Connection error:', error);
            // Don't show error to user unless they're trying to use online mode
            // The connection will retry automatically
        });
    }

    disconnect() {
        if (this.socket) {
            this.socket.disconnect();
            this.socket = null;
        }
    }

    // Lobby management
    createLobby(playerName: string): Promise<{ success: boolean; roomCode?: string; isHost?: boolean; players?: any[]; playerId?: number; error?: string }> {
        return new Promise((resolve) => {
            // Ensure socket is initialized
            if (!this.socket) {
                this.connect();
            }

            if (!this.socket) {
                resolve({ success: false, error: 'Failed to initialize connection' });
                return;
            }

            // Wait for connection if needed
            const attemptCreate = () => {
                if (!this.socket) {
                    resolve({ success: false, error: 'Socket not initialized' });
                    return;
                }

                if (!this.socket.connected) {
                    resolve({ success: false, error: 'Not connected to server. Please check if the server is running on port 3002.' });
                    return;
                }

                this.socket.emit('create-lobby', playerName, (response: any) => {
                    if (response.success) {
                        this.roomCode = response.roomCode;
                    }
                    resolve(response);
                });
            };

            if (this.socket.connected) {
                attemptCreate();
            } else {
                // Wait for connection
                let resolved = false;
                const timeout = setTimeout(() => {
                    if (!resolved) {
                        resolved = true;
                        resolve({ success: false, error: 'Connection timeout. Please check if the server is running on port 3002.' });
                    }
                }, 5000);

                this.socket.once('connect', () => {
                    if (!resolved) {
                        clearTimeout(timeout);
                        attemptCreate();
                    }
                });
            }
        });
    }

    joinLobby(roomCode: string, playerName: string): Promise<{ success: boolean; roomCode?: string; isHost?: boolean; players?: any[]; playerId?: number; error?: string }> {
        return new Promise((resolve) => {
            // Ensure socket is initialized
            if (!this.socket) {
                this.connect();
            }

            if (!this.socket) {
                resolve({ success: false, error: 'Failed to initialize connection' });
                return;
            }

            // Normalize room code to uppercase to match server
            const normalizedRoomCode = roomCode.trim().toUpperCase();

            // Helper to attempt join
            const attemptJoin = () => {
                if (!this.socket) {
                    resolve({ success: false, error: 'Socket not initialized' });
                    return;
                }

                if (!this.socket.connected) {
                    resolve({ success: false, error: 'Not connected to server. Please check if the server is running on port 3002.' });
                    return;
                }

                this.socket.emit('join-lobby', { roomCode: normalizedRoomCode, playerName }, (response: any) => {
                    if (response.success) {
                        this.roomCode = response.roomCode || normalizedRoomCode;
                    }
                    resolve(response);
                });
            };

            // If already connected, join immediately
            if (this.socket.connected) {
                attemptJoin();
            } else {
                // Wait for connection, but with a timeout
                let resolved = false;
                const timeout = setTimeout(() => {
                    if (!resolved) {
                        resolved = true;
                        resolve({ success: false, error: 'Connection timeout. Please check if the server is running on port 3002.' });
                    }
                }, 5000);

                this.socket.once('connect', () => {
                    if (!resolved) {
                        clearTimeout(timeout);
                        attemptJoin();
                    }
                });

                // Also try immediately in case it connects quickly
                setTimeout(() => {
                    if (this.socket?.connected && !resolved) {
                        clearTimeout(timeout);
                        attemptJoin();
                    }
                }, 100);
            }
        });
    }

    leaveLobby() {
        if (this.socket && this.roomCode) {
            this.socket.emit('leave-lobby', this.roomCode);
            this.roomCode = null;
        }
    }

    updateSettings(settings: GameConfig) {
        if (this.socket && this.roomCode) {
            this.socket.emit('update-settings', { roomCode: this.roomCode, settings });
        }
    }

    startGame(config: GameConfig): Promise<{ success: boolean; error?: string }> {
        return new Promise((resolve) => {
            if (!this.socket || !this.roomCode) {
                resolve({ success: false, error: 'Not in a room' });
                return;
            }

            this.socket.emit('start-game', { roomCode: this.roomCode, config }, (response: any) => {
                resolve(response);
            });
        });
    }

    updatePlayerName(playerName: string) {
        if (this.socket && this.roomCode) {
            this.socket.emit('update-player-name', { roomCode: this.roomCode, playerName });
        }
    }

    // Game actions
    sendGameAction(action: any) {
        if (this.socket && this.roomCode) {
            this.socket.emit('game-action', { roomCode: this.roomCode, action });
        }
    }

    purchaseUnits(units: UnitType[]) {
        this.sendGameAction({ type: 'PURCHASE_UNITS', units });
    }

    placeUnit(unitType: UnitType, x: number, y: number, inventoryIndex: number) {
        this.sendGameAction({ type: 'PLACE_UNIT', unitType, x, y, inventoryIndex });
    }

    removeUnit(unitId: string) {
        this.sendGameAction({ type: 'REMOVE_UNIT', unitId });
    }

    setPlayerReady() {
        this.sendGameAction({ type: 'SET_PLAYER_READY' });
    }

    resolveInitiative() {
        this.sendGameAction({ type: 'RESOLVE_INITIATIVE' });
    }

    endTurn() {
        this.sendGameAction({ type: 'END_TURN' });
    }

    moveUnit(unitId: string, x: number, y: number) {
        this.sendGameAction({ type: 'MOVE_UNIT', unitId, x, y });
    }

    attackUnit(attackerId: string, targetX: number, targetY: number) {
        this.sendGameAction({ type: 'ATTACK_UNIT', attackerId, targetX, targetY });
    }

    useAbility(attackerId: string, abilityIndex: number, targetX: number, targetY: number) {
        this.sendGameAction({ type: 'USE_ABILITY', attackerId, abilityIndex, targetX, targetY });
    }

    unitDeathComplete(unitId: string) {
        this.sendGameAction({ type: 'UNIT_DEATH_COMPLETE', unitId });
    }

    // Event listeners
    onPlayersUpdated(callback: (players: any[]) => void) {
        if (this.socket) {
            this.socket.on('players-updated', callback);
        }
    }

    onSettingsUpdated(callback: (settings: GameConfig) => void) {
        if (this.socket) {
            this.socket.on('settings-updated', callback);
        }
    }

    onGameStarted(callback: (gameState: GameState) => void) {
        if (this.socket) {
            this.socket.on('game-started', callback);
        }
    }

    onGameStateUpdate(callback: (gameState: GameState) => void) {
        if (this.socket) {
            this.socket.on('game-state-update', callback);
        }
    }

    onVisualEffects(callback: (effects: VisualEffect[]) => void) {
        if (this.socket) {
            this.socket.on('visual-effects', callback);
        }
    }

    onRoomClosed(callback: (data: { reason: string }) => void) {
        if (this.socket) {
            this.socket.on('room-closed', callback);
        }
    }

    onGameError(callback: (error: { message: string }) => void) {
        if (this.socket) {
            this.socket.on('game-error', callback);
        }
    }

    // Remove event listeners
    offPlayersUpdated() {
        if (this.socket) {
            this.socket.off('players-updated');
        }
    }

    offSettingsUpdated() {
        if (this.socket) {
            this.socket.off('settings-updated');
        }
    }

    offGameStarted() {
        if (this.socket) {
            this.socket.off('game-started');
        }
    }

    offGameStateUpdate() {
        if (this.socket) {
            this.socket.off('game-state-update');
        }
    }

    offVisualEffects() {
        if (this.socket) {
            this.socket.off('visual-effects');
        }
    }

    offRoomClosed() {
        if (this.socket) {
            this.socket.off('room-closed');
        }
    }

    offGameError() {
        if (this.socket) {
            this.socket.off('game-error');
        }
    }

    getRoomCode(): string | null {
        return this.roomCode;
    }

    isConnected(): boolean {
        return this.socket?.connected || false;
    }
}

// Export a singleton instance
export const socketService = new SocketService();

