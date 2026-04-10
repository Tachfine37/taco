

import React, { useState, useEffect } from 'react';
import { Tile, TileType, SavedMap } from '../types';
import Board from './Board';
import { Save, ArrowLeft, Trash2, BoxSelect, Eraser, Box, Zap, Target } from 'lucide-react';
import { getCorePosition } from '../utils/boardGen';

interface MapEditorProps {
  onBack: () => void;
}

type EditorTool = TileType | 'p1_core' | 'p2_core';

const MapEditor: React.FC<MapEditorProps> = ({ onBack }) => {
  const [width, setWidth] = useState(10);
  const [height, setHeight] = useState(10);
  const [tiles, setTiles] = useState<Tile[]>([]);
  const [selectedTool, setSelectedTool] = useState<EditorTool>('wall');
  const [mapName, setMapName] = useState('');
  const [savedMaps, setSavedMaps] = useState<SavedMap[]>([]);
  const [notification, setNotification] = useState<string | null>(null);

  // Core Positions
  const [p1Core, setP1Core] = useState<{x: number, y: number}>({x: 5, y: 0});
  const [p2Core, setP2Core] = useState<{x: number, y: number}>({x: 5, y: 9});

  // Load saved maps from local storage
  useEffect(() => {
    const stored = localStorage.getItem('tactical_grid_maps');
    if (stored) {
      try {
        setSavedMaps(JSON.parse(stored));
      } catch (e) {
        console.error("Failed to parse maps", e);
      }
    }
    initGrid(10, 10);
  }, []);

  const initGrid = (w: number, h: number) => {
    const newTiles: Tile[] = [];
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        newTiles.push({ x, y, type: 'floor' });
      }
    }
    setTiles(newTiles);
    
    // Reset Cores to defaults for this size
    setP1Core({ x: Math.floor(w/2), y: 0 });
    setP2Core({ x: Math.floor(w/2), y: h - 1 });
  };

  const handleResize = () => {
    let w = Math.max(6, Math.min(16, width));
    let h = Math.max(6, Math.min(16, height));
    setWidth(w);
    setHeight(h);
    initGrid(w, h);
  };

  const handleTileClick = (clickedTile: Tile) => {
    // 1. Core Tool Logic
    if (selectedTool === 'p1_core') {
        if (clickedTile.x === p2Core.x && clickedTile.y === p2Core.y) {
            setNotification("Cannot place Core 1 on Core 2!");
            setTimeout(() => setNotification(null), 1500);
            return;
        }
        setP1Core({ x: clickedTile.x, y: clickedTile.y });
        return;
    }
    
    if (selectedTool === 'p2_core') {
        if (clickedTile.x === p1Core.x && clickedTile.y === p1Core.y) {
            setNotification("Cannot place Core 2 on Core 1!");
            setTimeout(() => setNotification(null), 1500);
            return;
        }
        setP2Core({ x: clickedTile.x, y: clickedTile.y });
        return;
    }

    // 2. Tile Paint Logic
    setTiles(prev => prev.map(t => {
      if (t.x === clickedTile.x && t.y === clickedTile.y) {
        // Toggle if clicking same type, otherwise set to tool
        const toolType = selectedTool as TileType;
        if (t.type === toolType) return { ...t, type: 'floor' };
        return { ...t, type: toolType };
      }
      return t;
    }));
  };

  const saveMap = () => {
    if (!mapName.trim()) {
      setNotification("Please enter a map name");
      setTimeout(() => setNotification(null), 2000);
      return;
    }

    // Convert tiles to layout array
    const layout: string[] = [];
    for (let y = 0; y < height; y++) {
      let row = "";
      for (let x = 0; x < width; x++) {
        const t = tiles.find(tile => tile.x === x && tile.y === y);
        if (t?.type === 'wall') row += '#';
        else if (t?.type === 'hole') row += 'O';
        else row += '.';
      }
      layout.push(row);
    }

    const newMap: SavedMap = {
      id: Date.now().toString(),
      name: mapName,
      width,
      height,
      layout,
      p1Core,
      p2Core,
      createdAt: Date.now()
    };

    const newSaved = [...savedMaps, newMap];
    setSavedMaps(newSaved);
    localStorage.setItem('tactical_grid_maps', JSON.stringify(newSaved));
    
    setNotification("Map Saved!");
    setTimeout(() => setNotification(null), 2000);
    setMapName('');
  };

  const deleteMap = (id: string) => {
    const newSaved = savedMaps.filter(m => m.id !== id);
    setSavedMaps(newSaved);
    localStorage.setItem('tactical_grid_maps', JSON.stringify(newSaved));
  };

  const loadMap = (map: SavedMap) => {
      setWidth(map.width);
      setHeight(map.height);
      
      const newTiles: Tile[] = [];
      for (let y = 0; y < map.height; y++) {
          for (let x = 0; x < map.width; x++) {
              const char = map.layout[y][x];
              let type: TileType = 'floor';
              if (char === '#') type = 'wall';
              if (char === 'O') type = 'hole';
              newTiles.push({ x, y, type });
          }
      }
      setTiles(newTiles);
      setMapName(map.name);
      
      // Load Cores (Backward compatibility: calculate default if missing)
      if (map.p1Core) setP1Core(map.p1Core);
      else {
          const def1 = getCorePosition(0, map.width, map.height);
          setP1Core({x: def1[0], y: def1[1]});
      }

      if (map.p2Core) setP2Core(map.p2Core);
      else {
          const def2 = getCorePosition(1, map.width, map.height);
          setP2Core({x: def2[0], y: def2[1]});
      }
  };

  return (
    <div className="h-screen w-full flex bg-slate-100">
      {/* Sidebar */}
      <div className="w-80 bg-white border-r border-slate-200 p-4 flex flex-col z-20 shadow-lg">
        <div className="flex items-center gap-2 mb-6 text-slate-700">
          <button onClick={onBack} className="p-2 hover:bg-slate-100 rounded-full transition-colors">
            <ArrowLeft className="w-5 h-5" />
          </button>
          <h1 className="text-xl font-bold">Map Builder</h1>
        </div>

        {/* Size Controls */}
        <div className="mb-6 space-y-3 p-4 bg-slate-50 rounded-xl border border-slate-200">
          <label className="text-xs font-bold text-slate-500 uppercase">Grid Size</label>
          <div className="flex gap-2">
            <div className="flex-1">
                <span className="text-xs text-slate-400 block mb-1">Width</span>
                <input type="number" value={width} onChange={e => setWidth(parseInt(e.target.value)||8)} className="w-full p-2 border rounded font-mono" min={6} max={16} />
            </div>
            <div className="flex-1">
                <span className="text-xs text-slate-400 block mb-1">Height</span>
                <input type="number" value={height} onChange={e => setHeight(parseInt(e.target.value)||8)} className="w-full p-2 border rounded font-mono" min={6} max={16} />
            </div>
          </div>
          <button onClick={handleResize} className="w-full py-2 bg-slate-200 hover:bg-slate-300 rounded text-slate-700 font-bold text-xs transition-colors">
            Reset / Resize Grid
          </button>
        </div>

        {/* Tools */}
        <div className="mb-6">
          <label className="text-xs font-bold text-slate-500 uppercase mb-2 block">Tools</label>
          <div className="grid grid-cols-2 gap-2 mb-2">
              {/* Core Tools */}
              <button 
                  onClick={() => setSelectedTool('p1_core')}
                  className={`p-3 rounded-lg border flex flex-col items-center justify-center gap-1 transition-all ${selectedTool === 'p1_core' ? 'bg-cyan-600 text-white border-cyan-700 ring-2 ring-cyan-200' : 'bg-white text-cyan-600 hover:bg-cyan-50'}`}
              >
                  <Zap className="w-5 h-5" />
                  <span className="text-[10px] font-bold">Move P1 Core</span>
              </button>
              <button 
                  onClick={() => setSelectedTool('p2_core')}
                  className={`p-3 rounded-lg border flex flex-col items-center justify-center gap-1 transition-all ${selectedTool === 'p2_core' ? 'bg-rose-600 text-white border-rose-700 ring-2 ring-rose-200' : 'bg-white text-rose-600 hover:bg-rose-50'}`}
              >
                  <Target className="w-5 h-5" />
                  <span className="text-[10px] font-bold">Move P2 Core</span>
              </button>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <button 
                onClick={() => setSelectedTool('wall')}
                className={`p-3 rounded-lg border flex flex-col items-center justify-center gap-1 transition-all ${selectedTool === 'wall' ? 'bg-slate-800 text-white border-slate-800 ring-2 ring-slate-300' : 'bg-white text-slate-600 hover:bg-slate-50'}`}
            >
                <Box className="w-5 h-5" />
                <span className="text-[10px] font-bold">Obstacle</span>
            </button>
            <button 
                onClick={() => setSelectedTool('hole')}
                className={`p-3 rounded-lg border flex flex-col items-center justify-center gap-1 transition-all ${selectedTool === 'hole' ? 'bg-slate-800 text-white border-slate-800 ring-2 ring-slate-300' : 'bg-white text-slate-600 hover:bg-slate-50'}`}
            >
                <BoxSelect className="w-5 h-5" />
                <span className="text-[10px] font-bold">Hole</span>
            </button>
            <button 
                onClick={() => setSelectedTool('floor')}
                className={`p-3 rounded-lg border flex flex-col items-center justify-center gap-1 transition-all ${selectedTool === 'floor' ? 'bg-slate-800 text-white border-slate-800 ring-2 ring-slate-300' : 'bg-white text-slate-600 hover:bg-slate-50'}`}
            >
                <Eraser className="w-5 h-5" />
                <span className="text-[10px] font-bold">Eraser</span>
            </button>
          </div>
        </div>

        {/* Save */}
        <div className="mt-auto pt-4 border-t border-slate-200">
          <label className="text-xs font-bold text-slate-500 uppercase block mb-2">Save Map</label>
          <input 
            type="text" 
            placeholder="Map Name..." 
            value={mapName}
            onChange={e => setMapName(e.target.value)}
            className="w-full p-2 border border-slate-300 rounded mb-2 text-sm"
          />
          <button onClick={saveMap} className="w-full py-3 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg font-bold flex items-center justify-center gap-2 shadow-lg transition-transform active:scale-95">
            <Save className="w-4 h-4" /> Save Forever
          </button>
        </div>
      </div>

      {/* Main Area */}
      <div className="flex-1 relative border-[16px] border-slate-200/50">
          {notification && (
              <div className="absolute top-4 left-1/2 -translate-x-1/2 z-50 bg-emerald-600 text-white px-6 py-2 rounded-full font-bold shadow-xl animate-bounce">
                  {notification}
              </div>
          )}

          <Board 
            tiles={tiles}
            width={width}
            height={height}
            placedUnits={[]} // No units in editor
            players={[]} // Dummy players
            currentPlayer={undefined}
            mode="1v1"
            selectedUnitType={null}
            onTileClick={handleTileClick}
            onUnitRemove={() => {}}
            isReadOnly={false}
            // Editor specific visualization
            isBattlePhase={false}
            isEditor={true}
            customCores={{ p1: p1Core, p2: p2Core }}
            theme="FOREST"
          />
          
          {/* Saved Maps Overlay */}
          <div className="absolute top-4 right-4 w-64 bg-white/90 backdrop-blur rounded-xl shadow-xl border border-slate-200 p-4 max-h-[calc(100vh-2rem)] overflow-y-auto">
             <h3 className="font-bold text-slate-700 mb-3 text-sm">Saved Maps</h3>
             <div className="space-y-2">
                 {savedMaps.length === 0 && <div className="text-xs text-slate-400 italic">No saved maps yet.</div>}
                 {savedMaps.map(m => (
                     <div key={m.id} className="group flex items-center justify-between p-2 bg-slate-50 border border-slate-200 rounded hover:border-emerald-300 transition-colors">
                         <div className="cursor-pointer flex-1" onClick={() => loadMap(m)}>
                             <div className="font-bold text-xs text-slate-700">{m.name}</div>
                             <div className="text-[10px] text-slate-400">{m.width}x{m.height} • {new Date(m.createdAt).toLocaleDateString()}</div>
                         </div>
                         <button onClick={() => deleteMap(m.id)} className="p-1 text-slate-400 hover:text-red-500 opacity-0 group-hover:opacity-100 transition-opacity">
                             <Trash2 className="w-3 h-3" />
                         </button>
                     </div>
                 ))}
             </div>
          </div>
      </div>
    </div>
  );
};

export default MapEditor;