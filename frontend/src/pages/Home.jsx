import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Upload, Download, Shield, Zap, Lock, Users } from 'lucide-react';

const badges = [
    { icon: <Shield size={14} />, label: 'End-to-End Secure' },
    { icon: <Zap size={14} />, label: 'Instant Transfers' },
    { icon: <Lock size={14} />, label: 'OTP Protected' },
    { icon: <Users size={14} />, label: 'No Sign-Up' },
];

const stats = [
    { value: '2GB', label: 'Max File Size' },
    { value: '99.9%', label: 'Uptime' },
    { value: '< 1s', label: 'Transfer Start' },
    { value: '0', label: 'Accounts Needed' },
];

// 300×250 medium rectangle — best eCPM, most clicked format
const HomeBannerAd = () => {
    const ref = useRef(null);
    const [isMobile, setIsMobile] = useState(() => window.innerWidth < 728);
    useEffect(() => {
        const check = () => setIsMobile(window.innerWidth < 728);
        window.addEventListener('resize', check);
        return () => window.removeEventListener('resize', check);
    }, []);
    useEffect(() => {
        const el = ref.current;
        if (!el) return;
        // Mobile: 300x250, Desktop: 728x90 leaderboard
        const key = isMobile ? '609c4d8886a6f68f948b3b7654f912b6' : '77f620804e116330b36cf7d1829e4bc7';
        const w = isMobile ? 300 : 728; const h = isMobile ? 250 : 90;
        el.innerHTML = '';
        window.atOptions = { key, format: 'iframe', height: h, width: w, params: {} };
        const s = document.createElement('script');
        s.src = `https://www.highperformanceformat.com/${key}/invoke.js`;
        el.appendChild(s);
        return () => { el.innerHTML = ''; delete window.atOptions; };
    }, [isMobile]);
    const w = isMobile ? 300 : 728; const h = isMobile ? 250 : 90;
    return (
        <div className="flex justify-center items-center my-8">
            <div ref={ref} className="overflow-hidden rounded-2xl opacity-90 hover:opacity-100 transition-opacity"
                style={{ width: w, height: h, minWidth: w, minHeight: h }} />
        </div>
    );
};

