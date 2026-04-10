import React from 'react';
import { PlacedUnit, Player } from '../types';
import { UNIT_DATA } from '../constants';
import { Users } from 'lucide-react';

interface UnitsAlivePanelProps {
   units: PlacedUnit[];
   players: Player[];
   currentPlayerId: number;
   onHoverUnit: (unitId: string | null) => void;
   onSelectUnit: (unit: PlacedUnit) => void;
}

const UnitsAlivePanel: React.FC<UnitsAlivePanelProps> = ({
   units,
   players,
   onHoverUnit,
   onSelectUnit,
}) => {
   // Group units by owner
   const teams = players.map(player => {
      const playerUnits = units.filter(u => u.ownerId === player.id);
      return { player, units: playerUnits };
   }).filter(t => t.units.length > 0);

   if (teams.length === 0) return null;

   return (
      <div className="absolute top-20 right-4 z-40 flex flex-col gap-2 pointer-events-auto">
         {teams.map(({ player, units }) => (
            <div key={player.id} className="bg-slate-900/90 border-l-4 border-slate-700 shadow-lg rounded-r-lg overflow-hidden w-48 transition-all hover:w-56 group">
               <div className={`p-2 flex justify-between items-center ${player.id === 0 ? 'border-l-blue-500' : 'border-l-red-500'}`} style={{ borderLeftWidth: '4px' }}>
                  <span className="font-bold text-white text-xs uppercase tracking-wider">{player.name}</span>
                  <span className="bg-slate-800 text-white text-[10px] px-1.5 py-0.5 rounded font-mono">{units.length}</span>
               </div>

               {/* Unit Icons Grid */}
               <div className="bg-slate-800/50 p-2 grid grid-cols-5 gap-1">
                  {units.map(unit => {
                     const hpPct = unit.currentHp / unit.maxHp;
                     return (
                        <div
                           key={unit.id}
                           onMouseEnter={() => onHoverUnit(unit.id)}
                           onMouseLeave={() => onHoverUnit(null)}
                           onClick={() => onSelectUnit(unit)}
                           className="relative w-7 h-7 bg-slate-700 rounded border border-slate-600 hover:border-white cursor-pointer flex items-center justify-center text-sm"
                        >
                           {UNIT_DATA[unit.type].icon}
                           {/* Tiny HP Bar */}
                           <div className="absolute bottom-0 left-0 right-0 h-1 bg-slate-900">
                              <div
                                 className={`h-full ${hpPct < 0.3 ? 'bg-red-500' : 'bg-green-500'}`}
                                 style={{ width: `${hpPct * 100}%` }}
                              />
                           </div>
                        </div>
                     );
                  })}
               </div>
            </div>
         ))}
      </div>
   );
};

export default UnitsAlivePanel;
