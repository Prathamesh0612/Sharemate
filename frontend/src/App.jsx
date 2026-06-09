import React, { useState, useEffect } from 'react';
import { BrowserRouter as Router, Routes, Route } from 'react-router-dom';

import { MotionConfig } from 'framer-motion';
import Header from './components/Header';
import Footer from './components/Footer';
import Home from './pages/Home';
import Upload from './pages/Upload';
import Receive from './pages/Receive';
import About from './pages/About';
import Services from './pages/Services';
import Team from './pages/Team';
import Connect from './pages/Connect';
import PrivacyPolicy from './pages/PrivacyPolicy';
import NotFound from './pages/NotFound';
import DecorativeElements from './components/DecorativeElements';
import AdminRedirect from './pages/AdminRedirect';
function App() {
  const [isMobile, setIsMobile] = useState(false);

  useEffect(() => {
    const checkMobile = () => setIsMobile(window.innerWidth < 768);
    checkMobile();
    window.addEventListener('resize', checkMobile);
    return () => window.removeEventListener('resize', checkMobile);
  }, []);

  return (

      <MotionConfig reducedMotion={isMobile ? "always" : "user"}>
        <Router>


          <div className="relative z-10 flex flex-col min-h-screen">
          <DecorativeElements />
          <Header />

          <main className="flex-grow z-10 relative">
            <Routes>
              <Route path="/" element={<Home />} />
              <Route path="/upload" element={<Upload />} />
              <Route path="/receive" element={<Receive />} />
              <Route path="/connect" element={<Connect />} />
              <Route path="/about" element={<About />} />
              <Route path="/services" element={<Services />} />
              <Route path="/team" element={<Team />} />
              <Route path="/privacy-policy" element={<PrivacyPolicy />} />
              <Route path="/admin" element={<AdminRedirect />} />
              <Route path="/admin/*" element={<AdminRedirect />} />
              <Route path="*" element={<NotFound />} />
            </Routes>
          </main>

          <Footer />
        </div>
      </Router>
    </MotionConfig>

  );
}

export default App;


