import React, { useEffect, useState, useRef } from 'react';
import SupportLink from './SupportLink';

const AdBlockDetector = () => {
  const [isBlocked, setIsBlocked] = useState(false);
  const [checking, setChecking] = useState(true);
  const detectorRef = useRef(null);

  const checkBlocker = async () => {
    setChecking(true);
    let adBlockDetected = false;

    // Method 1: Check DOM element visibility
    if (detectorRef.current) {
      const styles = window.getComputedStyle(detectorRef.current);
      if (
        styles.display === 'none' ||
        styles.visibility === 'hidden' ||
        detectorRef.current.offsetHeight === 0
      ) {
        adBlockDetected = true;
      }
    }

    // Method 2: Fetch check (DNS / Host-level blocker check)
    // We try to request a standard script file of the ad network (Adsterra)
    if (!adBlockDetected) {
      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 2000); // 2 second timeout

        // This URL is commonly blocked by DNS/adblock lists
        await fetch('https://www.highperformanceformat.com/3cd55b124155de1731ad47a097664c4f/invoke.js', {
          method: 'HEAD',
          mode: 'no-cors',
          cache: 'no-store',
          signal: controller.signal
        });
        clearTimeout(timeoutId);
      } catch (error) {
        // If fetch fails (due to ERR_BLOCKED_BY_CLIENT, ERR_CONNECTION_REFUSED, or timeout), adblocker is active
        adBlockDetected = true;
      }
    }

    setIsBlocked(adBlockDetected);
    setChecking(false);
  };

  useEffect(() => {
    // Small delay to allow adblocker extensions to process the DOM element
    const timer = setTimeout(() => {
      checkBlocker();
    }, 600);

    return () => clearTimeout(timer);
  }, []);

  if (checking) {
    // Keep standard screen interactive while first checking in background
    return (
      <div
        ref={detectorRef}
        className="ad-slot ad-banner adsbox sponsored-ad"
        style={{
          position: 'absolute',
          left: '-9999px',
          top: '-9999px',
          width: '1px',
          height: '1px',
          opacity: 0,
          pointerEvents: 'none'
        }}
      />
    );
  }

  if (!isBlocked) {
    return null;
  }

  return (
    <div 
      className="fixed inset-0 flex items-center justify-center bg-[#060811]/90 backdrop-blur-xl px-4 select-none"
      style={{ zIndex: 99999 }}
    >
      {/* Background Decorative Glow */}
      <div className="absolute top-1/4 left-1/4 -translate-x-1/2 -translate-y-1/2 w-[350px] h-[350px] bg-blue-600/10 rounded-full blur-[100px] pointer-events-none" />
      <div className="absolute bottom-1/4 right-1/4 translate-x-1/2 translate-y-1/2 w-[350px] h-[350px] bg-purple-600/10 rounded-full blur-[100px] pointer-events-none" />

      {/* Main warning card */}
      <div className="glass max-w-xl w-full p-8 md:p-10 border border-white/10 relative overflow-hidden flex flex-col items-center text-center shadow-2xl">
        <div className="scan-line absolute inset-0 z-0 opacity-20" />
        
        {/* Warning Icon */}
        <div className="relative z-10 flex items-center justify-center w-16 h-16 rounded-2xl bg-red-500/10 border border-red-500/30 mb-6 text-red-400">
          <svg
            xmlns="http://www.w3.org/2000/svg"
            fill="none"
            viewBox="0 0 24 24"
            strokeWidth={1.5}
            stroke="currentColor"
            className="w-8 h-8"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z"
            />
          </svg>
        </div>

        {/* Title */}
        <h2 className="relative z-10 text-2xl md:text-3xl font-display font-bold tracking-tight text-white mb-4">
          AdBlocker / DNS Blocker Detected
        </h2>

        {/* Text */}
        <p className="relative z-10 text-slate-300 text-sm md:text-base leading-relaxed mb-6">
          Sharemate keeps its servers running and free for everyone by serving small sponsored integrations. 
          To access the platform, please temporarily whitelist us or turn off your ad/DNS blocker.
        </p>

        <div className="relative z-10 mb-6">
          <SupportLink />
        </div>

        {/* Instruction list */}
        <div className="relative z-10 w-full text-left bg-white/5 border border-white/5 rounded-xl p-5 mb-8 text-xs md:text-sm text-slate-300 space-y-3">
          <div className="flex gap-3">
            <span className="flex-shrink-0 flex items-center justify-center w-5 h-5 rounded-full bg-blue-500/20 text-blue-400 font-mono font-bold text-xs">1</span>
            <p><strong>Browser Extension:</strong> Click your AdBlock / uBlock icon and toggle it <strong>OFF</strong> for this website.</p>
          </div>
          <div className="flex gap-3">
            <span className="flex-shrink-0 flex items-center justify-center w-5 h-5 rounded-full bg-blue-500/20 text-blue-400 font-mono font-bold text-xs">2</span>
            <p><strong>Brave Browser:</strong> Click the Lion Shield icon near the URL bar and toggle it <strong>OFF</strong>.</p>
          </div>
          <div className="flex gap-3">
            <span className="flex-shrink-0 flex items-center justify-center w-5 h-5 rounded-full bg-blue-500/20 text-blue-400 font-mono font-bold text-xs">3</span>
            <p><strong>DNS Blocker (AdGuard / NextDNS / Pi-hole):</strong> Disable it temporarily or add this website to your whitelist.</p>
          </div>
        </div>

        {/* Action Button */}
        <button
          onClick={checkBlocker}
          className="relative z-10 w-full btn-primary hover-scale"
        >
          Check Again & Continue
        </button>

        <span className="relative z-10 text-slate-500 text-xs mt-4">
          Once disabled, click the button above to unlock access instantly.
        </span>
      </div>
    </div>
  );
};

export default AdBlockDetector;
