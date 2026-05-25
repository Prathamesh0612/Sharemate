import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Link } from 'react-router-dom';

// Services page ad — 300x250 rectangle (mobile) / 728x90 leaderboard (desktop)
const ServicesAdSlot = () => {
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
        el.innerHTML = '';
        const key = isMobile ? '609c4d8886a6f68f948b3b7654f912b6' : '77f620804e116330b36cf7d1829e4bc7';
        const w = isMobile ? 300 : 728; const h = isMobile ? 250 : 90;
        window.atOptions = { key, format: 'iframe', height: h, width: w, params: {} };
        const s = document.createElement('script');
        s.src = `https://www.highperformanceformat.com/${key}/invoke.js`;
        el.appendChild(s);
        return () => { el.innerHTML = ''; delete window.atOptions; };
    }, [isMobile]);
    const w = isMobile ? 300 : 728; const h = isMobile ? 250 : 90;
    return (
        <div className="flex justify-center items-center py-6">
            <div ref={ref} style={{ width: w, height: h, minWidth: w, minHeight: h }}
                className="overflow-hidden rounded-2xl opacity-90 hover:opacity-100 transition-opacity" />
        </div>
    );
};


const Services = () => {
    const fadeInUp = {
        initial: { opacity: 0, y: 40 },
        whileInView: { opacity: 1, y: 0 },
        viewport: { once: true },
        transition: { duration: 0.7, ease: 'easeOut' }
    };

    React.useEffect(() => {
        document.title = "Our Services | ShareMate";
    }, []);

    return (
        <div className="min-h-screen pt-24 pb-20 px-4 sm:px-6 max-w-6xl mx-auto text-white">

            {/* Hero Section */}
            <motion.section className="text-center py-14 sm:py-20" {...fadeInUp}>
                <h1 className="text-3xl sm:text-5xl font-black tracking-tight mb-5" style={{ fontFamily: 'Space Grotesk, sans-serif' }}>
                    Your Trust, <span className="gradient-text">Our Technology.</span>
                </h1>
                
                <p className="text-base sm:text-lg max-w-2xl mx-auto text-gray-400 leading-relaxed">
                    Sharemate is more than a tool — it's a promise. We deliver a secure, anonymous, and
                    effortless file-sharing experience, designed for the moments that matter.
                </p>
            </motion.section>

            {/* Core Features Section */}
            <motion.section className="py-12" {...fadeInUp}>
                <h2 className="text-2xl sm:text-3xl font-bold text-center mb-10" style={{ fontFamily: 'Space Grotesk, sans-serif' }}>
                    Core Features, Masterfully Engineered
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 w-full max-w-5xl mx-auto">
                    {[
                        { icon: '🔑', title: 'End-to-End Encryption', desc: 'Your files are encrypted the moment you upload and only decrypted by the recipient. Your privacy is not a feature; it\'s our foundation.', color: 'from-[#3b5af2] to-[#7c3aed]' },
                        { icon: '👻', title: 'Zero-Friction Sharing', desc: 'No accounts. No tracking. No history. Just a secure link between you and your recipient, powered by a one-time passcode.', color: 'from-[#009FFD] to-[#2A2A72]' },
                        { icon: '⏳', title: 'Self-Destructing Files', desc: 'Your data is yours. Files are automatically and permanently deleted after a set time or download limit, leaving no trace behind.', color: 'from-[#FF4E50] to-[#F9D423]' },
                        { icon: '🌍', title: 'Global & Instant', desc: 'Powered by a robust cloud backend, your files are delivered securely anywhere in the world in an instant. No delays, just delivery.', color: 'from-[#11998e] to-[#38ef7d]' },
                    ].map((feature, i) => (
                        <motion.div
                            key={i}
                            initial={{ opacity: 0, scale: 0.95 }}
                            whileInView={{ opacity: 1, scale: 1 }}
                            viewport={{ once: true }}
                            transition={{ delay: i * 0.1, duration: 0.5 }}
                            className="glass rounded-2xl p-6 relative overflow-hidden group"
                        >
                            <div className={`absolute top-0 right-0 w-32 h-32 bg-gradient-to-br ${feature.color} opacity-10 rounded-full blur-3xl group-hover:opacity-20 transition-opacity`}></div>
                            <div className="text-4xl mb-4">{feature.icon}</div>
                            <h3 className="text-xl font-bold mb-3">{feature.title}</h3>
                            <p className="text-gray-400 text-sm leading-relaxed">{feature.desc}</p>
                        </motion.div>
                    ))}
                </div>
            </motion.section>

            {/* Ad between Core Features and Advanced */}
            <ServicesAdSlot />

            {/* Advanced Section */}
            <motion.section className="py-16 mt-8" {...fadeInUp}>
                <h2 className="text-2xl sm:text-3xl font-bold text-center mb-4" style={{ fontFamily: 'Space Grotesk, sans-serif' }}>
                    Total Control at Your Fingertips
                </h2>
                <p className="text-center text-gray-400 mb-10 max-w-xl mx-auto">
                    Our Advanced Features panel gives you granular control over every share.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4 w-full max-w-5xl mx-auto text-center">
                    {[
                        { title: 'Custom Expiry Time', desc: 'Set files to expire in minutes or seconds for maximum urgency and security.' },
                        { title: 'Download Limits', desc: 'Ensure a file can only be downloaded a specific number of times before it is deleted.' },
                        { title: 'Custom OTPs', desc: 'Choose your preferred OTP length and type for a tailored security experience.' },
                        { title: 'Display Options', desc: 'Decide if the recipient should download the file directly or view it in the browser.' },
                    ].map((item, i) => (
                        <motion.div
                            key={i}
                            initial={{ opacity: 0, y: 20 }}
                            whileInView={{ opacity: 1, y: 0 }}
                            viewport={{ once: true }}
                            transition={{ delay: i * 0.1, duration: 0.5 }}
                            className="bg-white/5 border border-white/10 rounded-2xl p-6 hover:bg-white/10 transition-colors"
                        >
                            <h4 className="text-[#60a5fa] font-bold mb-3 text-sm">{item.title}</h4>
                            <p className="text-gray-400 text-xs leading-relaxed">{item.desc}</p>
                        </motion.div>
                    ))}
                </div>
            </motion.section>

            {/* Ad before CTA */}
            <ServicesAdSlot />

            {/* CTA Section */}
            <motion.section className="text-center py-16" {...fadeInUp}>
                <h2 className="text-2xl font-bold mb-3" style={{ fontFamily: 'Space Grotesk, sans-serif' }}>Experience the Future of Sharing.</h2>
                <p className="text-gray-400 mb-8">Simple, Secure, and Ready When You Are.</p>
                <Link to="/upload" className="btn-primary inline-flex items-center justify-center px-8 py-4 text-base font-bold rounded-2xl">
                    Share a File Now
                </Link>
            </motion.section>
        </div>
    );
};

export default Services;
