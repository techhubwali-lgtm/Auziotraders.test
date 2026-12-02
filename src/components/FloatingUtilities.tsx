import { ArrowUp, MessageCircle } from 'lucide-react';
import { useEffect, useState } from 'react';

interface FloatingUtilitiesProps {
  whatsappPhone: string;
}

export function FloatingUtilities({ whatsappPhone }: FloatingUtilitiesProps) {
  const [showTop, setShowTop] = useState(false);

  useEffect(() => {
    const onScroll = () => {
      setShowTop(window.scrollY > 480);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const sanitizedPhone = (whatsappPhone || '').replace(/[^\d]/g, '');
  if (!showTop && !sanitizedPhone) return null;

  const whatsappHref = sanitizedPhone
    ? `https://wa.me/${sanitizedPhone}?text=${encodeURIComponent(
        'Hello Auzio Traders, I would like assistance with importing a Japanese vehicle.'
      )}`
    : '';

  const scrollToTop = () => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo({ top: 0, behavior: prefersReduced ? 'auto' : 'smooth' });
  };

  return (
    <div className="fixed bottom-4 right-4 z-30 flex flex-col items-end gap-2 no-print pointer-events-none">
      {showTop && (
        <button
          type="button"
          onClick={scrollToTop}
          aria-label="Back to top"
          className="pointer-events-auto w-9 h-9 rounded-full bg-[#0B1B33] hover:bg-[#13294B] text-white border border-white/15 shadow-md flex items-center justify-center transition-colors cursor-pointer"
        >
          <ArrowUp className="w-4 h-4" />
        </button>
      )}
      {sanitizedPhone && (
        <a
          href={whatsappHref}
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Chat with Auzio Traders on WhatsApp"
          className="pointer-events-auto flex items-center gap-2 px-3.5 py-2 rounded-full bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-semibold shadow-md transition-colors"
        >
          <MessageCircle className="w-4 h-4 shrink-0" />
          <span className="hidden sm:inline">WhatsApp</span>
        </a>
      )}
    </div>
  );
}
