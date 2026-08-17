import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
// eslint-disable-next-line no-unused-vars
import { motion, AnimatePresence } from 'framer-motion';
import { Plug, Send, UploadCloud, Copy, CheckCircle, X, Loader2, Clock, AlertTriangle, FileCheck2, Users, User } from 'lucide-react';

import Peer from 'peerjs';

// ─── PeerJS Connect Page (Group Chat) ─────────────────────────────────────────
// Creator (Hub) uses a numeric PIN and accepts multiple joiners.
// Joiners (Spokes) connect to Creator. Creator relays all messages and files.
// ─────────────────────────────────────────────────────────────────────────────

const MAX_CHUNK = 16 * 1024; // 16 KB (CRITICAL: Safely fits inside WebRTC limits)
const SESSION_TIMEOUT = 10 * 60 * 1000; // 10 minutes
const PIN_LENGTH = 6;
const MAX_PARTICIPANTS = 20;
const MAX_P2P_FILE_SIZE = 250 * 1024 * 1024;
const MAX_TEXT_LENGTH = 5000;
const MAX_NAME_LENGTH = 40;
const MAX_FILENAME_LENGTH = 120;

/** Generate a random numeric PIN string. */
function genPin() {
    const bytes = crypto.getRandomValues(new Uint8Array(PIN_LENGTH));
    return Array.from(bytes).map((b) => String(b % 10)).join('');
}

function cleanDisplayName(value) {
    return String(value || 'Guest').trim().slice(0, MAX_NAME_LENGTH) || 'Guest';
}

function cleanFilename(value) {
    const cleaned = String(value || 'ShareMate_File')
        .trim()
        .split('')
        .map((char) => {
            const code = char.charCodeAt(0);
            return code < 32 || '<>:"/\\|?*'.includes(char) ? '_' : char;
        })
        .join('');
    return cleaned.slice(0, MAX_FILENAME_LENGTH) || 'ShareMate_File';
}

// ─── Native WebRTC Binary ───────────────────────────────────────────────────────

