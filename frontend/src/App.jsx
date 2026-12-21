import { BrowserRouter, Routes, Route } from 'react-router-dom'
import Home from './pages/Home'
import Send from './pages/Send'
import Receive from './pages/Receive'
import Connect from './pages/Connect'
import ConnectRoom from './pages/ConnectRoom'
import Service from './pages/Service'
import About from './pages/About'
import PrivacyPolicy from './pages/PrivacyPolicy'
import Donate from './pages/Donate'

import OldAdminRedirect from './old-app/pages/AdminRedirect'

function App() {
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
