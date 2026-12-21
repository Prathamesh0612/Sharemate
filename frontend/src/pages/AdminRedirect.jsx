import React, { useEffect } from 'react';
import { useLocation } from 'react-router-dom';

const AdminRedirect = () => {
  const location = useLocation();

  useEffect(() => {
    const cfWorkerUrl = (import.meta.env.VITE_CF_WORKER_URL || '').replace(/\/$/, '');
    const pathSuffix = location.pathname.startsWith('/admin') ? location.pathname : '/admin';
    if (cfWorkerUrl) {
      window.location.href = `${cfWorkerUrl}${pathSuffix}${location.search}`;
    } else if (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') {
      window.location.href = `http://127.0.0.1:8787${pathSuffix}${location.search}`;
    } else {
      window.location.href = `${pathSuffix}${location.search}`;
    }
  }, [location]);

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#060811] text-white">
      <div className="text-center space-y-4">
        <div className="w-12 h-12 border-4 border-indigo-500 border-t-transparent rounded-full animate-spin mx-auto"></div>
        <p className="text-sm text-gray-400">Redirecting to Secure Admin Dashboard...</p>
      </div>
    </div>
  );
};

export default AdminRedirect;
