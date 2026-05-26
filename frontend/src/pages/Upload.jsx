import React, { useState, useEffect, useRef } from 'react';
import QRCode from 'react-qr-code';
import { useNavigate } from 'react-router-dom';
import {
    Mail, Send, QrCode, Hash, Plug, UploadCloud, Settings, X,
    File as FileIcon, CheckCircle, Copy, Trash2, Loader2, AlertCircle, ArrowRight,
    Eye, EyeOff, Plus, Lock
} from 'lucide-react';
import { cfUpload, cfUploadText, cfDeleteUpload, cfGetLimits } from '../cf-api';
import AdGate from '../components/AdGate';
import AdsterraBanner from '../components/AdsterraBanner';

const formatBytes = (bytes, decimals = 2) => {
    if (bytes === 0) return '0 Bytes';
    const k = 1024;
    const dm = decimals < 0 ? 0 : decimals;
    const sizes = ['Bytes', 'KB', 'MB', 'GB', 'TB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + ' ' + sizes[i];
};


const tabs = [
    { id: 'email', icon: <Mail size={15} />, label: 'Email' },
    { id: 'telegram', icon: <Send size={15} />, label: 'Telegram' },
    { id: 'qr', icon: <QrCode size={15} />, label: 'QR' },
    { id: 'pin', icon: <Hash size={15} />, label: 'PIN' },
    { id: 'connect', icon: <Plug size={15} />, label: 'Connect' },
];

const MAX_EMAIL_RECIPIENTS = 3;

const Upload = () => {
    const navigate = useNavigate();
    const [activeTab, setActiveTab] = useState('email');
    const [uploadType, setUploadType] = useState('file');
    const [files, setFiles] = useState([]);
    const [textData, setTextData] = useState('');
    const [dragOver, setDragOver] = useState(false);
    const [showAdvanced, setShowAdvanced] = useState(false);

    // Recipient state
    const [emails, setEmails] = useState([]);
    const [emailInput, setEmailInput] = useState('');
    const [telegramId, setTelegramId] = useState('');
    const [telegramVerified, setTelegramVerified] = useState(false);

    // Advanced settings
    const [expiryDays, setExpiryDays] = useState(0);
    const [expiryHours, setExpiryHours] = useState(0);
    const [expiryMinutes, setExpiryMinutes] = useState(10);
    const [expirySeconds, setExpirySeconds] = useState(0);
    const [maxDownloads, setMaxDownloads] = useState(3);
    const [otpLength, setOtpLength] = useState(6);
    const [otpType, setOtpType] = useState('numeric');
    const [viewOption, setViewOption] = useState('download');
    const [blockScreenshots, setBlockScreenshots] = useState(false);
    const [watermark, setWatermark] = useState(false);

    // Upload state
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');
    const [successData, setSuccessData] = useState(null);
    const [copied, setCopied] = useState(false);
    const [confirmDelete, setConfirmDelete] = useState(false);
    const [isDeleting, setIsDeleting] = useState(false);
    const [showText, setShowText] = useState(true);
    const [emailWithQr, setEmailWithQr] = useState(false);
    const [emailWithPin, setEmailWithPin] = useState(false);

    // Ad-Gate (Ad-Wall) states
    const [adGateOpen, setAdGateOpen] = useState(false);

    // Daily limits & Turnstile states
    const [limits, setLimits] = useState(null);
    const [showMobileLimits, setShowMobileLimits] = useState(false);
    const [turnstileToken, setTurnstileToken] = useState(null);
    const [turnstileLoaded, setTurnstileLoaded] = useState(false);
    const [turnstileWidgetId, setTurnstileWidgetId] = useState(null);
    const turnstileRef = useRef(null);

    // Fetch daily stats and capacity limits on mount
    useEffect(() => {
        const fetchLimits = async () => {
            try {
                const data = await cfGetLimits();
                setLimits(data);
                
                // If email delivery is disabled today, shift to PIN mode
                if (data?.global?.emailsSentToday >= 240 && activeTab === 'email') {
                    setActiveTab('pin');
                }
            } catch (e) {
                console.error("Failed to load limits", e);
            }
        };
        fetchLimits();
    }, []);

    // Large File Enforcements: Files > 250 MB force 1 hour expiry & 1 max download limit
    useEffect(() => {
        const totalSize = uploadType === 'file' ? files.reduce((acc, f) => acc + f.size, 0) : 0;
        if (totalSize > 250 * 1024 * 1024) {
            setExpiryDays(0);
            setExpiryHours(1);
            setExpiryMinutes(0);
            setExpirySeconds(0);
            setMaxDownloads(1);
        }
    }, [files, uploadType]);

    // Calculate dynamic values for Turnstile check
    const totalSize = uploadType === 'file' ? files.reduce((acc, f) => acc + f.size, 0) : 0;
    const isLargeFile = totalSize > 250 * 1024 * 1024;
    const exceedsGlobalMax = totalSize > 2000 * 1024 * 1024; // 2GB Verified limit

    const finalEmails = [...emails];
    if (emailInput.trim()) {
        const val = emailInput.trim().toLowerCase();
        if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val) && !finalEmails.includes(val)) {
            finalEmails.push(val);
        }
    }
    const requiresTurnstile = isLargeFile || activeTab === 'email' || finalEmails.length > 0;
    const isLocked = requiresTurnstile && !turnstileToken;

    // Load Turnstile script dynamically if required
    useEffect(() => {
        if (!requiresTurnstile) {
            setTurnstileToken(null);
            if (turnstileWidgetId && window.turnstile) {
                try { window.turnstile.remove(turnstileWidgetId); } catch(e){}
                setTurnstileWidgetId(null);
            }
            return;
        }

        if (!window.turnstile) {
            if (!document.getElementById('cloudflare-turnstile-script')) {
                const script = document.createElement('script');
                script.id = 'cloudflare-turnstile-script';
                script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
                script.async = true;
                script.defer = true;
                script.onload = () => {
                    setTurnstileLoaded(true);
                };
                document.body.appendChild(script);
            }
        } else {
            setTurnstileLoaded(true);
        }
    }, [requiresTurnstile]);

    // Explicitly render Turnstile widget when DOM node is ready
    useEffect(() => {
        if (requiresTurnstile && turnstileLoaded && window.turnstile && turnstileRef.current) {
            turnstileRef.current.innerHTML = '';
            try {
                const wId = window.turnstile.render(turnstileRef.current, {
                    sitekey: limits?.turnstileSiteKey || '1x00000000000000000000AA',
                    callback: (token) => {
                        setTurnstileToken(token);
                    },
                    'expired-callback': () => {
                        setTurnstileToken(null);
                    },
                    'error-callback': () => {
                        setTurnstileToken(null);
                    }
                });
                setTurnstileWidgetId(wId);
            } catch (e) {
                console.error('Failed to render Turnstile widget:', e);
            }
        }
    }, [turnstileLoaded, limits, requiresTurnstile]);

    // Update document title for SEO replacement
    useEffect(() => {
        document.title = "Send Files Securely | ShareMate";
    }, []);

    const handleDrop = (e) => {
        e.preventDefault();
        setDragOver(false);
        if (e.dataTransfer.files?.length) {
            setFiles(prev => [...prev, ...Array.from(e.dataTransfer.files)]);
        }
    };

    const handleFileChange = (e) => {
        if (e.target.files?.length) {
            setFiles(prev => [...prev, ...Array.from(e.target.files)]);
        }
    };

    const removeFile = (index) => {
        setFiles(prev => prev.filter((_, i) => i !== index));
    };

    const resetForm = () => {
        setFiles([]);
        setTextData('');
        setEmails([]);
        setEmailInput('');
        setTelegramId('');
        setTelegramVerified(false);
        setError('');
        setSuccessData(null);
        setCopied(false);
        setConfirmDelete(false);
        setExpiryDays(0);
        setExpiryHours(0);
        setExpiryMinutes(10);
        setExpirySeconds(0);
        setMaxDownloads(3);
        setOtpLength(6);
        setOtpType('numeric');
        setViewOption('download');
        setBlockScreenshots(false);
        setWatermark(false);
    };

    const addEmail = (e) => {
        if (e && e.key && e.key !== 'Enter' && e.key !== ',') return;
        if (e) e.preventDefault();

        const val = emailInput.trim().toLowerCase();
        if (emails.length >= MAX_EMAIL_RECIPIENTS && val && !emails.includes(val)) {
            setError(`Free tier allows up to ${MAX_EMAIL_RECIPIENTS} recipients per upload.`);
            return;
        }
        if (val && !emails.includes(val) && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val)) {
            setEmails([...emails, val]);
            setEmailInput('');
            setError('');
        } else if (val && emails.includes(val)) {
            setError('Email already added.');
        } else if (val) {
            setError('Please enter a valid email.');
        }
    };

    const removeEmailTag = (emailToRemove) => {
        setEmails(emails.filter(e => e !== emailToRemove));
    };

    const handleUpload = async (force = false) => {
        const isForced = force === true;
        // Validation
        if (uploadType === 'file' && files.length === 0) {
            setError('Please select at least one file.');
            return;
        }
        if (uploadType === 'text' && !textData.trim()) {
            setError('Please enter some text.');
            return;
        }

        // Trigger Ad-Gate (Ad-Wall) first if not forced strictly
        if (!isForced && !successData) {
            setAdGateOpen(true);
            return;
        }

        // Determine Enabled Channels
        const modes = [];
        let finalEmails = [...emails];

        // Auto-add pending email input
        if (emailInput.trim()) {
            const val = emailInput.trim().toLowerCase();
            if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val) && !finalEmails.includes(val)) {
                finalEmails.push(val);
            }
        }

        if (finalEmails.length > 0) modes.push('email');
        if (telegramId.trim() && telegramVerified) modes.push('telegram');

        // QR: always on for qr tab, or if emailWithQr is toggled on in email tab
        if (activeTab === 'qr') modes.push('qr');
        else if (activeTab === 'pin') modes.push('pin');
        else {
            if (emailWithQr) modes.push('qr');
            if (emailWithPin) modes.push('pin');
        }
        // Fallback: ensure at least one mode is selected
        if (modes.length === 0) {
            setError('Please select a delivery method (Add an email, or toggle QR/PIN).');
            setLoading(false);
            return;
        }

        // Capacity and verification checks
        if (uploadType === 'file') {
            const totalSize = files.reduce((acc, f) => acc + f.size, 0);
            if (totalSize > 2000 * 1024 * 1024) {
                setError('Human verification permits upload payloads up to 2 GB max. Please remove some files.');
                setLoading(false);
                return;
            }
            if (totalSize > 250 * 1024 * 1024 && !turnstileToken) {
                setError('Please complete the Turnstile captcha to verify your large upload.');
                setLoading(false);
                return;
            }
        }
        if (modes.includes('email') && !turnstileToken) {
            setError('Please complete the Turnstile captcha to verify your email delivery request.');
            setLoading(false);
            return;
        }

        setLoading(true);
        setError('');

        try {
            const totalExpirySeconds = (Number(expiryDays) * 86400) + (Number(expiryHours) * 3600) + (Number(expiryMinutes) * 60) + Number(expirySeconds);
            const deliveryMode = modes.join(',');

            let result;
            if (uploadType === 'text') {
                const textRes = await cfUploadText({
                    text: textData,
                    deliveryMode,
                    recipientEmails: finalEmails,
                    expirySeconds: totalExpirySeconds,
                    maxDownloads: Number(maxDownloads),
                    viewOption,
                    blockScreenshots,
                    watermark,
                    otpLength: Number(otpLength),
                    otpType,
                    turnstileToken,
                });
                result = {
                    status: 'success',
                    pin: textRes.pin,
                    download_url: textRes.shareUrl,
                    receive_url: textRes.shareUrl,
                    token: textRes.deleteToken,
                };
            } else {
                const fileResults = await cfUpload({
                    files,
                    deliveryMode,
                    recipientEmails: finalEmails,
                    expirySeconds: totalExpirySeconds,
                    maxDownloads: Number(maxDownloads),
                    viewOption,
                    blockScreenshots,
                    watermark,
                    otpLength: Number(otpLength),
                    otpType,
                    turnstileToken,
                });
                
                // For successData, use the first file's results
                result = {
                    status: 'success',
                    pin: fileResults[0].pin,
                    download_url: fileResults[0].shareUrl,
                    receive_url: fileResults[0].shareUrl,
                    token: fileResults[0].deleteToken,
                    filesCount: fileResults.length
                };
            }

            setSuccessData(result);
        } catch (err) {
            setError(err.message || 'Upload failed. Please try again.');
        }
        setLoading(false);
    };

    const handleCopyLink = () => {
        const link = successData?.download_url || successData?.receive_url;
        if (link) {
            navigator.clipboard.writeText(link);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
        }
    };

    const handleDelete = async () => {
        if (!successData?.token) return;

        if (!confirmDelete) {
            setConfirmDelete(true);
            return;
        }

        // Capture token then immediately show deleting screen
        const token = successData.token;
        setIsDeleting(true);
        setConfirmDelete(false);

        try {
            const res = await cfDeleteUpload(token);
            if (res.success) {
                resetForm();
            } else {
                setError(res.message || 'Deletion failed. The link may have already expired or been deleted.');
            }
        } catch (err) {
            setError('Connection error while deleting files.');
        } finally {
            setIsDeleting(false);
        }
    };


    // ---------- DELETING VIEW ----------
    if (isDeleting) {
        return (
            <div className="relative min-h-screen flex flex-col items-center justify-center gap-6 px-4">
                <div
                    className="glass-glow w-full max-w-sm rounded-3xl p-10 text-center"
                >
                    <div className="w-16 h-16 rounded-full bg-red-500/15 border border-red-500/30 flex items-center justify-center mx-auto mb-5">
                        <Loader2 size={30} className="text-red-400 animate-spin" />
                    </div>
                    <h2 className="text-xl font-bold text-white mb-2" style={{ fontFamily: 'Space Grotesk, sans-serif' }}>
                        Deleting Your Files...
                    </h2>
                    <p className="text-sm text-gray-400">Removing from storage. This will only take a moment.</p>
                </div>
            </div>
        );
    }

    // ---------- SUCCESS VIEW ----------
    if (successData) {
        return (
            <div className="relative min-h-screen flex flex-col items-center justify-start gap-6 px-4 sm:px-6 pt-24 pb-20">
                <div
                    className="glass-glow w-full max-w-lg rounded-3xl p-6 sm:p-8 text-center"
                >
                    <div className="absolute top-0 left-0 right-0 h-px bg-gradient-to-r from-transparent via-emerald-500/50 to-transparent" />
                    <div className="w-16 h-16 rounded-full bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center mx-auto mb-5">
                        <CheckCircle size={30} className="text-emerald-400" />
                    </div>
                    <h2 className="text-xl font-bold text-white mb-2" style={{ fontFamily: 'Space Grotesk, sans-serif' }}>
                        Upload Successful!
                    </h2>
                    <p className="text-sm text-gray-400 mb-6">
                        {activeTab === 'email' && 'OTP has been sent to the recipient\'s email.'}
                        {activeTab === 'telegram' && 'File notification sent via Telegram.'}
                        {activeTab === 'qr' && 'Share the link or QR code below.'}
                        {activeTab === 'pin' && `Share this PIN with the recipient: `}
                    </p>

                    {/* PIN Section: Show in PIN tab, or in Email tab if PIN was toggled */}
                    {((activeTab === 'pin') || (activeTab === 'email' && emailWithPin)) && successData.pin && (
                        <div className="glass rounded-2xl p-5 mb-5">
                            <p className="text-xs text-gray-500 uppercase tracking-wider mb-2">PIN Code</p>
                            <p className="text-4xl font-black tracking-[0.4em] text-white" style={{ fontFamily: 'Space Grotesk, sans-serif' }}>
                                {successData.pin}
                            </p>
                        </div>
                    )}

                    {/* QR Section: Show in QR tab, or in Email tab if QR was toggled */}
                    {((activeTab === 'qr') || (activeTab === 'email' && emailWithQr)) && (successData.download_url || successData.receive_url) && (
                        <div className="glass rounded-2xl p-6 mb-5 flex flex-col items-center justify-center bg-white">
                            <QRCode
                                value={successData.download_url || successData.receive_url}
                                size={activeTab === 'qr' ? 200 : 160}
                                level="H"
                            />
                            <p className="text-[#3b5af2] text-xs font-bold mt-4 tracking-wider uppercase">Scan to Download</p>
                        </div>
                    )}

                    {/* Link Section: Show in Email or Telegram tabs only */}
                    {(activeTab === 'email' || activeTab === 'telegram') && (successData.download_url || successData.receive_url) && (
                        <div className="glass rounded-2xl p-4 mb-5">
                            <p className="text-xs text-gray-500 uppercase tracking-wider mb-2">Download Link</p>
                            <div className="flex items-center gap-2">
                                <input
                                    type="text"
                                    readOnly
                                    value={successData.download_url || successData.receive_url}
                                    className="neo-input text-xs flex-1"
                                />
                                <button
                                    onClick={handleCopyLink}
                                    className="flex items-center gap-1 px-3 py-3 rounded-xl bg-[#3b5af2]/15 border border-[#3b5af2]/30 text-[#60a5fa] hover:bg-[#3b5af2]/25 transition-all flex-shrink-0"
                                >
                                    {copied ? <CheckCircle size={15} /> : <Copy size={15} />}
                                </button>
                            </div>
                        </div>
                    )}


                    {/* 300×250 Rectangle — user idle after upload, highest CTR placement */}
                    <div className="flex justify-center my-4">
                        <AdsterraBanner
                            adKey="609c4d8886a6f68f948b3b7654f912b6"
                            width={300}
                            height={250}
                            scriptSrc="https://www.highperformanceformat.com/609c4d8886a6f68f948b3b7654f912b6/invoke.js"
                        />
                    </div>

                    <div className="flex gap-3">
                        <button
                            onClick={handleDelete}
                            className={`flex-1 flex items-center justify-center gap-2 py-3 rounded-2xl text-sm font-medium transition-all ${confirmDelete
                                    ? "bg-red-500 text-white shadow-lg shadow-red-500/40"
                                    : "bg-red-500/10 border border-red-500/30 text-red-400 hover:bg-red-500/20"
                                }`}
                        >
                            {confirmDelete ? <AlertCircle size={14} /> : <Trash2 size={14} />}
                            {confirmDelete ? "Are you sure?" : "Delete Files"}
                        </button>
                        <button onClick={resetForm} className="flex-1 btn-primary text-sm">
                            Upload Another
                        </button>
                    </div>
                </div>
            </div>
        );
    }


    // ---------- MAIN UPLOAD FORM ----------
    return (
        <div className="relative min-h-screen flex flex-col items-center justify-start gap-6 px-4 sm:px-6 pt-24 pb-20">

            {/* Page Header - Unified H1 for SEO */}
            <div className="w-full max-w-5xl">
                <h1 className="text-2xl lg:text-3xl font-bold text-white uppercase tracking-tight" style={{ fontFamily: 'Space Grotesk, sans-serif' }}>
                    Send Large Files Securely
                </h1>
                <p className="text-sm text-gray-400 mt-1 lg:max-w-sm">
                    Upload up to 2GB. OTP secured, no sign-up needed.
                </p>
            </div>

            {/* Desktop: Two column layout */}
            <div className="w-full max-w-5xl flex flex-col lg:flex-row items-start gap-6">
                {/* Left Info Panel — hidden on mobile */}
                <div
                    className="hidden lg:flex flex-col gap-5 w-64 flex-shrink-0 mt-4"
                >
                    <div className="hidden lg:block mb-4">
                        <div className="text-lg font-bold text-gray-400 uppercase tracking-tighter" style={{ fontFamily: 'Space Grotesk, sans-serif' }}>Quick Guide</div>
                    </div>
                    <div className="glass rounded-2xl p-5 space-y-4">
                        {[
                            { step: '01', label: 'Pick a file or text' },
                            { step: '02', label: 'Choose delivery method' },
                            { step: '03', label: 'Upload & Secure' },
                            { step: '04', label: 'Share the OTP / link' },
                        ].map((s) => (
                            <div key={s.step} className="flex items-center gap-3">
                                <span className="text-[10px] font-bold text-[#3b5af2] bg-[#3b5af2]/10 border border-[#3b5af2]/30 rounded-full px-2 py-1 font-mono flex-shrink-0">{s.step}</span>
                                <span className="text-sm text-gray-300">{s.label}</span>
                            </div>
                        ))}
                    </div>
                    <div className="glass rounded-2xl p-4">
                        <p className="text-xs text-gray-500 leading-relaxed">🔒 Files auto-delete after download or expiry.</p>
                    </div>

                    {/* Server Capacity Limits Dashboard */}
                    {limits && (
                        <div className="glass rounded-2xl p-5 space-y-4">
                            <div className="text-xs font-bold text-gray-400 uppercase tracking-wider flex items-center gap-1.5 border-b border-white/5 pb-2">
                                <Settings size={13} className="text-indigo-400" />
                                <span>Server Resources</span>
                            </div>
                            
                            {/* Email usage */}
                            <div className="space-y-1">
                                <div className="flex justify-between text-[10px] font-semibold text-gray-400">
                                    <span>Emails Sent</span>
                                    <span className={limits.global.emailsSentToday >= 240 ? "text-red-400" : "text-emerald-400"}>
                                        {limits.global.emailsSentToday}/240
                                    </span>
                                </div>
                                <div className="w-full h-1.5 bg-white/5 rounded-full overflow-hidden">
                                    <div 
                                        className={`h-full rounded-full transition-all duration-500 ${limits.global.emailsSentToday >= 240 ? "bg-red-500 shadow-[0_0_8px_rgba(239,68,68,0.5)]" : "bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.5)]"}`}
                                        style={{ width: `${Math.min(100, (limits.global.emailsSentToday / 240) * 100)}%` }}
                                    />
                                </div>
                            </div>

                            {/* Global daily bandwidth usage */}
                            <div className="space-y-1">
                                <div className="flex justify-between text-[10px] font-semibold text-gray-400">
                                    <span>Daily Bandwidth</span>
                                    <span>
                                        {formatBytes(limits.global.uploadsBytesToday)}/6.0 GB
                                    </span>
                                </div>
                                <div className="w-full h-1.5 bg-white/5 rounded-full overflow-hidden">
                                    <div 
                                        className="h-full rounded-full bg-blue-500 shadow-[0_0_8px_rgba(59,130,246,0.5)]"
                                        style={{ width: `${Math.min(100, (limits.global.uploadsBytesToday / (6.0 * 1024 * 1024 * 1024)) * 100)}%` }}
                                    />
                                </div>
                            </div>

                            {/* Daily uploads count */}
                            <div className="space-y-1">
                                <div className="flex justify-between text-[10px] font-semibold text-gray-400">
                                    <span>Daily Uploads</span>
                                    <span>
                                        {limits.global.uploadsToday}/300
                                    </span>
                                </div>
                                <div className="w-full h-1.5 bg-white/5 rounded-full overflow-hidden">
                                    <div 
                                        className="h-full rounded-full bg-violet-500 shadow-[0_0_8px_rgba(139,92,246,0.5)]"
                                        style={{ width: `${Math.min(100, (limits.global.uploadsToday / 300) * 100)}%` }}
                                    />
                                </div>
                            </div>

                            {/* Large Uploads count */}
                            <div className="space-y-1">
                                <div className="flex justify-between text-[10px] font-semibold text-gray-400">
                                    <span>Large Uploads (&gt;250MB)</span>
                                    <span>
                                        {limits.global.largeUploadsToday}/8
                                    </span>
                                </div>
                                <div className="w-full h-1.5 bg-white/5 rounded-full overflow-hidden">
                                    <div 
                                        className="h-full rounded-full bg-amber-500 shadow-[0_0_8px_rgba(245,158,11,0.5)]"
                                        style={{ width: `${Math.min(100, (limits.global.largeUploadsToday / 8) * 100)}%` }}
                                    />
                                </div>
                            </div>

                            {/* Storage Nodes Capacity */}
                            {limits.nodes && limits.nodes.length > 0 && (
                                <div className="space-y-2.5 pt-2 border-t border-white/5">
                                    <div className="text-[8px] uppercase font-black tracking-widest text-gray-500">Storage Node Margins</div>
                                    {limits.nodes.map((node, index) => (
                                        <div key={node.nodeId} className="space-y-1">
                                            <div className="flex justify-between text-[9px] font-bold text-gray-400">
                                                <span>Node {index + 1} ({node.nodeId.substring(0, 5)})</span>
                                                <span className={node.isActive ? "text-indigo-400" : "text-red-400"}>
                                                    {formatBytes(node.bytesUsed)}/{formatBytes(node.bytesLimit)}
                                                </span>
                                            </div>
                                            <div className="w-full h-1 bg-white/5 rounded-full overflow-hidden">
                                                <div 
                                                    className={`h-full rounded-full transition-all ${node.isActive ? "bg-indigo-500 shadow-[0_0_6px_rgba(99,102,241,0.4)]" : "bg-red-500"}`}
                                                    style={{ width: `${Math.min(100, (node.bytesUsed / node.bytesLimit) * 100)}%` }}
                                                />
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                    )}
                </div>

                {/* Main Form */}
                <div
                    className="glass-glow w-full max-w-2xl rounded-3xl p-4 sm:p-8 relative overflow-hidden flex-1"
                >
                    <div className="absolute top-0 left-0 right-0 h-px bg-gradient-to-r from-transparent via-[#3b5af2]/50 to-transparent" />

                    <div className="flex justify-between items-center mb-6">
                        <div>
                            <h2 className="text-lg font-bold text-white" style={{ fontFamily: 'Space Grotesk, sans-serif' }}>Secure Upload</h2>
                            <p className="text-xs text-gray-500 mt-0.5">Choose a delivery method below</p>
                        </div>
                        <button
                            onClick={resetForm}
                            className="text-xs text-gray-500 hover:text-gray-300 transition-colors px-3 py-1.5 rounded-lg hover:bg-white/5"
                        >
                            Clear
                        </button>
                    </div>

                    {/* Error message */}
                    {error && (
                        <div
                            className="flex items-center gap-2 px-4 py-3 mb-4 rounded-2xl bg-red-500/10 border border-red-500/20"
                        >
                            <AlertCircle size={14} className="text-red-400 flex-shrink-0" />
                            <p className="text-sm text-red-300">{error}</p>
                            <button onClick={() => setError('')} className="ml-auto text-red-400 hover:text-red-300"><X size={14} /></button>
                        </div>
                    )}

                    {/* Multi-Channel Tabs */}
                    <div className="flex w-full bg-black/40 backdrop-blur-md rounded-2xl p-1 mb-5 gap-0.5 relative">
                        {tabs.map((tab) => {
                            const active = activeTab === tab.id;
                            const isEmailDisabled = tab.id === 'email' && limits?.global?.emailsSentToday >= 240;
                            return (
                                <button
                                    key={tab.id}
                                    disabled={isEmailDisabled}
                                    onClick={() => { 
                                        if (isEmailDisabled) {
                                            setError("Daily email delivery limit reached for this server. Please use PIN or QR code mode instead.");
                                            return;
                                        }
                                        setActiveTab(tab.id); 
                                        setError(''); 
                                    }}
                                    className={`flex-1 flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 py-2.5 sm:py-2 px-0.5 rounded-xl text-[10px] sm:text-xs font-medium transition-all duration-300 relative z-10 ${
                                        isEmailDisabled
                                            ? 'opacity-30 cursor-not-allowed text-gray-700'
                                            : active
                                                ? 'text-white'
                                                : 'text-gray-500 hover:text-gray-300'
                                    }`}
                                >
                                    {active && (
                                        <div
                                            className="absolute inset-0 bg-[#3b5af2] rounded-xl shadow-lg shadow-[#3b5af2]/30"
                                        />
                                    )}
                                    <span className={`relative z-20 transition-transform duration-300 ${active ? 'scale-110' : 'group-hover:scale-110'}`}>
                                        {tab.icon}
                                    </span>
                                    <span className="relative z-20 leading-tight truncate">{tab.label}</span>
                                </button>
                            );
                        })}
                    </div>

                    {/* Tab Content */}
                    <div
                        className="mb-6 min-h-[130px]"
                    >
                            {activeTab === 'email' && (
                                <div className="space-y-3">
                                    <label className="text-xs font-medium text-gray-400 uppercase tracking-wider">Recipient Emails</label>
                                    <div
                                        className="neo-input flex flex-wrap gap-2 p-2 min-h-[48px] items-center cursor-text"
                                        onClick={() => document.getElementById('email-tag-input')?.focus()}
                                    >
                                        {emails.map(e => (
                                            <div key={e} className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#3b5af2]/20 border border-[#3b5af2]/40 text-[#60a5fa] text-[11px] font-medium">
                                                <span>{e}</span>
                                                <button
                                                    onClick={(ev) => { ev.stopPropagation(); removeEmailTag(e); }}
                                                    className="hover:text-white transition-colors"
                                                >
                                                    <X size={12} />
                                                </button>
                                            </div>
                                        ))}
                                        <input
                                            id="email-tag-input"
                                            type="email"
                                            placeholder={emails.length === 0 ? "someone@example.com" : "add more..."}
                                            className="bg-transparent border-none outline-none text-white text-sm flex-1 min-w-[120px] ml-1 placeholder:text-gray-500"
                                            value={emailInput}
                                            onChange={(e) => {
                                                setEmailInput(e.target.value);
                                                if (error) setError('');
                                            }}
                                            onKeyDown={(e) => {
                                                if (e.key === 'Enter' || e.key === ',') {
                                                    e.preventDefault();
                                                    addEmail();
                                                } else if (e.key === 'Backspace' && !emailInput && emails.length > 0) {
                                                    removeEmailTag(emails[emails.length - 1]);
                                                }
                                            }}
                                            onBlur={() => addEmail()}
                                        />
                                        <button
                                            onClick={(e) => { e.preventDefault(); e.stopPropagation(); addEmail(); }}
                                            className="p-1.5 rounded-lg bg-[#3b5af2]/10 text-[#60a5fa] border border-[#3b5af2]/20 hover:border-[#3b5af2]/50 transition-all flex-shrink-0 ml-auto"
                                            title="Add Email"
                                        >
                                            <Plus size={14} />
                                        </button>
                                    </div>
                                    <div className="flex flex-wrap gap-2">
                                        {['@gmail.com', '@yahoo.com', '@outlook.com'].map(d => (
                                            <button
                                                key={d}
                                                onClick={() => {
                                                    const name = emailInput.split('@')[0];
                                                    if (name) setEmailInput(name + d);
                                                }}
                                                className="text-xs px-3 py-1 rounded-full bg-white/5 border border-white/10 text-gray-400 hover:border-[#3b5af2]/50 hover:text-[#60a5fa] transition-all"
                                            >
                                                {d}
                                            </button>
                                        ))}
                                    </div>
                                    {/* Inline QR + PIN toggles for email mode */}
                                    <div className="flex items-center gap-3 pt-1">
                                        <span className="text-[10px] text-gray-500 uppercase tracking-wider font-semibold">Also generate:</span>
                                        {/* QR Toggle */}
                                        <button
                                            onClick={() => setEmailWithQr(v => !v)}
                                            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium border transition-all ${emailWithQr
                                                    ? 'bg-[#3b5af2]/20 border-[#3b5af2]/50 text-[#60a5fa]'
                                                    : 'bg-white/5 border-white/10 text-gray-500 hover:text-gray-300'
                                                }`}
                                        >
                                            <QrCode size={11} />
                                            QR Code
                                            <span className={`ml-1 w-1.5 h-1.5 rounded-full inline-block transition-colors ${emailWithQr ? 'bg-[#60a5fa]' : 'bg-white/20'
                                                }`} />
                                        </button>
                                        {/* PIN Toggle */}
                                        <button
                                            onClick={() => setEmailWithPin(v => !v)}
                                            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium border transition-all ${emailWithPin
                                                    ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-400'
                                                    : 'bg-white/5 border-white/10 text-gray-500 hover:text-gray-300'
                                                }`}
                                        >
                                            <Hash size={11} />
                                            PIN Code
                                            <span className={`ml-1 w-1.5 h-1.5 rounded-full inline-block transition-colors ${emailWithPin ? 'bg-emerald-400' : 'bg-white/20'
                                                }`} />
                                        </button>
                                    </div>
                                </div>
                            )}
                            {activeTab === 'telegram' && (
                                <div className="glass-glow rounded-3xl p-6 text-center space-y-4 border border-indigo-500/20 bg-indigo-500/5 transition-all hover:bg-indigo-500/10 group">
                                    <div className="w-16 h-16 rounded-2xl bg-indigo-500/10 border border-indigo-500/30 flex items-center justify-center mx-auto group-hover:scale-110 transition-transform duration-500 relative">
                                        <div className="absolute inset-0 bg-indigo-500/20 blur-xl rounded-full opacity-50 group-hover:opacity-100 transition-opacity" />
                                        <Send className="w-8 h-8 text-indigo-400 relative z-10" />
                                    </div>
                                    <div className="space-y-1">
                                        <h3 className="text-lg font-bold text-white tracking-tight" style={{ fontFamily: 'Space Grotesk, sans-serif' }}>
                                            Telegram Connect
                                        </h3>
                                        <p className="text-[10px] text-indigo-400 uppercase font-black tracking-[0.2em]">Maintenance Mode</p>
                                    </div>
                                    <div className="py-3 px-4 rounded-2xl bg-black/40 border border-white/5 backdrop-blur-md">
                                        <p className="text-xs text-gray-400 leading-relaxed font-medium">
                                            We're upgrading our bot logic to support larger transfers and instant notifications. This feature will be back online soon!
                                        </p>
                                    </div>
                                    <div className="flex items-center justify-center gap-2 text-[10px] text-gray-500 font-bold uppercase tracking-widest pt-2">
                                        <div className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse" />
                                        Engineering in Progress
                                    </div>
                                </div>
                            )}
                            {activeTab === 'qr' && (
                                <div className="glass rounded-2xl p-5 flex items-start gap-4">
                                    <div className="w-12 h-12 rounded-2xl bg-[#3b5af2]/10 border border-[#3b5af2]/20 flex items-center justify-center flex-shrink-0">
                                        <QrCode className="w-6 h-6 text-[#3b5af2]" />
                                    </div>
                                    <div className="space-y-1">
                                        <p className="text-sm text-white font-semibold">QR Code Delivery</p>
                                        <p className="text-xs text-gray-400 leading-relaxed">
                                            A scannable QR code will be generated after upload. Anyone with the link or a photo of the code can access your files securely.
                                        </p>
                                    </div>
                                </div>
                            )}
                            {activeTab === 'pin' && (
                                <div className="glass rounded-2xl p-5 flex items-start gap-4">
                                    <div className="w-12 h-12 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center flex-shrink-0">
                                        <Hash className="w-6 h-6 text-emerald-400" />
                                    </div>
                                    <div className="space-y-1">
                                        <p className="text-sm text-white font-semibold">PIN Code Delivery</p>
                                        <p className="text-xs text-gray-400 leading-relaxed">
                                            A short numerical PIN will be generated after upload. Share it in person or over a quick chat for easy access.
                                        </p>
                                    </div>
                                </div>
                            )}
                            {activeTab === 'connect' && (
                                <div className="glass rounded-2xl p-5 text-center space-y-3">
                                    <div className="w-12 h-12 rounded-2xl bg-rose-500/10 border border-rose-500/30 flex items-center justify-center mx-auto">
                                        <Plug className="w-6 h-6 text-rose-400" />
                                    </div>
                                    <p className="text-sm text-white font-semibold">Live Connect — P2P</p>
                                    <p className="text-xs text-gray-400 leading-relaxed">
                                        Real-time browser-to-browser transfers for up to 20 users. Files go directly — no server relay, no limits.
                                    </p>
                                    <button
                                        onClick={() => navigate('/connect?action=create')}
                                        className="btn-primary text-sm flex items-center gap-2 mx-auto"
                                    >
                                        Create Room Now <ArrowRight size={14} />
                                    </button>
                                </div>
                            )}
                        </div>
                    {/* Upload Type (hidden for Connect tab) */}
                    {activeTab !== 'connect' && (
                        <>
                            <div className="mb-4">
                                <div className="flex gap-2">
                                    {[{ val: 'file', label: 'File (max 2GB)' }, { val: 'text', label: 'Encrypted Text' }].map(t => (
                                        <button
                                            key={t.val}
                                            onClick={() => setUploadType(t.val)}
                                            className={`flex-1 py-2.5 rounded-2xl text-xs sm:text-sm font-medium transition-all ${uploadType === t.val
                                                ? 'bg-[#3b5af2]/15 border border-[#3b5af2]/40 text-[#60a5fa]'
                                                : 'bg-black/20 border border-white/5 text-gray-500 hover:text-gray-300'
                                                }`}
                                        >
                                            {t.label}
                                        </button>
                                    ))}
                                </div>
                            </div>

                            {uploadType === 'file' ? (
                                <>
                                    <div className="relative group/zone">
                                        <div
                                            onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
                                            onDragLeave={() => setDragOver(false)}
                                            onDrop={handleDrop}
                                            onClick={() => activeTab !== 'telegram' && document.getElementById('file-upload').click()}
                                            className={`relative border-2 border-dashed rounded-2xl p-7 sm:p-8 text-center transition-all duration-300 mb-3 active:scale-[0.98] ${activeTab === 'telegram' ? 'border-white/5 bg-black/40 blur-[2px] cursor-not-allowed select-none' : dragOver ? 'border-[#3b5af2] bg-[#3b5af2]/10 cursor-pointer' : 'border-white/10 bg-black/20 hover:border-[#3b5af2]/50 hover:bg-[#3b5af2]/5 cursor-pointer'}`}
                                        >
                                            <input id="file-upload" type="file" className="hidden" onChange={handleFileChange} multiple disabled={activeTab === 'telegram'} />
                                            <div className="flex flex-col items-center gap-2">
                                                <div className="w-10 h-10 rounded-2xl bg-white/5 border border-white/10 flex items-center justify-center mx-auto">
                                                    <UploadCloud size={18} className="text-gray-400" />
                                                </div>
                                                <p className="text-sm text-white font-medium">Tap to browse or drag & drop</p>
                                                <p className="text-xs text-gray-500 hidden sm:block">Supports multiple files</p>
                                            </div>
                                        </div>
                                        {activeTab === 'telegram' && (
                                            <div className="absolute inset-0 z-10 flex items-center justify-center bg-black/20 backdrop-blur-[1px] rounded-2xl">
                                                <div className="px-3 py-1.5 rounded-full bg-amber-500/10 border border-amber-500/20 text-amber-500 text-[10px] font-black uppercase tracking-widest">
                                                    Upload Paused
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                    {/* File list */}
                                    {files.length > 0 && (
                                        <div className="space-y-2 mb-6">
                                            {files.map((f, i) => (
                                                <div key={i} className="flex items-center gap-3 px-4 py-2.5 rounded-xl bg-black/20 border border-white/5">
                                                    <FileIcon size={14} className="text-[#60a5fa] flex-shrink-0" />
                                                    <span className="text-sm text-white truncate flex-1">{f.name}</span>
                                                    <span className="text-xs text-gray-500 flex-shrink-0">{(f.size / 1024 / 1024).toFixed(2)} MB</span>
                                                    <button onClick={(e) => { e.stopPropagation(); removeFile(i); }} className="text-gray-500 hover:text-red-400 transition-colors flex-shrink-0">
                                                        <X size={14} />
                                                    </button>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </>
                            ) : (
                                <div className="mb-6 relative group/text">
                                    <div className={`relative transition-all duration-300 ${activeTab === 'telegram' ? 'blur-sm select-none pointer-events-none opacity-40' : ''}`}>
                                        <textarea
                                            rows="5"
                                            className={`neo-input resize-none font-mono text-sm w-full ${showText ? '' : 'blur-sm select-none'}`}
                                            placeholder="Paste sensitive data here..."
                                            value={textData}
                                            onChange={(e) => setTextData(e.target.value)}
                                            disabled={activeTab === 'telegram'}
                                        />
                                        <button
                                            type="button"
                                            onClick={() => setShowText(v => !v)}
                                            className="absolute top-2 right-2 p-1.5 rounded-lg bg-black/40 border border-white/10 text-gray-400 hover:text-white transition-all"
                                            title={showText ? 'Hide text' : 'Show text'}
                                        >
                                            {showText ? <EyeOff size={14} /> : <Eye size={14} />}
                                        </button>
                                    </div>
                                    {activeTab === 'telegram' && (
                                        <div className="absolute inset-0 z-10 flex items-center justify-center bg-black/10 rounded-2xl">
                                            <div className="px-3 py-1.5 rounded-full bg-amber-500/10 border border-amber-500/20 text-amber-500 text-[10px] font-black uppercase tracking-widest">
                                                Text Locked
                                            </div>
                                        </div>
                                    )}
                                    <p className="text-right text-xs text-gray-600 mt-1">{textData.length} chars</p>
                                </div>
                            )}

                            {/* Human Verification (Turnstile) */}
                            {requiresTurnstile && (
                                <div className="flex flex-col items-center justify-center my-5 p-5 border border-dashed border-[#3b5af2]/30 rounded-2xl bg-[#3b5af2]/5 backdrop-blur-sm relative overflow-hidden group">
                                    <div className="absolute top-0 left-0 w-2 h-full bg-[#3b5af2]/40" />
                                    <p className="text-xs font-semibold text-gray-200 mb-2.5 flex items-center gap-1.5">
                                        <AlertCircle size={14} className="text-blue-400 animate-pulse" />
                                        <span>Security Captcha Verification Required</span>
                                    </p>
                                    <p className="text-[10px] text-gray-500 mb-4 max-w-md text-center leading-relaxed">
                                        {isLargeFile 
                                            ? `Large file uploads (${formatBytes(totalSize)} > 250 MB) require safety verification to prevent automated abuse.`
                                            : "Email delivery mode requires human verification to protect recipient mailboxes from spam bots."
                                        }
                                    </p>
                                    <div ref={turnstileRef} className="min-h-[65px] flex items-center justify-center"></div>
                                </div>
                            )}

                            {/* Mobile Collapsible Server Capacity Limits */}
                            {limits && (
                                <div className="lg:hidden mt-4 border border-white/5 rounded-2xl bg-white/5 overflow-hidden">
                                    <button 
                                        type="button"
                                        onClick={() => setShowMobileLimits(!showMobileLimits)}
                                        className="w-full flex justify-between items-center px-4 py-3 text-xs font-bold text-gray-400 hover:text-white transition-colors"
                                    >
                                        <span className="flex items-center gap-1.5">
                                            <Settings size={12} className="text-indigo-400" />
                                            System Storage & Emails
                                        </span>
                                        <span className="text-[10px] text-indigo-400 font-black uppercase tracking-wider">
                                            {showMobileLimits ? "Hide Limits" : "Show Limits"}
                                        </span>
                                    </button>
                                    {showMobileLimits && (
                                        <div className="px-4 pb-4 pt-1 space-y-3.5 border-t border-white/5 bg-black/10">
                                            {/* Email usage */}
                                            <div className="space-y-1">
                                                <div className="flex justify-between text-[10px] font-medium text-gray-400">
                                                    <span>Emails Sent</span>
                                                    <span className={limits.global.emailsSentToday >= 240 ? "text-red-400" : "text-emerald-400"}>
                                                        {limits.global.emailsSentToday}/240
                                                    </span>
                                                </div>
                                                <div className="w-full h-1.5 bg-white/5 rounded-full overflow-hidden">
                                                    <div 
                                                        className={`h-full rounded-full transition-all duration-500 ${limits.global.emailsSentToday >= 240 ? "bg-red-500 shadow-[0_0_8px_rgba(239,68,68,0.5)]" : "bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.5)]"}`}
                                                        style={{ width: `${Math.min(100, (limits.global.emailsSentToday / 240) * 100)}%` }}
                                                    />
                                                </div>
                                            </div>

                                            {/* Global daily bandwidth usage */}
                                            <div className="space-y-1">
                                                <div className="flex justify-between text-[10px] font-medium text-gray-400">
                                                    <span>Daily Bandwidth</span>
                                                    <span>
                                                        {formatBytes(limits.global.uploadsBytesToday)}/6.0 GB
                                                    </span>
                                                </div>
                                                <div className="w-full h-1.5 bg-white/5 rounded-full overflow-hidden">
                                                    <div 
                                                        className="h-full rounded-full bg-blue-500"
                                                        style={{ width: `${Math.min(100, (limits.global.uploadsBytesToday / (6.0 * 1024 * 1024 * 1024)) * 100)}%` }}
                                                    />
                                                </div>
                                            </div>

                                            {/* Daily uploads count */}
                                            <div className="space-y-1">
                                                <div className="flex justify-between text-[10px] font-medium text-gray-400">
                                                    <span>Daily Uploads</span>
                                                    <span>
                                                        {limits.global.uploadsToday}/300
                                                    </span>
                                                </div>
                                                <div className="w-full h-1.5 bg-white/5 rounded-full overflow-hidden">
                                                    <div 
                                                        className="h-full rounded-full bg-violet-500"
                                                        style={{ width: `${Math.min(100, (limits.global.uploadsToday / 300) * 100)}%` }}
                                                    />
                                                </div>
                                            </div>

                                            {/* Large Uploads count */}
                                            <div className="space-y-1">
                                                <div className="flex justify-between text-[10px] font-medium text-gray-400">
                                                    <span>Large Uploads (&gt;250MB)</span>
                                                    <span>
                                                        {limits.global.largeUploadsToday}/8
                                                    </span>
                                                </div>
                                                <div className="w-full h-1.5 bg-white/5 rounded-full overflow-hidden">
                                                    <div 
                                                        className="h-full rounded-full bg-amber-500"
                                                        style={{ width: `${Math.min(100, (limits.global.largeUploadsToday / 8) * 100)}%` }}
                                                    />
                                                </div>
                                            </div>

                                            {/* Storage Node statuses */}
                                            {limits.nodes && limits.nodes.length > 0 && (
                                                <div className="space-y-2.5 pt-2 border-t border-white/5">
                                                    <div className="text-[8px] uppercase font-black tracking-widest text-gray-500">Storage Node Margins</div>
                                                    {limits.nodes.map((node, index) => (
                                                        <div key={node.nodeId} className="space-y-1">
                                                            <div className="flex justify-between text-[9px] font-bold text-gray-400">
                                                                <span>Node {index + 1} ({node.nodeId.substring(0, 5)})</span>
                                                                <span className={node.isActive ? "text-indigo-400" : "text-red-400"}>
                                                                    {formatBytes(node.bytesUsed)}/{formatBytes(node.bytesLimit)}
                                                                </span>
                                                            </div>
                                                            <div className="w-full h-1 bg-white/5 rounded-full overflow-hidden">
                                                                <div 
                                                                    className={`h-full rounded-full transition-all ${node.isActive ? "bg-indigo-500" : "bg-red-500"}`}
                                                                    style={{ width: `${Math.min(100, (node.bytesUsed / node.bytesLimit) * 100)}%` }}
                                                                />
                                                            </div>
                                                        </div>
                                                    ))}
                                                </div>
                                            )}
                                        </div>
                                    )}
                                </div>
                            )}

                            {/* Bottom Actions */}
                            <div className="mt-6 space-y-2 sm:space-y-0 sm:flex sm:items-center sm:justify-between sm:gap-4">
                                <button
                                    type="button"
                                    onClick={() => setShowAdvanced(true)}
                                    className="w-full sm:w-auto flex items-center justify-center gap-2 text-xs text-gray-400 hover:text-white transition-all px-4 py-3 rounded-2xl border border-white/10 hover:bg-white/5"
                                >
                                    <Settings size={14} />
                                    <span>Advanced Security</span>
                                </button>
                                <button
                                    type="button"
                                    onClick={handleUpload}
                                    disabled={loading || activeTab === 'telegram' || exceedsGlobalMax || isLocked}
                                    className={`w-full sm:w-auto flex items-center gap-2 text-sm px-8 py-4 justify-center transition-all ${
                                        activeTab === 'telegram'
                                            ? 'bg-amber-500/5 border border-amber-500/20 text-amber-500/60 cursor-not-allowed rounded-2xl'
                                            : exceedsGlobalMax
                                                ? 'bg-red-500/10 border border-red-500/20 text-red-500/60 cursor-not-allowed rounded-2xl font-bold'
                                                : isLocked
                                                    ? 'bg-amber-500/10 border border-amber-500/20 text-amber-500/60 cursor-not-allowed rounded-2xl font-bold'
                                                    : 'btn-primary disabled:opacity-50'
                                    }`}
                                >
                                    {loading ? (
                                        <Loader2 size={16} className="animate-spin" />
                                    ) : activeTab === 'telegram' ? (
                                        <AlertCircle size={16} />
                                    ) : exceedsGlobalMax ? (
                                        <AlertCircle size={16} />
                                    ) : isLocked ? (
                                        <Lock size={16} />
                                    ) : (
                                        <UploadCloud size={16} />
                                    )}
                                    <span className="font-bold uppercase tracking-widest text-[11px]">
                                        {loading 
                                            ? 'Uploading...' 
                                            : activeTab === 'telegram' 
                                                ? 'Under Maintenance' 
                                                : exceedsGlobalMax
                                                    ? 'Payload Exceeds 2GB'
                                                    : isLocked
                                                        ? 'Verify to Upload'
                                                        : 'Upload & Secure'
                                        }
                                    </span>
                                </button>
                            </div>
                        </>
                    )}
                </div>

                {/* Advanced Modal */}
                {showAdvanced && (
                    <div className="fixed inset-0 z-[1000] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/80 backdrop-blur-xl">
                        {/* Hide global app header/footer when modal is open */}
                        <style>{`
                            header, footer, .decorative-element { 
                                display: none !important; 
                            }
                            body {
                                overflow: hidden !important;
                            }
                        `}</style>
                        <div
                            className="glass-glow w-full max-w-lg rounded-t-[2.5rem] sm:rounded-[2.5rem] relative shadow-2xl shadow-indigo-500/20 flex flex-col max-h-[92vh]"
                        >
                            {/* Gradient top line */}
                            <div className="absolute top-0 left-0 right-0 h-px bg-gradient-to-r from-transparent via-[#3b5af2]/50 to-transparent rounded-full pointer-events-none" />

                            {/* ── Sticky Header ── */}
                            <div className="flex-shrink-0 px-6 sm:px-8 pt-6 pb-4 border-b border-white/5">
                                {/* Mobile Drawer Handle */}
                                <div className="w-12 h-1.5 bg-white/10 rounded-full mx-auto mb-5 sm:hidden" />
                                <div className="flex justify-between items-start">
                                    <div>
                                        <h3 className="text-xl font-bold text-white tracking-tight" style={{ fontFamily: 'Space Grotesk, sans-serif' }}>
                                            Advanced Security
                                        </h3>
                                        <p className="text-xs text-gray-500 mt-0.5 uppercase tracking-[0.1em] font-bold">Policy Configuration</p>
                                    </div>
                                    <button onClick={() => setShowAdvanced(false)} className="text-gray-500 hover:text-white transition-colors p-2 hover:bg-white/5 rounded-full">
                                        <X size={20} />
                                    </button>
                                </div>
                            </div>

                            {/* ── Scrollable Body ── */}
                            <div className="flex-1 overflow-y-auto px-6 sm:px-8 py-6 space-y-7">

                                {/* ── SECTION 1: D-OTP Manager (Email only) ── */}
                                {activeTab === 'email' && (
                                    <div className="space-y-4">
                                        <div className="flex items-center gap-2 text-violet-400">
                                            <Send size={13} className="flex-shrink-0" />
                                            <span className="text-[10px] uppercase font-black tracking-widest">D-OTP Manager</span>
                                        </div>
                                        <div className="grid grid-cols-2 gap-3">
                                            <div className="space-y-1.5">
                                                <label className="text-[10px] text-gray-500 uppercase font-black tracking-wider block">OTP Length</label>
                                                <div className="relative">
                                                    <Hash className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" size={13} />
                                                    <input
                                                        type="number"
                                                        className="neo-input py-3 pl-9 text-sm w-full"
                                                        value={otpLength}
                                                        onChange={(e) => setOtpLength(Number(e.target.value))}
                                                        min="4" max="12"
                                                    />
                                                </div>
                                            </div>
                                            <div className="space-y-1.5">
                                                <label className="text-[10px] text-gray-500 uppercase font-black tracking-wider block">OTP Type</label>
                                                <select
                                                    className="neo-input py-3 text-sm w-full"
                                                    value={otpType}
                                                    onChange={(e) => setOtpType(e.target.value)}
                                                >
                                                    <option value="numeric">Numbers only</option>
                                                    <option value="alphanumeric">Alphanumeric</option>
                                                </select>
                                            </div>
                                        </div>
                                    </div>
                                )}

                                {/* ── SECTION 2: File Access & Policy ── */}
                                {activeTab !== 'telegram' && (
                                    <div className="space-y-4">
                                        <div className="flex items-center gap-2 text-rose-400">
                                            <Eye size={13} className="flex-shrink-0" />
                                            <span className="text-[10px] uppercase font-black tracking-widest">File Access &amp; Policy</span>
                                        </div>

                                        {/* Link Policy toggle — always visible */}
                                        <div className="space-y-1.5">
                                            <label className="text-[10px] text-gray-500 uppercase font-black tracking-wider block">Link Policy</label>
                                            <div className="flex gap-2">
                                                {[
                                                    { val: 'download', label: '⬇ Download Only' },
                                                    { val: 'open', label: '👁 View in Browser' },
                                                ].map(opt => (
                                                    <button
                                                        key={opt.val}
                                                        type="button"
                                                        onClick={() => setViewOption(opt.val)}
                                                        className={`flex-1 py-2.5 px-3 rounded-xl text-xs font-semibold transition-all border ${viewOption === opt.val
                                                                ? 'bg-rose-500/15 border-rose-500/40 text-rose-300'
                                                                : 'bg-white/5 border-white/10 text-gray-400 hover:text-gray-200 hover:border-white/20'
                                                            }`}
                                                    >
                                                        {opt.label}
                                                    </button>
                                                ))}
                                            </div>
                                        </div>

                                        {/* DRM options — only if View-Only selected */}
                                        {viewOption === 'open' && (
                                            <div
                                                className="grid grid-cols-2 gap-3 pt-1"
                                            >
                                                <label
                                                    onClick={() => setBlockScreenshots(!blockScreenshots)}
                                                    className={`flex items-center gap-3 p-3.5 rounded-2xl border transition-all cursor-pointer ${blockScreenshots ? 'bg-indigo-500/10 border-indigo-500/40 text-white' : 'bg-white/5 border-white/5 text-gray-400 hover:border-white/10'}`}
                                                >
                                                    <div className={`w-4 h-4 rounded border flex items-center justify-center flex-shrink-0 transition-all ${blockScreenshots ? 'bg-indigo-500 border-transparent shadow-[0_0_10px_rgba(99,102,241,0.5)]' : 'border-gray-600'}`}>
                                                        {blockScreenshots && <CheckCircle size={12} />}
                                                    </div>
                                                    <div className="flex flex-col min-w-0">
                                                        <span className="text-xs font-semibold leading-tight">Block Saving &amp; Printing</span>
                                                        <span className="text-[9px] text-indigo-400/60 font-medium">DRM Protected</span>
                                                    </div>
                                                </label>

                                                <label
                                                    onClick={() => setWatermark(!watermark)}
                                                    className={`flex items-center gap-3 p-3.5 rounded-2xl border transition-all cursor-pointer ${watermark ? 'bg-indigo-500/10 border-indigo-500/40 text-white' : 'bg-white/5 border-white/5 text-gray-400 hover:border-white/10'}`}
                                                >
                                                    <div className={`w-4 h-4 rounded border flex items-center justify-center flex-shrink-0 transition-all ${watermark ? 'bg-indigo-500 border-transparent shadow-[0_0_10px_rgba(99,102,241,0.5)]' : 'border-gray-600'}`}>
                                                        {watermark && <CheckCircle size={12} />}
                                                    </div>
                                                    <div className="flex flex-col min-w-0">
                                                        <span className="text-xs font-semibold leading-tight">Watermark</span>
                                                        <span className="text-[9px] text-indigo-400/60 font-medium">Dynamic Overlay</span>
                                                    </div>
                                                </label>
                                            </div>
                                        )}
                                    </div>
                                )}

                                {/* ── SECTION 3: File Expiry and Management ── */}
                                <div className="space-y-4">
                                    <div className="flex items-center gap-2 text-emerald-400">
                                        <Trash2 size={13} className="flex-shrink-0" />
                                        <span className="text-[10px] uppercase font-black tracking-widest">File Expiry and Management</span>
                                    </div>

                                    {isLargeFile && (
                                        <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/20 text-amber-400 flex items-start gap-3">
                                            <AlertCircle size={16} className="mt-0.5 flex-shrink-0 animate-pulse" />
                                            <div className="text-xs">
                                                <p className="font-bold uppercase tracking-wider text-[9px] mb-0.5">Payload Protection Active</p>
                                                <p className="text-gray-300 font-medium text-[11px] leading-relaxed">
                                                    Files larger than 250 MB are restricted to a maximum 1-hour expiry and 1 download access for server capacity and cost conservation.
                                                </p>
                                            </div>
                                        </div>
                                    )}

                                    {/* Download / Access Limit */}
                                    <div className="space-y-1.5">
                                        <label className="text-[10px] text-gray-500 uppercase font-black tracking-wider block">Access Limit</label>
                                        <select
                                            disabled={isLargeFile}
                                            className={`neo-input py-3 text-sm w-full ${isLargeFile ? 'opacity-50 cursor-not-allowed bg-black/40' : ''}`}
                                            value={maxDownloads}
                                            onChange={(e) => setMaxDownloads(Number(e.target.value))}
                                        >
                                            <option value={1}>1 Access</option>
                                            <option value={3}>3 Accesses</option>
                                            <option value={10}>10 Accesses</option>
                                        </select>
                                    </div>

                                    {/* Time Pickers */}
                                    <div className="grid grid-cols-4 gap-2">
                                        {[
                                            { label: 'Days', state: expiryDays, set: setExpiryDays },
                                            { label: 'Hrs', state: expiryHours, set: setExpiryHours },
                                            { label: 'Min', state: expiryMinutes, set: setExpiryMinutes },
                                            { label: 'Sec', state: expirySeconds, set: setExpirySeconds },
                                        ].map((item) => (
                                            <div key={item.label} className="group relative">
                                                <div className={`flex flex-col items-center gap-1.5 p-3 rounded-2xl bg-white/5 border border-white/5 group-focus-within:border-emerald-500/50 transition-all ${isLargeFile ? 'opacity-50 cursor-not-allowed' : ''}`}>
                                                    <input
                                                        type="number"
                                                        disabled={isLargeFile}
                                                        className={`bg-transparent border-none text-white text-lg font-bold text-center w-full focus:outline-none placeholder-gray-700 ${isLargeFile ? 'cursor-not-allowed text-gray-500' : ''}`}
                                                        value={item.state}
                                                        onChange={(e) => item.set(Number(e.target.value))}
                                                        min="0"
                                                    />
                                                    <span className="text-[8px] text-gray-500 uppercase font-black tracking-tighter">{item.label}</span>
                                                </div>
                                            </div>
                                        ))}
                                    </div>

                                    {/* Disposal Preview Banner */}
                                    <div className="p-4 rounded-2xl bg-emerald-500/5 border border-emerald-500/10 flex items-center gap-3">
                                        <div className="p-2.5 rounded-xl bg-emerald-500/10 text-emerald-400 flex-shrink-0">
                                            <AlertCircle size={16} />
                                        </div>
                                        <div>
                                            <p className="text-[9px] text-emerald-400 uppercase font-black tracking-widest mb-0.5">Auto-Delete At</p>
                                            <p className="text-sm text-gray-200 font-bold tracking-tight">
                                                {(() => {
                                                    const totalSec = (expiryDays * 86400) + (expiryHours * 3600) + (expiryMinutes * 60) + (expirySeconds || 0);
                                                    if (totalSec === 0) return 'Never (Persistent)';
                                                    const expiryDate = new Date(Date.now() + totalSec * 1000);
                                                    return expiryDate.toLocaleString('en-US', {
                                                        day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
                                                        hour12: true
                                                    });
                                                })()}
                                            </p>
                                        </div>
                                    </div>
                                </div>

                            </div>{/* end scrollable body */}

                            {/* ── Sticky Footer Button ── */}
                            <div className="flex-shrink-0 px-6 sm:px-8 py-5 border-t border-white/5">
                                <button
                                    onClick={() => setShowAdvanced(false)}
                                    className="btn-primary w-full py-4 text-sm font-bold shadow-xl shadow-indigo-500/20 active:scale-[0.98] transition-all"
                                >
                                    ✓ Apply Configuration
                                </button>
                            </div>
                        </div>
                    </div>
                )}
            </div>
            {adGateOpen && <AdGate
                open={adGateOpen}
                description="To secure your encrypted upload tunnel, please wait for verification to complete."
                actionLabel="Unlock & Upload Files"
                onComplete={() => {
                    console.log("AdGate onComplete triggered in Upload.jsx");
                    setAdGateOpen(false);
                    handleUpload(true);
                }}
            />}
        </div>
    );
};

export default Upload;




