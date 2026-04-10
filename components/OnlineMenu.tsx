
import React, { useState } from 'react';
import { Wifi, Users, LogIn, Plus } from 'lucide-react';

interface OnlineMenuProps {
    onCreateLobby: () => void;
    onJoinLobby: () => void;
    onBack: () => void;
}

const OnlineMenu: React.FC<OnlineMenuProps> = ({ onCreateLobby, onJoinLobby, onBack }) => {
    return (
        <div className="min-h-screen flex items-center justify-center bg-slate-100 p-4">
            <div className="bg-white border border-slate-200 p-8 rounded-2xl shadow-xl max-w-md w-full">
                <div className="flex items-center gap-3 mb-6 text-emerald-600">
                    <Wifi className="w-8 h-8" />
                    <h1 className="text-3xl font-bold tracking-tight text-slate-800">Online Play</h1>
                </div>

                <div className="space-y-4">
                    <button
                        onClick={onCreateLobby}
                        className="w-full bg-emerald-600 hover:bg-emerald-500 text-white font-bold py-6 rounded-xl shadow-lg shadow-emerald-200 transform transition active:scale-95 flex items-center justify-center gap-3"
                    >
                        <Plus className="w-6 h-6" />
                        <span className="text-lg">Create Lobby</span>
                    </button>

                    <button
                        onClick={onJoinLobby}
                        className="w-full bg-blue-600 hover:bg-blue-500 text-white font-bold py-6 rounded-xl shadow-lg shadow-blue-200 transform transition active:scale-95 flex items-center justify-center gap-3"
                    >
                        <LogIn className="w-6 h-6" />
                        <span className="text-lg">Join Lobby</span>
                    </button>

                    <button
                        onClick={onBack}
                        className="w-full bg-slate-200 hover:bg-slate-300 text-slate-700 font-bold py-4 rounded-xl transform transition active:scale-95"
                    >
                        Back
                    </button>
                </div>
            </div>
        </div>
    );
};

export default OnlineMenu;



