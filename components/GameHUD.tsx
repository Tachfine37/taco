import React from 'react';
import { PlacedUnit, Player, GameConfig } from '../types';
import { UNIT_DATA } from '../constants';
import { Clock, Shield, Heart, Zap, Swords, RotateCcw } from 'lucide-react';

interface GameHUDProps {
    gameState: {
        turn: number;
        currentPlayerId: number;
        timeLeft: number;
        isBattlePhase: boolean;
        winner: number | null;
    };
    players: Player[];
    selectedUnit: PlacedUnit | null;
    onAbilityClick: (index: number) => void;
    onEndTurn: () => void;
    units: PlacedUnit[];
}

const GameHUD: React.FC<GameHUDProps> = ({
    gameState,
    players,
    selectedUnit,
    onAbilityClick,
    onEndTurn,
    units,
}) => {
    const currentPlayer = players.find(p => p.id === gameState.currentPlayerId);
    const isMyTurn = true; // Assuming local play for now, or passed prop

    // Calculate Team Health/Stats
    const getTeamStats = (playerId: number) => {
        const teamUnits = units.filter(u => u.ownerId === playerId);
        const totalHp = teamUnits.reduce((acc, u) => acc + u.currentHp, 0);
        const maxHp = teamUnits.reduce((acc, u) => acc + u.maxHp, 0);
        return { totalHp, maxHp, count: teamUnits.length };
    };

    const p1Stats = getTeamStats(0);
    const p2Stats = getTeamStats(1);

    return (
        <div className="absolute inset-0 pointer-events-none flex flex-col justify-between p-4">

            {/* TOP BAR: Score & Turn Info */}
            <div className="flex justify-between items-start w-full">
                {/* Player 1 Score */}
                <div className="bg-slate-900/90 text-white p-3 rounded-br-xl border-l-4 border-blue-500 shadow-lg min-w-[200px]">
                    <div className="flex justify-between items-center mb-1">
                        <span className="font-bold text-lg uppercase tracking-wider">{players[0]?.name || 'Player 1'}</span>
                        <span className="font-mono text-xl text-blue-400">{p1Stats.count} Units</span>
                    </div>
                    <div className="w-full bg-slate-800 h-2 rounded-full overflow-hidden">
                        <div className="h-full bg-blue-500 transition-all duration-500" style={{ width: `${(p1Stats.totalHp / p1Stats.maxHp) * 100}%` }} />
                    </div>
                </div>

                {/* Center Timer & Turn */}
                <div className="bg-slate-900/95 text-white px-6 py-2 rounded-b-xl shadow-xl border-x border-b border-slate-700 flex flex-col items-center">
                    <div className="text-xs text-slate-400 font-bold uppercase tracking-widest mb-1">
                        {gameState.isBattlePhase ? 'BATTLE PHASE' : `TURN ${gameState.turn}`}
                    </div>
                    <div className="flex items-center gap-3 text-2xl font-mono font-bold">
                        <Clock className="w-5 h-5 text-slate-400" />
                        <span className={gameState.timeLeft < 10 ? "text-red-500 animate-pulse" : "text-white"}>
                            {gameState.timeLeft}s
                        </span>
                    </div>
                </div>

                {/* Player 2 Score */}
                <div className="bg-slate-900/90 text-white p-3 rounded-bl-xl border-r-4 border-red-500 shadow-lg min-w-[200px] text-right">
                    <div className="flex justify-between items-center mb-1 flex-row-reverse">
                        <span className="font-bold text-lg uppercase tracking-wider">{players[1]?.name || 'Player 2'}</span>
                        <span className="font-mono text-xl text-red-400">{p2Stats.count} Units</span>
                    </div>
                    <div className="w-full bg-slate-800 h-2 rounded-full overflow-hidden">
                        <div className="h-full bg-red-500 transition-all duration-500" style={{ width: `${(p2Stats.totalHp / p2Stats.maxHp) * 100}%` }} />
                    </div>
                </div>
            </div>

            {/* BOTTOM BAR: Abilities & Status */}
            <div className="flex justify-center items-end w-full pointer-events-auto">
                {selectedUnit ? (
                    <div className="bg-slate-900/95 text-white p-4 rounded-t-xl border-t border-x border-slate-700 shadow-2xl flex gap-6 items-center max-w-4xl w-full">

                        {/* Unit Portrait & Stats */}
                        <div className="flex items-center gap-4 border-r border-slate-700 pr-6">
                            <div className="w-16 h-16 bg-slate-800 rounded-lg flex items-center justify-center text-4xl border-2 border-slate-600">
                                {UNIT_DATA[selectedUnit.type].icon}
                            </div>
                            <div>
                                <div className="font-bold text-xl text-yellow-400 uppercase tracking-wide">{selectedUnit.type}</div>
                                <div className="flex items-center gap-3 text-sm font-mono mt-1">
                                    <span className="flex items-center gap-1 text-green-400"><Heart className="w-3 h-3" /> {selectedUnit.currentHp}/{selectedUnit.maxHp}</span>
                                    <span className="flex items-center gap-1 text-blue-400"><Shield className="w-3 h-3" /> {selectedUnit.buffs.find(b => b.type === 'shield')?.value || 0}</span>
                                </div>
                            </div>
                        </div>

                        {/* Abilities */}
                        <div className="flex gap-3 flex-1 justify-center">
                            {UNIT_DATA[selectedUnit.type].abilities.map((ability, idx) => {
                                const cooldown = selectedUnit.abilityCooldowns[idx] || 0;
                                const isReady = cooldown === 0;

                                return (
                                    <button
                                        key={idx}
                                        onClick={() => isReady && onAbilityClick(idx)}
                                        disabled={!isReady}
                                        className={`
                                      relative group flex flex-col items-center gap-1 p-2 rounded-lg border-2 transition-all w-24
                                      ${isReady
                                                ? 'bg-slate-800 border-slate-600 hover:border-yellow-400 hover:bg-slate-700 cursor-pointer'
                                                : 'bg-slate-900/50 border-slate-800 opacity-50 cursor-not-allowed'}
                                  `}
                                    >
                                        <div className="text-2xl mb-1">{isReady ? <Zap className="w-6 h-6 text-yellow-400" /> : <Clock className="w-6 h-6 text-slate-500" />}</div>
                                        <span className="text-[10px] font-bold uppercase text-center leading-tight h-6 flex items-center justify-center">
                                            {ability.name}
                                        </span>

                                        {/* Cooldown Overlay */}
                                        {!isReady && (
                                            <div className="absolute inset-0 bg-black/60 flex items-center justify-center rounded-md font-mono text-xl font-bold text-white">
                                                {cooldown}
                                            </div>
                                        )}
                                    </button>
                                );
                            })}
                        </div>

                        {/* End Turn Button */}
                        <div className="border-l border-slate-700 pl-6">
                            <button
                                onClick={onEndTurn}
                                className="bg-red-600 hover:bg-red-500 text-white px-6 py-4 rounded-lg font-bold uppercase tracking-wider shadow-lg flex items-center gap-2 transition-colors"
                            >
                                <RotateCcw className="w-5 h-5" />
                                End Turn
                            </button>
                        </div>
                    </div>
                ) : (
                    <div className="bg-slate-900/80 text-slate-400 px-6 py-3 rounded-t-xl border-t border-x border-slate-700 backdrop-blur-sm">
                        Select a unit to view actions
                    </div>
                )}
            </div>
        </div>
    );
};

export default GameHUD;
