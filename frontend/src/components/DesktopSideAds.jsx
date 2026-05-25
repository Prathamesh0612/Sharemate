import React, { useEffect, useState } from 'react';

/**
 * DesktopSideAds — Fixed left/right sticky sidebar ads for laptop/desktop.
 * Left:  160×600 Wide Skyscraper  (key: 3cd55b124155de1731ad47a097664c4f)
 * Right: 160×300 Half Page        (key: 5b7e5eda7447e433a2a65f1a8318f8e4)
 * Only rendered when viewport width ≥ 1380px to avoid content overlap.
 * Uses fully isolated iframe srcDoc elements to guarantee zero collisions!
 */

const SidebarAdSlot = ({ adKey, width, height, side }) => {
    const srcDoc = `
        <!DOCTYPE html>
        <html>
        <head>
            <meta charset="utf-8">
            <meta name="viewport" content="width=device-width, initial-scale=1.0">
            <style>
                html, body {
                    margin: 0;
                    padding: 0;
                    width: 100%;
                    height: 100%;
                    overflow: hidden;
                    background: transparent;
                    display: flex;
                    justify-content: center;
                    align-items: center;
                }
            </style>
        </head>
        <body>
            <div id="ad-container"></div>
            <script type="text/javascript">
                var atOptions = {
                    'key': '${adKey}',
                    'format': 'iframe',
                    'height': ${height},
                    'width': ${width},
                    'params': {}
                };
            </script>
            <script type="text/javascript" src="https://www.highperformanceformat.com/${adKey}/invoke.js"></script>
        </body>
        </html>
    `;

    return (
        <div
            style={{
                position: 'fixed',
                top: '50%',
                transform: 'translateY(-50%)',
                [side]: '12px',
                zIndex: 39,
                width: `${width}px`,
                pointerEvents: 'auto',
            }}
        >
            {/* Label */}
            <div style={{
                fontSize: '9px',
                color: 'rgba(255,255,255,0.2)',
                textAlign: 'center',
                letterSpacing: '0.08em',
                marginBottom: '3px',
                textTransform: 'uppercase',
                fontFamily: 'monospace',
            }}>
                Sponsored
            </div>
            <div
                style={{
                    width: `${width}px`,
                    height: `${height}px`,
                    minWidth: `${width}px`,
                    minHeight: `${height}px`,
                    overflow: 'hidden',
                    borderRadius: '10px',
                    background: 'rgba(255,255,255,0.03)',
                    border: '1px solid rgba(255,255,255,0.07)',
                    boxShadow: '0 8px 32px 0 rgba(0, 0, 0, 0.3)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                }}
            >
                <iframe
                    srcDoc={srcDoc}
                    style={{
                        width: `${width}px`,
                        height: `${height}px`,
                        border: 'none',
                        overflow: 'hidden',
                        background: 'transparent'
                    }}
                    scrolling="no"
                    title={`ad-sidebar-${side}`}
                    sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-forms"
                />
            </div>
        </div>
    );
};

const DesktopSideAds = () => {
    const [show, setShow] = useState(false);

    useEffect(() => {
        const check = () => setShow(window.innerWidth >= 1380);
        check();
        window.addEventListener('resize', check);
        return () => window.removeEventListener('resize', check);
    }, []);

    if (!show) return null;

    return (
        <>
            {/* LEFT — 160×600 Wide Skyscraper */}
            <SidebarAdSlot
                adKey="3cd55b124155de1731ad47a097664c4f"
                width={160}
                height={600}
                side="left"
            />
            {/* RIGHT — 160×300 Half Page */}
            <SidebarAdSlot
                adKey="5b7e5eda7447e433a2a65f1a8318f8e4"
                width={160}
                height={300}
                side="right"
            />
        </>
    );
};

export default DesktopSideAds;
