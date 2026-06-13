import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Link } from 'react-router-dom';


const About = () => {
    const fadeInUp = {
        initial: { opacity: 0, y: 40 },
        whileInView: { opacity: 1, y: 0 },
        viewport: { once: true },
        transition: { duration: 0.7, ease: 'easeOut' }
    };

    React.useEffect(() => {
        document.title = "How ShareMate Works – Secure Free File Sharing | ShareMate";
        let metaDesc = document.querySelector('meta[name="description"]');
        if (metaDesc) metaDesc.setAttribute('content', 'Learn how ShareMate works: upload a file, enter an email, and your recipient downloads it with a secure OTP. No sign-up, no tracking, completely free.');
    }, []);

    return (
        <div className="min-h-screen pt-24 pb-20 px-4 sm:px-6 max-w-6xl mx-auto text-white">

            {/* Hero */}
            <motion.section className="text-center py-14 sm:py-20" {...fadeInUp}>
                <h1 className="text-3xl sm:text-5xl font-black tracking-tight mb-5" style={{ fontFamily: 'Space Grotesk, sans-serif' }}>
                    File Sharing, <span className="gradient-text">Redefined.</span>
                </h1>
                
                <p className="text-base sm:text-lg max-w-2xl mx-auto text-gray-400 leading-relaxed">
                    Sharemate is built on a simple idea: sharing should be secure, fast, and effortless.
                    No accounts, no barriers — just pure, simple sharing.
                </p>
            </motion.section>

            {/* Steps */}
            <motion.section className="py-12" {...fadeInUp}>
                <h2 className="text-2xl sm:text-3xl font-bold text-center mb-8" style={{ fontFamily: 'Space Grotesk, sans-serif' }}>Simplicity in Four Steps</h2>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                    {[
                        { step: '1', title: 'Select File', desc: 'Choose any document, image, or video.' },
                        { step: '2', title: 'Enter Email', desc: "Provide the recipient's email. No sign-up." },
                        { step: '3', title: 'Send OTP', desc: 'A secure one-time passcode is emailed.' },
                        { step: '4', title: 'Download', desc: 'They verify with OTP and download.' },
                    ].map((item, i) => (
                        <motion.div
                            key={i}
                            initial={{ opacity: 0, y: 25 }}
                            whileInView={{ opacity: 1, y: 0 }}
                            viewport={{ once: true }}
                            transition={{ delay: i * 0.1, duration: 0.5 }}
                            className="glass rounded-2xl p-5 text-center"
                        >
                            <div className="w-10 h-10 bg-gradient-to-br from-[#3b5af2] to-[#7c3aed] text-white rounded-xl flex items-center justify-center text-base font-bold mx-auto mb-3">
                                {item.step}
                            </div>
                            <h3 className="text-sm sm:text-base font-bold mb-1">{item.title}</h3>
                            <p className="text-gray-400 text-xs leading-relaxed">{item.desc}</p>
                        </motion.div>
                    ))}
                </div>
            </motion.section>



            {/* Features */}
            <motion.section className="py-12" {...fadeInUp}>
                <h2 className="text-2xl sm:text-3xl font-bold text-center mb-8" style={{ fontFamily: 'Space Grotesk, sans-serif' }}>Powerful Features, Zero Hassle</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {[
                        { icon: '🚀', title: 'No Sign-Up Required', desc: "Just upload, enter an email, and share. It's that simple." },
                        { icon: '🛡️', title: 'OTP Secured', desc: 'Only the person with access to the email can download.' },
                        { icon: '⚡', title: 'Fast & Efficient', desc: 'Files are sent and received in seconds, not minutes.' },
                        { icon: '⏳', title: 'Temporary & Private', desc: 'Files auto-delete. We never store your data permanently.' },
                    ].map((item, i) => (
                        <motion.div
                            key={i}
                            initial={{ opacity: 0, x: i % 2 === 0 ? -20 : 20 }}
                            whileInView={{ opacity: 1, x: 0 }}
                            viewport={{ once: true }}
                            transition={{ duration: 0.5 }}
                            className="glass rounded-2xl p-5 flex gap-4"
                        >
                            <div className="text-3xl flex-shrink-0">{item.icon}</div>
                            <div>
                                <h3 className="text-sm sm:text-base font-bold mb-1 text-[#60a5fa]">{item.title}</h3>
                                <p className="text-gray-400 text-xs sm:text-sm leading-relaxed">{item.desc}</p>
                            </div>
                        </motion.div>
                    ))}
                </div>
            </motion.section>

            {/* Internal links CTA */}
            <motion.section className="text-center py-12" {...fadeInUp}>
                <h2 className="text-xl font-bold mb-3" style={{ fontFamily: 'Space Grotesk, sans-serif' }}>Ready to Start Sharing?</h2>
                <p className="text-gray-400 mb-6 text-sm">It takes less than a minute — no account required.</p>
                <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
                    <Link to="/upload" className="btn-primary inline-flex items-center justify-center px-6 py-3 text-sm font-bold rounded-2xl">
                        Send a File Now
                    </Link>
                    <Link to="/services" className="text-sm text-[#60a5fa] hover:underline underline-offset-4">
                        Explore all features →
                    </Link>
                </div>
            </motion.section>
        </div>
    );
};

export default About;
