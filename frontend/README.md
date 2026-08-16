# Sharemate – Modern P2P & Ephemeral File Sharing Frontend

> **ATTENTION AGENTS / DEVELOPERS / AI ASSISTANTS**:
> Read this document and [`BACKEND_INTEGRATION_GUIDE.md`](./BACKEND_INTEGRATION_GUIDE.md) before making any code modifications.
> The UI layout, CSS modules, glassmorphism design tokens, and routing have been carefully crafted and verified against Figma designs. **DO NOT rewrite or break the UI layout when attaching backend APIs.**

---

## 🚀 Quick Start

```bash
# Navigate to the active app directory
cd sharemate-app

# Install dependencies (if not already installed)
npm install

# Start local development server
npm run dev
```

The application will be running live at: **`http://localhost:5173`**

---

## 📁 Repository Structure

```
Sharemate_figma/
├── README.md                          ← Project overview & AI guide
├── BACKEND_INTEGRATION_GUIDE.md       ← Step-by-step backend API hookup guide
├── UI_images/                         ← Original Figma design references
└── sharemate-app/                     ← Active React + Vite SPA
    ├── index.html                     ← HTML entry with Google Fonts
    ├── public/                        ← Static assets
    │   ├── sharemate-logo.png         ← Exact cropped brand logo
    │   └── sharemate-balls.png        ← 3D spheres background artwork
    └── src/
        ├── main.jsx                   ← React root mount
        ├── App.jsx                    ← Client-side Router (`react-router-dom`)
        ├── styles/
        │   └── global.css             ← Design tokens, color palette, glassmorphism
        ├── components/
        │   ├── Header.jsx             ← Sticky pill nav with active route detection
        │   ├── Header.module.css
        │   ├── Footer.jsx             ← Shared dark plum footer
        │   └── Footer.module.css
        └── pages/
            ├── Home.jsx / .module.css          ← Hero, Stats, Steps on 3D background, Benefits, FAQ
            ├── Send.jsx / .module.css          ← Upload, delivery modes, Advance Security modal
            ├── Receive.jsx / .module.css       ← OTP/PIN download verification
            ├── Connect.jsx / .module.css       ← P2P room creation & join setup
            ├── ConnectRoom.jsx / .module.css   ← Live Connect real-time chat & file transfer
            ├── Service.jsx / .module.css       ← Core features & control breakdown
            ├── About.jsx / .module.css         ← 4-step guide & value props
            └── PrivacyPolicy.jsx / .module.css ← Ephemeral data policy & contact info
```

---

## 🎨 Design System & Styling Rules

All styling tokens are defined in [`sharemate-app/src/styles/global.css`](./sharemate-app/src/styles/global.css):

| CSS Variable | Value | Purpose |
|---|---|---|
| `--color-bg` | `#ffdfef` | Main pastel pink page background |
| `--color-plum` | `#d69ade` | Header background & accent badges |
| `--color-orchid` | `#aa60c8` | Primary brand purple for text, buttons, borders |
| `--color-orchid-dark` | `#9147ad` | Button hover & active states |
| `--color-footer-bg` | `#8a3f9e` | Footer dark background |
| `--font-main` | `'Noto Sans', sans-serif` | Clean modern typography |

### Glassmorphism Formula
Every card and container uses authentic frosted glass styling:
```css
background: rgba(255, 255, 255, 0.35);
backdrop-filter: blur(16px);
-webkit-backdrop-filter: blur(16px);
border: 1.5px solid rgba(255, 255, 255, 0.75);
border-radius: 30px;
box-shadow: 0 8px 32px rgba(170, 96, 200, 0.12);
```

---

## 🔗 Route Map

| Path | Component | Purpose |
|---|---|---|
| `/` or `/home` | `Home.jsx` | Landing page with hero, live stats, 4-step workflow, and FAQ |
| `/send` | `Send.jsx` | File & encrypted text upload with delivery modes & Advance Security modal |
| `/receive` | `Receive.jsx` | OTP / PIN / Link download portal |
| `/connect` | `Connect.jsx` | Display name entry, Create Room, and Join Room options |
| `/connect/room` | `ConnectRoom.jsx` | Active live room with PIN, real-time message stream, and file upload |
| `/service` | `Service.jsx` | Features and control breakdown |
| `/about` | `About.jsx` | Product story and step-by-step explainer |
| `/privacy-policy` | `PrivacyPolicy.jsx` | Zero-retention privacy document |

---

## 🛡️ Critical Rules for AI Agents & Backend Developers

1. **NEVER switch to absolute positioning** — The UI layout uses pure responsive Flexbox and Grid.
2. **NEVER delete or overwrite `global.css` or CSS Modules** — Keep all styles scoped inside `.module.css`.
3. **DO NOT replace the logo or background assets** — Always use `src="/sharemate-logo.png"` and `src="/sharemate-balls.png"`.
4. **Attach logic to existing handlers** — Connect your `fetch()`, `axios`, or WebSocket calls inside the existing placeholder functions (see [`BACKEND_INTEGRATION_GUIDE.md`](./BACKEND_INTEGRATION_GUIDE.md)).
5. **Preserve loading states without altering card dimensions** — Use spinners or subtle button disabled states rather than unmounting existing layout blocks.
