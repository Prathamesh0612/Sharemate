import React, { useEffect, useState, useRef } from 'react';
import { Loader2, Shield, ExternalLink, Heart, CheckCircle } from 'lucide-react';
import AdsterraBanner from './AdsterraBanner';

/* ─── Ad Unit Keys ────────────────────────────────────────────────── */
const ADS = {
    rect300x250: { key: '609c4d8886a6f68f948b3b7654f912b6', w: 300, h: 250 },
    banner320x50: { key: 'e63c3e78620b87f2ff567354812f68da', w: 320, h: 50 },
    banner468x60: { key: 'be7ed30b5c73ed9ba1051c620d5816a4', w: 468, h: 60 },
};
const SRC = (key) => `https://www.highperformanceformat.com/${key}/invoke.js`;

// First-party support/donation link
const SUPPORT_LINK = 'https://superprofile.bio/vp/help-us-grow--%F0%9F%8C%B1%F0%9F%93%88';

/* ─── Animated Arrow ──────────────────────────────────────────────── */
const BouncingArrow = () => (
    <div style={{
        display: 'flex', flexDirection: 'column', alignItems: 'center',
        gap: '2px', margin: '4px 0',
        animation: 'adArrowBounce 1s ease-in-out infinite',
    }}>
        <div style={{ width: 2, height: 14, background: 'linear-gradient(to bottom, #10b981, transparent)', borderRadius: 2 }} />
        <div style={{
            width: 0, height: 0,
            borderLeft: '6px solid transparent', borderRight: '6px solid transparent',
            borderTop: '8px solid #10b981',
        }} />
        <style>{`
            @keyframes adArrowBounce {
                0%, 100% { transform: translateY(0); opacity: 1; }
                50% { transform: translateY(5px); opacity: 0.7; }
            }
            @keyframes adPulseGlow {
                0%, 100% { box-shadow: 0 0 0 0 rgba(16,185,129,0.4); }
                50% { box-shadow: 0 0 0 8px rgba(16,185,129,0); }
            }
        `}</style>
    </div>
);

/* ─── Click Prompt Banner ─────────────────────────────────────────── */
const ClickPrompt = ({ phase }) => {
    const msgs = {
        waiting: {
            emoji: '⚡',
            title: 'Support ShareMate',
            sub: 'Ads help keep transfers free. You can also support us directly.',
            color: '#10b981',
        },
        done: {
            emoji: '✅',
            title: 'Welcome back!',
            sub: 'Thank you for supporting us. You can now continue.',
            color: '#3b5af2',
        },
    };
    const m = msgs[phase] || msgs.waiting;
    return (
        <div style={{
            background: `linear-gradient(135deg, ${m.color}18, ${m.color}08)`,
            border: `1px solid ${m.color}40`,
            borderRadius: 14, padding: '10px 14px', marginBottom: 10, textAlign: 'center',
        }}>
            <div style={{ fontSize: 20, marginBottom: 4 }}>{m.emoji}</div>
            <div style={{ color: '#fff', fontWeight: 700, fontSize: 13, fontFamily: 'Space Grotesk, sans-serif', marginBottom: 3 }}>
                {m.title}
            </div>
            <div style={{ color: '#9ca3af', fontSize: 11, lineHeight: 1.5 }}>{m.sub}</div>
        </div>
    );
};

