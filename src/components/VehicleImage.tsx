import { Car } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useResolvedMediaUrl } from '../lib/vehicleMedia';

interface VehicleImageProps {
  src?: string;
  alt: string;
  className?: string;
  fallbackTitle?: string;
}

export function VehicleImage({
  src,
  alt,
  className = 'w-full h-full object-cover',
}: VehicleImageProps) {
  const { resolvedUrl, loading, error } = useResolvedMediaUrl(src);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src, resolvedUrl]);

  if (loading) {
    return (
      <div className="w-full h-full bg-[#F3F4F6] animate-pulse flex items-center justify-center">
        <Car className="w-6 h-6 text-[#CBD5E1]" strokeWidth={1.75} />
      </div>
    );
  }

  if (!resolvedUrl || error || failed) {
    return (
      <div className="w-full h-full bg-[#F3F4F6] flex flex-col items-center justify-center p-6 text-center text-[#6B7280]">
        <Car className="w-9 h-9 text-[#9CA3AF] mb-2" strokeWidth={1.75} />
        <span className="text-[13px] font-medium text-[#6B7280]">Photo coming soon</span>
      </div>
    );
  }

  return (
    <img
      src={resolvedUrl}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}
