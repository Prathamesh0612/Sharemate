import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { useState, useEffect } from 'react'

// New Figma Pages (Desktop)
import Home from './pages/Home'
import Send from './pages/Send'
import Receive from './pages/Receive'
import Connect from './pages/Connect'
import ConnectRoom from './pages/ConnectRoom'
import Service from './pages/Service'
import About from './pages/About'
import PrivacyPolicy from './pages/PrivacyPolicy'
import Donate from './pages/Donate'

// Old Blue Pages (Mobile)
import OldHome from './old-app/pages/Home'
import OldUpload from './old-app/pages/Upload'
import OldReceive from './old-app/pages/Receive'
import OldConnect from './old-app/pages/Connect'
import OldAbout from './old-app/pages/About'
import OldServices from './old-app/pages/Services'
import OldPrivacyPolicy from './old-app/pages/PrivacyPolicy'
import OldAdminRedirect from './old-app/pages/AdminRedirect'
import OldNotFound from './old-app/pages/NotFound'

// Old Shared Layout Components
import OldHeader from './old-app/components/Header'
import OldFooter from './old-app/components/Footer'
import OldDecorativeElements from './old-app/components/DecorativeElements'
import { MotionConfig } from 'framer-motion'

// Import old Tailwind stylesheet
import './old-app/index.css'

function useIsMobile() {
  const [isMobile, setIsMobile] = useState(window.innerWidth < 768)
  useEffect(() => {
    const handleResize = () => setIsMobile(window.innerWidth < 768)
    window.addEventListener('resize', handleResize)
    return () => window.removeEventListener('resize', handleResize)
  }, [])
  return isMobile
}

function MobileLayout({ children }) {
  return (
    <div className="old-app-root">
      <MotionConfig reducedMotion="always">
        <div className="relative z-10 flex flex-col min-h-screen">
          <OldDecorativeElements />
          <OldHeader />
          <main className="flex-grow z-10 relative">
            {children}
          </main>
          <OldFooter />
        </div>
      </MotionConfig>
    </div>
  )
}

function App() {
  const isMobile = useIsMobile()

  useEffect(() => {
    if (isMobile) {
      document.body.classList.add('old-app-active')
    } else {
      document.body.classList.remove('old-app-active')
    }
  }, [isMobile])

  if (isMobile) {
    return (
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<MobileLayout><OldHome /></MobileLayout>} />
          <Route path="/home" element={<MobileLayout><OldHome /></MobileLayout>} />
          <Route path="/upload" element={<MobileLayout><OldUpload /></MobileLayout>} />
          <Route path="/send" element={<MobileLayout><OldUpload /></MobileLayout>} />
          <Route path="/receive" element={<MobileLayout><OldReceive /></MobileLayout>} />
          <Route path="/connect" element={<MobileLayout><OldConnect /></MobileLayout>} />
          <Route path="/connect/room" element={<MobileLayout><OldConnect /></MobileLayout>} />
          <Route path="/about" element={<MobileLayout><OldAbout /></MobileLayout>} />
          <Route path="/service" element={<MobileLayout><OldServices /></MobileLayout>} />
          <Route path="/services" element={<MobileLayout><OldServices /></MobileLayout>} />
          <Route path="/privacy-policy" element={<MobileLayout><OldPrivacyPolicy /></MobileLayout>} />
          <Route path="/admin" element={<OldAdminRedirect />} />
          <Route path="/admin/*" element={<OldAdminRedirect />} />
          <Route path="/donate" element={<MobileLayout><Donate /></MobileLayout>} />
          <Route path="*" element={<MobileLayout><OldNotFound /></MobileLayout>} />
        </Routes>
      </BrowserRouter>
    )
  }

  // Desktop (New Figma design)
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/home" element={<Home />} />
        <Route path="/send" element={<Send />} />
        <Route path="/upload" element={<Send />} />
        <Route path="/receive" element={<Receive />} />
        <Route path="/connect" element={<Connect />} />
        <Route path="/connect/room" element={<ConnectRoom />} />
        <Route path="/service" element={<Service />} />
        <Route path="/services" element={<Service />} />
        <Route path="/about" element={<About />} />
        <Route path="/privacy-policy" element={<PrivacyPolicy />} />
        <Route path="/donate" element={<Donate />} />
        <Route path="/admin" element={<OldAdminRedirect />} />
        <Route path="/admin/*" element={<OldAdminRedirect />} />
        <Route path="*" element={<Home />} />
      </Routes>
    </BrowserRouter>
  )
}

export default App
