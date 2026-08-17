import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import {
    Mail, Send, Hash, Plug, CheckCircle, RefreshCcw, Download,
    Loader2, AlertCircle, X, FileIcon, Eye, Lock, Shield, Droplets, ArrowLeft, Copy
} from 'lucide-react';
import JSZip from 'jszip';

import { cfReceive, cfValidateOtp, cfResendOtp, getKeyFromUrlHash, cfGetLimits, triggerDownload, cfConsumeDownload } from '../cf-api';




const tabs = [
    { id: 'email', icon: <Mail size={15} />, label: 'Email' },
    { id: 'pin', icon: <Hash size={15} />, label: 'PIN' },
    //{ id: 'telegram', icon: <Send size={15} />,  label: 'Telegram' },// Disabled as it's not working
];

const CONNECT_PIN_LENGTH = 6;

// ── DRM Viewer Modal ──────────────────────────────────────────────────────────
const DrmViewer = ({ url, fileName, watermarkText, blockScreenshots, remainingCount, onClose }) => {
    const containerRef = useRef(null);

    // Inject CSS-level screenshot deterrents and hide app UI
    useEffect(() => {
        const style = document.createElement('style');
        style.id = '__drm-viewer-shell-hide';
        // Hide Header and Footer strictly while viewer is open
        // Also add blur-on-blur and block selections
        style.textContent = `
            header, footer, nav, .decorative-element { display: none !important; }
            body { overflow: hidden !important; }
            .drm-blur-protected { transition: filter 0.3s ease, opacity 0.3s ease; }
            .window-blurred .drm-blur-protected { filter: blur(60px) brightness(0.1) !important; opacity: 0 !important; }
            .window-blurred .drm-protection-overlay { display: flex !important; }
        `;
        document.head.appendChild(style);

        // Window focus/blur protection
        const onBlur = () => document.body.classList.add('window-blurred');
        const onFocus = () => document.body.classList.remove('window-blurred');
        window.addEventListener('blur', onBlur);
        window.addEventListener('focus', onFocus);

        // Block context & keyboard
        const noCtx = (e) => e.preventDefault();
        const noKey = (e) => {
            if (
                (e.ctrlKey || e.metaKey) && ['p', 'P', 's', 'S', 'a', 'A', 'c', 'C'].includes(e.key)
            ) { e.preventDefault(); e.stopPropagation(); return false; }
            if (e.key === 'PrintScreen') {
                e.preventDefault();
                alert("Screenshots are blocked for this protected session.");
                return false;
            }
        };

        if (blockScreenshots) {
            document.addEventListener('contextmenu', noCtx);
            document.addEventListener('keydown', noKey);
        }

        return () => {
            document.getElementById('__drm-viewer-shell-hide')?.remove();
            document.body.classList.remove('window-blurred');
            window.removeEventListener('blur', onBlur);
            window.removeEventListener('focus', onFocus);
            document.removeEventListener('contextmenu', noCtx);
            document.removeEventListener('keydown', noKey);
        };
    }, [blockScreenshots]);

    const mimeGuess = (() => {
        const ext = fileName.split('.').pop().toLowerCase();
        const map = {
            pdf: 'application/pdf',
            png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif',
            webp: 'image/webp', svg: 'image/svg+xml',
            mp4: 'video/mp4', webm: 'video/webm', ogg: 'video/ogg',
            mp3: 'audio/mpeg', wav: 'audio/wav',
            txt: 'text/plain',
        };
        return map[ext] || 'application/octet-stream';
    })();

    const isImage = mimeGuess.startsWith('image/');
    const isVideo = mimeGuess.startsWith('video/');
    const isAudio = mimeGuess.startsWith('audio/');
    const isPdf = mimeGuess === 'application/pdf';
    const isText = mimeGuess === 'text/plain';

    return (
        <div className="fixed inset-0 z-[99999] bg-[#060811] flex flex-col items-stretch overflow-hidden">
            {/* DRM Protection Overlay (Only shown when window blurred) */}
            <div className="drm-protection-overlay fixed inset-0 z-[100000] hidden flex-col items-center justify-center bg-black/90 backdrop-blur-3xl text-center p-10">
                <Lock size={48} className="text-indigo-400 mb-6" />
                <h3 className="text-2xl font-bold text-white mb-2">Protected Session</h3>
                <p className="text-gray-400 max-w-sm">Content is hidden to protect digital rights. Returns when you focus memory back to this tab.</p>
            </div>

            {/* Header */}
            <div className="flex items-center justify-between px-6 py-4 border-b border-white/10 bg-black/80 backdrop-blur-md flex-shrink-0 relative z-10">
                <div className="flex items-center gap-5">
                    <div className="flex flex-col">
                        <div className="flex items-center gap-2">
                            <Shield size={14} className="text-indigo-400" />
                            <span className="text-sm font-bold text-white truncate max-w-[200px] sm:max-w-md">{fileName}</span>
                            {blockScreenshots && (
                                <span className="text-[8px] bg-red-500/20 border border-red-500/40 text-red-500 px-2 py-0.5 rounded-full font-black uppercase tracking-widest ml-1 shadow-[0_0_10px_rgba(239,68,68,0.2)]">
                                    DRM Active
                                </span>
                            )}
                        </div>
                        <div className="flex items-center gap-2 mt-1">
                            <p className="text-[10px] text-emerald-400 font-bold uppercase tracking-widest">
                                Session Access: {remainingCount !== undefined ? `${remainingCount} left` : 'Active'}
                            </p>
                            <span className="text-[8px] text-gray-500 italic font-medium hidden sm:inline">
                                (Screenshots blocked where supported; physical capture is still possible)
                            </span>
                        </div>
                    </div>
                </div>
                <div className="flex items-center gap-4">
                    <button
                        onClick={onClose}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-gray-400 hover:text-white hover:bg-white/10 transition-all text-xs font-bold uppercase tracking-widest"
                    >
                        <ArrowLeft size={14} /> Back
                    </button>
                    <button
                        onClick={onClose}
                        className="p-2 rounded-full text-gray-400 hover:text-white hover:bg-white/10 transition-all"
                    ><X size={18} /></button>
                </div>
            </div>

            {/* Viewer area */}
            <div
                ref={containerRef}
                className="relative flex-1 overflow-auto flex items-center justify-center drm-blur-protected"
                style={blockScreenshots ? { WebkitUserSelect: 'none', userSelect: 'none' } : {}}
            >
                {/* Watermark overlay */}
                {watermarkText && (
                    <div
                        className="absolute inset-0 z-10 pointer-events-none overflow-hidden"
                        aria-hidden="true"
                    >
                        {Array.from({ length: 20 }).map((_, i) => (
                            <span
                                key={i}
                                className="absolute text-white/10 font-bold text-sm select-none"
                                style={{
                                    top: `${(i % 5) * 22 + 3}%`,
                                    left: `${Math.floor(i / 5) * 26 + 2}%`,
                                    transform: 'rotate(-35deg)',
                                    whiteSpace: 'nowrap',
                                    fontSize: '13px',
                                    letterSpacing: '2px',
                                }}
                            >
                                {watermarkText}
                            </span>
                        ))}
                    </div>
                )}

                {/* DRM: show content */}
                {isImage && (
                    <img
                        src={url}
                        alt={fileName}
                        className="max-h-[80vh] max-w-full object-contain rounded-xl shadow-2xl"
                        draggable="false"
                        onContextMenu={(e) => blockScreenshots && e.preventDefault()}
                        style={{ pointerEvents: blockScreenshots ? 'none' : 'auto' }}
                    />
                )}
                {isVideo && (
                    <video
                        src={url}
                        controls
                        controlsList="nodownload"
                        disablePictureInPicture
                        className="max-w-full max-h-[80vh] rounded-xl"
                        onContextMenu={(e) => blockScreenshots && e.preventDefault()}
                    />
                )}
                {isAudio && (
                    <div className="flex flex-col items-center gap-4 p-8">
                        <div className="w-20 h-20 rounded-2xl bg-indigo-500/20 flex items-center justify-center">
                            <FileIcon size={36} className="text-indigo-400" />
                        </div>
                        <p className="text-white font-semibold">{fileName}</p>
                        <audio src={url} controls controlsList="nodownload" className="w-64" />
                    </div>
                )}
                {isPdf && (
                    <iframe
                        src={`${url}#toolbar=0&navpanes=0`}
                        title={fileName}
                        className="w-full h-full border-none rounded-xl"
                        style={{ minHeight: '80vh' }}
                    />
                )}
                {isText && <TextViewer url={url} blockScreenshots={blockScreenshots} />}
                {!isImage && !isVideo && !isAudio && !isPdf && !isText && (
                    <div className="text-center p-8 space-y-3">
                        <FileIcon size={48} className="text-gray-500 mx-auto" />
                        <p className="text-gray-400 text-sm">Preview not available for this file type.</p>
                        <p className="text-gray-600 text-xs">{fileName}</p>
                    </div>
                )}
            </div>
        </div>
    );
};

