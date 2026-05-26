import React from 'react';
import { motion } from 'framer-motion';
import { Link } from 'react-router-dom';
import { Shield, Zap, EyeOff, Lock, Server, Edit, Mail } from 'lucide-react';


const PrivacyPolicy = () => {
    const fadeInUp = {
        initial: { opacity: 0, y: 30 },
        whileInView: { opacity: 1, y: 0 },
        viewport: { once: true },
        transition: { duration: 0.6, ease: 'easeOut' }
    };

    React.useEffect(() => {
        document.title = "Privacy Policy | ShareMate";
    }, []);

    const sections = [
        {
            icon: <Shield size={24} />,
            title: "Our Philosophy",
            content: (
                <p className="text-gray-400 leading-relaxed text-sm md:text-base">
                    Sharemate is an ephemeral file-sharing platform. We don't want your data; we just want to help you
                    move it. We employ <strong className="text-white font-medium">end-to-end encryption logic</strong> and <strong className="text-white font-medium">zero-retention protocols</strong> to ensure that once your transfer is done, your footprint vanishes.
                </p>
            )
        },
        {
            icon: <Zap size={24} />,
            title: "Real-Time Connect",
            content: (
                <>
                    <p className="text-gray-400 leading-relaxed mb-4 text-sm md:text-base">
                        Our latest <strong className="text-white font-medium">Bidirectional Connect</strong> feature allows for instant, live tunnels between two or more parties.
                    </p>
                    <ul className="text-gray-400 list-disc pl-5 space-y-2 text-sm md:text-base marker:text-[#3b5af2]">
                        <li><strong className="text-white font-medium">PIN-Based Access:</strong> Sessions are secured by unique, time-sensitive 4-digit PINs.</li>
                        <li><strong className="text-white font-medium">Live Memory Only:</strong> Data shared during a "Connect" session is kept in active memory for the duration of the session and is wiped immediately upon session closure or expiry.</li>
                        <li><strong className="text-white font-medium">Automatic Expiry:</strong> All sessions have a hard-coded time limit (default 10 minutes) after which all related data is purged.</li>
                    </ul>
                </>
            )
        },
        {
            icon: <EyeOff size={24} />,
            title: "Information We (Don't) Collect",
            content: (
                <>
                    <p className="text-gray-400 leading-relaxed mb-4 text-sm md:text-base">We minimize data collection to the absolute bare essentials:</p>
                    <ul className="text-gray-400 list-disc pl-5 space-y-2 text-sm md:text-base marker:text-[#3b5af2]">
                        <li><strong className="text-white font-medium">Files & Text:</strong> Encrypted during transit. We never see the contents.</li>
                        <li><strong className="text-white font-medium">Recipient Details:</strong> Email addresses provided for OTP delivery are used solely for that purpose and are not stored permanently.</li>
                        <li><strong className="text-white font-medium">Usage Logs:</strong> We log IP addresses and basic browser metadata for security and optional Geo-Logging to help admins detect unauthorized access patterns. This data is rotated frequently.</li>
                    </ul>
                </>
            )
        },
        {
            icon: <Lock size={24} />,
            title: "Data Security & Encryption",
            content: (
                <>
                    <p className="text-gray-400 leading-relaxed mb-4 text-sm md:text-base">Your security is hard-coded into every layer of Sharemate:</p>
                    <ul className="text-gray-400 list-disc pl-5 space-y-2 text-sm md:text-base marker:text-[#3b5af2]">
                        <li><strong className="text-white font-medium">Local Encryption:</strong> Files are encrypted locally or at the edge before hitting our temporary buffers.</li>
                        <li><strong className="text-white font-medium">Telegram Tunneling:</strong> Static file uploads are stored temporarily using the Telegram Bot API as a secure, encrypted buffer. They inherit Telegram's robust security infrastructure.</li>
                        <li><strong className="text-white font-medium">Access Controls:</strong> Enforced by one-time passcodes (OTP) and system-level blocking of dangerous file extensions.</li>
                    </ul>
                </>
            )
        },
        {
            icon: <Server size={24} />,
            title: "Third-Party Policy",
            content: (
                <>
                    <p className="text-gray-400 leading-relaxed mb-4 text-sm md:text-base">We utilize trusted infrastructure and services to maintain our high performance and provide this platform for free:</p>
                    <ul className="text-gray-400 list-disc pl-5 space-y-2 text-sm md:text-base marker:text-[#3b5af2]">
                        <li><strong className="text-white font-medium">Telegram API:</strong> For secure, temporary cloud storage of static files.</li>
                        <li><strong className="text-white font-medium">Neon PostgreSQL:</strong> For application metadata routing strictly without raw file values.</li>
                        <li><strong className="text-white font-medium">Upstash Redis:</strong> For ephemeral state handling of live Connect sessions.</li>
                    </ul>
                </>
            )
        },
        {
            icon: <Edit size={24} />,
            title: "Policy Updates",
            content: (
                <p className="text-gray-400 leading-relaxed text-sm md:text-base">
                    As we add new features (like our recent Admin Controls and Bidirectional Tunneling), we update this policy. We recommend checking back whenever you see a <strong className="text-white font-medium">Version Update</strong> notification.
                </p>
            )
        },
        {
            icon: <Mail size={24} />,
            title: "Contact Us",
            content: (
                <div className="bg-[#3b5af2]/10 border border-[#3b5af2]/20 rounded-xl p-6 mt-2">
                    <p className="text-gray-400 text-sm md:text-base mb-3">Questions about your data or security? Reach out to the team at:</p>
                    <a href="mailto:support@sharemate.live" className="text-white font-bold text-lg hover:text-[#60a5fa] transition-colors hover:underline">
                        support@sharemate.live
                    </a>
                </div>
            )
        }
    ];

    return (
        <div className="min-h-screen pt-24 pb-20 px-4 sm:px-6 max-w-4xl mx-auto text-white">

            {/* Header */}
            <motion.section className="text-center py-14 sm:py-20" {...fadeInUp}>
                <h1 className="text-4xl sm:text-5xl font-black tracking-tight mb-5" style={{ fontFamily: 'Space Grotesk, sans-serif' }}>
                    Privacy by <span className="gradient-text">Design.</span>
                </h1>
                <p className="text-base sm:text-lg max-w-2xl mx-auto text-gray-400 leading-relaxed mb-6">
                    Version 2.0. Sharemate is built on the principle that your data should never outstay
                    its welcome. This policy explains our zero-retention philosophy.
                </p>
                <div className="inline-block px-4 py-2 rounded-full bg-white/5 border border-white/10 text-xs text-[#60a5fa] font-medium tracking-wide">
                    LAST UPDATED: MARCH 2026
                </div>
            </motion.section>

            {/* Content Sections */}
            <div className="space-y-10 sm:space-y-16">
                {sections.map((section, idx) => (
                    <motion.div 
                        key={idx} 
                        className="glass relative p-6 sm:p-10 rounded-2xl sm:rounded-3xl border border-white/5 hover:border-white/10 transition-colors"
                        initial={{ opacity: 0, y: 20 }}
                        whileInView={{ opacity: 1, y: 0 }}
                        viewport={{ once: true, margin: "-50px" }}
                        transition={{ delay: 0.1, duration: 0.5 }}
                    >
                        <div className="flex items-center gap-4 mb-6">
                            <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-[#3b5af2]/20 to-[#7c3aed]/20 text-[#60a5fa] flex items-center justify-center shadow-[inset_0_0_15px_rgba(59,90,242,0.2)]">
                                {section.icon}
                            </div>
                            <h2 className="text-xl sm:text-2xl font-bold tracking-tight" style={{ fontFamily: 'Space Grotesk, sans-serif' }}>
                                {section.title}
                            </h2>
                        </div>
                        <div className="pl-0 sm:pl-16">
                            {section.content}
                        </div>
                    </motion.div>
                ))}
            </div>

            {/* CTA */}
            <motion.section className="text-center py-16 mt-8" {...fadeInUp}>
                <h2 className="text-2xl font-bold mb-3" style={{ fontFamily: 'Space Grotesk, sans-serif' }}>Ready to Share Securely?</h2>
                <p className="text-gray-400 mb-8">Built for speed, secured for privacy.</p>
                <Link to="/" className="btn-primary inline-flex items-center justify-center px-8 py-3.5 text-base font-bold rounded-2xl">
                    Back to Home
                </Link>
            </motion.section>
        </div>
    );
};

export default PrivacyPolicy;
