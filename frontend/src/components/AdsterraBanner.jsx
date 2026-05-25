import React from 'react';

/**
 * AdsterraBanner Component
 * Renders Adsterra banner inside an isolated iframe srcDoc.
 * This completely prevents global window.atOptions collisions, allowing
 * multiple ads of different sizes to be rendered simultaneously without issues.
 */
const AdsterraBanner = ({ adKey, format = 'iframe', height, width, scriptSrc }) => {
    // Generate isolated srcDoc HTML content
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
                    'format': '${format}',
                    'height': ${height},
                    'width': ${width},
                    'params': {}
                };
            </script>
            <script type="text/javascript" src="${scriptSrc || `https://www.highperformanceformat.com/${adKey}/invoke.js`}"></script>
        </body>
        </html>
    `;

    return (
        <div 
            className="flex items-center justify-center overflow-hidden mx-auto my-2 rounded-2xl bg-white/5 border border-white/10 shadow-lg"
            style={{ 
                width: `${width}px`, 
                height: `${height}px`, 
                minWidth: `${width}px`, 
                minHeight: `${height}px` 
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
                title={`ad-${adKey}`}
                sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-forms"
            />
        </div>
    );
};

export default AdsterraBanner;