/* ─── Main AdGate Component ───────────────────────────────────────── */
const AdGate = ({ open, title = 'Secure Verification', description, actionLabel, onComplete }) => {
    const [countdown, setCountdown] = useState(5);
    const [adClicked, setAdClicked] = useState(false);
    const [isMobile, setIsMobile] = useState(false);

    useEffect(() => {
        const checkMobile = () => setIsMobile(window.innerWidth < 480);
        checkMobile();
        window.addEventListener('resize', checkMobile);
        return () => window.removeEventListener('resize', checkMobile);
    }, []);

    useEffect(() => {
        if (!open) { setCountdown(5); setAdClicked(false); return; }
        const interval = setInterval(() => {
            setCountdown((prev) => {
                if (prev <= 1) { clearInterval(interval); return 0; }
                return prev - 1;
            });
        }, 1000);
        return () => clearInterval(interval);
    }, [open]);

    if (!open) return null;

    const loading = countdown > 0;

    return (
        <div style={{
            position: 'fixed', inset: 0, zIndex: 99999,
            background: 'rgba(6,8,17,0.97)', backdropFilter: 'blur(24px)',
            display: 'flex', flexDirection: 'column', alignItems: 'center',
            justifyContent: 'flex-start', overflowY: 'auto', padding: isMobile ? '12px 8px' : '24px 16px',
        }}>
            <div style={{
                width: '100%', maxWidth: 380,
                background: 'linear-gradient(135deg, #0a0f1a, #0d1425)',
                border: '1px solid rgba(255,255,255,0.1)',
                borderRadius: 28, padding: isMobile ? '20px 16px' : '28px 24px',
                boxShadow: '0 40px 80px rgba(0,0,0,0.7), 0 0 0 1px rgba(59,90,242,0.15)',
                position: 'relative', overflow: 'hidden', textAlign: 'center',
                margin: 'auto 0',
            }}>
                {/* Top glow line */}
                <div style={{
                    position: 'absolute', top: 0, left: 0, right: 0, height: 2,
                    background: 'linear-gradient(90deg, transparent, #3b5af2, #10b981, transparent)',
                }} />

                {/* Shield icon + title */}
                <div style={{
                    width: isMobile ? 40 : 48, height: isMobile ? 40 : 48, borderRadius: 16,
                    background: 'rgba(59,90,242,0.12)', border: '1px solid rgba(59,90,242,0.3)',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    margin: isMobile ? '0 auto 8px' : '0 auto 12px',
                }}>
                    <Shield size={isMobile ? 18 : 22} color="#60a5fa" />
                </div>
                <h3 style={{ color: '#fff', fontWeight: 800, fontSize: isMobile ? 15 : 17, margin: '0 0 4px', fontFamily: 'Space Grotesk, sans-serif' }}>
                    {title}
                </h3>
                <p style={{ color: '#6b7280', fontSize: 10, lineHeight: 1.5, margin: isMobile ? '0 0 10px' : '0 0 16px' }}>{description}</p>

                {/* Click prompt */}
                <ClickPrompt phase={loading ? 'waiting' : 'done'} />

                {/* Bouncing arrow */}
                {loading && <BouncingArrow />}

                {/* 300×250 Ad unit */}
                <div
                    onClick={() => setAdClicked(true)}
                    style={{
                        display: 'flex', justifyContent: 'center', margin: isMobile ? '4px 0' : '8px 0',
                        cursor: 'pointer',
                        outline: adClicked ? '2px solid #10b981' : '2px dashed rgba(16,185,129,0.4)',
                        borderRadius: 14, padding: 4,
                        transition: 'outline 0.3s',
                        animation: !adClicked ? 'adPulseGlow 2s ease-in-out infinite' : 'none',
                    }}
                >
                    <AdsterraBanner
                        adKey={ADS.rect300x250.key}
                        width={ADS.rect300x250.w}
                        height={ADS.rect300x250.h}
                        scriptSrc={SRC(ADS.rect300x250.key)}
                    />
                </div>

                {/* Support link button */}
                <a
                    href={SUPPORT_LINK}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => setAdClicked(true)}
                    style={{
                        display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
                        width: '100%', padding: isMobile ? '8px 0' : '10px 0', borderRadius: 12, marginTop: isMobile ? 4 : 8, marginBottom: isMobile ? 6 : 10,
                        background: 'rgba(16,185,129,0.08)', border: '1px solid rgba(16,185,129,0.25)',
                        color: '#10b981', fontSize: isMobile ? 10 : 11, fontWeight: 700, textDecoration: 'none',
                        letterSpacing: '0.05em', textTransform: 'uppercase',
                        transition: 'background 0.2s',
                    }}
                >
                    <Heart size={12} />
                    Help Us Grow
                    <ExternalLink size={11} />
                </a>

                {/* Progress / Continue button */}
                {loading ? (
                    <div style={{
                        padding: isMobile ? '10px 0' : '14px 0', borderRadius: 16,
                        border: '1px solid rgba(16,185,129,0.2)',
                        background: 'rgba(16,185,129,0.05)',
                        color: '#10b981', fontWeight: 800, fontSize: isMobile ? 10 : 11,
                        letterSpacing: '0.1em', textTransform: 'uppercase',
                        display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
                    }}>
                        <Loader2 size={13} style={{ animation: 'spin 1s linear infinite' }} />
                        <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
                        Verifying tunnel... {countdown}s
                    </div>
                ) : (
                    <button
                        onClick={onComplete}
                        style={{
                            width: '100%', padding: isMobile ? '10px 0' : '14px 0', borderRadius: 16,
                            background: 'linear-gradient(135deg, #10b981, #059669)',
                            color: '#fff', fontWeight: 800, fontSize: isMobile ? 11 : 12,
                            letterSpacing: '0.1em', textTransform: 'uppercase',
                            border: 'none', cursor: 'pointer',
                            boxShadow: '0 8px 24px rgba(16,185,129,0.3)',
                            display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
                            animation: 'adPulseGlow 1.5s ease-in-out infinite',
                        }}
                    >
                        <CheckCircle size={14} />
                        {actionLabel}
                    </button>
                )}

                <p style={{ fontSize: 9, color: '#374151', textTransform: 'uppercase', letterSpacing: '0.08em', marginTop: 12 }}>
                    🔒 Powered by ShareMate Zero-Retention Tunnel
                </p>
            </div>
        </div>
    );
};

export default AdGate;

