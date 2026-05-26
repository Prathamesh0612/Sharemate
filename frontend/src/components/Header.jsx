import React, { useState, useEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { Upload, Download, Info, Layers, Menu, X, Plug, Users, Shield } from 'lucide-react';
import SupportLink from './SupportLink';

const navLinks = [
    { name: 'Send', path: '/upload', icon: <Upload size={15} /> },
    { name: 'Receive', path: '/receive', icon: <Download size={15} /> },
    { name: 'Connect', path: '/connect', icon: <Plug size={15} /> },
    { name: 'Services', path: '/services', icon: <Layers size={15} /> },
    { name: 'Team', path: '/team', icon: <Users size={15} /> },
    { name: 'About', path: '/about', icon: <Info size={15} /> },
    { name: 'Privacy', path: '/privacy-policy', icon: <Shield size={15} /> },
];

const Header = () => {
    const [scrolled, setScrolled] = useState(false);
    const [mobileOpen, setMobileOpen] = useState(false);
    const location = useLocation();

    useEffect(() => {
        const onScroll = () => setScrolled(window.scrollY > 20);
        window.addEventListener('scroll', onScroll);
        return () => window.removeEventListener('scroll', onScroll);
    }, []);

    return (
        <motion.header
            role="banner"
            initial={{ y: -80, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            transition={{ duration: 0.7, ease: 'easeOut' }}
            className={`fixed top-0 left-0 w-full z-50 transition-all duration-300 ${scrolled
                ? 'py-3 bg-[#060811]/80 backdrop-blur-2xl border-b border-white/5'
                : 'py-5 bg-[#060811]/60 backdrop-blur-xl md:bg-transparent md:backdrop-blur-none'
                }`}
        >
            <div className="max-w-7xl mx-auto px-6 flex items-center justify-between">
                {/* Logo */}
                <Link to="/" className="flex items-center gap-2 group" aria-label="ShareMate Home">
                    <img
                        src="/images/sharemate-icon.png"
                        alt="ShareMate Logo"
                        className="w-9 h-9 rounded-xl object-cover group-hover:scale-105 transition-transform"
                    />
                    <span className="text-xl font-bold text-white tracking-tight" style={{ fontFamily: 'Space Grotesk, sans-serif' }}>
                        ShareMate
                    </span>
                </Link>

                {/* Desktop Nav */}
                <nav className="hidden lg:flex items-center gap-1">
                    {navLinks.map((item) => {
                        const active = location.pathname === item.path;
                        return (
                            <Link
                                key={item.name}
                                to={item.path}
                                className={`flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-medium transition-all duration-200 ${active
                                    ? 'bg-[#3b5af2]/15 text-[#60a5fa] border border-[#3b5af2]/30'
                                    : 'text-gray-400 hover:text-white hover:bg-white/5'
                                    }`}
                            >
                                {item.icon}
                                {item.name}
                            </Link>
                        );
                    })}
                </nav>

                {/* CTA */}
                <div className="hidden lg:flex items-center gap-3">
                    <SupportLink compact />
                    <Link to="/upload" className="btn-primary text-sm px-5 py-2.5">
                        Get Started
                    </Link>
                </div>

                {/* Mobile Menu Toggle */}
                <button
                    className="lg:hidden text-white p-2 rounded-xl hover:bg-white/10 transition-colors"
                    onClick={() => setMobileOpen(!mobileOpen)}
                >
                    {mobileOpen ? <X size={22} /> : <Menu size={22} />}
                </button>
            </div>

            {/* Mobile Nav */}
            <AnimatePresence>
                {mobileOpen && (
                    <>
                        <motion.div 
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            exit={{ opacity: 0 }}
                            transition={{ duration: 0.2 }}
                            onClick={() => setMobileOpen(false)}
                            className="lg:hidden fixed inset-0 bg-[#060811]/85 backdrop-blur-[100px] -z-10 h-[100dvh]"
                            style={{ top: '70px' }}
                        />
                        <motion.div
                            initial={{ opacity: 0, y: -10 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0, y: -10 }}
                            transition={{ duration: 0.2, ease: "easeOut" }}
                            className="lg:hidden absolute top-full left-0 w-full px-4 pt-2 pb-6 z-50"
                        >
                            <div className="glass overflow-hidden w-full border border-white/10 shadow-[0_30px_60px_rgba(0,0,0,0.8)] bg-[#02040a]/40 backdrop-blur-[120px]">
                                <div className="flex flex-col p-2">
                                    <div className="px-3 py-2">
                                        <SupportLink className="w-full" />
                                    </div>
                                    {navLinks.map((item) => (
                                        <div key={item.name}>
                                            <Link
                                                to={item.path}
                                                onClick={() => setMobileOpen(false)}
                                                className={`flex items-center gap-3 px-5 py-4 rounded-xl text-gray-300 transition-all duration-300 ${location.pathname === item.path
                                                        ? 'bg-[#3b5af2]/20 text-white border border-[#3b5af2]/30'
                                                        : 'hover:text-white hover:bg-white/5 border border-transparent'
                                                    }`}
                                            >
                                                <span className={`${location.pathname === item.path ? 'text-[#60a5fa]' : 'text-gray-500'}`}>
                                                    {item.icon}
                                                </span>
                                                <span className="font-medium tracking-tight" style={{ fontFamily: 'Space Grotesk, sans-serif' }}>
                                                    {item.name}
                                                </span>
                                                {location.pathname === item.path && (
                                                    <div
                                                        className="ml-auto w-1.5 h-1.5 rounded-full bg-[#3b5af2] shadow-[0_0_10px_#3b5af2]"
                                                    />
                                                )}
                                            </Link>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        </motion.div>
                    </>
                )}
            </AnimatePresence>
        </motion.header>
    );
};

export default Header;
