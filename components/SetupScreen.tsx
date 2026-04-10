

import React, { useState, useEffect } from 'react';
import { GameMode, SavedMap, ThemeType } from '../types';
import { MAP_THEMES } from '../constants';
import { Settings, Play, Users, User, Map as MapIcon, Grid, Hammer, FolderHeart, HelpCircle, X, ShieldAlert, Swords, Skull, Palette, FlaskConical, BookOpen, Wifi } from 'lucide-react';
import CharacterGallery from './CharacterGallery';

interface SetupScreenProps {
  onStart: (config: { mode: GameMode; width: number; height: number; usePreset: boolean; customMapLayout?: string[]; playerNames: string[]; theme: ThemeType; isTestMode?: boolean; botPlayers?: number[]; botDifficulty?: 'easy' | 'medium' | 'hard'; chessMode?: boolean }) => void;
  onEnterMapEditor: () => void;
  onOnlineClick?: () => void;
}

type MapSelection = 'PRESET' | 'RANDOM' | 'CUSTOM';

const SetupScreen: React.FC<SetupScreenProps> = ({ onStart, onEnterMapEditor, onOnlineClick }) => {
  const [mode, setMode] = useState<GameMode>('1v1');
  const [mapSelection, setMapSelection] = useState<MapSelection>('PRESET');
  const [width, setWidth] = useState(8);
  const [height, setHeight] = useState(8);
  const [showHelp, setShowHelp] = useState(false);
  const [isGalleryOpen, setIsGalleryOpen] = useState(false);
  
  const [savedMaps, setSavedMaps] = useState<SavedMap[]>([]);
  const [selectedCustomMapId, setSelectedCustomMapId] = useState<string | null>(null);

  const [playerNames, setPlayerNames] = useState<string[]>(['Player 1', 'Player 2']);
  const [selectedTheme, setSelectedTheme] = useState<ThemeType>('FOREST');
  const [enableBot, setEnableBot] = useState(false);
  const [botDifficulty, setBotDifficulty] = useState<'easy' | 'medium' | 'hard'>('medium');
  const [chessMode, setChessMode] = useState(false);

  useEffect(() => {
    if (mode === '1v1') {
      setWidth(8);
      setHeight(8);
      setPlayerNames(prev => [prev[0] || 'Player 1', prev[1] || 'Player 2']);
    } else {
      setWidth(12);
      setHeight(12);
      setPlayerNames(prev => [
          prev[0] || 'Player 1', 
          prev[1] || 'Player 2',
          prev[2] || 'Player 3',
          prev[3] || 'Player 4'
      ]);
    }
  }, [mode]);

  useEffect(() => {
    const stored = localStorage.getItem('tactical_grid_maps');
    if (stored) {
      try {
        const parsed = JSON.parse(stored);
        setSavedMaps(parsed);
        if (parsed.length > 0) setSelectedCustomMapId(parsed[0].id);
      } catch (e) {
        console.error(e);
      }
    }
  }, []);

  const handleStart = () => {
    const botConfig = enableBot ? { botPlayers: [1], botDifficulty: botDifficulty as 'easy' | 'medium' | 'hard' } : {};
    const chessConfig = chessMode ? { chessMode: true } : {};
    
    if (mapSelection === 'PRESET') {
       onStart({ mode, width: 13, height: 13, usePreset: true, playerNames, theme: selectedTheme, ...botConfig, ...chessConfig });
    } else if (mapSelection === 'RANDOM') {
       const validW = Math.max(6, Math.min(16, width));
       const validH = Math.max(6, Math.min(16, height));
       onStart({ mode, width: validW, height: validH, usePreset: false, playerNames, theme: selectedTheme, ...botConfig, ...chessConfig });
    } else if (mapSelection === 'CUSTOM') {
       const map = savedMaps.find(m => m.id === selectedCustomMapId);
       if (map) {
          onStart({ mode, width: map.width, height: map.height, usePreset: false, customMapLayout: map.layout, playerNames, theme: selectedTheme, ...botConfig, ...chessConfig });
       }
    }
  };

  const handleTestArena = () => {
      onStart({ 
          mode: '1v1', 
          width: 9, 
          height: 9, 
          usePreset: false, 
          playerNames: ['Tester', 'Dummy'], 
          theme: 'TEST',
          isTestMode: true 
      });
  };

  const updateName = (idx: number, val: string) => {
      setPlayerNames(prev => {
          const next = [...prev];
          next[idx] = val;
          return next;
      });
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-100 p-4">
      <div className="bg-white border border-slate-200 p-8 rounded-2xl shadow-xl max-w-md w-full relative max-h-[90vh] overflow-y-auto">
        <div className="absolute top-8 right-8 flex gap-3">
          <button 
             onClick={() => setIsGalleryOpen(true)}
             className="text-slate-400 hover:text-emerald-600 flex flex-col items-center gap-1 transition-colors group"
          >
              <div className="p-2 bg-slate-50 group-hover:bg-emerald-50 rounded-lg border border-slate-200 group-hover:border-emerald-200">
                 <BookOpen className="w-5 h-5" />
              </div>
              <span className="text-[10px] font-bold uppercase">Character Gallery</span>
          </button>
          <button 
             onClick={() => setShowHelp(true)}
             className="text-slate-400 hover:text-blue-600 flex flex-col items-center gap-1 transition-colors group"
          >
              <div className="p-2 bg-slate-50 group-hover:bg-blue-50 rounded-lg border border-slate-200 group-hover:border-blue-200">
                 <HelpCircle className="w-5 h-5" />
              </div>
              <span className="text-[10px] font-bold uppercase">Help</span>
          </button>
          
          <button 
             onClick={onEnterMapEditor}
             className="text-slate-400 hover:text-emerald-600 flex flex-col items-center gap-1 transition-colors group"
          >
              <div className="p-2 bg-slate-50 group-hover:bg-emerald-50 rounded-lg border border-slate-200 group-hover:border-emerald-200">
                 <Hammer className="w-5 h-5" />
              </div>
              <span className="text-[10px] font-bold uppercase">Builder</span>
          </button>
        </div>

        <div className="flex items-center gap-3 mb-6 text-emerald-600">
          <Settings className="w-8 h-8" />
          <h1 className="text-3xl font-bold tracking-tight text-slate-800">Game Setup</h1>
        </div>

        <div className="space-y-6">
          {/* Map Type */}
          <div>
            <label className="block text-slate-500 text-sm font-bold mb-3 uppercase tracking-wider">Map Layout</label>
            <div className="grid grid-cols-3 gap-2">
              <button
                onClick={() => setMapSelection('PRESET')}
                className={`flex flex-col items-center justify-center p-3 rounded-xl border-2 transition-all ${
                  mapSelection === 'PRESET'
                    ? 'border-emerald-500 bg-emerald-50 text-emerald-700'
                    : 'border-slate-200 bg-slate-50 text-slate-400 hover:border-slate-300'
                }`}
              >
                <MapIcon className="w-5 h-5 mb-1" />
                <span className="font-bold text-xs">Preset</span>
              </button>
              <button
                onClick={() => setMapSelection('RANDOM')}
                className={`flex flex-col items-center justify-center p-3 rounded-xl border-2 transition-all ${
                  mapSelection === 'RANDOM'
                    ? 'border-emerald-500 bg-emerald-50 text-emerald-700'
                    : 'border-slate-200 bg-slate-50 text-slate-400 hover:border-slate-300'
                }`}
              >
                <Grid className="w-5 h-5 mb-1" />
                <span className="font-bold text-xs">Random</span>
              </button>
              <button
                onClick={() => setMapSelection('CUSTOM')}
                className={`flex flex-col items-center justify-center p-3 rounded-xl border-2 transition-all ${
                  mapSelection === 'CUSTOM'
                    ? 'border-emerald-500 bg-emerald-50 text-emerald-700'
                    : 'border-slate-200 bg-slate-50 text-slate-400 hover:border-slate-300'
                }`}
              >
                <FolderHeart className="w-5 h-5 mb-1" />
                <span className="font-bold text-xs">Custom</span>
              </button>
            </div>
          </div>

          {/* Theme Selection */}
          <div>
            <label className="block text-slate-500 text-sm font-bold mb-3 uppercase tracking-wider">Map Theme</label>
            <div className="relative">
              <Palette className="absolute left-3 top-3 w-5 h-5 text-slate-400 pointer-events-none" />
              <select 
                  value={selectedTheme} 
                  onChange={(e) => setSelectedTheme(e.target.value as ThemeType)}
                  className="w-full bg-slate-50 border border-slate-300 rounded-lg p-3 pl-10 text-slate-900 focus:ring-2 focus:ring-emerald-500 outline-none font-bold"
              >
                  {Object.values(MAP_THEMES).filter(t => t.id !== 'TEST').map(theme => (
                      <option key={theme.id} value={theme.id}>{theme.name}</option>
                  ))}
              </select>
            </div>
          </div>

          {/* Mode Selection */}
          {mapSelection !== 'PRESET' && (
              <div>
                <label className="block text-slate-500 text-sm font-bold mb-3 uppercase tracking-wider">Game Mode</label>
                <div className="grid grid-cols-2 gap-4">
                  <button
                    onClick={() => setMode('1v1')}
                    className={`flex flex-col items-center justify-center p-4 rounded-xl border-2 transition-all ${
                      mode === '1v1'
                        ? 'border-emerald-500 bg-emerald-50 text-emerald-700'
                        : 'border-slate-200 bg-slate-50 text-slate-400 hover:border-slate-300'
                    }`}
                  >
                    <User className="w-6 h-6 mb-2" />
                    <span className="font-bold">1 vs 1</span>
                  </button>
                  <button
                    onClick={() => setMode('2v2')}
                    className={`flex flex-col items-center justify-center p-4 rounded-xl border-2 transition-all ${
                      mode === '2v2'
                        ? 'border-emerald-500 bg-emerald-50 text-emerald-700'
                        : 'border-slate-200 bg-slate-50 text-slate-400 hover:border-slate-300'
                    }`}
                  >
                    <Users className="w-6 h-6 mb-2" />
                    <span className="font-bold">2 vs 2</span>
                  </button>
                </div>
              </div>
          )}

          {/* Map Size or Selection */}
          {mapSelection === 'RANDOM' && (
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-slate-500 text-sm font-bold mb-2 uppercase">Width (6-16)</label>
                <input
                  type="number"
                  min={6}
                  max={16}
                  value={width}
                  onChange={(e) => setWidth(parseInt(e.target.value) || 6)}
                  className="w-full bg-slate-50 border border-slate-300 rounded-lg p-3 text-slate-900 focus:ring-2 focus:ring-emerald-500 outline-none font-bold"
                />
              </div>
              <div>
                <label className="block text-slate-500 text-sm font-bold mb-2 uppercase">Height (6-16)</label>
                <input
                  type="number"
                  min={6}
                  max={16}
                  value={height}
                  onChange={(e) => setHeight(parseInt(e.target.value) || 6)}
                  className="w-full bg-slate-50 border border-slate-300 rounded-lg p-3 text-slate-900 focus:ring-2 focus:ring-emerald-500 outline-none font-bold"
                />
              </div>
            </div>
          )}

          {mapSelection === 'CUSTOM' && (
              <div>
                  <label className="block text-slate-500 text-sm font-bold mb-2 uppercase">Select Map</label>
                  {savedMaps.length === 0 ? (
                      <div className="p-4 bg-slate-50 border border-dashed border-slate-300 rounded-lg text-center text-slate-500 text-sm">
                          No saved maps found. <br/> Use the <strong>Builder</strong> to create one!
                      </div>
                  ) : (
                      <select 
                          value={selectedCustomMapId || ''} 
                          onChange={(e) => setSelectedCustomMapId(e.target.value)}
                          className="w-full bg-slate-50 border border-slate-300 rounded-lg p-3 text-slate-900 focus:ring-2 focus:ring-emerald-500 outline-none font-bold"
                      >
                          {savedMaps.map(m => (
                              <option key={m.id} value={m.id}>{m.name} ({m.width}x{m.height})</option>
                          ))}
                      </select>
                  )}
              </div>
          )}

          {/* Player Names */}
          <div>
              <label className="block text-slate-500 text-sm font-bold mb-3 uppercase tracking-wider">Player Names</label>
              <div className="grid grid-cols-2 gap-3">
                  {playerNames.map((name, idx) => (
                      <div key={idx}>
                          <input 
                              type="text" 
                              value={name}
                              placeholder={`Player ${idx + 1}`}
                              onChange={(e) => updateName(idx, e.target.value)}
                              className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2 text-sm font-bold text-slate-800 focus:ring-2 focus:ring-emerald-500 outline-none"
                          />
                      </div>
                  ))}
              </div>
          </div>

          {/* Bot Toggle */}
          {mode === '1v1' && (
            <div className="space-y-3">
              <div className="flex items-center gap-3 p-3 bg-slate-50 rounded-lg border border-slate-200">
                <input
                  type="checkbox"
                  id="enableBot"
                  checked={enableBot}
                  onChange={(e) => setEnableBot(e.target.checked)}
                  className="w-5 h-5 text-emerald-600 border-slate-300 rounded focus:ring-emerald-500"
                />
                <label htmlFor="enableBot" className="text-sm font-bold text-slate-700 cursor-pointer">
                  Enable AI Bot (Player 2)
                </label>
              </div>
              {enableBot && (
                <div>
                  <label className="block text-slate-500 text-sm font-bold mb-2 uppercase">Bot Difficulty</label>
                  <select
                    value={botDifficulty}
                    onChange={(e) => setBotDifficulty(e.target.value as 'easy' | 'medium' | 'hard')}
                    className="w-full bg-slate-50 border border-slate-300 rounded-lg p-3 text-slate-900 focus:ring-2 focus:ring-emerald-500 outline-none font-bold"
                  >
                    <option value="easy">Easy</option>
                    <option value="medium">Medium</option>
                    <option value="hard">Hard</option>
                  </select>
                </div>
              )}
            </div>
          )}

          {/* Chess Mode Toggle */}
          <div className="space-y-3">
            <div className="flex items-center gap-3 p-3 bg-slate-50 rounded-lg border border-slate-200">
              <input
                type="checkbox"
                id="chessMode"
                checked={chessMode}
                onChange={(e) => setChessMode(e.target.checked)}
                className="w-5 h-5 text-emerald-600 border-slate-300 rounded focus:ring-emerald-500"
              />
              <label htmlFor="chessMode" className="text-sm font-bold text-slate-700 cursor-pointer">
                Chess Mode (Fixed top-down view with 2D tiles)
              </label>
            </div>
          </div>

          <div className="flex gap-3 mt-4">
              <button
                onClick={handleStart}
                disabled={mapSelection === 'CUSTOM' && savedMaps.length === 0}
                className="flex-1 bg-emerald-600 hover:bg-emerald-500 text-white font-bold py-4 rounded-xl shadow-lg shadow-emerald-200 transform transition active:scale-95 flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <Play className="w-5 h-5" />
                Start Battle
              </button>
              
              {onOnlineClick && (
                <button
                  onClick={onOnlineClick}
                  className="bg-blue-600 hover:bg-blue-500 text-white font-bold px-4 rounded-xl shadow-lg shadow-blue-200 transform transition active:scale-95 flex flex-col items-center justify-center"
                  title="Play Online Multiplayer"
                >
                  <Wifi className="w-5 h-5 mb-0.5" />
                  <span className="text-[10px] uppercase">Online</span>
                </button>
              )}
              
              <button
                onClick={handleTestArena}
                className="bg-purple-600 hover:bg-purple-500 text-white font-bold px-4 rounded-xl shadow-lg shadow-purple-200 transform transition active:scale-95 flex flex-col items-center justify-center"
                title="Launch 1v1 Spell Test Arena"
              >
                <FlaskConical className="w-5 h-5 mb-0.5" />
                <span className="text-[10px] uppercase">Test Arena</span>
              </button>
          </div>
        </div>
      </div>

      {/* Help Modal */}
      {showHelp && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto relative">
             <button onClick={() => setShowHelp(false)} className="absolute top-4 right-4 p-2 bg-slate-100 rounded-full hover:bg-slate-200 transition-colors">
               <X className="w-5 h-5 text-slate-600" />
             </button>
             
             <div className="p-8">
               <h2 className="text-3xl font-bold text-slate-800 mb-6 flex items-center gap-3">
                 <HelpCircle className="w-8 h-8 text-blue-500" /> 
                 How to Play
               </h2>

               <div className="space-y-8">
                  {/* Objective */}
                  <div className="flex gap-4">
                     <div className="w-12 h-12 rounded-xl bg-amber-100 text-amber-600 flex items-center justify-center shrink-0">
                        <ShieldAlert className="w-6 h-6" />
                     </div>
                     <div>
                        <h3 className="font-bold text-lg text-slate-800 mb-1">Objective: Core Overload</h3>
                        <p className="text-slate-600 text-sm leading-relaxed">
                          The goal is to overload the Enemy Core to <strong>4 Charges</strong>.
                          <br/>
                          You gain +1 Charge at the end of your turn if you have a unit <strong>adjacent</strong> to the Enemy Core.
                          Charges decay if you lose control of the zone.
                        </p>
                     </div>
                  </div>

                  {/* Combat */}
                  <div className="flex gap-4">
                     <div className="w-12 h-12 rounded-xl bg-red-100 text-red-600 flex items-center justify-center shrink-0">
                        <Swords className="w-6 h-6" />
                     </div>
                     <div>
                        <h3 className="font-bold text-lg text-slate-800 mb-1">Combat & Actions</h3>
                        <p className="text-slate-600 text-sm leading-relaxed">
                          Each turn you get Action Points (AP). Select a unit to Move, Attack, or use an Ability.
                          <br/>
                          <span className="text-xs bg-slate-100 px-2 py-0.5 rounded border border-slate-200 mt-1 inline-block">Tip: Units cannot move after attacking.</span>
                        </p>
                     </div>
                  </div>

                  {/* Extraction */}
                  <div className="flex gap-4">
                     <div className="w-12 h-12 rounded-xl bg-purple-100 text-purple-600 flex items-center justify-center shrink-0">
                        <Skull className="w-6 h-6" />
                     </div>
                     <div>
                        <h3 className="font-bold text-lg text-slate-800 mb-1">Mechanic: Extraction</h3>
                        <p className="text-slate-600 text-sm leading-relaxed">
                          All units have the <strong>Extract</strong> ability. This marks an enemy.
                          If the marked enemy ends their turn near <strong>ANY Core</strong> (yours or theirs) when the timer expires, they are instantly destroyed.
                        </p>
                     </div>
                  </div>

                  {/* Buff Tiles */}
                  <div className="flex gap-4">
                     <div className="w-12 h-12 rounded-xl bg-blue-100 text-blue-600 flex items-center justify-center shrink-0">
                        <ShieldAlert className="w-6 h-6" />
                     </div>
                     <div>
                        <h3 className="font-bold text-lg text-slate-800 mb-1">Buff Tiles: Strategic Promotion</h3>
                        <p className="text-slate-600 text-sm leading-relaxed">
                          Each player has a <strong>unique Buff Tile</strong> located in the enemy's territory, at the far end of the map near their spawn zone.
                          <br/>
                          <span className="inline-block mt-2 px-2 py-1 bg-blue-50 border border-blue-200 rounded text-xs">
                            <span className="text-blue-600 font-bold">Player 1:</span> Blue Buff Tile | <span className="text-red-600 font-bold">Player 2:</span> Red Buff Tile
                          </span>
                          <br/>
                          When a unit steps onto their <strong>OWN Buff Tile</strong>, they receive a powerful promotion:
                          <br/>
                          <span className="inline-block mt-2 space-y-1">
                            <span className="block">• <strong>+5 Max HP</strong> (instant)</span>
                            <span className="block">• <strong>+2 Attack Damage</strong> (permanent)</span>
                            <span className="block">• <strong>+2 Movement Range</strong> (permanent)</span>
                          </span>
                          <br/>
                          <span className="text-xs bg-slate-100 px-2 py-0.5 rounded border border-slate-200 mt-2 inline-block">
                            Promoted units display a crown (👑) and glowing aura with a visual animation. Promotion is permanent and can only happen once per unit.
                          </span>
                        </p>
                     </div>
                  </div>
               </div>

               <div className="mt-8 pt-6 border-t border-slate-200 text-center">
                  <button onClick={() => setShowHelp(false)} className="px-8 py-3 bg-blue-600 hover:bg-blue-500 text-white font-bold rounded-lg shadow-lg shadow-blue-200 transition-transform active:scale-95">
                    Got it, Commander!
                  </button>
               </div>
             </div>
          </div>
        </div>
      )}
      <CharacterGallery 
        isOpen={isGalleryOpen} 
        onRequestClose={() => setIsGalleryOpen(false)} 
        closeLabel="Back to Menu" 
        showTeamSlots={false}
        title="Character Gallery"
        subtitle="Main Menu"
      />
    </div>
  );
};

export default SetupScreen;