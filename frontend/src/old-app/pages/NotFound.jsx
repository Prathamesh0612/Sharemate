import React from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Home, ArrowLeft, Ghost } from 'lucide-react';


const NotFound = () => {
    React.useEffect(() => {
        document.title = "404 - Page Not Found | ShareMate";
    }, []);

    return (
        <div className="relative min-h-screen flex flex-col items-center justify-center px-4 sm:px-6 overflow-hidden">
            {/* Animated Glow backgrounds */}
            <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[500px] h-[500px] bg-rose-500/10 blur-[120px] rounded-full animate-pulse" />
            <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[300px] h-[300px] bg-[#3b5af2]/10 blur-[80px] rounded-full animate-pulse" style={{ animationDelay: '1s' }} />

            <motion.div
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ duration: 0.6 }}
                className="glass-glow max-w-lg w-full p-8 sm:p-12 text-center relative overflow-hidden"
            >
                {/* Decorative background logo */}
                <div className="absolute -top-10 -right-10 opacity-[0.03] rotate-12">
                    <Ghost size={240} />
                </div>

                <motion.div
                    initial={{ y: 20, opacity: 0 }}
                    animate={{ y: 0, opacity: 1 }}
                    transition={{ delay: 0.2 }}
                >
                    <div className="text-8xl font-black mb-4 gradient-text filter drop-shadow-[0_0_15px_rgba(96,165,250,0.3)]" style={{ fontFamily: 'Space Grotesk, sans-serif' }}>
                        404
                    </div>
                </motion.div>

                <motion.h1
                    initial={{ y: 20, opacity: 0 }}
                    animate={{ y: 0, opacity: 1 }}
                    transition={{ delay: 0.3 }}
                    className="text-2xl font-bold text-white mb-4"
                    style={{ fontFamily: 'Space Grotesk, sans-serif' }}
                >
                    Link Lost in Space
                </motion.h1>

                <motion.p
                    initial={{ y: 20, opacity: 0 }}
                    animate={{ y: 0, opacity: 1 }}
                    transition={{ delay: 0.4 }}
                    className="text-gray-400 mb-8 max-w-xs mx-auto text-sm leading-relaxed"
                >
                    The file or page you're searching for seems to have drifted past our orbit. Let's get you back to safety.
                </motion.p>

                <motion.div
                    initial={{ y: 20, opacity: 0 }}
                    animate={{ y: 0, opacity: 1 }}
                    transition={{ delay: 0.5 }}
                    className="flex flex-col sm:flex-row gap-3 justify-center"
                >
                    <Link
                        to="/"
                        className="btn-primary flex items-center justify-center gap-2 group text-sm"
                    >
                        <Home size={16} className="group-hover:-translate-y-0.5 transition-transform" />
                        Go Home
                    </Link>
                    <button
                        onClick={() => window.history.back()}
                        className="btn-ghost flex items-center justify-center gap-2 group text-sm"
                    >
                        <ArrowLeft size={16} className="group-hover:-translate-x-1 transition-transform" />
                        Back Track
                    </button>
                </motion.div>
            </motion.div>

            {/* Floating particles */}
            {[...Array(6)].map((_, i) => (
                <motion.div
                    key={i}
                    animate={{
                        y: [0, -40, 0],
                        x: [0, Math.random() * 20 - 10, 0],
                        opacity: [0.1, 0.3, 0.1]
                    }}
                    transition={{
                        duration: 5 + Math.random() * 5,
                        repeat: Infinity,
                        delay: i * 0.8
                    }}
                    className="absolute w-1 h-1 bg-white rounded-full"
                    style={{
                        top: `${Math.random() * 80 + 10}%`,
                        left: `${Math.random() * 80 + 10}%`,
                    }}
                />
            ))}
        </div>
    );
};

export default NotFound;
