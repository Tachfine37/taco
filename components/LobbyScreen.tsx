
import React, { useState, useEffect } from 'react';
import { GameMode } from '../types';
import { Copy, Check, Users, Settings as SettingsIcon, Map as MapIcon, Grid, Play, Crown, ArrowLeft } from 'lucide-react';

interface LobbyScreenProps {
    roomCode: string;
    isHost: boolean;
    players: { id: string; name: string; isReady: boolean }[];
    onStartGame: (config: { mode: GameMode; width: number; height: number; usePreset: boolean; playerNames: string[]; chessMode?: boolean }) => void;
    onLeaveLobby: () => void;
    onUpdateSettings?: (settings: { mode: GameMode; width: number; height: number; usePreset: boolean; hostName: string; chessMode?: boolean }) => void;
    onUpdatePlayerName?: (playerName: string) => void;
}

const LobbyScreen: React.FC<LobbyScreenProps> = ({
    roomCode,
    isHost,
    players,
    onStartGame,
    onLeaveLobby,
    onUpdateSettings,
    onUpdatePlayerName
}) => {
    const [copied, setCopied] = useState(false);
    const [mode, setMode] = useState<GameMode>('1v1');
    const [usePreset, setUsePreset] = useState(true);
    const [width, setWidth] = useState(8);
    const [height, setHeight] = useState(8);
    const [hostName, setHostName] = useState('');
    const [chessMode, setChessMode] = useState(false);

    useEffect(() => {
        if (mode === '1v1') {
            setWidth(8);
            setHeight(8);
        } else {
            setWidth(12);
            setHeight(12);
        }
    }, [mode]);

    // Notify parent of settings changes if host
    useEffect(() => {
        if (isHost && onUpdateSettings) {
            onUpdateSettings({ mode, width, height, usePreset, hostName, chessMode });
        }
    }, [mode, width, height, usePreset, hostName, chessMode, isHost, onUpdateSettings]);

    const lobbyLink = `${window.location.origin}?room=${roomCode}`;

    const handleCopyLink = () => {
        navigator.clipboard.writeText(lobbyLink);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
    };

    const handleStartGame = () => {
        const playerNames = players.map(p => p.name);
        const chessConfig = chessMode ? { chessMode: true } : {};
        if (usePreset) {
            onStartGame({ mode, width: 13, height: 13, usePreset: true, playerNames, ...chessConfig });
        } else {
            const validW = Math.max(6, Math.min(16, width));
            const validH = Math.max(6, Math.min(16, height));
            onStartGame({ mode, width: validW, height: validH, usePreset: false, playerNames, ...chessConfig });
        }
    };

    const handleApplyName = () => {
        if (onUpdatePlayerName && hostName.trim()) {
            onUpdatePlayerName(hostName.trim());
        }
    };

    const canStart = players.length >= 2 && (mode === '1v1' ? players.length === 2 : players.length === 4);

    return (
        <div className="min-h-screen bg-slate-100 p-4">
            <div className="max-w-6xl mx-auto">
                {/* Header */}
                <div className="bg-white border border-slate-200 p-6 rounded-2xl shadow-xl mb-4">
                    <div className="flex items-center justify-between">
                        <div className="flex items-center gap-3">
                            <Users className="w-8 h-8 text-emerald-600" />
                            <div>
                                <h1 className="text-2xl font-bold text-slate-800">Lobby</h1>
                                <p className="text-sm text-slate-500">Room Code: <span className="font-mono font-bold">{roomCode}</span></p>
                            </div>
                        </div>
                        <div className="flex gap-2">
                            <button
                                onClick={handleCopyLink}
                                className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold px-4 py-2 rounded-lg flex items-center gap-2 transition"
                            >
                                {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                                {copied ? 'Copied!' : 'Copy Link'}
                            </button>
                            <button
                                onClick={onLeaveLobby}
                                className="bg-slate-200 hover:bg-slate-300 text-slate-700 font-bold px-4 py-2 rounded-lg flex items-center gap-2 transition"
                            >
                                <ArrowLeft className="w-4 h-4" />
                                Leave
                            </button>
                        </div>
                    </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                    {/* Settings Panel (Left) */}
                    <div className="lg:col-span-2 bg-white border border-slate-200 p-6 rounded-2xl shadow-xl">
                        <div className="flex items-center gap-2 mb-6">
                            <SettingsIcon className="w-6 h-6 text-emerald-600" />
                            <h2 className="text-xl font-bold text-slate-800">Game Settings</h2>
                            {!isHost && <span className="ml-auto text-xs text-slate-400 font-bold uppercase">(Host Only)</span>}
                        </div>

                        <div className="space-y-6">
                            {/* Player Name - ALL PLAYERS */}
                            <div>
                                <label className="block text-slate-500 text-sm font-bold mb-3 uppercase tracking-wider">Your Name</label>
                                <div className="flex gap-2">
                                    <input
                                        type="text"
                                        placeholder={isHost ? "Host" : "Player"}
                                        value={hostName}
                                        onChange={(e) => setHostName(e.target.value)}
                                        className="flex-1 bg-slate-50 border border-slate-300 rounded-lg p-3 text-slate-900 focus:ring-2 focus:ring-emerald-500 outline-none font-bold"
                                    />
                                    <button
                                        onClick={handleApplyName}
                                        className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold px-6 py-3 rounded-lg transition"
                                    >
                                        Apply
                                    </button>
                                </div>
                            </div>

                            {/* Game Mode - ALWAYS SHOW FIRST */}
                            <div>
                                <label className="block text-slate-500 text-sm font-bold mb-3 uppercase tracking-wider">Game Mode</label>
                                <div className="grid grid-cols-2 gap-4">
                                    <button
                                        onClick={() => isHost && setMode('1v1')}
                                        disabled={!isHost}
                                        className={`flex flex-col items-center justify-center p-4 rounded-xl border-2 transition-all ${mode === '1v1'
                                            ? 'border-emerald-500 bg-emerald-50 text-emerald-700'
                                            : 'border-slate-200 bg-slate-50 text-slate-400 hover:border-slate-300'
                                            } ${!isHost && 'cursor-not-allowed opacity-60'}`}
                                    >
                                        <Users className="w-6 h-6 mb-2" />
                                        <span className="font-bold">1 vs 1</span>
                                    </button>
                                    <button
                                        onClick={() => isHost && setMode('2v2')}
                                        disabled={!isHost}
                                        className={`flex flex-col items-center justify-center p-4 rounded-xl border-2 transition-all ${mode === '2v2'
                                            ? 'border-emerald-500 bg-emerald-50 text-emerald-700'
                                            : 'border-slate-200 bg-slate-50 text-slate-400 hover:border-slate-300'
                                            } ${!isHost && 'cursor-not-allowed opacity-60'}`}
                                    >
                                        <Users className="w-6 h-6 mb-2" />
                                        <span className="font-bold">2 vs 2</span>
                                    </button>
                                </div>
                            </div>

                            {/* Map Type */}
                            <div>
                                <label className="block text-slate-500 text-sm font-bold mb-3 uppercase tracking-wider">Map Layout</label>
                                <div className="grid grid-cols-2 gap-4">
                                    <button
                                        onClick={() => isHost && setUsePreset(true)}
                                        disabled={!isHost}
                                        className={`flex flex-col items-center justify-center p-4 rounded-xl border-2 transition-all ${usePreset
                                            ? 'border-emerald-500 bg-emerald-50 text-emerald-700'
                                            : 'border-slate-200 bg-slate-50 text-slate-400 hover:border-slate-300'
                                            } ${!isHost && 'cursor-not-allowed opacity-60'}`}
                                    >
                                        <MapIcon className="w-6 h-6 mb-2" />
                                        <span className="font-bold">Preset Arena</span>
                                        <span className="text-[10px] uppercase font-bold mt-1 text-emerald-600/60">Symmetrical</span>
                                    </button>
                                    <button
                                        onClick={() => isHost && setUsePreset(false)}
                                        disabled={!isHost}
                                        className={`flex flex-col items-center justify-center p-4 rounded-xl border-2 transition-all ${!usePreset
                                            ? 'border-emerald-500 bg-emerald-50 text-emerald-700'
                                            : 'border-slate-200 bg-slate-50 text-slate-400 hover:border-slate-300'
                                            } ${!isHost && 'cursor-not-allowed opacity-60'}`}
                                    >
                                        <Grid className="w-6 h-6 mb-2" />
                                        <span className="font-bold">Random Grid</span>
                                        <span className="text-[10px] uppercase font-bold mt-1 text-slate-400/60">Custom Size</span>
                                    </button>
                                </div>
                            </div>

                            {/* Map Dimensions (only for Random Grid) */}
                            {!usePreset && (
                                <div className="grid grid-cols-2 gap-4">
                                    <div>
                                        <label className="block text-slate-500 text-sm font-bold mb-2 uppercase">Width (6-16)</label>
                                        <input
                                            type="number"
                                            min={6}
                                            max={16}
                                            value={width}
                                            onChange={(e) => isHost && setWidth(parseInt(e.target.value) || 6)}
                                            disabled={!isHost}
                                            className="w-full bg-slate-50 border border-slate-300 rounded-lg p-3 text-slate-900 focus:ring-2 focus:ring-emerald-500 outline-none font-bold disabled:cursor-not-allowed disabled:opacity-60"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-slate-500 text-sm font-bold mb-2 uppercase">Height (6-16)</label>
                                        <input
                                            type="number"
                                            min={6}
                                            max={16}
                                            value={height}
                                            onChange={(e) => isHost && setHeight(parseInt(e.target.value) || 6)}
                                            disabled={!isHost}
                                            className="w-full bg-slate-50 border border-slate-300 rounded-lg p-3 text-slate-900 focus:ring-2 focus:ring-emerald-500 outline-none font-bold disabled:cursor-not-allowed disabled:opacity-60"
                                        />
                                    </div>
                                </div>
                            )}

                            {/* Chess Mode Toggle */}
                            <div className="space-y-3">
                                <div className="flex items-center gap-3 p-3 bg-slate-50 rounded-lg border border-slate-200">
                                    <input
                                        type="checkbox"
                                        id="chessMode"
                                        checked={chessMode}
                                        onChange={(e) => isHost && setChessMode(e.target.checked)}
                                        disabled={!isHost}
                                        className="w-5 h-5 text-emerald-600 border-slate-300 rounded focus:ring-emerald-500 disabled:cursor-not-allowed disabled:opacity-60"
                                    />
                                    <label htmlFor="chessMode" className="text-sm font-bold text-slate-700 cursor-pointer">
                                        Chess Mode (Fixed top-down view with 2D tiles)
                                    </label>
                                </div>
                            </div>

                            {/* Start Button (Host Only) - ALWAYS SHOW */}
                            {isHost && (
                                <>
                                    <button
                                        onClick={handleStartGame}
                                        disabled={!canStart}
                                        className="w-full bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-300 disabled:cursor-not-allowed text-white font-bold py-4 rounded-xl shadow-lg transform transition active:scale-95 flex items-center justify-center gap-2 mt-4"
                                    >
                                        <Play className="w-5 h-5" />
                                        Start Game
                                    </button>
                                    {!canStart && (
                                        <p className="text-center text-sm text-slate-500 font-bold">
                                            Waiting for {mode === '1v1' ? '2' : '4'} players...
                                        </p>
                                    )}
                                </>
                            )}
                        </div>
                    </div>

                    {/* Players Panel (Right) */}
                    <div className="bg-white border border-slate-200 p-6 rounded-2xl shadow-xl">
                        <div className="flex items-center gap-2 mb-6">
                            <Users className="w-6 h-6 text-emerald-600" />
                            <h2 className="text-xl font-bold text-slate-800">Players</h2>
                            <span className="ml-auto text-sm font-bold text-slate-500">
                                {players.length}/{mode === '1v1' ? '2' : '4'}
                            </span>
                        </div>

                        <div className="space-y-3">
                            {players.map((player, index) => (
                                <div
                                    key={player.id}
                                    className="bg-slate-50 border border-slate-200 rounded-lg p-4 flex items-center gap-3"
                                >
                                    <div className={`w-10 h-10 rounded-full flex items-center justify-center font-bold text-white ${index === 0 ? 'bg-blue-500' : index === 1 ? 'bg-red-500' : index === 2 ? 'bg-green-500' : 'bg-yellow-500'
                                        }`}>
                                        {player.name.charAt(0).toUpperCase()}
                                    </div>
                                    <div className="flex-1">
                                        <div className="flex items-center gap-2">
                                            <p className="font-bold text-slate-800">{player.name}</p>
                                            {index === 0 && <Crown className="w-4 h-4 text-yellow-500" />}
                                        </div>
                                        <p className="text-xs text-slate-500">
                                            {player.isReady ? '✓ Ready' : 'Not Ready'}
                                        </p>
                                    </div>
                                </div>
                            ))}

                            {/* Empty slots */}
                            {Array.from({ length: (mode === '1v1' ? 2 : 4) - players.length }).map((_, i) => (
                                <div
                                    key={`empty-${i}`}
                                    className="bg-slate-50 border border-dashed border-slate-300 rounded-lg p-4 flex items-center gap-3 opacity-50"
                                >
                                    <div className="w-10 h-10 rounded-full bg-slate-200 flex items-center justify-center">
                                        <Users className="w-5 h-5 text-slate-400" />
                                    </div>
                                    <p className="text-slate-400 font-bold">Waiting for player...</p>
                                </div>
                            ))}
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default LobbyScreen;



