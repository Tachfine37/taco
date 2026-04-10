
import React, { useState } from 'react';
import { Link2, Copy, Check, ArrowLeft } from 'lucide-react';

interface JoinLobbyProps {
    onJoin: (roomCode: string) => void;
    onBack: () => void;
}

const JoinLobby: React.FC<JoinLobbyProps> = ({ onJoin, onBack }) => {
    const [input, setInput] = useState('');
    const [error, setError] = useState('');

    const extractRoomCode = (input: string): string => {
        // If it's a full URL, extract the room code from it
        const urlMatch = input.match(/room[=/]([a-zA-Z0-9-_]+)/i);
        if (urlMatch) {
            return urlMatch[1].toUpperCase(); // Normalize to uppercase
        }
        // Otherwise, assume it's just the room code - normalize to uppercase
        return input.trim().toUpperCase();
    };

    const handleJoin = () => {
        const roomCode = extractRoomCode(input);
        if (!roomCode) {
            setError('Please enter a valid room code or link');
            return;
        }
        setError('');
        onJoin(roomCode);
    };

    return (
        <div className="min-h-screen flex items-center justify-center bg-slate-100 p-4">
            <div className="bg-white border border-slate-200 p-8 rounded-2xl shadow-xl max-w-md w-full">
                <div className="flex items-center gap-3 mb-6 text-blue-600">
                    <Link2 className="w-8 h-8" />
                    <h1 className="text-3xl font-bold tracking-tight text-slate-800">Join Lobby</h1>
                </div>

                <div className="space-y-6">
                    <div>
                        <label className="block text-slate-500 text-sm font-bold mb-3 uppercase tracking-wider">
                            Room Code or Link
                        </label>
                        <input
                            type="text"
                            placeholder="Paste room code or full link..."
                            value={input}
                            onChange={(e) => {
                                setInput(e.target.value);
                                setError('');
                            }}
                            className="w-full bg-slate-50 border border-slate-300 rounded-lg p-4 text-slate-900 focus:ring-2 focus:ring-blue-500 outline-none font-mono text-sm"
                        />
                        {error && (
                            <p className="mt-2 text-red-500 text-sm font-bold">{error}</p>
                        )}
                        <p className="mt-2 text-slate-400 text-xs">
                            You can paste either the full lobby link or just the room code
                        </p>
                    </div>

                    <button
                        onClick={handleJoin}
                        disabled={!input.trim()}
                        className="w-full bg-blue-600 hover:bg-blue-500 disabled:bg-slate-300 disabled:cursor-not-allowed text-white font-bold py-4 rounded-xl shadow-lg transform transition active:scale-95 flex items-center justify-center gap-2"
                    >
                        Join Lobby
                    </button>

                    <button
                        onClick={onBack}
                        className="w-full bg-slate-200 hover:bg-slate-300 text-slate-700 font-bold py-3 rounded-xl transform transition active:scale-95 flex items-center justify-center gap-2"
                    >
                        <ArrowLeft className="w-4 h-4" />
                        Back
                    </button>
                </div>
            </div>
        </div>
    );
};

export default JoinLobby;

