import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';

const DecorativeElements = () => {
    const [isMobile, setIsMobile] = useState(false);

    useEffect(() => {
        const checkMobile = () => setIsMobile(window.innerWidth < 768);
        checkMobile();
        window.addEventListener('resize', checkMobile);
        return () => window.removeEventListener('resize', checkMobile);
    }, []);

    if (isMobile) return null;

    // Generate random particles
    const particles = [...Array(15)].map((_, i) => ({
        id: i,
        size: Math.random() * 3 + 1,
        x: Math.random() * 100,
        y: Math.random() * 100,
        duration: Math.random() * 20 + 10,
        delay: Math.random() * 5
    }));

    return (
        <div className="decorative-element fixed inset-0 z-0 overflow-hidden pointer-events-none select-none">
            {/* Grid mesh */}
            <div className="absolute inset-0 grid-mesh opacity-100" />

            {/* Scan line overlay */}
            <div className="absolute inset-0 scan-line opacity-40" />

            {/* Dynamic Particles - Desktop Only */}
            {!isMobile && particles.map((p) => (
                <motion.div
                    key={p.id}
                    animate={{
                        y: [0, -100, 0],
                        x: [0, Math.random() * 40 - 20, 0],
                        opacity: [0.1, 0.4, 0.1],
                    }}
                    transition={{
                        duration: p.duration,
                        repeat: Infinity,
                        ease: "linear",
                        delay: p.delay
                    }}
                    className="absolute bg-blue-400 rounded-full blur-[1px]"
                    style={{
                        width: p.size,
                        height: p.size,
                        left: `${p.x}%`,
                        top: `${p.y}%`,
                    }}
                />
            ))}

            {/* Glowing orbs */}
            {isMobile ? (
                <>
                    <div className="absolute top-[-5%] left-[-5%] w-[300px] h-[300px] bg-[#3b5af2] rounded-full filter blur-[100px] opacity-10" />
                    <div className="absolute bottom-[-10%] right-[-5%] w-[300px] h-[300px] bg-[#7c3aed] rounded-full filter blur-[100px] opacity-10" />
                </>
            ) : (
                <>
                    <motion.div 
                        animate={{ 
                            scale: [1, 1.1, 1],
                            x: [0, 30, 0],
                            y: [0, -20, 0]
                        }}
                        transition={{ duration: 15, repeat: Infinity, ease: "easeInOut" }}
                        className="absolute top-[-5%] left-[-5%] w-[500px] h-[500px] bg-[#3b5af2] rounded-full filter blur-[140px] opacity-10" 
                    />
                    <motion.div 
                        animate={{ 
                            scale: [1, 1.2, 1],
                            x: [0, -40, 0],
                            y: [0, 30, 0]
                        }}
                        transition={{ duration: 20, repeat: Infinity, ease: "easeInOut" }}
                        className="absolute bottom-[-10%] right-[-5%] w-[600px] h-[600px] bg-[#7c3aed] rounded-full filter blur-[160px] opacity-10" 
                    />
                    <motion.div 
                        animate={{ opacity: [0.04, 0.1, 0.04] }}
                        transition={{ duration: 8, repeat: Infinity, ease: "easeInOut" }}
                        className="absolute top-[40%] left-[60%] w-[300px] h-[300px] bg-[#0ea5e9] rounded-full filter blur-[120px] opacity-8" 
                    />
                </>
            )}

            {/* Tech rings top-right */}
            {!isMobile && (
                <div className="absolute top-16 right-16 opacity-[0.07]">
                    <div className="spin-slow w-48 h-48 rounded-full border border-[#3b5af2] absolute top-0 right-0" />
                    <div className="spin-slow-rev w-32 h-32 rounded-full border border-dashed border-[#7c3aed] absolute top-8 right-8" />
                    <motion.div 
                        animate={{ scale: [1, 1.5, 1], opacity: [0.3, 0.7, 0.3] }}
                        transition={{ duration: 3, repeat: Infinity }}
                        className="w-4 h-4 rounded-full bg-[#3b5af2] absolute top-[88px] right-[88px]" 
                    />
                </div>
            )}

            {/* Bottom-left hex decoration */}
            {!isMobile && (
                <motion.div 
                    animate={{ y: [0, -10, 0], rotate: [0, 5, 0] }}
                    transition={{ duration: 10, repeat: Infinity, ease: "easeInOut" }}
                    className="absolute bottom-24 left-12 opacity-[0.06]"
                >
                    <svg width="160" height="160" viewBox="0 0 160 160">
                        <polygon points="80,10 145,45 145,115 80,150 15,115 15,45" stroke="#3b5af2" strokeWidth="1" fill="none" />
                        <polygon points="80,30 125,52 125,108 80,130 35,108 35,52" stroke="#7c3aed" strokeWidth="0.5" fill="none" />
                        <circle cx="80" cy="80" r="8" stroke="#3b5af2" strokeWidth="1" fill="none" />
                    </svg>
                </motion.div>
            )}
        </div>
    );
};

export default DecorativeElements;