// ── Text file viewer helper ───────────────────────────────────────────────────
const TextViewer = ({ url, blockScreenshots }) => {
    const [text, setText] = useState('');
    const [loading, setLoading] = useState(true);
    useEffect(() => {
        fetch(url).then(r => r.text()).then(t => { setText(t); setLoading(false); }).catch(() => setLoading(false));
    }, [url]);
    if (loading) return <Loader2 size={28} className="animate-spin text-indigo-400" />;
    return (
        <pre
            className="max-w-3xl w-full p-6 text-sm text-gray-200 whitespace-pre-wrap font-mono bg-black/40 rounded-2xl m-4 overflow-auto"
            style={blockScreenshots ? { WebkitUserSelect: 'none', userSelect: 'none' } : {}}
        >{text}</pre>
    );
};

// ── Main Receive Component ────────────────────────────────────────────────────
const Receive = () => {
    const [searchParams] = useSearchParams();
    const navigate = useNavigate();
    const [activeTab, setActiveTab] = useState('email');

    useEffect(() => {
        document.title = "Receive & Download Files | ShareMate";
    }, []);
    // ── Email tab ──────────────────────────────────────────────────────────────
    const [senderEmail, setSenderEmail] = useState('');
    const [otp, setOtp] = useState('');
    const [error, setError] = useState('');
    const [isValidated, setIsValidated] = useState(false);
    const [loading, setLoading] = useState(false);
    const [statusMsg, setStatusMsg] = useState('');
    const [copiedCode, setCopiedCode] = useState(false);
    const [copiedPin, setCopiedPin] = useState(false);
    const [successMsg, setSuccessMsg] = useState('');
    const [files, setFiles] = useState([]);
    const [downloadedFilesMap, setDownloadedFilesMap] = useState({});
    const [isZipDownloaded, setIsZipDownloaded] = useState(false);
    const [isSessionConsumed, setIsSessionConsumed] = useState(false);
    const [remainingViews, setRemainingViews] = useState(null);
    const [viewMode, setViewMode] = useState('download');  // 'download' | 'open'
    const [maxDownloads] = useState(3);
    const [blockScreenshots, setBlockScreenshots] = useState(false);
    const [watermarkEnabled, setWatermarkEnabled] = useState(false);
    const [accessCounts, setAccessCounts] = useState({});  // unified: view + download
    const [fileErrors, setFileErrors] = useState({});
    const [activeFileId, setActiveFileId] = useState(null);   // currently loading
    const [isBulkActive, setIsBulkActive] = useState(false);

    // ── DRM Viewer State ──────────────────────────────────────────────────────
    const [viewerOpen, setViewerOpen] = useState(false);
    const [viewerUrl, setViewerUrl] = useState('');
    const [viewerFile, setViewerFile] = useState(null);

    // ── PIN tab ────────────────────────────────────────────────────────────────
    const [pinCode, setPinCode] = useState('');

    // ── Resend OTP ─────────────────────────────────────────────────────────────
    const [resendLoading, setResendLoading] = useState(false);
    const [resendMsg, setResendMsg] = useState('');
    const [limits, setLimits] = useState(null);
    const [turnstileToken, setTurnstileToken] = useState(null);
    const [turnstileLoaded, setTurnstileLoaded] = useState(false);
    const [turnstileWidgetId, setTurnstileWidgetId] = useState(null);
    const turnstileRef = useRef(null);

    // Ad-Gate (Ad-Wall) states


    useEffect(() => {
        cfGetLimits().then(setLimits).catch(() => { });
    }, []);

    useEffect(() => {
        if (!window.turnstile) {
            if (!document.getElementById('cloudflare-turnstile-script')) {
                const script = document.createElement('script');
                script.id = 'cloudflare-turnstile-script';
                script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
                script.async = true;
                script.defer = true;
                script.onload = () => setTurnstileLoaded(true);
                document.body.appendChild(script);
            }
        } else {
            setTurnstileLoaded(true);
        }
    }, []);

    useEffect(() => {
        if (activeTab !== 'email' || !turnstileLoaded || !window.turnstile || !turnstileRef.current) return;
        let localWidgetId = null;
        try {
            localWidgetId = window.turnstile.render(turnstileRef.current, {
                sitekey: limits?.turnstileSiteKey || '0x4AAAAAADW1ZGdGr1xg-L7l',
                callback: (token) => setTurnstileToken(token),
                'expired-callback': () => setTurnstileToken(null),
                'error-callback': () => setTurnstileToken(null),
            });
            setTurnstileWidgetId(localWidgetId);
        } catch (e) {
            console.error('Failed to render Turnstile widget:', e);
        }

        return () => {
            if (localWidgetId && window.turnstile) {
                try {
                    window.turnstile.remove(localWidgetId);
                } catch (e) {
                    console.error('Failed to remove Turnstile widget:', e);
                }
                setTurnstileWidgetId(null);
                setTurnstileToken(null);
            }
        };
    }, [activeTab, turnstileLoaded, limits]);

    // Unzip/Decryption Refs
    const decryptedBufferRef = useRef(null);
    const zipInstanceRef = useRef(null);
    const originalFilenameRef = useRef(null);
    const contentTypeRef = useRef(null);

    // ── Form helpers ───────────────────────────────────────────────────────────
    const resetForm = () => {
        setSenderEmail(''); setOtp(''); setIsValidated(false); setError('');
        setSuccessMsg(''); setPinCode(''); setResendMsg('');
        setFiles([]); setAccessCounts({}); setFileErrors({}); setActiveFileId(null);
        setViewerOpen(false); setViewerUrl(''); setViewerFile(null);
        setBlockScreenshots(false); setWatermarkEnabled(false);
        decryptedBufferRef.current = null;
        zipInstanceRef.current = null;
        originalFilenameRef.current = null;
        contentTypeRef.current = null;
    };

    // Watermark text: use email if available, else generic
    const watermarkText = watermarkEnabled
        ? (senderEmail ? `${senderEmail} • Confidential` : 'Confidential • Sharemate')
        : null;

    // Helper: check if file type supports inline viewing
    const isViewableFile = (fileName) => {
        const ext = (fileName || '').split('.').pop().toLowerCase();
        const viewableExts = [
            'png', 'jpg', 'jpeg', 'webp', 'gif', 'svg', 'bmp',
            'mp4', 'webm', 'mov', 'ogg', 'mkv',
            'mp3', 'wav', 'm4a', 'aac', 'flac',
            'pdf',
            'txt', 'text', 'js', 'jsx', 'ts', 'tsx', 'py', 'json', 'html', 'htm', 'css', 'scss',
            'md', 'markdown', 'c', 'cpp', 'h', 'java', 'rs', 'go', 'sql', 'sh',
            'yaml', 'yml', 'xml', 'env', 'log', 'ini', 'csv'
        ];
        return viewableExts.includes(ext);
    };

    // Anti-screenshot: inject CSS into main doc when viewing
    const applyDrmToDocument = useCallback((enable) => {
        const existing = document.getElementById('__page-drm');
        if (enable) {
            if (existing) return;
            const s = document.createElement('style');
            s.id = '__page-drm';
            s.textContent = `
                * { -webkit-user-select: none !important; user-select: none !important; }
            `;
            document.head.appendChild(s);
        } else {
            existing?.remove();
        }
    }, []);

    useEffect(() => {
        if (blockScreenshots && isValidated) {
            applyDrmToDocument(true);
            const noCtx = (e) => e.preventDefault();
            const noKey = (e) => {
                if ((e.ctrlKey || e.metaKey) && ['p', 'P', 's', 'S', 'c', 'C', 'a', 'A'].includes(e.key)) {
                    e.preventDefault(); return false;
                }
                if (e.key === 'PrintScreen') { e.preventDefault(); return false; }
            };
            document.addEventListener('contextmenu', noCtx);
            document.addEventListener('keydown', noKey);
            return () => {
                applyDrmToDocument(false);
                document.removeEventListener('contextmenu', noCtx);
                document.removeEventListener('keydown', noKey);
            };
        } else {
            applyDrmToDocument(false);
        }
    }, [blockScreenshots, isValidated, applyDrmToDocument]);

    const processDecryptedResult = async (result) => {
        decryptedBufferRef.current = result.decryptedBuffer;
        originalFilenameRef.current = result.filename;
        contentTypeRef.current = result.contentType;

        // Reset errors and session tracking
        setFileErrors({});
        setAccessCounts({});
        setDownloadedFilesMap({});
        setIsZipDownloaded(false);
        setIsSessionConsumed(false);

        if (result.downloadsRemaining !== undefined && result.downloadsRemaining !== null) {
            setRemainingViews(result.downloadsRemaining);
        } else if (result.maxDownloads) {
            setRemainingViews(Math.max(0, result.maxDownloads - (result.downloadCount || 0)));
        }

        if (result.type === 'text') {
            const textObj = {
                file_id: 'text',
                file_name: result.filename || 'text_snippet.txt',
                size: result.text.length,
                isText: true,
                textContent: result.text,
                downloads: 0
            };
            setFiles([textObj]);
            setSuccessMsg('Text content decrypted successfully!');
            if (result.viewOption === 'open') {
                const blob = new Blob([result.text], { type: 'text/plain;charset=utf-8' });
                const blobUrl = URL.createObjectURL(blob);
                setViewerFile(textObj);
                setViewerUrl(blobUrl);
                setViewerOpen(true);
            }
        } else {
            // Check if it's a ZIP archive
            const isZip = result.filename?.toLowerCase().endsWith('.zip') || result.contentType === 'application/zip';
            if (isZip && result.decryptedBuffer) {
                try {
                    setSuccessMsg('Extracting file structure...');
                    const zip = await JSZip.loadAsync(result.decryptedBuffer);
                    zipInstanceRef.current = zip;

                    const zipFiles = [];
                    zip.forEach((relativePath, zipEntry) => {
                        if (!zipEntry.dir) {
                            // Find uncompressed size if available, fallback to 0
                            const size = zipEntry._data?.uncompressedSize || 0;
                            zipFiles.push({
                                file_id: zipEntry.name,
                                file_name: zipEntry.name,
                                size: size,
                                isText: false,
                                downloads: 0,
                                zipEntry: zipEntry
                            });
                        }
                    });

                    // Add a special "Download entire ZIP" option if there are multiple files
                    if (zipFiles.length > 1) {
                        zipFiles.unshift({
                            file_id: 'full_zip',
                            file_name: `[Full Archive] ${result.filename}`,
                            size: result.decryptedBuffer.byteLength,
                            isText: false,
                            downloads: 0,
                            isFullZip: true
                        });
                    }

                    setFiles(zipFiles);
                    setSuccessMsg('Files loaded from secure archive!');
                } catch (zipErr) {
                    console.error('Failed to parse ZIP archive:', zipErr);
                    // Fallback to single file download
                    setFiles([{
                        file_id: 'file',
                        file_name: result.filename,
                        size: result.decryptedBuffer?.byteLength || 0,
                        downloads: 0
                    }]);
                    setSuccessMsg('Identity verified! File unlocked.');
                }
            } else {
                setFiles([{
                    file_id: 'file',
                    file_name: result.filename,
                    size: result.decryptedBuffer?.byteLength || 0,
                    downloads: 0
                }]);

                if (result.viewOption === 'open' && result.blobUrl) {
                    setViewerUrl(result.blobUrl);
                    setViewerFile({ file_id: 'file', file_name: result.filename });
                    setViewerOpen(true);
                }
                setSuccessMsg('Identity verified! File unlocked.');
            }
        }
    };

    const triggerOtpBypassAuto = async (pinVal, emailVal, tokenVal) => {
        setLoading(true); setError('');
        const fallbackPin = pinCode.trim() || searchParams.get('pin') || searchParams.get('id') || '';
        const keyFromHash = getKeyFromUrlHash();
        try {
            const result = await cfValidateOtp(pinVal, emailVal.trim(), null, keyFromHash, (percent, stage) => {
                setSuccessMsg(`Status: ${stage} (${percent}%)`);
            }, tokenVal);

            setIsValidated(true);
            setViewMode(result.viewOption);
            setBlockScreenshots(result.blockScreenshots);
            setWatermarkEnabled(result.watermark);

            await processDecryptedResult(result);
        } catch (err) {
            setError(err.message || 'Verification failed. The link may be expired or deleted.');
        } finally {
            setLoading(false);
        }
    };

    // Parse URL parameters and hash for client-side encrypted retrieval
    useEffect(() => {
        const pinParam = searchParams.get('pin');
        const idParam = searchParams.get('id');
        const modeParam = searchParams.get('mode');
        const emailParam = searchParams.get('email');
        const tokenParam = searchParams.get('token');

        if (emailParam) {
            setSenderEmail(emailParam);
        }

        const fileIdentifier = pinParam || idParam;
        if (fileIdentifier) {
            setPinCode(fileIdentifier);
            if (emailParam && tokenParam) {
                setActiveTab('email');
                triggerOtpBypassAuto(fileIdentifier, emailParam, tokenParam);
            } else if (pinParam) {
                if (modeParam && (modeParam === 'email' || modeParam.split(',').includes('email'))) {
                    setActiveTab('email');
                } else {
                    setActiveTab('pin');
                    handlePinReceiveAuto(pinParam);
                }
            } else if (idParam) {
                setActiveTab('email');
            }
        }
    }, [searchParams]);

    const handlePinReceiveAuto = async (pinVal) => {
        setLoading(true); setError('');
        const keyFromHash = getKeyFromUrlHash() || pinVal;
        try {
            const result = await cfReceive(pinVal, keyFromHash, (percent, stage) => {
                setSuccessMsg(`Status: ${stage} (${percent}%)`);
            });

            setIsValidated(true);
            setViewMode(result.viewOption);
            setBlockScreenshots(result.blockScreenshots);
            setWatermarkEnabled(result.watermark);

            await processDecryptedResult(result);
        } catch (err) {
            setError(err.message || 'Verification failed. The link may be expired or deleted.');
        } finally {
            setLoading(false);
        }
    };

    const handleValidate = async (force = false) => {
        const isForced = force === true;
        if (!senderEmail.trim()) { setError("Please enter the sender's email."); return; }
        if (!otp.trim()) { setError('Please enter the OTP.'); return; }

        setLoading(true); setError('');

        const pinVal = pinCode.trim() || searchParams.get('pin') || searchParams.get('id') || '';
        const keyFromHash = getKeyFromUrlHash();

        try {
            const result = await cfValidateOtp(
                pinVal || null,
                senderEmail.trim(),
                otp.trim(),
                keyFromHash,
                (percent, stage) => {
                    setSuccessMsg(`Status: ${stage} (${percent}%)`);
                },
                null,
                turnstileToken
            );

            setIsValidated(true);
            setViewMode(result.viewOption);
            setBlockScreenshots(result.blockScreenshots);
            setWatermarkEnabled(result.watermark);

            await processDecryptedResult(result);
        } catch (err) {
            setError(err.message || 'OTP validation failed. Please check the email and OTP.');
        } finally {
            setLoading(false);
        }
    };

    const handleAccess = async (file) => {
        if (!file) return;

        // If it's a View-Only text DRM
        if (file.isText) {
            setViewerFile(file);
            const blob = new Blob([file.textContent], { type: 'text/plain' });
            const url = URL.createObjectURL(blob);
            setViewerUrl(url);
            setViewerOpen(true);
            return;
        }

        // If DRM view is requested and preview is open
        if (viewMode === 'open') {
            if (decryptedBufferRef.current) {
                const blob = new Blob([decryptedBufferRef.current], { type: contentTypeRef.current || 'application/octet-stream' });
                const url = URL.createObjectURL(blob);
                setViewerUrl(url);
                setViewerFile(file);
                setViewerOpen(true);
                return;
            }
        }

        // If this is the full ZIP archive entry, treat it exactly like handleDownloadAll
        if (file.isFullZip) {
            await handleDownloadAll();
            return;
        }

        if (isZipDownloaded) {
            setError('Full ZIP archive was already downloaded in this session. Please re-enter your PIN above to download individual files.');
            return;
        }

        if (downloadedFilesMap[file.file_id]) {
            setError(`"${file.file_name}" has already been downloaded in this session. Re-enter your PIN above to download it again.`);
            return;
        }

        if (remainingViews !== null && remainingViews <= 0 && !isSessionConsumed) {
            setError('Download limit reached! No remaining downloads for this package.');
            return;
        }

        // Triggering download
        setActiveFileId(file.file_id);
        try {
            // Mark this specific file as downloaded
            setDownloadedFilesMap(prev => ({ ...prev, [file.file_id]: true }));

            // Consume 1 quota for this package session if not yet consumed
            if (!isSessionConsumed) {
                setIsSessionConsumed(true);
                setRemainingViews(prev => (prev !== null ? Math.max(0, prev - 1) : null));
                const targetPin = pinCode.trim() || searchParams.get('pin') || searchParams.get('id');
                if (targetPin) {
                    cfConsumeDownload({ pin: targetPin, count: 1 })
                        .then(res => {
                            if (res && res.downloadsRemaining !== undefined) {
                                setRemainingViews(res.downloadsRemaining);
                            }
                        })
                        .catch(err => console.warn('Could not record download on backend:', err));
                }
            }

            // Case 1: Download single file (decrypted buffer directly)
            if (file.file_id === 'file') {
                if (decryptedBufferRef.current) {
                    triggerDownload(decryptedBufferRef.current, originalFilenameRef.current, contentTypeRef.current);
                    setAccessCounts(prev => ({ ...prev, [file.file_id]: (prev[file.file_id] || 0) + 1 }));
                } else {
                    throw new Error('Decrypted file buffer is empty.');
                }
            }
            // Case 2: Download a single extracted file from ZIP
            else if (file.zipEntry) {
                const blob = await file.zipEntry.async('blob');
                const arrayBuffer = await blob.arrayBuffer();
                triggerDownload(arrayBuffer, file.file_name, 'application/octet-stream');
                setAccessCounts(prev => ({ ...prev, [file.file_id]: (prev[file.file_id] || 0) + 1 }));
            }
        } catch (err) {
            setFileErrors(prev => ({ ...prev, [file.file_id]: err.message || 'Download failed.' }));
        } finally {
            setActiveFileId(null);
        }
    };

    const handleDownloadAll = async () => {
        if (files.length === 0 || isBulkActive) return;

        if (isZipDownloaded) {
            setError('ZIP archive has already been downloaded for this session. Re-enter PIN above to download again.');
            return;
        }

        if (Object.keys(downloadedFilesMap).length > 0) {
            setError('Individual file download mode is active for this session. ZIP download is disabled. Re-enter PIN to download full ZIP.');
            return;
        }

        if (remainingViews !== null && remainingViews <= 0 && !isSessionConsumed) {
            setError('Download limit reached! No remaining downloads for this package.');
            return;
        }

        setIsBulkActive(true);
        setError('');

        setIsZipDownloaded(true);

        if (!isSessionConsumed) {
            setIsSessionConsumed(true);
            setRemainingViews(prev => (prev !== null ? Math.max(0, prev - 1) : null));
            const targetPin = pinCode.trim() || searchParams.get('pin') || searchParams.get('id');
            if (targetPin) {
                cfConsumeDownload({ pin: targetPin, count: 1 })
                    .then(res => {
                        if (res && res.downloadsRemaining !== undefined) {
                            setRemainingViews(res.downloadsRemaining);
                        }
                    })
                    .catch(err => console.warn('Could not record download on backend:', err));
            }
        }

        // If there's a full ZIP option, download just that!
        const fullZipFile = files.find(f => f.isFullZip);
        if (fullZipFile) {
            if (decryptedBufferRef.current) {
                triggerDownload(decryptedBufferRef.current, originalFilenameRef.current, contentTypeRef.current);
            }
        } else {
            // Otherwise, loop through all files
            for (const file of files) {
                if (file.file_id !== 'text') {
                    if (file.zipEntry) {
                        const blob = await file.zipEntry.async('blob');
                        const arrayBuffer = await blob.arrayBuffer();
                        triggerDownload(arrayBuffer, file.file_name, 'application/octet-stream');
                    } else if (decryptedBufferRef.current) {
                        triggerDownload(decryptedBufferRef.current, file.file_name, contentTypeRef.current);
                    }
                }
            }
        }
        setIsBulkActive(false);
    };

    const handleResend = async () => {
        if (!senderEmail.trim()) { setError("Please enter the sender's email first."); return; }
        if (!turnstileToken) { setError('Please complete the human verification before resending OTP.'); return; }
        setResendLoading(true); setResendMsg(''); setError('');

        const pinVal = pinCode.trim() || searchParams.get('pin') || searchParams.get('id') || '';
        const keyFromHash = getKeyFromUrlHash();
        const idParam = searchParams.get('id') ? `id=${searchParams.get('id')}` : (pinVal ? `pin=${pinVal}` : '');
        const shareUrl = keyFromHash ? `${window.location.origin}/receive?${idParam}&mode=email#key=${keyFromHash}` : '';

        try {
            const result = await cfResendOtp(pinVal || null, senderEmail.trim(), shareUrl, turnstileToken);
            setResendMsg(result.success ? 'New OTP sent successfully!' : result.message || 'Failed to resend OTP.');
            setTurnstileToken(null);
            if (turnstileWidgetId && window.turnstile) {
                try { window.turnstile.reset(turnstileWidgetId); } catch { /* widget already gone */ }
            }
        } catch (err) {
            setResendMsg(err.message || 'Network error.');
        } finally {
            setResendLoading(false);
        }
    };

    const handlePinReceive = async () => {
        if (!pinCode.trim()) { setError('Please enter the PIN code.'); return; }

        await handlePinReceiveAuto(pinCode.trim());
    };

    // ── File List Renderer ─────────────────────────────────────────────────────
    const renderFileList = (colorScheme = 'indigo') => {
        const colors = {
            indigo: { badge: 'bg-[#3b5af2]/20 text-[#60a5fa]', btnHover: 'hover:bg-[#3b5af2]/40', btnActive: 'bg-[#3b5af2]/20 text-[#60a5fa]', dlAll: 'bg-[#3b5af2] hover:bg-[#3b5af2]/80 shadow-[#3b5af2]/20' },
            emerald: { badge: 'bg-emerald-500/20 text-emerald-400', btnHover: 'hover:bg-emerald-500/40', btnActive: 'bg-emerald-500/20 text-emerald-400', dlAll: 'bg-emerald-500 hover:bg-emerald-600 shadow-emerald-500/20' },
        }[colorScheme];

        const formatSize = (bytes) => {
            if (!bytes || bytes <= 0) return '0 Bytes';
            const k = 1024;
            const sizes = ['Bytes', 'KB', 'MB', 'GB'];
            const i = Math.floor(Math.log(bytes) / Math.log(k));
            return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
        };

        return (
            <div className="space-y-3 mt-6">
                {/* Header bar */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-2xl bg-indigo-500/5 border border-indigo-500/10 mb-2">
                    <div className="flex items-center gap-3">
                        <div className="p-2 rounded-xl bg-indigo-500/10 text-indigo-400"><CheckCircle size={18} /></div>
                        <div>
                            <div className="flex items-center gap-2 flex-wrap">
                                <span className="block text-xs text-white font-bold leading-none">Access Granted</span>
                                {remainingViews !== null && (
                                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider ${remainingViews === 0 ? 'bg-red-500/20 text-red-400 border border-red-500/40' : 'bg-indigo-500/20 text-indigo-300 border border-indigo-500/40'}`}>
                                        {remainingViews === 0 ? '🔒 Limit Reached' : `${remainingViews} Accesses Left`}
                                    </span>
                                )}
                            </div>
                            <span className="text-[10px] text-gray-500 uppercase font-black tracking-widest mt-1 block">
                                {isZipDownloaded
                                    ? '✓ Full ZIP downloaded for this session • Re-enter PIN to download again'
                                    : (Object.keys(downloadedFilesMap).length > 0
                                        ? `⚡ Individual Mode: ${Object.keys(downloadedFilesMap).length}/${files.filter(f => !f.isFullZip).length} files downloaded (ZIP locked)`
                                        : (files.length > 1
                                            ? '⚡ Download 1-by-1 (each file once) OR Download All (.zip)'
                                            : (viewMode === 'open' ? 'View-Only Mode' : 'Download Mode')))}
                            </span>
                        </div>
                    </div>
                    {files.length > 1 && viewMode !== 'open' && (
                        <button
                            onClick={handleDownloadAll}
                            disabled={(remainingViews !== null && remainingViews <= 0 && !isSessionConsumed) || isZipDownloaded || Object.keys(downloadedFilesMap).length > 0 || isBulkActive}
                            className={`flex items-center justify-center gap-2 px-4 py-2 text-[11px] font-black uppercase tracking-widest ${colors.dlAll} text-white rounded-xl shadow-lg transition-all active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed`}
                        >
                            {isBulkActive ? (
                                <><Loader2 size={13} className="animate-spin" /> Batch Active</>
                            ) : (remainingViews !== null && remainingViews <= 0 && !isSessionConsumed) ? (
                                '🔒 Limit Reached'
                            ) : isZipDownloaded ? (
                                '✓ ZIP Downloaded'
                            ) : Object.keys(downloadedFilesMap).length > 0 ? (
                                '🔒 ZIP Locked'
                            ) : (
                                <><Download size={13} /> Download All (.zip)</>
                            )}
                        </button>
                    )}
                </div>

                {/* Info bar */}
                <div className="flex items-center justify-between px-1 mb-1">
                    <span className="text-[10px] text-gray-400 font-black uppercase tracking-widest">
                        {files.length > 1 ? `${files.filter(f => !f.isFullZip).length} Files Available` : 'Unlocked File'}
                    </span>
                    <span className="text-[10px] text-gray-400 font-bold uppercase">
                        {remainingViews !== null ? `${remainingViews} Total Accesses Remaining` : `Max ${maxDownloads} Downloads`}
                    </span>
                </div>

                {/* File rows */}
                <div className="space-y-2">
                    {files.map((file, idx) => {
                        const isDownloadedInSession = Boolean(downloadedFilesMap[file.file_id]);
                        const isExhausted = (remainingViews !== null && remainingViews <= 0 && !isSessionConsumed) || isDownloadedInSession || isZipDownloaded;
                        const fileError = fileErrors[file.file_id];
                        const isDling = activeFileId === file.file_id;
                        const isDownload = viewMode !== 'open';

                        return (
                            <div key={idx} className="rounded-2xl bg-white/5 border border-white/10 hover:border-white/20 transition-all overflow-hidden">
                                <div className="flex items-center justify-between p-3">
                                    <div className="flex items-center gap-3 overflow-hidden">
                                        <div className={`w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0 ${isDownloadedInSession ? 'bg-emerald-500/20 text-emerald-400' : isExhausted ? 'bg-red-500/10 text-red-400' : colors.badge}`}>
                                            <FileIcon size={16} />
                                        </div>
                                        <div className="overflow-hidden">
                                            <p className="text-sm text-gray-200 truncate font-medium">{file.file_name}</p>
                                            <p className="text-[10px] text-gray-500">
                                                {formatSize(file.size)} {' • '}
                                                {isDownloadedInSession
                                                    ? <span className="text-emerald-400 font-semibold">✓ Downloaded (1/1 in this session)</span>
                                                    : isZipDownloaded
                                                    ? <span className="text-gray-400 font-semibold">🔒 Included in ZIP</span>
                                                    : (remainingViews !== null && remainingViews <= 0 && !isSessionConsumed)
                                                    ? <span className="text-red-400 font-semibold">Limit reached</span>
                                                    : <span className="text-indigo-400">1 download allowed</span>}
                                            </p>
                                        </div>
                                    </div>
                                    <div className="flex items-center gap-2 flex-shrink-0">
                                        {/* View button: only for non-ZIP viewable file types, follows session lock policy */}
                                        {!file.isFullZip && isViewableFile(file.file_name) && (
                                            <button
                                                onClick={() => {
                                                    if (isZipDownloaded) {
                                                        setError('ZIP was downloaded this session. Re-enter PIN to view individual files.');
                                                        return;
                                                    }
                                                    handleAccess({ ...file, _viewOnly: true });
                                                }}
                                                disabled={(remainingViews !== null && remainingViews <= 0) || isZipDownloaded}
                                                className={`p-2 rounded-lg transition-all flex-shrink-0 ${(remainingViews !== null && remainingViews <= 0) || isZipDownloaded ? 'bg-white/5 text-gray-600 cursor-not-allowed' : `bg-white/5 text-gray-400 hover:text-white ${colors.btnHover}`}`}
                                                title="View file"
                                            >
                                                {isZipDownloaded ? <Lock size={16} /> : <Eye size={16} />}
                                            </button>
                                        )}
                                        {viewMode !== 'open' && (
                                            <button
                                                onClick={() => handleAccess(file)}
                                                disabled={isExhausted || isDling}
                                                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${isDownloadedInSession ? 'bg-emerald-500/20 text-emerald-400 cursor-not-allowed' : isZipDownloaded ? 'bg-white/5 text-gray-500 cursor-not-allowed' : isExhausted ? 'bg-red-500/10 text-red-400 cursor-not-allowed' : isDling ? `${colors.btnActive}` : `bg-white/10 text-white hover:bg-white/20`}`}
                                            >
                                                {isDling ? (
                                                    <Loader2 size={14} className="animate-spin" />
                                                ) : isDownloadedInSession ? (
                                                    '✓ Downloaded'
                                                ) : isZipDownloaded ? (
                                                    '🔒 Re-enter PIN'
                                                ) : isExhausted ? (
                                                    '🔒 Limit'
                                                ) : (
                                                    <><Download size={14} /> Download</>
                                                )}
                                            </button>
                                        )}
                                    </div>
                                </div>
                                {fileError && (
                                    <div className="flex items-center gap-2 px-3 py-2 bg-red-500/10 border-t border-red-500/20">
                                        <AlertCircle size={12} className="text-red-400 flex-shrink-0" />
                                        <p className="text-[11px] text-red-300">{fileError}</p>
                                    </div>
                                )}
                            </div>
                        );
                    })}
                </div>

                {/* Session Guidance Banner */}
                {(isZipDownloaded || Object.keys(downloadedFilesMap).length > 0) && remainingViews !== null && remainingViews > 0 && (
                    <div className="p-4 rounded-2xl bg-indigo-500/10 border border-indigo-500/20 flex flex-col sm:flex-row items-center justify-between gap-3 mt-4">
                        <div className="text-left">
                            <p className="text-xs font-bold text-white">
                                {isZipDownloaded ? 'ZIP Package Downloaded!' : `Individual Mode Active (${Object.keys(downloadedFilesMap).length}/${files.filter(f => !f.isFullZip).length} downloaded)`}
                            </p>
                            <p className="text-[11px] text-gray-400 mt-0.5">
                                You have <strong className="text-indigo-300">{remainingViews}</strong> total downloads left. Re-enter your PIN above anytime to start a fresh download session.
                            </p>
                        </div>
                        <button
                            onClick={() => {
                                setFiles([]);
                                setIsValidated(false);
                                setSuccessMsg(`Please enter your PIN code (${remainingViews} downloads remaining).`);
                                window.scrollTo({ top: 0, behavior: 'smooth' });
                            }}
                            className="px-4 py-2 rounded-xl bg-indigo-500 hover:bg-indigo-600 text-white text-xs font-bold shadow-lg shadow-indigo-500/20 transition-all flex-shrink-0"
                        >
                            Re-enter PIN for New Session ➔
                        </button>
                    </div>
                )}

                {/* Text Code Viewer if Text Snippet */}
                {files.length === 1 && files[0].isText && files[0].textContent && (
                    <div className="mt-3 rounded-2xl bg-[#090d16] border border-white/10 overflow-hidden shadow-2xl">
                        <div className="flex items-center justify-between px-4 py-3 bg-white/5 border-b border-white/5 flex-wrap gap-2">
                            <div className="flex items-center gap-2">
                                <FileIcon size={14} className="text-[#60a5fa]" />
                                <span className="text-xs font-mono font-bold text-gray-200">
                                    {files[0].file_name} ({files[0].textContent.split('\n').length} lines)
                                </span>
                            </div>
                            <div className="flex items-center gap-2">
                                {viewMode !== 'open' ? (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            const blob = new Blob([files[0].textContent], { type: 'text/plain;charset=utf-8' });
                                            const u = URL.createObjectURL(blob);
                                            const a = document.createElement('a');
                                            a.href = u;
                                            a.download = files[0].file_name || 'text_snippet.txt';
                                            document.body.appendChild(a);
                                            a.click();
                                            document.body.removeChild(a);
                                            URL.revokeObjectURL(u);
                                        }}
                                        className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#3b5af2]/15 border border-[#3b5af2]/30 text-[#60a5fa] hover:bg-[#3b5af2]/25 text-xs font-bold transition-all"
                                    >
                                        <Download size={13} />
                                        Download .txt
                                    </button>
                                ) : (
                                    <button
                                        type="button"
                                        onClick={() => handleAccess(files[0])}
                                        className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-indigo-500/15 border border-indigo-500/30 text-indigo-400 hover:bg-indigo-500/25 text-xs font-bold transition-all"
                                    >
                                        🔒 DRM View Shield
                                    </button>
                                )}
                                <button
                                    type="button"
                                    onClick={() => {
                                        navigator.clipboard.writeText(files[0].textContent);
                                        setCopiedCode(true);
                                        setTimeout(() => setCopiedCode(false), 2000);
                                    }}
                                    className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-indigo-500 hover:bg-indigo-600 text-white text-xs font-bold transition-all"
                                >
                                    {copiedCode ? <CheckCircle size={13} className="text-emerald-300" /> : <Copy size={13} />}
                                    {copiedCode ? '✓ Copied' : 'Copy Code'}
                                </button>
                            </div>
                        </div>
                        <div className="flex max-h-72 overflow-auto bg-[#07090e] font-mono text-left">
                            <div className="py-3 px-3 bg-black/40 text-gray-600 text-right select-none text-xs border-r border-white/5">
                                {files[0].textContent.split('\n').map((_, i) => (
                                    <div key={i} className="leading-relaxed">{i + 1}</div>
                                ))}
                            </div>
                            <pre className="flex-1 p-3 m-0 text-gray-200 text-xs font-mono whitespace-pre leading-relaxed tab-4 overflow-x-auto">
                                {files[0].textContent}
                            </pre>
                        </div>
                    </div>
                )}

                <button onClick={resetForm} className="w-full py-2.5 mt-2 rounded-xl text-xs text-gray-500 hover:text-gray-300 bg-white/5 transition-all">
                    Done / Start Over
                </button>
            </div>
        );
    };

    // ── MAIN RECEIVE FORM ──────────────────────────────────────────────────────
    return (
        <>
            {/* DRM Viewer Modal */}
            {viewerOpen && viewerFile && (
                <div
                    key="drm-viewer"
                >
                    <DrmViewer
                        url={viewerUrl}
                        fileName={viewerFile.file_name}
                        watermarkText={watermarkText}
                        blockScreenshots={blockScreenshots}
                        remainingCount={Math.max(0, maxDownloads - (viewerFile.downloads + (accessCounts[viewerFile.file_id] || 0)))}
                        onClose={() => {
                            setViewerOpen(false);
                            URL.revokeObjectURL(viewerUrl);
                            setViewerUrl('');
                            setViewerFile(null);
                        }}
                    />
                </div>
            )}
            <div className="relative min-h-screen flex flex-col items-center justify-start gap-6 px-4 sm:px-6 pt-24 pb-20">

                {/* Page Header - Unified H1 for SEO */}
                <div className="w-full max-w-5xl">
                    <h1 className="text-2xl lg:text-3xl font-bold text-white uppercase tracking-tight" style={{ fontFamily: 'Space Grotesk, sans-serif' }}>
                        Securely Receive Files
                    </h1>
                    <p className="text-sm text-gray-400 mt-1 lg:max-w-sm">
                        Enter your OTP or PIN code to verify and download.
                    </p>
                </div>

                <div className="w-full max-w-5xl flex flex-col lg:flex-row items-start gap-6">
                    {/* Left Info Panel — desktop only */}
                    <div
                        className="hidden lg:flex flex-col gap-5 w-64 flex-shrink-0 mt-4">
                        <div className="hidden lg:block mb-4">
                            <div className="text-lg font-bold text-gray-400 uppercase tracking-tighter" style={{ fontFamily: 'Space Grotesk, sans-serif' }}>How to Access</div>
                        </div>
                        <div className="glass rounded-2xl p-5 space-y-4">
                            {[
                                { step: '01', label: 'Get OTP via email / Telegram' },
                                { step: '02', label: 'Enter sender details' },
                                { step: '03', label: 'Validate OTP' },
                                { step: '04', label: 'Download or view your file' },
                            ].map((s) => (
                                <div key={s.step} className="flex items-center gap-3">
                                    <span className="text-[10px] font-bold text-[#3b5af2] bg-[#3b5af2]/10 border border-[#3b5af2]/30 rounded-full px-2 py-1 font-mono flex-shrink-0">{s.step}</span>
                                    <span className="text-sm text-gray-300">{s.label}</span>
                                </div>
                            ))}
                        </div>
                        {/* Security badges */}
                        <div className="glass rounded-2xl p-4 space-y-2">
                            <p className="text-[10px] text-gray-500 uppercase font-black tracking-widest mb-1">Security Features</p>
                            <div className="flex items-center gap-2 text-xs text-gray-400">
                                <Lock size={11} className="text-indigo-400" /> Download limit enforced
                            </div>
                            <div className="flex items-center gap-2 text-xs text-gray-400">
                                <Shield size={11} className="text-indigo-400" /> Screenshot protection
                            </div>
                            <div className="flex items-center gap-2 text-xs text-gray-400">
                                <Droplets size={11} className="text-indigo-400" /> Watermark support
                            </div>
                        </div>
                    </div>

                    {/* Main Form */}
                    <div
                        className="glass-glow w-full max-w-2xl rounded-3xl p-5 sm:p-8 relative overflow-hidden flex-1">
                        <div className="absolute top-0 left-0 right-0 h-px bg-gradient-to-r from-transparent via-[#3b5af2]/50 to-transparent" />

                        <div className="flex justify-between items-center mb-6">
                            <div className="flex items-center gap-4">
                                <button
                                    onClick={() => navigate(-1)}
                                    className="p-2 rounded-xl text-gray-500 hover:text-white hover:bg-white/5 transition-all"
                                    title="Go Back"
                                >
                                    <ArrowLeft size={18} />
                                </button>
                                <div>
                                    <h2 className="text-lg font-bold text-white" style={{ fontFamily: 'Space Grotesk, sans-serif' }}>Receive File</h2>
                                    <p className="text-xs text-gray-500 mt-0.5">Verify your identity to unlock</p>
                                </div>
                            </div>
                            <button onClick={resetForm}
                                className="text-xs text-gray-500 hover:text-gray-300 transition-colors px-3 py-1.5 rounded-lg hover:bg-white/5">
                                Clear
                            </button>
                        </div>

                        {/* Error */}
                        {error && (
                            <div
                                className="flex items-center gap-2 px-4 py-3 mb-4 rounded-2xl bg-red-500/10 border border-red-500/20">
                                <AlertCircle size={14} className="text-red-400 flex-shrink-0" />
                                <p className="text-sm text-red-300">{error}</p>
                                <button onClick={() => setError('')} className="ml-auto text-red-400 hover:text-red-300"><X size={14} /></button>
                            </div>
                        )}

                        {successMsg && !error && (
                            <div className="flex items-center gap-2 px-4 py-3 mb-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/20">
                                <CheckCircle size={14} className="text-emerald-400 flex-shrink-0" />
                                <p className="text-sm text-emerald-300">{successMsg}</p>
                            </div>
                        )}

                        {/* Tabs */}
                        <div className="flex gap-1 bg-black/30 backdrop-blur-md rounded-2xl p-1 mb-6 overflow-x-auto">
                            {tabs.map((tab) => (
                                <button key={tab.id}
                                    onClick={() => { setActiveTab(tab.id); setError(''); }}
                                    className={`flex-1 flex items-center justify-center gap-1 py-2.5 px-2 rounded-xl text-xs font-medium transition-all duration-200 min-w-[60px] ${activeTab === tab.id
                                            ? 'bg-[#3b5af2] text-white shadow-lg shadow-[#3b5af2]/30'
                                            : 'text-gray-500 hover:text-gray-300'
                                        }`}>
                                    {tab.icon}<span>{tab.label}</span>
                                </button>
                            ))}
                        </div>

                        <div key={activeTab}>

                            {activeTab === 'email' && (
                                <div className="space-y-4 relative">
                                    {/* Internal Scanline for high-tech effect */}
                                    <div className="absolute inset-x-0 top-0 h-40 bg-gradient-to-b from-[#3b5af2]/10 to-transparent pointer-events-none z-0 overflow-hidden rounded-2xl opacity-30" />



                                    <div className="relative z-10">
                                        <label className="text-xs font-medium text-gray-400 uppercase tracking-wider block mb-2">Your Email Address</label>
                                        <input type="email" placeholder="you@example.com" className="neo-input"
                                            value={senderEmail} onChange={(e) => setSenderEmail(e.target.value)} />
                                    </div>

                                    <div className="relative z-10">
                                        <label className="text-xs font-medium text-gray-400 uppercase tracking-wider block mb-2">Your OTP</label>
                                        <input
                                            type="text" maxLength="12" placeholder="• • • • • •"
                                            className="neo-input text-center text-xl sm:text-2xl tracking-[0.5em] sm:tracking-[0.7em] font-bold"
                                            value={otp} onChange={(e) => setOtp(e.target.value.replace(/[^a-zA-Z0-9]/g, ''))}
                                            onKeyDown={(e) => e.key === 'Enter' && handleValidate()} />
                                    </div>

                                    <div className="relative z-10 rounded-2xl bg-black/20 border border-white/10 p-3 flex justify-center">
                                        <div ref={turnstileRef} className="min-h-[65px] flex items-center justify-center" />
                                    </div>

                                    <div
                                        className="grid grid-cols-2 gap-2 sm:gap-3 pt-1 relative z-10"
                                    >
                                        <button
                                            onClick={handleValidate} disabled={loading}
                                            className="flex items-center justify-center gap-1.5 py-3 rounded-2xl text-xs sm:text-sm font-medium bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 hover:bg-emerald-500/20 transition-all disabled:opacity-50">
                                            {loading ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle size={14} />}
                                            {isValidated ? 'Verified ✓' : 'Validate'}
                                        </button>
                                        <button
                                            onClick={handleResend} disabled={resendLoading}
                                            className="flex items-center justify-center gap-1.5 py-3 rounded-2xl text-xs sm:text-sm font-medium bg-amber-500/10 border border-amber-500/30 text-amber-400 hover:bg-amber-500/20 transition-all disabled:opacity-50">
                                            {resendLoading ? <Loader2 size={14} className="animate-spin" /> : <RefreshCcw size={14} />}
                                            Resend
                                        </button>
                                    </div>
                                    {resendMsg && (
                                        <p className={`text-xs ${resendMsg.includes('success') ? 'text-emerald-400' : 'text-amber-400'}`}>{resendMsg}</p>
                                    )}
                                    {files.length > 0 && renderFileList('indigo')}

                                    {!isValidated && files.length === 0 && (
                                        <button
                                            disabled className="w-full py-3.5 rounded-2xl text-sm font-medium bg-white/5 text-gray-600 cursor-not-allowed">
                                            Download File (validate first)
                                        </button>
                                    )}
                                </div>
                            )}

                            {/* ── TELEGRAM TAB ── */}
                            {activeTab === 'telegram' && (
                                <div className="glass-glow rounded-3xl p-8 text-center space-y-4 border border-[#3b5af2]/20 bg-[#3b5af2]/5 transition-all hover:bg-[#3b5af2]/10 group">
                                    <div className="w-16 h-16 rounded-2xl bg-[#3b5af2]/10 border border-[#3b5af2]/30 flex items-center justify-center mx-auto group-hover:rotate-[10deg] transition-transform duration-500 relative">
                                        <div className="absolute inset-0 bg-[#3b5af2]/20 blur-xl rounded-full opacity-50 group-hover:opacity-100 transition-opacity" />
                                        <Send className="w-8 h-8 text-[#60a5fa] relative z-10" />
                                    </div>
                                    <div className="space-y-1">
                                        <h3 className="text-lg font-bold text-white tracking-tight" style={{ fontFamily: 'Space Grotesk, sans-serif' }}>Telegram Retrieval</h3>
                                        <p className="text-[10px] text-[#60a5fa] uppercase font-black tracking-[0.2em]">Under Synchronization</p>
                                    </div>
                                    <div className="py-3 px-4 rounded-2xl bg-black/40 border border-white/5 backdrop-blur-md">
                                        <p className="text-xs text-gray-400 leading-relaxed font-medium">
                                            We're re-linking our bot's secure retrieval nodes to ensure faster file delivery. We'll be back online momentarily!
                                        </p>
                                    </div>
                                    <div className="flex items-center justify-center gap-2 text-[10px] text-gray-500 font-bold uppercase tracking-widest pt-2">
                                        <div className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                                        System Update in Progress
                                    </div>
                                </div>
                            )}

                            {/* ── PIN TAB ── */}
                            {activeTab === 'pin' && (
                                <div className="space-y-4">
                                    <label className="text-xs font-medium text-gray-400 uppercase tracking-wider block">Enter PIN (5-10 Digits)</label>
                                    <input type="text" maxLength="10" placeholder="• • • • • • • • • •"
                                        className="neo-input text-center text-2xl sm:text-3xl font-bold tracking-[0.4em] sm:tracking-[0.6em]"
                                        value={pinCode}
                                        onChange={(e) => setPinCode(e.target.value.replace(/\D/g, '').slice(0, 10))}
                                        onKeyDown={(e) => e.key === 'Enter' && handlePinReceive()} />
                                    <button onClick={handlePinReceive} disabled={loading}
                                        className="btn-primary w-full flex items-center justify-center gap-2 text-sm disabled:opacity-50">
                                        {loading ? <Loader2 size={15} className="animate-spin" /> : <Download size={15} />}
                                        Get Files
                                    </button>
                                    {isValidated && files.length > 0 && renderFileList('emerald')}
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            </div>

        </>
    );
};

export default Receive;

