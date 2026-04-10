
import React, { useEffect, useRef, useState } from 'react';
import { LogEntry, LogStyle } from '../types';
import { ScrollText, ChevronDown, ChevronUp, Minimize2 } from 'lucide-react';

interface TurnHistoryPanelProps {
  logs: LogEntry[];
  isVisible: boolean;
  onToggle: () => void;
}

const TurnHistoryPanel: React.FC<TurnHistoryPanelProps> = ({ logs, isVisible, onToggle }) => {
  const scrollRef = useRef<HTMLDivElement>(null);

  // Auto-scroll to bottom when logs change
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [logs, isVisible]);

  const getStyleClass = (style?: LogStyle) => {
    switch (style) {
      case 'p1': return 'text-cyan-600 font-bold';
      case 'p2': return 'text-rose-600 font-bold';
      case 'unit': return 'text-slate-800 font-bold';
      case 'ability': return 'text-purple-600 font-bold';
      case 'damage': return 'text-orange-500 font-bold';
      case 'heal': return 'text-emerald-600 font-bold';
      case 'kill': return 'text-amber-500 font-bold';
      default: return 'text-slate-600';
    }
  };

  return (
    <div className="flex flex-col h-full bg-white border-r border-slate-200 shadow-sm relative z-20 w-80 shrink-0">
      {/* Header */}
      <div className="p-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
        <div 
          onClick={onToggle}
          className="flex items-center gap-2 cursor-pointer hover:opacity-80 transition-opacity flex-1"
        >
          <ScrollText className="w-5 h-5 text-slate-500" />
          <h3 className="font-bold text-slate-700">Turn History</h3>
        </div>
        <div className="flex items-center gap-2">
          {isVisible && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                onToggle();
              }}
              className="p-1.5 text-slate-400 hover:text-slate-600 hover:bg-slate-200 rounded transition-colors"
              title="Minimize"
            >
              <Minimize2 className="w-4 h-4" />
            </button>
          )}
          <button
            onClick={(e) => {
              e.stopPropagation();
              onToggle();
            }}
            className="p-1.5 text-slate-400 hover:text-slate-600 hover:bg-slate-200 rounded transition-colors"
            title={isVisible ? "Hide" : "Show"}
          >
            {isVisible ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* Log Content */}
      {isVisible ? (
        <div 
          ref={scrollRef} 
          className="flex-1 overflow-y-auto p-4 space-y-3 custom-scrollbar bg-white"
        >
          {logs.length === 0 && (
            <div className="text-center text-slate-400 text-xs italic mt-4">
              Battle logs will appear here...
            </div>
          )}
          
          {logs.map((log) => (
            <div key={log.id} className="text-xs leading-relaxed border-l-2 border-slate-200 pl-3 py-1 animate-in fade-in slide-in-from-left-2 duration-300">
              <span className="text-[10px] text-slate-400 font-mono block mb-0.5">Turn {log.turn}</span>
              <div>
                {log.segments.map((seg, i) => (
                  <span key={i} className={getStyleClass(seg.style)}>
                    {seg.text}
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="flex-1 flex items-center justify-center bg-slate-50">
           <span className="text-xs text-slate-400 rotate-90 whitespace-nowrap">History Hidden</span>
        </div>
      )}
    </div>
  );
};

export default TurnHistoryPanel;
