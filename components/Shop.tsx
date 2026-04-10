
import React, { useState, useEffect } from 'react';
import { UnitType } from '../types';
import { UNIT_DATA } from '../constants';
import { Coins, ShoppingCart, Minus, Plus, Package } from 'lucide-react';

interface ShopProps {
  playerGold: number;
  onPurchase: (units: UnitType[]) => void;
  disabled: boolean;
}

const Shop: React.FC<ShopProps> = ({ playerGold, onPurchase, disabled }) => {
  const [cart, setCart] = useState<Record<string, number>>({});
  const [hoveredUnit, setHoveredUnit] = useState<UnitType | null>(null);

  useEffect(() => {
    setCart({});
  }, [disabled, playerGold]); // Reset cart when disabled state or player gold changes (player switch)

  const getCartCost = () => {
    return (Object.keys(cart) as UnitType[]).reduce((total, type) => {
      return total + (UNIT_DATA[type].cost * (cart[type] || 0));
    }, 0);
  };

  const updateCart = (type: UnitType, delta: number) => {
    setCart(prev => {
      const current = prev[type] || 0;
      const next = Math.max(0, current + delta);
      if (next === 0) {
        const { [type]: _, ...rest } = prev;
        return rest;
      }
      return { ...prev, [type]: next };
    });
  };

  const loadPreset = () => {
      // Preset: 3 Archers, 1 Assassin, 1 Knight, 1 Support
      const preset: Record<string, number> = {
          'Archer': 3,
          'Assassin': 1,
          'Knight': 1,
          'Support': 1
      };
      
      let cost = 0;
      (Object.keys(preset) as UnitType[]).forEach(t => {
          cost += UNIT_DATA[t].cost * preset[t];
      });

      if (cost <= playerGold) {
          setCart(preset);
      } else {
          setCart({});
      }
  };

  const cartCost = getCartCost();
  const remainingGold = playerGold - cartCost;
  const cartItemCount = (Object.values(cart) as number[]).reduce((a, b) => a + b, 0);

  const handleConfirm = () => {
    const unitsToBuy: UnitType[] = [];
    (Object.keys(cart) as UnitType[]).forEach(type => {
      const count = cart[type] || 0;
      for (let i = 0; i < count; i++) {
        unitsToBuy.push(type);
      }
    });
    onPurchase(unitsToBuy);
    setCart({});
  };

  return (
    <div className="bg-white border border-slate-200 p-4 rounded-xl shadow-sm h-full flex flex-col relative">
      {/* Header */}
      <div className="flex flex-col gap-2 mb-4 pb-4 border-b border-slate-200">
        <div className="flex items-center justify-between">
            <h2 className="text-xl font-bold text-slate-800 flex items-center gap-2">
                <ShoppingCart className="w-5 h-5 text-emerald-600" />
                Unit Shop
            </h2>
            <div className="flex items-center gap-1 text-amber-600 font-mono text-lg bg-amber-50 px-3 py-1 rounded-full border border-amber-200">
                <Coins className="w-4 h-4" />
                <span>{playerGold}</span>
            </div>
        </div>
        
        {/* Cart Summary */}
        <div className={`text-sm flex justify-between px-2 py-1 rounded ${cartItemCount > 0 ? 'bg-emerald-50 text-emerald-700' : 'text-slate-400'}`}>
            <span>Cart Total:</span>
            <span className={remainingGold < 0 ? 'text-red-500 font-bold' : 'font-mono font-bold'}>
                {cartCost}g
            </span>
        </div>
      </div>

      {/* Preset Button */}
      <button 
        onClick={loadPreset}
        disabled={disabled || remainingGold < 20} 
        className="mb-3 w-full py-2 bg-slate-100 hover:bg-slate-200 text-slate-600 text-xs font-bold rounded-lg border border-slate-200 flex items-center justify-center gap-2 transition-colors"
      >
        <Package className="w-4 h-4" />
        Load Standard Loadout (20g)
      </button>

      {/* Unit List */}
      <div className="flex-1 overflow-y-auto space-y-3 pr-1 custom-scrollbar relative">
        {(Object.keys(UNIT_DATA) as UnitType[])
          .filter(type => type !== 'Commander')
          .map((type) => {
          const stats = UNIT_DATA[type];
          const inCart = cart[type] || 0;
          const currentCost = stats.cost;
          const canAfford = remainingGold >= currentCost;

          return (
            <div
              key={type}
              onMouseEnter={() => setHoveredUnit(type)}
              onMouseLeave={() => setHoveredUnit(null)}
              className={`p-3 rounded-lg border transition-all ${
                inCart > 0 
                  ? 'border-emerald-300 bg-emerald-50' 
                  : 'border-slate-200 bg-slate-50'
              } ${disabled ? 'opacity-50 pointer-events-none' : ''}`}
            >
              <div className="flex items-center gap-3 mb-2">
                <div className={`w-8 h-8 rounded flex items-center justify-center text-lg shadow-sm ${stats.color} text-white font-bold`}>
                  {stats.icon}
                </div>
                <div className="flex-1">
                  <div className="flex justify-between items-center">
                    <span className="font-bold text-slate-800">{type}</span>
                    <span className="text-amber-600 text-sm font-mono font-bold">{stats.cost}g</span>
                  </div>
                  <p className="text-[10px] text-slate-500 leading-tight">{stats.description}</p>
                </div>
              </div>

              {/* Controls */}
              <div className="flex items-center justify-between bg-white rounded-lg p-1 border border-slate-200">
                <button 
                    onClick={() => updateCart(type, -1)}
                    disabled={inCart === 0}
                    className="p-1 hover:bg-slate-100 rounded text-slate-400 hover:text-slate-800 disabled:opacity-30 transition-colors"
                >
                    <Minus className="w-4 h-4" />
                </button>
                <span className={`font-mono font-bold w-6 text-center ${inCart > 0 ? 'text-slate-900' : 'text-slate-400'}`}>
                    {inCart}
                </span>
                <button 
                    onClick={() => updateCart(type, 1)}
                    disabled={!canAfford}
                    className="p-1 hover:bg-emerald-100 rounded text-slate-400 hover:text-emerald-700 disabled:opacity-30 transition-colors"
                >
                    <Plus className="w-4 h-4" />
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Footer / Confirm */}
      <div className="mt-4 pt-3 border-t border-slate-200">
         <button
            onClick={handleConfirm}
            disabled={disabled || cartItemCount === 0 || remainingGold < 0}
            className={`
                w-full py-3 rounded-xl font-bold flex items-center justify-center gap-2 transition-all
                ${cartItemCount > 0 && remainingGold >= 0
                    ? 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-lg shadow-emerald-200 transform active:scale-95'
                    : 'bg-slate-200 text-slate-400 cursor-not-allowed'
                }
            `}
         >
            {cartItemCount > 0 ? 'Confirm Purchase' : 'Select Units'}
         </button>
         {cartItemCount > 0 && (
             <div className="text-center mt-2 text-xs text-slate-500">
                Remaining after buy: <span className="text-amber-600 font-bold">{remainingGold}g</span>
             </div>
         )}
      </div>

      {/* Hover Tooltip Overlay */}
      {hoveredUnit && (
          <div className="absolute left-full top-0 ml-4 w-72 bg-slate-900 text-white p-4 rounded-xl shadow-2xl z-50 pointer-events-none border border-slate-700">
              <div className="flex items-center gap-2 mb-2 border-b border-slate-700 pb-2">
                  <span className="text-2xl">{UNIT_DATA[hoveredUnit].icon}</span>
                  <div>
                      <h3 className="font-bold text-emerald-400">{hoveredUnit}</h3>
                      <span className="text-xs text-slate-400 uppercase font-bold">{UNIT_DATA[hoveredUnit].role}</span>
                  </div>
              </div>
              
              <div className="space-y-2">
                {UNIT_DATA[hoveredUnit].abilities.map((ability, idx) => (
                  <div key={idx} className="bg-slate-800 rounded p-2">
                    <div className="flex justify-between items-center mb-1">
                      <span className="text-amber-400 font-bold text-sm">{ability.name}</span>
                      <div className="flex gap-2 text-[10px] font-mono">
                         <span className="text-blue-300">AP:{ability.apCost}</span>
                         <span className="text-red-300">CD:{ability.cooldown}</span>
                      </div>
                    </div>
                    <p className="text-xs text-slate-300 leading-snug">{ability.description}</p>
                  </div>
                ))}
              </div>
          </div>
      )}
    </div>
  );
};

export default Shop;
