import React, { useEffect, useRef, useState } from 'react';
import { ExternalLink, Heart, Zap, Star } from 'lucide-react';
import AdsterraBanner from './AdsterraBanner';

/* ─── All Ad Unit Keys ──────────────────────────────────────────────── */
const ADS = {
    rect300x250: { key: '609c4d8886a6f68f948b3b7654f912b6', w: 300, h: 250 },
    banner320x50: { key: 'e63c3e78620b87f2ff567354812f68da', w: 320, h: 50 },
    banner468x60: { key: 'be7ed30b5c73ed9ba1051c620d5816a4', w: 468, h: 60 },
    leaderboard:  { key: '77f620804e116330b36cf7d1829e4bc7', w: 728, h: 90 },
    halfPage:     { key: '5b7e5eda7447e433a2a65f1a8318f8e4', w: 160, h: 300 },
    skyscraper:   { key: '3cd55b124155de1731ad47a097664c4f', w: 160, h: 600 },
};
const SRC = (key) => `https://www.highperformanceformat.com/${key}/invoke.js`;
export const SPONSOR_LINK = 'https://www.effectivecpmnetwork.com/n91mnvw2a?key=8774069cbbd7e699ed980c9558afa37d';

/* ─── Variant styles ────────────────────────────────────────────────── */
const VARIANTS = {
    default:  { accent: '#3b5af2', label: '— Sponsored —' },
    upload:   { accent: '#10b981', label: '⚡ Upload in Progress' },
    download: { accent: '#6366f1', label: '📥 Verifying Your File' },
    success:  { accent: '#f59e0b', label: '🎉 Transfer Complete' },
    page:     { accent: '#3b5af2', label: '— Our Sponsor —' },
};

/* ─── Click-to-Support mini prompt ─────────────────────────────────── */
const SupportPrompt = ({ variant, showSponsorLink }) => {
    const v = VARIANTS[variant] || VARIANTS.default;
    const msgs = {
        upload:   'Your file is uploading! ⚡ Click our sponsor below — it supports us for FREE and you can come right back!',
        download: '🔐 Decrypting your file... Click the ad below to support ShareMate and return in seconds!',
        success:  '🙏 Transfer done! Support ShareMate for free by checking out our sponsor below.',
        default:  '❤️ ShareMate is free. Click the ad to support us — it only takes a second!',
        page:     '❤️ ShareMate is free. Our sponsors keep it that way.',
    };
    return (
        <div style={{
            background: `linear-gradient(135deg, ${v.accent}18, ${v.accent}06)`,
            border: `1px solid ${v.accent}35`,
            borderRadius: 12, padding: '10px 14px', marginBottom: 10,
        }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, marginBottom: 5 }}>
                <span style={{ fontSize: 9, color: v.accent, fontWeight: 800, letterSpacing: '0.12em', textTransform: 'uppercase' }}>
                    {v.label}
                </span>
            </div>
            <p style={{ color: '#9ca3af', fontSize: 11, lineHeight: 1.55, textAlign: 'center', margin: 0 }}>
                {msgs[variant] || msgs.default}
            </p>
            {showSponsorLink && (
                <a
                    href={SPONSOR_LINK}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{
                        display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 5,
                        marginTop: 8, padding: '7px 0', borderRadius: 10,
                        background: `${v.accent}20`, border: `1px solid ${v.accent}40`,
                        color: v.accent, fontSize: 10, fontWeight: 700, textDecoration: 'none',
                        letterSpacing: '0.06em', textTransform: 'uppercase', transition: 'background 0.2s',
                    }}
                >
                    <Heart size={10} /> View Sponsor & Support Us <ExternalLink size={9} />
                </a>
            )}
        </div>
    );
};

/* ─── Main Responsive Ad Banner with motivation ─────────────────────── */
const AdBannerBlock = ({
    variant = 'default',   // 'upload' | 'download' | 'success' | 'page' | 'default'
    showPrompt = true,
    showSponsorLink = false,
    forceMobile = false,
}) => {
    const [isMobile, setIsMobile] = useState(() => window.innerWidth < 728);
    useEffect(() => {
        if (forceMobile) return;
        const check = () => setIsMobile(window.innerWidth < 728);
        window.addEventListener('resize', check);
        return () => window.removeEventListener('resize', check);
    }, [forceMobile]);

    // Pick ad unit: mobile=300x250, desktop=728x90 for page-level; always 300x250 for action context
    const isAction = ['upload', 'download', 'success'].includes(variant);
    const ad = isAction
        ? ADS.rect300x250
        : (isMobile ? ADS.rect300x250 : ADS.leaderboard);

    const v = VARIANTS[variant] || VARIANTS.default;

    return (
        <div style={{ width: '100%' }}>
            {showPrompt && <SupportPrompt variant={variant} showSponsorLink={showSponsorLink} />}
            <div style={{
                display: 'flex', justifyContent: 'center', alignItems: 'center',
                padding: 6,
                borderRadius: 16,
                outline: `1px solid ${v.accent}25`,
                background: `${v.accent}06`,
                transition: 'outline 0.2s',
            }}>
                <AdsterraBanner
                    adKey={ad.key}
                    width={ad.w}
                    height={ad.h}
                    scriptSrc={SRC(ad.key)}
                />
            </div>
        </div>
    );
};

export default AdBannerBlock;