const Home = () => {
    const navigate = useNavigate();

    React.useEffect(() => {
        document.title = "Send & Receive Files Instantly | ShareMate";
    }, []);

    return (
        <>

            {/* ── Hero background image: desktop only ── */}
            <div className="hero-bg-wrapper">
                <div className="hero-bg-overlay" />
            </div>

            <main className="relative flex flex-col items-center justify-center min-h-screen px-4 sm:px-6 pt-24 pb-16 text-center" style={{ zIndex: 1 }}>
                {/* Hero */}
                <motion.div
                    initial={{ opacity: 0, y: 40 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.9, ease: 'easeOut' }}
                    className="w-full max-w-4xl mx-auto"
                >
                    {/* Tag pill */}
                    <motion.div
                        initial={{ opacity: 0, scale: 0.8 }}
                        animate={{ opacity: 1, scale: 1 }}
                        transition={{ delay: 0.2, type: 'spring', stiffness: 200 }}
                        className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full glass border border-[#3b5af2]/30 text-xs sm:text-sm text-[#60a5fa] mb-5"
                    >
                        <span className="w-1.5 h-1.5 rounded-full bg-[#3b5af2] pulse-glow flex-shrink-0" />
                        Sharemate - Reason to love sharing
                    </motion.div>

                    {/* Title */}
                    <motion.h1
                        initial={{ opacity: 0, y: 30 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: 0.3, duration: 0.9 }}
                        className="text-5xl sm:text-6xl md:text-8xl font-black tracking-tighter leading-none mb-5"
                        style={{ fontFamily: 'Space Grotesk, sans-serif' }}
                    >
                        <span className="sr-only">ShareMate Secure File Transfers</span>
                        <motion.span 
                            initial={{ opacity: 0, filter: 'blur(10px)' }}
                            animate={{ opacity: 1, filter: 'blur(0px)' }}
                            transition={{ delay: 0.4, duration: 0.8 }}
                            className="text-white"
                            aria-hidden="true"
                        >
                            Share
                        </motion.span>
                        <motion.span 
                            initial={{ opacity: 0, x: 20 }}
                            animate={{ opacity: 1, x: 0 }}
                            transition={{ delay: 0.6, duration: 0.8 }}
                            className="gradient-text"
                            aria-hidden="true"
                        >
                            Mate
                        </motion.span>
                    </motion.h1>

                    {/* Subtitle */}
                    <motion.p
                        initial={{ opacity: 0, y: 20 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: 0.7, duration: 0.8 }}
                        className="text-base sm:text-lg md:text-xl text-gray-400 max-w-xl mx-auto mb-8 leading-relaxed px-2"
                    >
                        Transfer files to anyone, anywhere. Secured with OTP, protected by encryption — no accounts, no friction, just sharing.
                    </motion.p>

                    {/* CTA Buttons */}
                    <motion.div
                        initial={{ opacity: 0, y: 20 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: 0.9 }}
                        className="flex flex-col sm:flex-row items-center justify-center gap-3 mb-10"
                    >
                        <motion.button
                            whileHover={{ scale: 1.05, boxShadow: '0 0 20px rgba(59, 90, 242, 0.4)' }}
                            whileTap={{ scale: 0.95 }}
                            onClick={() => navigate('/upload')}
                            className="btn-primary flex items-center gap-2 text-sm sm:text-base w-full sm:w-auto justify-center"
                        >
                            <Upload size={17} />
                            Send a File
                        </motion.button>
                        <motion.button
                            whileHover={{ scale: 1.05, backgroundColor: 'rgba(255,255,255,0.05)' }}
                            whileTap={{ scale: 0.95 }}
                            onClick={() => navigate('/receive')}
                            className="btn-ghost flex items-center gap-2 text-sm sm:text-base w-full sm:w-auto justify-center"
                        >
                            <Download size={17} />
                            Receive a File
                        </motion.button>
                    </motion.div>


                    {/* Feature badges */}
                    <motion.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        transition={{ delay: 0.9 }}
                        className="flex flex-wrap items-center justify-center gap-2 mb-16"
                    >
                        {badges.map((b, i) => (
                            <div key={i} className="flex items-center gap-1.5 px-3 py-1.5 glass rounded-full text-xs text-gray-400">
                                <span className="text-[#60a5fa]">{b.icon}</span>
                                {b.label}
                            </div>
                        ))}
                    </motion.div>
                </motion.div>

                {/* Stats bar */}
                <motion.div
                    initial={{ opacity: 0, y: 30 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 1.1 }}
                    className="w-full max-w-3xl glass rounded-2xl px-4 sm:px-8 py-5 grid grid-cols-2 md:grid-cols-4 gap-4"
                >
                    {stats.map((s, i) => (
                        <div key={i} className="text-center">
                            <div className="text-xl sm:text-2xl font-bold gradient-text mb-1" style={{ fontFamily: 'Space Grotesk, sans-serif' }}>
                                {s.value}
                            </div>
                            <div className="text-xs text-gray-500">{s.label}</div>
                        </div>
                    ))}
                </motion.div>

                {/* Responsive Banner Ad — between stats and features */}
                <HomeBannerAd />

                {/* Features section */}
                <section className="w-full max-w-5xl mt-4 grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4 sm:gap-6" aria-label="Key Features">
                
                    {[
                        { icon: '🔐', title: 'OTP Security', desc: 'Every transfer generates a one-time passcode. Only the intended recipient can access your file.' },
                        { icon: '⚡', title: 'Lightning Fast', desc: 'Files are transferred instantly using our optimized pipeline — no waiting, no queuing.' },
                        { icon: '👁️', title: 'Privacy First', desc: 'Files are stored temporarily and deleted after download. We never keep your data permanently.' },
                    ].map((card, i) => (
                        <motion.article
                            key={i}
                            initial={{ opacity: 0, y: 20 }}
                            whileInView={{ opacity: 1, y: 0 }}
                            viewport={{ once: true }}
                            transition={{ delay: i * 0.12 }}
                            className="glass rounded-3xl p-6 text-left hover:border-[#3b5af2]/30 transition-all"
                        >
                            <div className="text-3xl mb-4" aria-hidden="true">{card.icon}</div>
                            <h3 className="text-base font-bold text-white mb-2" style={{ fontFamily: 'Space Grotesk, sans-serif' }}>{card.title}</h3>
                            <p className="text-sm text-gray-400 leading-relaxed">{card.desc}</p>
                        </motion.article>
                    ))}
                </section>
            </main>
        </>
    );
};

export default Home;
