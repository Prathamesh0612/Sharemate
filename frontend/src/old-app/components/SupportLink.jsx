import React from 'react';
import { Heart } from 'lucide-react';
import { useNavigate } from 'react-router-dom';

export const SUPPORT_URL = '/donate';

const SupportLink = ({ compact = false, className = '' }) => {
    const navigate = useNavigate();
    return (
        <button
            onClick={() => navigate('/donate')}
            className={`inline-flex items-center justify-center gap-1.5 rounded-full border border-emerald-400/20 bg-emerald-400/5 text-emerald-300 hover:text-emerald-200 hover:border-emerald-400/40 hover:bg-emerald-400/10 transition-colors ${compact ? 'px-2.5 py-1 text-[10px]' : 'px-3 py-1.5 text-xs'} ${className}`}
            style={{ background: 'none', fontFamily: 'inherit', cursor: 'pointer' }}
        >
            <Heart size={compact ? 10 : 12} />
            <span>{compact ? 'Support' : 'Help us grow'}</span>
        </button>
    );
};

export default SupportLink;
