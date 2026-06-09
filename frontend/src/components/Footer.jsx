import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import SupportLink from './SupportLink';


const Footer = () => {
    return (
        <footer className="relative w-full py-6 px-6 mt-auto z-10">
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
