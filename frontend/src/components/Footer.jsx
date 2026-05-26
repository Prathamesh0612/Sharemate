import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import SupportLink from './SupportLink';

// Footer ad — 728x90 leaderboard on desktop, 300x250 rectangle on mobile
const FooterAdSlot = () => {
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
        const w = isMobile ? 300 : 728;
        const h = isMobile ? 250 : 90;
        window.atOptions = { key, format: 'iframe', height: h, width: w, params: {} };
        const s = document.createElement('script');
        s.src = `https://www.highperformanceformat.com/${key}/invoke.js`;
        el.appendChild(s);
        return () => { el.innerHTML = ''; delete window.atOptions; };
    }, [isMobile]);

    const w = isMobile ? 300 : 728;
    const h = isMobile ? 250 : 90;

    return (
        <div className="flex justify-center items-center pt-4 pb-2">
            <div
                ref={ref}
                style={{ width: w, height: h, minWidth: w, minHeight: h }}
                className="overflow-hidden rounded-xl opacity-90 hover:opacity-100 transition-opacity"
            />
        </div>
    );
};

const Footer = () => {
    return (
        <footer className="relative w-full py-6 px-6 mt-auto z-10">
            <FooterAdSlot />
            <div className="max-w-7xl mx-auto flex flex-col sm:flex-row justify-between items-center gap-3">
                <p className="text-xs text-gray-600">© 2026 ShareMate. All rights reserved.</p>
                <SupportLink compact />
                <div className="flex gap-6 text-xs text-gray-600">
                    <Link to="/privacy-policy" className="hover:text-gray-400 transition-colors">Privacy Policy</Link>
                    <Link to="/about" className="hover:text-gray-400 transition-colors">About</Link>
                    <Link to="/services" className="hover:text-gray-400 transition-colors">Services</Link>
                </div>
            </div>
        </footer>
    );
};

export default Footer;