export default function Connect() {
    const [searchParams] = useSearchParams();
    const [mode, setMode] = useState(null); // null | 'create' | 'join'
    const [myPin, setMyPin] = useState('');
    const [myName, setMyName] = useState('Guest_' + Math.floor(100 + Math.random() * 900));
    const [joinPin, setJoinPin] = useState('');
    const [messages, setMessages] = useState([]);
    const [connected, setConnected] = useState(false);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');
    const [text, setText] = useState('');
    const [copied, setCopied] = useState(false);
    const [isCreator, setIsCreator] = useState(false);
    const [participantCount, setParticipantCount] = useState(1);

    // Transfer progress
    const [uploadProgress, setUploadProgress] = useState(0);
    const [downloadProgress, setDownloadProgress] = useState(0);
    const [uploadingFile, setUploadingFile] = useState('');
    const [downloadingFile, setDownloadingFile] = useState('');
    const [isUploading, setIsUploading] = useState(false);
    const [isDownloading, setIsDownloading] = useState(false);

    // Session timer
    const [timeoutMins, setTimeoutMins] = useState(10);
    const [copiedMsgIndex, setCopiedMsgIndex] = useState(null);
    const [timeLeft, setTimeLeft] = useState(10 * 60 * 1000);
    const sessionStartRef = useRef(null);
    const timerIntervalRef = useRef(null);

    // Refs
    const peerRef = useRef(null);
    const connsRef = useRef(new Map()); 
    const chatEndRef = useRef(null);
    const fileInputRef = useRef(null);
    const pendingFiles = useRef({});
    const sentMsgIds = useRef(new Set());
    const connectionSetupDone = useRef(new Set()); 

    // Names Ref management
    const namesRefLocal = useRef(new Map());

    useEffect(() => { chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }, [messages]);
    useEffect(() => {
        document.title = connected ? `Live Session (${participantCount}) — ShareMate` : "Live Connect — P2P Group Share | ShareMate";
    }, [connected, participantCount]);
    useEffect(() => () => {
        clearInterval(timerIntervalRef.current);
        peerRef.current?.destroy();
    }, []);

    // ── Session timer ──────────────────────────────────────────────────────────
    const startSessionTimer = useCallback((customTimeoutMs = 10 * 60 * 1000) => {
        if (sessionStartRef.current) return; 
        sessionStartRef.current = Date.now();
        clearInterval(timerIntervalRef.current);
        timerIntervalRef.current = setInterval(() => {
            const remaining = customTimeoutMs - (Date.now() - sessionStartRef.current);
            setTimeLeft(remaining);
            if (remaining <= 0) { clearInterval(timerIntervalRef.current); handleSessionExpired(); }
        }, 1000);
    }, []);

    const broadcastToAll = useCallback((data, excludeConnId = null) => {
        for (const [id, c] of connsRef.current.entries()) {
            if (id !== excludeConnId && c.open) {
                try { c.send(data); } catch { /* closed peer */ }
            }
        }
    }, []);

    const handleSessionExpired = () => {
        broadcastToAll({ type: 'session-expired' });
        for (const c of connsRef.current.values()) { c.close(); }
        connsRef.current.clear();
        peerRef.current?.destroy();
        peerRef.current = null;
        setConnected(false);
        addMsg({ type: 'system', content: '⏰ Session expired.' });
        setTimeout(fullReset, 4000);
    };

    const fullReset = () => {
        clearInterval(timerIntervalRef.current);
        sessionStartRef.current = null;
        pendingFiles.current = {};
        sentMsgIds.current = new Set();
        connectionSetupDone.current = new Set();
        connsRef.current.clear();
        namesRefLocal.current.clear();

        setConnected(false); setMyPin(''); setJoinPin(''); setMessages([]);
        setMode(null); setIsCreator(false); setTimeLeft(timeoutMins * 60 * 1000);
        setUploadProgress(0); setDownloadProgress(0);
        setIsUploading(false); setIsDownloading(false);
        setUploadingFile(''); setDownloadingFile('');
        setText(''); setError(''); setLoading(false);
        setParticipantCount(1);
    };

    const addMsg = (msg) => setMessages(prev => [...prev, msg]);

    const formatTime = (ms) => {
        if (ms <= 0) return '0:00';
        const s = Math.floor(ms / 1000);
        return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    };

    // ── Connection setup ───────────────────────────────────────────────────────
    const setupConnection = useCallback((conn, isHost) => {
        if (connectionSetupDone.current.has(conn.peer)) return;
        connectionSetupDone.current.add(conn.peer);

        conn.on('open', () => {
            connsRef.current.set(conn.peer, conn);
            setConnected(true);
            setLoading(false);
            
            const customTimeoutMs = timeoutMins * 60 * 1000;
            startSessionTimer(customTimeoutMs);

            if (isHost) {
                const newCount = connsRef.current.size + 1;
                const activeTimeLeft = customTimeoutMs - (Date.now() - sessionStartRef.current);
                setParticipantCount(newCount);
                broadcastToAll({ type: 'metadata', count: newCount, timeLeft: activeTimeLeft, totalTime: customTimeoutMs });
            } else {
                addMsg({ type: 'system', content: '🟢 Connected to room!' });
                setTimeout(() => {
                    try { conn.send({ type: 'user-joined', senderName: cleanDisplayName(myName) }); } catch { /* closed peer */ }
                }, 100);
            }
        });

        conn.on('data', (data) => {
            if (isHost) {
                broadcastToAll(data, conn.peer);
            }

            switch (data.type) {
                case 'user-joined': {
                    const senderName = cleanDisplayName(data.senderName);
                    namesRefLocal.current.set(conn.peer, senderName);
                    if (isHost) {
                        if (connsRef.current.size + 1 > MAX_PARTICIPANTS) {
                            try { conn.send({ type: 'room-closed' }); } catch { /* closed peer */ }
                            conn.close();
                            break;
                        }
                        const newCount = connsRef.current.size + 1;
                        const customTimeoutMs = timeoutMins * 60 * 1000;
                        const activeTimeLeft = customTimeoutMs - (Date.now() - sessionStartRef.current);
                        setParticipantCount(newCount);
                        addMsg({ type: 'system', content: `🟢 ${data.senderName} joined.` });
                        broadcastToAll({ type: 'system', content: `🟢 ${data.senderName} joined.` });
                        broadcastToAll({ type: 'metadata', count: newCount, timeLeft: activeTimeLeft, totalTime: customTimeoutMs });
                    } else {
                        addMsg({ type: 'system', content: `🟢 ${data.senderName} joined.` });
                    }
                    break;
                }
                case 'system': {
                    addMsg({ type: 'system', content: String(data.content || '').slice(0, MAX_TEXT_LENGTH) });
                    break;
                }
                case 'metadata': {
                    if (data.count) setParticipantCount(data.count);
                    if (data.timeLeft !== undefined && !isHost) {
                        setTimeLeft(data.timeLeft);
                        if (!sessionStartRef.current) {
                            sessionStartRef.current = Date.now();
                            clearInterval(timerIntervalRef.current);
                            timerIntervalRef.current = setInterval(() => {
                                const remaining = data.timeLeft - (Date.now() - sessionStartRef.current);
                                setTimeLeft(remaining);
                                if (remaining <= 0) { clearInterval(timerIntervalRef.current); handleSessionExpired(); }
                            }, 1000);
                        }
                    }
                    break;
                }
                case 'text': {
                    if (data.id && sentMsgIds.current.has(data.id)) break;
                    addMsg({ type: 'text', content: String(data.content || '').slice(0, MAX_TEXT_LENGTH), from: 'them', senderName: cleanDisplayName(data.senderName) });
                    break;
                }
                case 'file-meta': {
                    const size = Number(data.size);
                    if (!data.id || !Number.isFinite(size) || size <= 0 || size > MAX_P2P_FILE_SIZE) {
                        addMsg({ type: 'system', content: 'Rejected an unsafe P2P file transfer.' });
                        break;
                    }
                    const safeName = cleanFilename(data.name);
                    pendingFiles.current[data.id] = { name: safeName, fileType: String(data.fileType || 'application/octet-stream').slice(0, 100), size, chunks: [], received: 0 };
                    if (!data.senderId || !sentMsgIds.current.has(data.senderId)) {
                        setDownloadingFile(safeName);
                        setIsDownloading(true);
                        setDownloadProgress(0);
                        addMsg({ type: 'system', content: `📥 Receiving "${data.name}" from ${data.senderName || 'someone'}…` });
                    }
                    break;
                }
                case 'file-chunk': {
                    const f = pendingFiles.current[data.id];
                    if (!f) break;

                    let chunkData = data.chunk;
                    // Defensively handle implicit Buffer conversion
                    if (chunkData && chunkData.type === 'Buffer' && Array.isArray(chunkData.data)) {
                        chunkData = new Uint8Array(chunkData.data).buffer;
                    } else if (chunkData instanceof Uint8Array) {
                        chunkData = chunkData.buffer;
                    }

                    const chunkSize = chunkData?.byteLength || chunkData?.length || 0;
                    if (!Number.isFinite(chunkSize) || chunkSize <= 0 || chunkSize > MAX_CHUNK || f.received + chunkSize > f.size + MAX_CHUNK) {
                        delete pendingFiles.current[data.id];
                        addMsg({ type: 'system', content: 'Rejected an unsafe P2P file chunk.' });
                        break;
                    }

                    f.chunks[data.index] = chunkData;
                    f.received += chunkSize;

                    if (!data.senderId || !sentMsgIds.current.has(data.senderId)) {
                        setDownloadProgress(Math.min(100, Math.floor((f.received / f.size) * 100)));
                    }

                    // CRITICAL FIX: Assemble the file strictly when all bytes arrive! (No Race Conditions)
                    if (f.received >= f.size) {
                        if (!data.senderId || !sentMsgIds.current.has(data.senderId)) {
                            const validChunks = f.chunks.filter(c => c !== undefined);
                            const blob = new Blob(validChunks, { type: f.fileType || 'application/octet-stream' });
                            const url = URL.createObjectURL(blob);
                            addMsg({ type: 'file', name: f.name, url, from: 'them', senderName: data.senderName });
                            setIsDownloading(false); setDownloadProgress(0); setDownloadingFile('');
                        }
                        delete pendingFiles.current[data.id]; // Clean up memory
                    }
                    break;
                }
                case 'session-expired':
                case 'room-closed': {
                    addMsg({ type: 'system', content: '❌ The room has been closed.' });
                    conn.close();
                    if (!isHost) {
                        peerRef.current?.destroy();
                        peerRef.current = null;
                        setConnected(false);
                        clearInterval(timerIntervalRef.current);
                        setTimeout(fullReset, 3000);
                    }
                    break;
                }
                default: break;
            }
        });

        conn.on('close', () => {
            const leaverName = namesRefLocal.current.get(conn.peer) || 'A user';
            connsRef.current.delete(conn.peer);
            connectionSetupDone.current.delete(conn.peer);
            namesRefLocal.current.delete(conn.peer);

            if (isHost) {
                const newCount = connsRef.current.size + 1;
                const customTimeoutMs = timeoutMins * 60 * 1000;
                const activeTimeLeft = customTimeoutMs - (Date.now() - sessionStartRef.current);
                setParticipantCount(newCount);
                addMsg({ type: 'system', content: `🔴 ${leaverName} left.` });
                broadcastToAll({ type: 'metadata', count: newCount, timeLeft: activeTimeLeft, totalTime: customTimeoutMs });
                broadcastToAll({ type: 'system', content: `🔴 ${leaverName} left.` });
            } else {
                setConnected(false);
                clearInterval(timerIntervalRef.current);
                addMsg({ type: 'system', content: '🔴 Disconnected from room.' });
            }
        });

        conn.on('error', (err) => {
            if (!isHost) {
                setError(`Connection error: ${err.message}`);
                setConnected(false);
            }
        });
    }, [broadcastToAll, startSessionTimer, myName]);

    // ── PeerJS factory ─────────────────────────────────────────────────────────
    function createPeer(peerId, onOpen, isHost) {
        if (peerRef.current && !peerRef.current.destroyed) peerRef.current.destroy();
        connectionSetupDone.current = new Set();

        const peer = new Peer(peerId, {
            host: '0.peerjs.com',
            secure: true,
            port: 443,
            path: '/',
            debug: 0,
            config: {
                iceServers: [
                    { urls: 'stun:stun.l.google.com:19302' },
                    { urls: 'stun:stun1.l.google.com:19302' },
                    { urls: 'stun:stun2.l.google.com:19302' },
                    { urls: 'stun:global.stun.twilio.com:3478' },
                    {
                        urls: 'turn:openrelay.metered.ca:80',
                        username: 'openrelayproject',
                        credential: 'openrelayproject'
                    },
                    {
                        urls: 'turn:openrelay.metered.ca:443',
                        username: 'openrelayproject',
                        credential: 'openrelayproject'
                    },
                    {
                        urls: 'turn:openrelay.metered.ca:443?transport=tcp',
                        username: 'openrelayproject',
                        credential: 'openrelayproject'
                    }
                ]
            }
        });
        peerRef.current = peer;
        peer.on('open', (id) => onOpen(id));

        if (isHost) {
            peer.on('connection', (conn) => setupConnection(conn, true));
        }

        peer.on('error', (err) => {
            const msg = err.type === 'unavailable-id'
                ? 'PIN already in use — try creating a new session.'
                : err.type === 'peer-unavailable'
                    ? 'PIN not found — check the PIN and try again.'
                    : err.message;
            setError(`PeerJS error: ${msg}`);
            setLoading(false);
        });
        return peer;
    }

    // ── Create session ─────────────────────────────────────────────────────────
    const handleCreate = () => {
        setLoading(true);
        setError('');
        setIsCreator(true);
        const pin = genPin();
        const roomPeerId = `sharemate_room_${pin}`;
        createPeer(roomPeerId, () => {
            setMyPin(pin);
            setLoading(false);
            setConnected(true);
            setParticipantCount(1);
            startSessionTimer();
            addMsg({ type: 'system', content: `🟢 Room created! PIN is ${pin}. Share it to invite.` });
        }, true);
    };

    // ── Join session ───────────────────────────────────────────────────────────
    const handleJoin = (pinFromQuery) => {
        const pin = (typeof pinFromQuery === 'string' ? pinFromQuery : joinPin).trim();
        if (!pin) { setError('Please enter the PIN.'); return; }
        if (!new RegExp(`^\\d{${PIN_LENGTH}}$`).test(pin)) { setError(`PIN must be exactly ${PIN_LENGTH} digits.`); return; }
        setLoading(true);
        setError('');
        setIsCreator(false);
        const targetPeerId = `sharemate_room_${pin}`;
        createPeer(undefined, () => {
            const conn = peerRef.current.connect(targetPeerId, { reliable: true, serialization: 'binary' });
            setupConnection(conn, false);
        }, false);
    };

    // ── Send text ──────────────────────────────────────────────────────────────
    const handleSendText = () => {
        const trimmed = text.trim();
        if (!trimmed || connsRef.current.size === 0 || !connected) return;
        if (trimmed.length > MAX_TEXT_LENGTH) {
            setError(`Messages are limited to ${MAX_TEXT_LENGTH} characters.`);
            return;
        }
        const msgId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
        sentMsgIds.current.add(msgId);

        broadcastToAll({ type: 'text', content: trimmed, id: msgId, senderName: cleanDisplayName(myName) });
        addMsg({ type: 'text', content: trimmed, from: 'me', senderName: cleanDisplayName(myName) });
        setText('');
    };

    // ── Send file ──────────────────────────────────────────────────────────────
    const handleSendFile = (file) => {
        if (connsRef.current.size === 0 || !connected || !file) return;
        if (file.size > MAX_P2P_FILE_SIZE) {
            setError('Live P2P files are limited to 250 MB per transfer.');
            return;
        }
        if (fileInputRef.current) fileInputRef.current.value = '';

        const id = Math.random().toString(36).slice(2);
        const mySenderId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
        sentMsgIds.current.add(mySenderId);

        const size = file.size;
        const safeName = cleanFilename(file.name);
        broadcastToAll({ type: 'file-meta', id, name: safeName, fileType: file.type || 'application/octet-stream', size, senderId: mySenderId, senderName: cleanDisplayName(myName) });
        setUploadingFile(safeName);
        setIsUploading(true);
        setUploadProgress(0);
        addMsg({ type: 'system', content: `📤 Sending "${file.name}" (${(size / 1024 / 1024).toFixed(2)} MB)…` });

        let offset = 0;
        let chunkIndex = 0;
        const reader = new FileReader();

        const readNextChunk = () => {
            if (offset >= size) {
                // DO NOT send file-end! The receiver relies on byte counts now.
                addMsg({ type: 'file', name: safeName, url: URL.createObjectURL(file), from: 'me', senderName: cleanDisplayName(myName) });
                addMsg({ type: 'system', content: `✅ "${file.name}" sent!` });
                setIsUploading(false);
                setUploadProgress(100);
                setTimeout(() => setUploadProgress(0), 1500);
                setUploadingFile('');
                return;
            }
            reader.readAsArrayBuffer(file.slice(offset, offset + MAX_CHUNK));
        };

        reader.onload = (e) => {
            if (!connected) { setIsUploading(false); return; }
            
            const buffer = e.target.result;
            broadcastToAll({ type: 'file-chunk', id, index: chunkIndex++, chunk: buffer, senderId: mySenderId });
            
            offset += buffer.byteLength;
            setUploadProgress(Math.min(99, Math.floor((offset / size) * 100)));
            setTimeout(readNextChunk, 15);
        };

        reader.onerror = () => { setError('File read error.'); setIsUploading(false); };
        readNextChunk();
    };

    // Auto-start session from URL params
    useEffect(() => {
        const pin = searchParams.get('pin');
        const action = searchParams.get('action');
        if (pin && new RegExp(`^\\d{${PIN_LENGTH}}$`).test(pin)) {
            setMode('join');
            setJoinPin(pin);
        } else if (action === 'create') {
            setMode('create-ui');
        }
    }, [searchParams]);

    // ── Disconnect ─────────────────────────────────────────────────────────────
    const handleDisconnect = () => {
        if (isCreator) {
            broadcastToAll({ type: 'room-closed' });
        }
        for (const c of connsRef.current.values()) { c.close(); }
        connsRef.current.clear();
        peerRef.current?.destroy();
        peerRef.current = null;
        fullReset();
    };

    const handleCopyPin = () => {
        navigator.clipboard.writeText(myPin);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
    };

    const timerColor = timeLeft > 3 * 60 * 1000 ? 'text-gray-500'
        : timeLeft > 60 * 1000 ? 'text-yellow-400'
            : 'text-red-400 animate-pulse';

    // ─── Render Logic ─────────────────────────────────────────────────────────
    const renderActiveSession = () => (
        <motion.div
            initial={{ opacity: 0, y: 30, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ type: "spring", stiffness: 200, damping: 20 }}
            className="glass-glow w-full max-w-2xl rounded-3xl p-5 sm:p-8 flex flex-col min-h-[70vh] max-h-[800px] bg-[#0a0f1a]/95 border border-white/10 shadow-2xl backdrop-blur-xl"
        >
            <div className="absolute top-0 left-0 right-0 h-px bg-gradient-to-r from-transparent via-[#3b5af2]/50 to-transparent" />

            {/* Header */}
            <div className="relative z-10 flex justify-between items-start mb-4 flex-shrink-0">
                <div>
                    <div className="text-xl font-bold text-white flex items-center gap-2 mb-1" style={{ fontFamily: 'Space Grotesk, sans-serif' }}>
                        ⚡ Live Connect
                        {connected ? (
                            <span className="text-xs bg-white/10 px-2.5 py-1 rounded-full flex items-center gap-1.5 shadow-inner border border-white/5 text-white">
                                <Users size={12} className="text-[#60a5fa]" /> {participantCount}
                            </span>
                        ) : '· ⏳ Waiting…'}
                    </div>
                    {myPin && (
                        <div className="flex items-center gap-3 mt-2 flex-wrap bg-black/60 px-3 py-1.5 rounded-xl border border-white/10 w-fit">
                            <span className="text-xs text-gray-400 font-medium">PIN:</span>
                            <span className="text-[#60a5fa] font-black tracking-[0.3em] text-xl font-display select-all">
                                {myPin}
                            </span>
                            <button onClick={handleCopyPin} className="text-gray-400 hover:text-white hover:scale-110 transition-all p-1" title="Copy PIN">
                                {copied ? <CheckCircle size={16} className="text-emerald-400" /> : <Copy size={16} />}
                            </button>
                            <span className="hidden sm:inline text-[10px] text-gray-500 uppercase tracking-wider ml-1 border-l border-white/10 pl-3">Invite Others</span>
                        </div>
                    )}
                </div>
                <div className="flex flex-col items-end gap-2 flex-shrink-0">
                    {connected && (
                        <div className={`flex items-center gap-1.5 text-xs font-mono font-bold px-3 py-1.5 bg-black/60 rounded-lg border ${timeLeft < 60 * 1000 ? 'border-red-500/30' : 'border-white/10'} ${timerColor}`}>
                            <Clock size={12} />
                            {formatTime(timeLeft)}
                        </div>
                    )}
                    <button
                        onClick={handleDisconnect}
                        className="text-xs font-bold uppercase tracking-wider text-red-400 hover:text-white px-3 py-1.5 rounded-lg border border-red-500/20 hover:bg-red-500/40 hover-scale transition-all"
                    >
                        {isCreator ? 'End Room' : 'Leave'}
                    </button>
                </div>
            </div>

            {/* Upload Progress */}
            <AnimatePresence>
                {isUploading && (
                    <motion.div
                        initial={{ opacity: 0, height: 0, mb: 0 }} animate={{ opacity: 1, height: 'auto', mb: 12 }} exit={{ opacity: 0, height: 0, mb: 0 }}
                        className="relative z-10 px-4 py-3 rounded-2xl bg-blue-500/10 border border-blue-500/30 flex-shrink-0 overflow-hidden"
                    >
                        <div className="flex justify-between text-[11px] text-blue-300 mb-2">
                            <span className="flex items-center gap-1.5">
                                <Loader2 size={12} className="animate-spin" />
                                Sending <span className="font-bold ml-1 truncate max-w-[200px] text-white">{uploadingFile}</span>
                            </span>
                            <span className="font-bold">{uploadProgress}%</span>
                        </div>
                        <div className="w-full h-1.5 bg-black/50 rounded-full overflow-hidden shadow-inner">
                            <motion.div className="h-full bg-gradient-to-r from-blue-600 to-cyan-400"
                                animate={{ width: `${uploadProgress}%` }} transition={{ type: 'tween', duration: 0.1 }} />
                        </div>
                    </motion.div>
                )}
            </AnimatePresence>

            {/* Download Progress */}
            <AnimatePresence>
                {isDownloading && (
                    <motion.div
                        initial={{ opacity: 0, height: 0, mb: 0 }} animate={{ opacity: 1, height: 'auto', mb: 12 }} exit={{ opacity: 0, height: 0, mb: 0 }}
                        className="relative z-10 px-4 py-3 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 flex-shrink-0 overflow-hidden"
                    >
                        <div className="flex justify-between text-[11px] text-emerald-300 mb-2">
                            <span className="flex items-center gap-1.5">
                                <Loader2 size={12} className="animate-spin" />
                                Receiving <span className="font-bold ml-1 truncate max-w-[200px] text-white">{downloadingFile}</span>
                            </span>
                            <span className="font-bold">{downloadProgress}%</span>
                        </div>
                        <div className="w-full h-1.5 bg-black/50 rounded-full overflow-hidden shadow-inner">
                            <motion.div className="h-full bg-gradient-to-r from-emerald-600 to-teal-400"
                                animate={{ width: `${downloadProgress}%` }} transition={{ type: 'tween', duration: 0.1 }} />
                        </div>
                    </motion.div>
                )}
            </AnimatePresence>

            {/* Session expiry warning */}
            {connected && timeLeft < 60 * 1000 && (
                <div className="relative z-10 mb-3 flex items-center gap-2 px-3 py-2 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-300 flex-shrink-0 font-medium">
                    <AlertTriangle size={14} className="animate-pulse" />
                    Session ending in {formatTime(timeLeft)} — save your files!
                </div>
            )}

            {/* Chat Area */}
            <div className="relative z-10 glass rounded-2xl p-4 flex-1 mb-4 overflow-y-auto space-y-4 shadow-[inset_0_2px_20px_rgba(0,0,0,0.5)] bg-black/40 border border-white/5 min-h-0 scroll-smooth flex flex-col">
                {messages.filter(msg => msg.type !== 'system').length === 0 && (
                    <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-full h-full flex flex-col items-center justify-center p-6 text-center pointer-events-none z-0">
                        {isCreator && participantCount === 1 ? (
                            <motion.div initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }} className="relative flex flex-col items-center">
                                <div className="absolute inset-0 bg-[#3b5af2]/20 blur-3xl rounded-full" />

                                {/* Radar Rings Effect */}
                                <div className="relative w-24 h-24 mb-6 flex items-center justify-center">
                                    <div className="absolute inset-x-[-40px] inset-y-[-40px] rounded-full border border-blue-500/30 animate-[ping_3s_cubic-bezier(0,0,0.2,1)_infinite]" />
                                    <div className="absolute inset-x-[-20px] inset-y-[-20px] rounded-full border border-blue-500/50 animate-[ping_3s_cubic-bezier(0,0,0.2,1)_infinite_1s]" />
                                    <div className="relative w-16 h-16 rounded-full bg-slate-900 border-2 border-[#3b5af2]/50 flex items-center justify-center shadow-[0_0_30px_rgba(59,90,242,0.3)] z-10">
                                        <Users size={28} className="text-[#60a5fa] pulse-glow" />
                                    </div>
                                </div>

                                <h3 className="text-lg font-bold text-white mb-2" style={{ fontFamily: 'Space Grotesk, sans-serif' }}>Waiting for connections</h3>
                                <p className="text-sm text-gray-400 max-w-[220px] leading-relaxed">
                                    Share the PIN <strong className="text-white px-1">{myPin}</strong> above and wait for others to join your room.
                                </p>
                            </motion.div>
                        ) : (
                            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="flex flex-col items-center space-y-3 opacity-60">
                                <div className="w-12 h-12 rounded-full bg-white/5 flex items-center justify-center">
                                    <Send size={20} className="text-gray-400" />
                                </div>
                                <p className="text-sm font-medium text-gray-400">Send your first message or file.</p>
                            </motion.div>
                        )}
                    </div>
                )}

                <AnimatePresence initial={false}>
                    {messages.map((msg, i) => (
                        <motion.div
                            key={i}
                            initial={{ opacity: 0, y: 15, scale: 0.98 }}
                            animate={{ opacity: 1, y: 0, scale: 1 }}
                            transition={{ duration: 0.25, type: 'spring', stiffness: 300, damping: 25 }}
                            className={`w-full flex ${msg.type === 'system' ? 'justify-center py-2' : msg.from === 'me' ? 'justify-end' : 'justify-start'}`}
                        >
                            {msg.type === 'system' ? (
                                <div className="bg-black/60 backdrop-blur-md px-4 py-1.5 rounded-full border border-white/10 text-[11px] font-medium text-gray-300 uppercase tracking-wider flex items-center gap-2">
                                    <div className="w-1.5 h-1.5 rounded-full bg-gray-500/50"></div>
                                    {msg.content}
                                </div>
                            ) : msg.type === 'text' ? (
                                <div className={`flex flex-col group max-w-[85%] ${msg.from === 'me' ? 'items-end' : 'items-start'}`}>
                                    <div className="flex items-center gap-1.5 mb-1 px-1 opacity-50 group-hover:opacity-100 transition-opacity">
                                        <User size={10} className="text-gray-400" />
                                        <span className="text-[10px] uppercase font-bold tracking-widest text-gray-400">{msg.senderName || (msg.from === 'me' ? 'You' : 'Guest')}</span>
                                    </div>
                                    <div className="relative group/bubble">
                                        <span 
                                            className={`inline-block pl-4 pr-10 py-3 rounded-2xl break-words shadow-lg backdrop-blur-md leading-relaxed text-[14px] ${msg.from === 'me'
                                                ? 'bg-gradient-to-br from-[#3b5af2] to-[#4f46e5] text-white rounded-tr-sm border border-blue-400/20'
                                                : 'bg-slate-800/90 text-gray-100 rounded-tl-sm border border-white/10'
                                            }`}
                                            style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}
                                        >
                                            {msg.content}
                                        </span>
                                        <button
                                            onClick={() => {
                                                navigator.clipboard.writeText(msg.content);
                                                setCopiedMsgIndex(i);
                                                setTimeout(() => setCopiedMsgIndex(null), 2000);
                                            }}
                                            className="absolute right-2.5 top-2.5 text-gray-400 hover:text-white transition-all opacity-0 group-hover/bubble:opacity-100 focus:opacity-100"
                                            title="Copy Message"
                                        >
                                            {copiedMsgIndex === i ? (
                                                <CheckCircle size={14} className="text-emerald-400" />
                                            ) : (
                                                <Copy size={14} />
                                            )}
                                        </button>
                                    </div>
                                </div>
                            ) : (
                                <div className={`flex flex-col group max-w-[85%] sm:max-w-[70%] ${msg.from === 'me' ? 'items-end' : 'items-start'}`}>
                                    <div className="flex items-center gap-1.5 mb-1 px-1 opacity-50 group-hover:opacity-100 transition-opacity">
                                        <User size={10} className="text-gray-400" />
                                        <span className="text-[10px] uppercase font-bold tracking-widest text-gray-400">{msg.senderName || (msg.from === 'me' ? 'You' : 'Guest')}</span>
                                    </div>
                                    <div className={`flex items-center gap-3 px-4 py-3 rounded-2xl shadow-lg backdrop-blur-md ${msg.from === 'me'
                                            ? 'bg-gradient-to-br from-[#10b981] to-[#059669] text-white rounded-tr-sm border border-emerald-400/20'
                                            : 'bg-slate-800/90 text-gray-100 rounded-tl-sm border border-white/10'
                                        }`}>
                                        <div className={`w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 ${msg.from === 'me' ? 'bg-white/20' : 'bg-[#3b5af2]/20 text-[#60a5fa]'}`}>
                                            <FileCheck2 size={20} />
                                        </div>
                                        <div className="flex flex-col min-w-0 pr-2">
                                            <span className="truncate font-bold text-sm leading-tight mb-0.5 text-white">{msg.name}</span>
                                            {msg.from === 'them' ? (
                                                <a 
                                                    href={msg.url} 
                                                    download={cleanFilename(msg.name)}
                                                    className="text-[#60a5fa] hover:text-white transition-colors text-xs font-bold uppercase tracking-wider mt-0.5 flex items-center gap-1 cursor-pointer bg-transparent border-none p-0 text-left no-underline"
                                                >
                                                    Download <Send size={10} className="transform rotate-90" />
                                                </a>
                                            ) : (
                                                <span className="text-xs text-emerald-100 font-medium opacity-80 uppercase tracking-wider">File Sent</span>
                                            )}
                                        </div>
                                    </div>
                                </div>
                            )}
                        </motion.div>
                    ))}
                </AnimatePresence>
                <div ref={chatEndRef} className="h-2" />
            </div>

            {/* Input Area */}
            <div className="relative z-10 flex gap-2.5 flex-shrink-0 bg-black/40 p-2 rounded-2xl border border-white/10 backdrop-blur-xl">
                <label className={`flex items-center justify-center w-12 h-12 rounded-xl border transition-all flex-shrink-0 relative overflow-hidden group ${!connected || isUploading || (isCreator && participantCount === 1)
                        ? 'bg-white/5 border-white/5 text-gray-500 opacity-50 cursor-not-allowed'
                        : 'bg-[#3b5af2]/10 border-[#3b5af2]/30 text-[#60a5fa] hover:bg-[#3b5af2]/20 hover:text-white cursor-pointer hover-scale'
                    }`} title="Send File">
                    {isUploading ? <Loader2 size={20} className="animate-spin" /> : <UploadCloud size={20} className="group-hover:-translate-y-1 transition-transform" />}
                    {!isUploading && <span className="absolute bottom-1 text-[8px] font-bold uppercase opacity-0 group-hover:opacity-100 group-hover:translate-y-0 translate-y-2 transition-all">Upload</span>}
                    <input ref={fileInputRef} type="file" className="hidden"
                        disabled={!connected || isUploading || (isCreator && participantCount === 1)}
                        onChange={(e) => { const f = e.target.files?.[0]; if (f) handleSendFile(f); }} />
                </label>
                <input
                    type="text" value={text}
                    onChange={(e) => setText(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && handleSendText()}
                    placeholder={isCreator && participantCount === 1 ? 'Waiting to connect…' : 'Type a message…'}
                    disabled={!connected || isUploading || (isCreator && participantCount === 1)}
                    className="bg-transparent border-none text-sm flex-1 outline-none disabled:opacity-40 text-white placeholder-gray-500 font-medium px-2"
                />
                <button onClick={handleSendText} disabled={!connected || isUploading || !text.trim() || (isCreator && participantCount === 1)}
                    className="btn-primary w-12 h-12 !p-0 flex items-center justify-center flex-shrink-0 disabled:opacity-40 hover-scale rounded-xl ml-auto border border-blue-500/50 bg-blue-600">
                    <Send size={18} className="translate-x-[1px] translate-y-[-1px] text-white" />
                </button>
            </div>

        </motion.div>
    );

    const renderLanding = () => (
        <motion.div initial={{ opacity: 0, y: 40 }} animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }} className="w-full max-w-lg relative z-10">

            <div className="text-center mb-10">
                <motion.div
                    initial={{ scale: 0.8, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    transition={{ delay: 0.2, type: 'spring' }}
                    className="w-20 h-20 rounded-2xl bg-gradient-to-br from-[#3b5af2]/20 to-transparent border border-[#3b5af2]/30 flex items-center justify-center mx-auto mb-6 backdrop-blur-md shadow-[0_0_40px_rgba(59,90,242,0.15)]"
                >
                    <Plug size={36} className="text-[#60a5fa]" />
                </motion.div>
                <h1 className="text-4xl sm:text-5xl font-black text-white mb-4 tracking-tight" style={{ fontFamily: 'Space Grotesk, sans-serif' }}>
                    Live P2P Sharing
                </h1>
                <p className="text-sm sm:text-base text-gray-400 max-w-sm mx-auto leading-relaxed">
                    Real-time P2P group transfers.<br />
                    <span className="inline-block mt-2 px-3 py-1 bg-white/5 rounded-full border border-white/10 text-xs font-semibold uppercase tracking-wider text-gray-300 shadow-inner">
                        No App. No Server. Unlimited Size.
                    </span>
                </p>
            </div>

            <AnimatePresence mode="popLayout">
                {error && (
                    <motion.div
                        initial={{ opacity: 0, y: -20, scale: 0.95 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, scale: 0.9 }}
                        className="flex items-start gap-3 px-5 py-4 mb-6 rounded-2xl bg-[#7f1d1d]/30 border border-red-500/40 backdrop-blur-md shadow-[0_4px_20px_rgba(220,38,38,0.15)]"
                    >
                        <AlertTriangle size={18} className="text-red-400 flex-shrink-0 mt-0.5" />
                        <p className="text-sm font-medium text-red-200 flex-1 leading-snug tracking-wide">{error}</p>
                        <button onClick={() => setError('')} className="bg-white/5 hover:bg-white/20 p-1.5 rounded-lg transition-colors"><X size={14} className="text-red-300" /></button>
                    </motion.div>
                )}
            </AnimatePresence>

            <AnimatePresence mode="wait">
                {mode === null && (
                    <motion.div key="choice"
                        initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.95, transition: { duration: 0.15 } }}
                        transition={{ duration: 0.4, staggerChildren: 0.1 }}
                    >
                        <motion.div
                            initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}
                            className="mb-6 w-full max-w-sm mx-auto glass p-6 rounded-[2rem] shadow-2xl relative overflow-hidden group bg-[#0a0f1a]/95 border border-white/10"
                        >
                            <div className="absolute inset-x-0 bottom-0 h-1 bg-gradient-to-r from-transparent via-[#3b5af2]/40 to-transparent opacity-50" />
                            <label className="text-xs font-bold text-gray-400 uppercase tracking-[0.2em] block mb-3 text-center">Your Display Name</label>
                            <input
                                type="text"
                                placeholder="e.g. Maverick"
                                className="neo-input text-center text-lg font-bold tracking-wide w-full h-[54px] bg-black/40 border-white/10 focus:border-[#3b5af2]/60 focus:bg-black/60 shadow-inner text-white"
                                value={myName}
                                onChange={(e) => setMyName(e.target.value)}
                            />
                        </motion.div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <motion.button
                                initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}
                                onClick={() => { setMode('create-ui'); }}
                                className="glass-glow rounded-[2rem] p-6 text-left hover:border-[#3b5af2]/40 transition-all group hover-scale h-full flex flex-col justify-between shadow-2xl bg-[#0a0f1a]/95 border border-white/10"
                            >
                                <div>
                                    <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-[#3b5af2]/20 to-[#3b5af2]/5 flex items-center justify-center mb-5 group-hover:scale-110 transition-transform duration-300 border border-[#3b5af2]/20 shadow-inner">
                                        <Plug size={22} className="text-[#60a5fa] drop-shadow-[0_0_8px_rgba(96,165,250,0.5)]" />
                                    </div>
                                    <h3 className="text-lg font-bold text-white mb-2 tracking-tight" style={{ fontFamily: 'Space Grotesk, sans-serif' }}>Create Room</h3>
                                    <p className="text-xs text-gray-400 font-medium leading-relaxed">Start exactly 1 room. Get a secure PIN & share it.</p>
                                </div>
                                <div className="mt-6 flex items-center text-[10px] text-[#60a5fa] font-bold uppercase tracking-widest gap-2 opacity-0 -translate-x-2 group-hover:opacity-100 group-hover:translate-x-0 transition-all">
                                    Host Session <span className="text-[12px]">→</span>
                                </div>
                            </motion.button>

                            <motion.button
                                initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 }}
                                onClick={() => setMode('join')}
                                className="glass rounded-[2rem] p-6 text-left hover:border-[#10b981]/40 transition-all group hover-scale h-full flex flex-col justify-between shadow-2xl bg-[#0a0f1a]/95 border border-white/10"
                            >
                                <div>
                                    <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-[#10b981]/20 to-[#10b981]/5 flex items-center justify-center mb-5 group-hover:scale-110 transition-transform duration-300 border border-[#10b981]/20 shadow-inner">
                                        <Send size={22} className="text-[#34d399] drop-shadow-[0_0_8px_rgba(52,211,153,0.5)]" />
                                    </div>
                                    <h3 className="text-lg font-bold text-white mb-2 tracking-tight" style={{ fontFamily: 'Space Grotesk, sans-serif' }}>Join Room</h3>
                                    <p className="text-xs text-gray-400 font-medium leading-relaxed">Enter the room PIN to join someone else's room.</p>
                                </div>
                                <div className="mt-6 flex items-center text-[10px] text-[#34d399] font-bold uppercase tracking-widest gap-2 opacity-0 -translate-x-2 group-hover:opacity-100 group-hover:translate-x-0 transition-all">
                                    Enter PIN <span className="text-[12px]">→</span>
                                </div>
                            </motion.button>
                        </div>

                    </motion.div>
                )}

                {mode === 'create-ui' && (
                    <motion.div key="create"
                        initial={{ opacity: 0, scale: 0.9, y: 20 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.95 }}
                        transition={{ type: "spring", stiffness: 250, damping: 25 }}
                        className="glass-glow rounded-[2rem] p-6 sm:p-10 relative overflow-hidden shadow-2xl bg-[#0a0f1a]/95 border border-white/10"
                    >
                        <div className="absolute top-0 right-0 w-32 h-32 bg-[#3b5af2]/10 blur-3xl rounded-full" />
                        <button onClick={() => { setMode(null); setError(''); setLoading(false); }}
                            className="text-[11px] font-bold uppercase tracking-widest text-gray-400 hover:text-white mb-6 flex items-center gap-2 hover:-translate-x-1 transition-all">
                            <span className="text-lg leading-none mb-0.5">←</span> Back
                        </button>

                        <h3 className="text-2xl font-black text-white mb-6 tracking-tight" style={{ fontFamily: 'Space Grotesk, sans-serif' }}>Create a Room</h3>

                        <div className="mb-8">
                            <label className="text-xs font-bold text-gray-400 uppercase tracking-[0.15em] block mb-3 ml-1">Confirm Display Name</label>
                            <input
                                type="text"
                                placeholder="e.g. Captain"
                                className="neo-input text-lg w-full font-bold h-[56px] focus:scale-[1.02] shadow-inner bg-black/40 text-white border-white/10 focus:border-[#3b5af2]/60"
                                value={myName}
                                onChange={(e) => setMyName(e.target.value)}
                                onKeyDown={(e) => e.key === 'Enter' && myName.trim() && handleCreate()}
                                autoFocus
                            />
                        </div>

                        <div className="mb-8">
                            <label className="text-xs font-bold text-gray-400 uppercase tracking-[0.15em] block mb-3 ml-1">Session Duration</label>
                            <select
                                className="neo-input text-base w-full font-bold h-[56px] focus:scale-[1.02] shadow-inner bg-black/40 text-white border-white/10 focus:border-[#3b5af2]/60 px-4"
                                value={timeoutMins}
                                onChange={(e) => setTimeoutMins(Number(e.target.value))}
                            >
                                <option value={5} className="bg-[#0a0f1a] text-white">5 Minutes</option>
                                <option value={10} className="bg-[#0a0f1a] text-white">10 Minutes</option>
                                <option value={15} className="bg-[#0a0f1a] text-white">15 Minutes</option>
                                <option value={30} className="bg-[#0a0f1a] text-white">30 Minutes</option>
                                <option value={60} className="bg-[#0a0f1a] text-white">1 Hour</option>
                            </select>
                        </div>

                        <button onClick={handleCreate} disabled={loading || !myName.trim()}
                            className="btn-primary w-full h-[56px] flex items-center justify-center gap-3 disabled:opacity-50 text-[15px] shadow-[0_8px_20px_rgba(59,90,242,0.4)] hover:shadow-[0_12px_30px_rgba(59,90,242,0.6)] bg-blue-600 text-white">
                            {loading ? (
                                <><Loader2 size={20} className="animate-spin" /> Preparing Room…</>
                            ) : (
                                <><Plug size={20} /> Generate Secure PIN</>
                            )}
                        </button>
                    </motion.div>
                )}

                {mode === 'join' && (
                    <motion.div key="join"
                        initial={{ opacity: 0, scale: 0.9, y: 20 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.95 }}
                        transition={{ type: "spring", stiffness: 250, damping: 25 }}
                        className="glass rounded-[2rem] p-6 sm:p-10 relative overflow-hidden shadow-2xl bg-[#0a0f1a]/95 border border-[#10b981]/30"
                    >
                        <div className="absolute top-0 right-0 w-32 h-32 bg-[#10b981]/10 blur-3xl rounded-full" />
                        <button onClick={() => { setMode(null); setError(''); setLoading(false); }}
                            className="text-[11px] font-bold uppercase tracking-widest text-gray-400 hover:text-white mb-6 flex items-center gap-2 hover:-translate-x-1 transition-all">
                            <span className="text-lg leading-none mb-0.5">←</span> Back
                        </button>

                        <h3 className="text-2xl font-black text-white mb-6 tracking-tight" style={{ fontFamily: 'Space Grotesk, sans-serif' }}>Join a Room</h3>

                        <div className="mb-5">
                            <label className="text-xs font-bold text-gray-400 uppercase tracking-[0.15em] block mb-3 ml-1">Your Name</label>
                            <input
                                type="text"
                                className="neo-input text-base w-full font-bold bg-black/40 h-[50px] focus:scale-[1.02] shadow-inner text-white border-white/10"
                                value={myName}
                                onChange={(e) => setMyName(e.target.value)}
                            />
                        </div>
                        <div className="mb-8">
                            <label className="text-xs font-bold text-[#34d399] uppercase tracking-[0.15em] block mb-3 ml-1 flex items-center gap-2">
                                <Clock size={12} /> Enter Room PIN
                            </label>
                            <input
                                type="text" inputMode="numeric" maxLength={PIN_LENGTH}
                                placeholder="• • • • •"
                                className="neo-input text-center text-4xl font-black tracking-[0.6em] w-full h-[70px] bg-[#10b981]/10 border-[#10b981]/30 focus:border-[#10b981]/60 text-[#34d399] placeholder-[#34d399]/20 shadow-inner rounded-2xl"
                                style={{ fontFamily: 'Space Grotesk, sans-serif' }}
                                value={joinPin}
                                onChange={(e) => setJoinPin(e.target.value.replace(/\D/g, '').slice(0, PIN_LENGTH))}
                                onKeyDown={(e) => e.key === 'Enter' && handleJoin()}
                                autoFocus
                            />
                        </div>

                        <button onClick={handleJoin} disabled={loading || joinPin.length !== PIN_LENGTH || !myName.trim()}
                            className="w-full h-[56px] flex items-center justify-center gap-3 disabled:opacity-50 text-[15px] font-bold rounded-2xl text-white transition-all bg-gradient-to-r from-[#10b981] to-[#059669] hover:from-[#059669] hover:to-[#047857] shadow-[0_8px_20px_rgba(16,185,129,0.3)] hover:shadow-[0_12px_30px_rgba(16,185,129,0.5)] hover:-translate-y-0.5 active:translate-y-0">
                            {loading ? (
                                <><Loader2 size={20} className="animate-spin" /> Connecting…</>
                            ) : (
                                <><Send size={20} /> Join Session</>
                            )}
                        </button>
                    </motion.div>
                )}
            </AnimatePresence>
        </motion.div>
    );

    return (
        <div className="relative min-h-[calc(100vh-100px)] flex flex-col items-center justify-start px-4 sm:px-6 pt-24 pb-10 bg-[#060811] flex-1 text-white overflow-x-hidden">

            {/* Ambient Background Glow */}
            <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[600px] h-[600px] bg-[#3b5af2] rounded-full blur-[120px] opacity-[0.12] pointer-events-none" />

            {mode && (connected || myPin) ? renderActiveSession() : renderLanding()}
        </div>
    );
}
