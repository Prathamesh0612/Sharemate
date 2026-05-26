import React from 'react';
import { Heart } from 'lucide-react';

export const SUPPORT_URL = 'https://superprofile.bio/vp/help-us-grow--%F0%9F%8C%B1%F0%9F%93%88';

const SupportLink = ({ compact = false, className = '' }) => {
    return (
        <a
            href={SUPPORT_URL}
            target="_blank"
            rel="noopener noreferrer"
            className={`inline-flex items-center justify-center gap-1.5 rounded-full border border-emerald-400/20 bg-emerald-400/5 text-emerald-300 hover:text-emerald-200 hover:border-emerald-400/40 hover:bg-emerald-400/10 transition-colors ${compact ? 'px-2.5 py-1 text-[10px]' : 'px-3 py-1.5 text-xs'} ${className}`}
        >
            <Heart size={compact ? 10 : 12} />
            <span>{compact ? 'Support' : 'Help us grow'}</span>
        </a>
    );
};

export default SupportLink;
