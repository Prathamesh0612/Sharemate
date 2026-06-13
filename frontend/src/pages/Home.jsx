import React, { useEffect, useRef, useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Upload, Download, Shield, Zap, Lock, Users, ChevronDown, ChevronUp } from 'lucide-react';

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



const Home = () => {
    const navigate = useNavigate();

    React.useEffect(() => {
        document.title = "Send & Receive Files Free – No Sign-Up | ShareMate";
        // Dynamic meta description
        let metaDesc = document.querySelector('meta[name="description"]');
        if (metaDesc) metaDesc.setAttribute('content', 'ShareMate lets you send and receive files up to 2GB for free. No account needed — just upload, share, and verify with a one-time OTP. 100% encrypted.');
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

                {/* How It Works */}
                <motion.section
                    initial={{ opacity: 0, y: 30 }}
                    whileInView={{ opacity: 1, y: 0 }}
                    viewport={{ once: true }}
                    transition={{ duration: 0.7 }}
                    className="w-full max-w-4xl mt-16"
                    aria-label="How It Works"
                >
                    <h2 className="text-2xl sm:text-3xl font-bold text-center mb-10" style={{ fontFamily: 'Space Grotesk, sans-serif' }}>How It Works</h2>
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                        {[
                            { step: '1', title: 'Select File', desc: 'Pick any file up to 2GB from your device.' },
                            { step: '2', title: 'Enter Email', desc: "Add recipient's email — no account needed." },
                            { step: '3', title: 'Upload & Send', desc: 'We send a secure OTP to the recipient.' },
                            { step: '4', title: 'Download', desc: 'They verify with OTP and download instantly.' },
                        ].map((item, i) => (
                            <div key={i} className="glass rounded-2xl p-5 text-center">
                                <div className="w-10 h-10 bg-gradient-to-br from-[#3b5af2] to-[#7c3aed] text-white rounded-xl flex items-center justify-center text-base font-bold mx-auto mb-3">
                                    {item.step}
                                </div>
                                <h3 className="text-sm font-bold mb-1">{item.title}</h3>
                                <p className="text-gray-400 text-xs leading-relaxed">{item.desc}</p>
                            </div>
                        ))}
                    </div>
                    <div className="flex justify-center gap-4 mt-8">
                        <Link to="/about" className="text-sm text-[#60a5fa] hover:underline underline-offset-4">Learn more about ShareMate →</Link>
                        <Link to="/services" className="text-sm text-[#60a5fa] hover:underline underline-offset-4">Explore all features →</Link>
                    </div>
                </motion.section>

                {/* FAQ Section */}
                <motion.section
                    initial={{ opacity: 0, y: 30 }}
                    whileInView={{ opacity: 1, y: 0 }}
                    viewport={{ once: true }}
                    transition={{ duration: 0.7 }}
                    className="w-full max-w-3xl mt-16 mb-8"
                    aria-label="Frequently Asked Questions"
                >
                    <h2 className="text-2xl sm:text-3xl font-bold text-center mb-10" style={{ fontFamily: 'Space Grotesk, sans-serif' }}>Frequently Asked Questions</h2>
                    <FaqAccordion />
                </motion.section>
            </main>
        </>
    );
};

const faqs = [
    { q: 'Is ShareMate free to use?', a: 'Yes, ShareMate is completely free. No subscription, no hidden fees. Just upload and share.' },
    { q: 'Do I need to create an account?', a: 'No. ShareMate requires zero sign-up. Simply upload your file, enter the recipient\'s email, and share.' },
    { q: 'What is the maximum file size?', a: 'ShareMate supports file uploads up to 2GB per transfer.' },
    { q: 'How does ShareMate keep files secure?', a: 'Every transfer is protected with a one-time passcode (OTP) sent to the recipient\'s email. Files are encrypted and automatically deleted after download or expiry.' },
    { q: 'How long are files stored?', a: 'Files are stored temporarily and auto-deleted after the expiry time or download limit you set. No data is kept permanently.' },
];

const FaqAccordion = () => {
    const [open, setOpen] = useState(null);
    return (
        <div className="space-y-3">
            {faqs.map((faq, i) => (
                <div key={i} className="glass rounded-2xl overflow-hidden">
                    <button
                        className="w-full flex items-center justify-between px-6 py-4 text-left text-sm font-semibold text-white hover:text-[#60a5fa] transition-colors"
                        onClick={() => setOpen(open === i ? null : i)}
                        aria-expanded={open === i}
                    >
                        <span>{faq.q}</span>
                        {open === i ? <ChevronUp size={16} className="flex-shrink-0 text-[#60a5fa]" /> : <ChevronDown size={16} className="flex-shrink-0 text-gray-400" />}
                    </button>
                    {open === i && (
                        <div className="px-6 pb-4 text-sm text-gray-400 leading-relaxed border-t border-white/5 pt-3">
                            {faq.a}
                        </div>
                    )}
                </div>
            ))}
        </div>
    );
};

export default Home;
