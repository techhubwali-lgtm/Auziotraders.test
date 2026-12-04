import {
  Award,
  Car,
  Check,
  ChevronRight,
  Coins,
  DollarSign,
  Gavel,
  Leaf,
  ShieldCheck,
  Sparkles,
  Tag,
  Truck,
} from 'lucide-react';
import {
  EXPORT_MAKES,
  PRICE_TIERS,
  type CatalogFilterState,
} from '../utils/catalogFilterUtils';

import type { CatalogSourceMode } from '../types/portal';

interface CatalogSidebarProps {
  filters: CatalogFilterState;
  sourceMode?: CatalogSourceMode;
  onChange: (patch: Partial<CatalogFilterState>) => void;
  onSelectCuratedCategory?: (patch: Partial<CatalogFilterState>) => void;
  onSelectLiveAuctions?: () => void;
  makeCounts: Record<string, number>;
  bodyCounts: Record<string, number>;
  countsVerified?: boolean;
}

const SIDEBAR_BODY_TYPES = [
  'SUV',
  'Pickup',
  'Van',
  'Sedan',
  'Hatchback',
  'Coupe',
  'Wagon',
  'Truck',
  'Mini Van',
  'Bus',
];

function BodyTypeIcon({ type }: { type: string }) {
  // Realistic multi-tone side-profile vehicle icons (metallic body, tinted glass, alloy wheels, lights)
  switch (type) {
    case 'SUV':
      return (
        <svg viewBox="0 0 56 26" className="w-10 h-5 shrink-0" aria-hidden="true">
          <ellipse cx="28" cy="23.5" rx="22" ry="1.5" fill="#cbd5e1" />
          {/* Roof rails */}
          <path d="M16 4.5h20" stroke="#475569" strokeWidth="1.2" strokeLinecap="round" />
          {/* Body */}
          <path
            d="M6 18.5V13.5l2.5-1.5 5.5-6.2h23l5.5 4.8 6.5 1.4c1.2.3 2 1.3 2 2.5v4H6z"
            fill="#1e293b"
          />
          {/* Windows */}
          <path d="M15.5 7.2h8.5v4.6H11l4.5-4.6z" fill="#93c5fd" />
          <path d="M25.5 7.2h10.2l3.8 3.6v1h-14V7.2z" fill="#93c5fd" />
          {/* Headlight & Taillight */}
          <rect x="48.5" y="13.2" width="2.5" height="2" rx="0.6" fill="#fef08a" />
          <rect x="6" y="13" width="2" height="2.4" rx="0.5" fill="#ef4444" />
          {/* Alloy Wheels */}
          <circle cx="15.5" cy="19" r="4.3" fill="#0f172a" />
          <circle cx="15.5" cy="19" r="2.2" fill="#cbd5e1" />
          <circle cx="15.5" cy="19" r="0.8" fill="#475569" />
          <circle cx="40.5" cy="19" r="4.3" fill="#0f172a" />
          <circle cx="40.5" cy="19" r="2.2" fill="#cbd5e1" />
          <circle cx="40.5" cy="19" r="0.8" fill="#475569" />
        </svg>
      );
    case 'Pickup':
      return (
        <svg viewBox="0 0 56 26" className="w-10 h-5 shrink-0" aria-hidden="true">
          <ellipse cx="28" cy="23.5" rx="23" ry="1.5" fill="#cbd5e1" />
          {/* Truck bed + double cab */}
          <path
            d="M4 18.5v-6.2h18.5V6.2h13.5l5.5 5.3 8.5 1.2c1.1.2 2 1.1 2 2.3v3.5H4z"
            fill="#0f172a"
          />
          {/* Bed rail accent */}
          <rect x="4.5" y="11.3" width="17.5" height="1" fill="#64748b" />
          {/* Cab windows */}
          <path d="M24 7.5h4.5v4.3H24V7.5z" fill="#93c5fd" />
          <path d="M29.8 7.5h5.5l4.2 4.3h-9.7V7.5z" fill="#93c5fd" />
          {/* Lights */}
          <rect x="49.5" y="13.5" width="2.5" height="2" rx="0.5" fill="#fef08a" />
          <rect x="4" y="13.2" width="1.8" height="2.4" rx="0.4" fill="#ef4444" />
          {/* Wheels */}
          <circle cx="14.5" cy="19" r="4.3" fill="#0f172a" />
          <circle cx="14.5" cy="19" r="2.2" fill="#cbd5e1" />
          <circle cx="41.5" cy="19" r="4.3" fill="#0f172a" />
          <circle cx="41.5" cy="19" r="2.2" fill="#cbd5e1" />
        </svg>
      );
    case 'Van':
      return (
        <svg viewBox="0 0 56 26" className="w-10 h-5 shrink-0" aria-hidden="true">
          <ellipse cx="28" cy="23.5" rx="22" ry="1.5" fill="#cbd5e1" />
          <path
            d="M6 18.5V7.5C6 6 7.2 5 8.8 5h30.5c2 0 3.7 1 4.7 2.7l4.2 5.3 1.8 1.5v4H6z"
            fill="#334155"
          />
          {/* Windows */}
          <rect x="9" y="7" width="11" height="4.8" rx="0.8" fill="#93c5fd" />
          <rect x="21.5" y="7" width="12.5" height="4.8" rx="0.8" fill="#93c5fd" />
          <path d="M35.5 7h4.2l4.3 4.8h-8.5V7z" fill="#bfdbfe" />
          {/* Lights */}
          <rect x="47.5" y="14" width="2.5" height="1.8" rx="0.5" fill="#fef08a" />
          <rect x="6" y="13.2" width="1.8" height="2.6" rx="0.4" fill="#ef4444" />
          {/* Wheels */}
          <circle cx="15.5" cy="19" r="3.9" fill="#0f172a" />
          <circle cx="15.5" cy="19" r="1.9" fill="#cbd5e1" />
          <circle cx="41" cy="19" r="3.9" fill="#0f172a" />
          <circle cx="41" cy="19" r="1.9" fill="#cbd5e1" />
        </svg>
      );
    case 'Sedan':
      return (
        <svg viewBox="0 0 56 26" className="w-10 h-5 shrink-0" aria-hidden="true">
          <ellipse cx="28" cy="23.5" rx="22" ry="1.5" fill="#cbd5e1" />
          <path
            d="M5 18.5v-4.2c0-1 .8-1.8 1.8-2l5.2-.8 6-4.8h15.5l6.5 4.8 9.2 1.3c1.1.2 1.8 1.1 1.8 2.2v3.5H5z"
            fill="#1e3a5f"
          />
          {/* Windows */}
          <path d="M18.8 8h7.5v3.8h-12l4.5-3.8z" fill="#93c5fd" />
          <path d="M27.6 8h5.6l5 3.8H27.6V8z" fill="#bfdbfe" />
          {/* Lights */}
          <rect x="48.5" y="13.8" width="2.5" height="1.7" rx="0.6" fill="#fef08a" />
          <rect x="5" y="13.3" width="2.2" height="1.8" rx="0.4" fill="#ef4444" />
          {/* Wheels */}
          <circle cx="15.5" cy="19" r="3.9" fill="#0f172a" />
          <circle cx="15.5" cy="19" r="2" fill="#e2e8f0" />
          <circle cx="40.5" cy="19" r="3.9" fill="#0f172a" />
          <circle cx="40.5" cy="19" r="2" fill="#e2e8f0" />
        </svg>
      );
    case 'Hatchback':
      return (
        <svg viewBox="0 0 56 26" className="w-10 h-5 shrink-0" aria-hidden="true">
          <ellipse cx="28" cy="23.5" rx="20" ry="1.5" fill="#cbd5e1" />
          <path
            d="M8.5 18.5v-4.8l3.8-6.4c.7-1 1.8-1.6 3-1.6h15.2l7.5 5.4 8 1.4c1.1.2 2 1.1 2 2.3v3.7H8.5z"
            fill="#0284c7"
          />
          <path d="M15.8 7.3h8.4v4.3H12.5l3.3-4.3z" fill="#e0f2fe" />
          <path d="M25.5 7.3h4.8l5.5 4.3H25.5V7.3z" fill="#bae6fd" />
          <rect x="45.5" y="13.8" width="2.5" height="1.7" rx="0.5" fill="#fef08a" />
          <rect x="8.5" y="13" width="2" height="2.2" rx="0.4" fill="#ef4444" />
          <circle cx="17" cy="19" r="3.8" fill="#0f172a" />
          <circle cx="17" cy="19" r="1.9" fill="#e2e8f0" />
          <circle cx="39.5" cy="19" r="3.8" fill="#0f172a" />
          <circle cx="39.5" cy="19" r="1.9" fill="#e2e8f0" />
        </svg>
      );
    case 'Coupe':
      return (
        <svg viewBox="0 0 56 26" className="w-10 h-5 shrink-0" aria-hidden="true">
          <ellipse cx="28" cy="23.5" rx="22" ry="1.5" fill="#cbd5e1" />
          <path
            d="M5 18.5v-3.8c0-1 .7-1.8 1.7-2l5.8-1 7-4.5h12.8l8.2 4.8 8.8 1.2c1 .2 1.7 1 1.7 2v3.3H5z"
            fill="#b91c1c"
          />
          <path d="M19.8 8.4h11.5l6.4 3.8H14.5l5.3-3.8z" fill="#bae6fd" />
          <rect x="48.5" y="14.2" width="2.5" height="1.4" rx="0.5" fill="#fef08a" />
          <rect x="5" y="13.5" width="2.3" height="1.6" rx="0.4" fill="#fca5a5" />
          <circle cx="15.5" cy="19" r="3.9" fill="#0f172a" />
          <circle cx="15.5" cy="19" r="2.1" fill="#e2e8f0" />
          <circle cx="40.5" cy="19" r="3.9" fill="#0f172a" />
          <circle cx="40.5" cy="19" r="2.1" fill="#e2e8f0" />
        </svg>
      );
    case 'Wagon':
      return (
        <svg viewBox="0 0 56 26" className="w-10 h-5 shrink-0" aria-hidden="true">
          <ellipse cx="28" cy="23.5" rx="23" ry="1.5" fill="#cbd5e1" />
          <path
            d="M5 18.5v-5.2l3-6c.5-1 1.5-1.5 2.6-1.5h22.5l6.8 5.2 9.2 1.3c1.1.2 1.9 1.1 1.9 2.2v4H5z"
            fill="#475569"
          />
          <path d="M10.5 7.4h7.5v4.1H8.2l2.3-4.1z" fill="#93c5fd" />
          <rect x="19.3" y="7.4" width="7.2" height="4.1" fill="#93c5fd" />
          <path d="M27.8 7.4h4.8l5 4.1h-9.8V7.4z" fill="#bfdbfe" />
          <rect x="48.5" y="13.8" width="2.5" height="1.7" rx="0.5" fill="#fef08a" />
          <rect x="5" y="13.1" width="2" height="2.2" rx="0.4" fill="#ef4444" />
          <circle cx="15" cy="19" r="3.8" fill="#0f172a" />
          <circle cx="15" cy="19" r="1.9" fill="#e2e8f0" />
          <circle cx="40.5" cy="19" r="3.8" fill="#0f172a" />
          <circle cx="40.5" cy="19" r="1.9" fill="#e2e8f0" />
        </svg>
      );
    case 'Truck':
      return (
        <svg viewBox="0 0 56 26" className="w-10 h-5 shrink-0" aria-hidden="true">
          <ellipse cx="28" cy="23.5" rx="23" ry="1.5" fill="#cbd5e1" />
          {/* Cargo box */}
          <rect x="4" y="4.5" width="31" height="13.2" rx="1" fill="#e2e8f0" stroke="#475569" strokeWidth="1" />
          {/* Cab-over front */}
          <path
            d="M36.5 18.5V6.8c0-.9.7-1.6 1.6-1.6h8.2c1.2 0 2.3.7 2.8 1.8l2.5 5.2v6.3H36.5z"
            fill="#0f172a"
          />
          {/* Cab windshield */}
          <path d="M39 7.2h6.8l2.2 4.5h-9V7.2z" fill="#93c5fd" />
          {/* Chassis */}
          <rect x="4" y="17" width="33" height="1.8" fill="#334155" />
          <rect x="49.2" y="14.2" width="2.4" height="1.8" rx="0.4" fill="#fef08a" />
          <circle cx="14" cy="19" r="4" fill="#0f172a" />
          <circle cx="14" cy="19" r="1.9" fill="#cbd5e1" />
          <circle cx="43" cy="19" r="4" fill="#0f172a" />
          <circle cx="43" cy="19" r="1.9" fill="#cbd5e1" />
        </svg>
      );
    case 'Mini Van':
      return (
        <svg viewBox="0 0 56 26" className="w-10 h-5 shrink-0" aria-hidden="true">
          <ellipse cx="28" cy="23.5" rx="22" ry="1.5" fill="#cbd5e1" />
          <path
            d="M6.5 18.5V8c0-1.6 1.3-2.8 2.8-2.8h27.5c1.5 0 2.9.8 3.8 2l4.8 4.4 4.2 1.2c1 .3 1.4 1.1 1.4 2.1v3.6H6.5z"
            fill="#1e293b"
          />
          <rect x="9.5" y="7" width="9.5" height="4.6" rx="0.6" fill="#93c5fd" />
          <rect x="20.2" y="7" width="10.2" height="4.6" rx="0.6" fill="#93c5fd" />
          <path d="M31.6 7h5.2l4.8 4.6h-10V7z" fill="#bfdbfe" />
          <rect x="48.5" y="14" width="2.4" height="1.8" rx="0.5" fill="#fef08a" />
          <rect x="6.5" y="13.2" width="1.8" height="2.4" rx="0.4" fill="#ef4444" />
          <circle cx="15.5" cy="19" r="3.8" fill="#0f172a" />
          <circle cx="15.5" cy="19" r="1.9" fill="#e2e8f0" />
          <circle cx="40.5" cy="19" r="3.8" fill="#0f172a" />
          <circle cx="40.5" cy="19" r="1.9" fill="#e2e8f0" />
        </svg>
      );
    case 'Bus':
      return (
        <svg viewBox="0 0 56 26" className="w-10 h-5 shrink-0" aria-hidden="true">
          <ellipse cx="28" cy="23.5" rx="24" ry="1.5" fill="#cbd5e1" />
          <path
            d="M4 18.5V6.5C4 5.1 5.1 4 6.5 4h41.2c1.6 0 3 1 3.5 2.5L52 10v8.5H4z"
            fill="#0369a1"
          />
          {/* Row of passenger windows */}
          <rect x="6.5" y="6.2" width="7.2" height="5.2" rx="0.7" fill="#e0f2fe" />
          <rect x="15" y="6.2" width="7.2" height="5.2" rx="0.7" fill="#e0f2fe" />
          <rect x="23.5" y="6.2" width="7.2" height="5.2" rx="0.7" fill="#e0f2fe" />
          <rect x="32" y="6.2" width="7.2" height="5.2" rx="0.7" fill="#e0f2fe" />
          <path d="M40.8 6.2h7.2l1.8 5.2h-9V6.2z" fill="#bae6fd" />
          {/* Accent stripe */}
          <rect x="4" y="13.5" width="48" height="1.5" fill="#f59e0b" />
          <rect x="49.5" y="15.5" width="2.5" height="1.5" rx="0.4" fill="#fef08a" />
          <circle cx="14" cy="19" r="3.8" fill="#0f172a" />
          <circle cx="14" cy="19" r="1.8" fill="#cbd5e1" />
          <circle cx="41.5" cy="19" r="3.8" fill="#0f172a" />
          <circle cx="41.5" cy="19" r="1.8" fill="#cbd5e1" />
        </svg>
      );
    default:
      return <Car className="w-5 h-5 text-slate-700 shrink-0" />;
  }
}

export function MakeBrandLogo({ make }: { make: string }) {
  // Authentic recognizable automotive manufacturer emblems (inline SVG — instant, crisp, zero broken links)
  const key = make.trim().toLowerCase();
  const normalized =
    key === 'mercedes' || key === 'mercedes-benz'
      ? 'Mercedes-Benz'
      : key === 'land rover' || key === 'landrover'
        ? 'Land Rover'
        : key === 'ud trucks' || key === 'ud'
          ? 'UD Trucks'
          : key === 'bmw'
            ? 'BMW'
            : key.charAt(0).toUpperCase() + key.slice(1);
  switch (normalized) {
    case 'Toyota':
      return (
        <svg viewBox="0 0 32 22" className="w-7 h-5 shrink-0" aria-hidden="true">
          <ellipse cx="16" cy="11" rx="14" ry="9.2" fill="none" stroke="#dc2626" strokeWidth="2.1" />
          <ellipse cx="16" cy="11" rx="3.5" ry="8.5" fill="none" stroke="#dc2626" strokeWidth="1.9" />
          <ellipse cx="16" cy="8.2" rx="8.8" ry="2.8" fill="none" stroke="#dc2626" strokeWidth="1.8" />
        </svg>
      );
    case 'Nissan':
      return (
        <svg viewBox="0 0 32 24" className="w-7 h-5 shrink-0" aria-hidden="true">
          <circle cx="16" cy="12" r="9.5" fill="none" stroke="#334155" strokeWidth="2.1" />
          <rect x="3" y="9" width="26" height="6" rx="1" fill="#ffffff" stroke="#334155" strokeWidth="1.4" />
          <text
            x="16"
            y="13.7"
            textAnchor="middle"
            fontSize="5.2"
            fontWeight="800"
            fontFamily="sans-serif"
            fill="#0f172a"
            letterSpacing="0.5"
          >
            NISSAN
          </text>
        </svg>
      );
    case 'Honda':
      return (
        <svg viewBox="0 0 28 24" className="w-7 h-5 shrink-0" aria-hidden="true">
          <path
            d="M4.5 4.2C4.5 2.9 5.8 2 7.5 2h13c1.7 0 3 .9 3 2.2l-1.5 14.5c-.2 1.8-1.5 3.1-3.3 3.1H9.3c-1.8 0-3.1-1.3-3.3-3.1L4.5 4.2z"
            fill="none"
            stroke="#dc2626"
            strokeWidth="2"
          />
          <path
            d="M8.5 5.2h2.6l.8 6.4h4.2l.8-6.4h2.6l-1.5 13.6h-2.5l-.4-4.8h-2.2l-.4 4.8H10L8.5 5.2z"
            fill="#dc2626"
          />
        </svg>
      );
    case 'Mazda':
      return (
        <svg viewBox="0 0 32 24" className="w-7 h-5 shrink-0" aria-hidden="true">
          <ellipse cx="16" cy="12" rx="13.5" ry="9.5" fill="none" stroke="#334155" strokeWidth="2.1" />
          <path
            d="M5.5 7.5C9.5 8 13.5 11 16 15.5c2.5-4.5 6.5-7.5 10.5-8"
            fill="none"
            stroke="#334155"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'Mitsubishi':
      return (
        <svg viewBox="0 0 28 24" className="w-7 h-5 shrink-0" aria-hidden="true">
          <polygon points="14,2 18.2,9.2 14,15 9.8,9.2" fill="#dc2626" />
          <polygon points="14,15 9.8,15 5.2,22 9.8,22" fill="#dc2626" />
          <polygon points="14,15 18.2,15 22.8,22 18.2,22" fill="#dc2626" />
        </svg>
      );
    case 'Subaru':
      return (
        <svg viewBox="0 0 32 22" className="w-7 h-5 shrink-0" aria-hidden="true">
          <ellipse cx="16" cy="11" rx="14.2" ry="9.2" fill="#1d4ed8" stroke="#94a3b8" strokeWidth="1.5" />
          {/* Main large star */}
          <path d="M10 6.5l1 3.2 3.2 1-3.2 1-1 3.2-1-3.2-3.2-1 3.2-1 1-3.2z" fill="#ffffff" />
          {/* Five smaller Pleiades stars */}
          <circle cx="17.5" cy="8.2" r="1.2" fill="#ffffff" />
          <circle cx="21.5" cy="7.5" r="1.1" fill="#ffffff" />
          <circle cx="24.5" cy="10.8" r="1.2" fill="#ffffff" />
          <circle cx="20.8" cy="12.5" r="1.1" fill="#ffffff" />
          <circle cx="17.2" cy="14.2" r="1.1" fill="#ffffff" />
        </svg>
      );
    case 'Suzuki':
      return (
        <svg viewBox="0 0 28 24" className="w-7 h-5 shrink-0" aria-hidden="true">
          <path
            d="M14 2.5l8 5.2-6 4 6 4.2-8 5.6-8-5.2 6-4-6-4.2 8-5.6z"
            fill="#dc2626"
          />
        </svg>
      );
    case 'Isuzu':
      return (
        <svg viewBox="0 0 34 20" className="w-7 h-5 shrink-0" aria-hidden="true">
          <rect x="1" y="3" width="32" height="14" rx="2.5" fill="#dc2626" />
          <text
            x="17"
            y="12.6"
            textAnchor="middle"
            fontSize="7.5"
            fontWeight="900"
            fontFamily="sans-serif"
            fill="#ffffff"
            letterSpacing="0.4"
          >
            ISUZU
          </text>
        </svg>
      );
    case 'Daihatsu':
      return (
        <svg viewBox="0 0 32 22" className="w-7 h-5 shrink-0" aria-hidden="true">
          <path
            d="M4 5.5h15.5c5.2 0 8.5 2.4 8.5 5.5s-3.3 5.5-8.5 5.5H4l4-3.2h10.5c2.8 0 4.5-1 4.5-2.3s-1.7-2.3-4.5-2.3H8L4 5.5z"
            fill="#dc2626"
          />
        </svg>
      );
    case 'Hino':
      return (
        <svg viewBox="0 0 32 22" className="w-7 h-5 shrink-0" aria-hidden="true">
          <path
            d="M5 17C5 10 8.5 5 16 5s11 5 11 12"
            fill="none"
            stroke="#dc2626"
            strokeWidth="2.5"
            strokeLinecap="round"
          />
          <path
            d="M7 11.5h18"
            stroke="#dc2626"
            strokeWidth="2.8"
            strokeLinecap="round"
          />
          <circle cx="16" cy="11.5" r="2.2" fill="#ffffff" stroke="#dc2626" strokeWidth="1.6" />
        </svg>
      );
    case 'UD Trucks':
      return (
        <svg viewBox="0 0 28 24" className="w-7 h-5 shrink-0" aria-hidden="true">
          <circle cx="14" cy="12" r="10" fill="#dc2626" />
          <text
            x="14"
            y="15.4"
            textAnchor="middle"
            fontSize="9.5"
            fontWeight="900"
            fontFamily="sans-serif"
            fill="#ffffff"
          >
            UD
          </text>
        </svg>
      );
    case 'Lexus':
      return (
        <svg viewBox="0 0 32 22" className="w-7 h-5 shrink-0" aria-hidden="true">
          <ellipse cx="16" cy="11" rx="14" ry="9" fill="none" stroke="#1e293b" strokeWidth="2.1" />
          <path
            d="M17.5 5.2L10.5 14.8h12.2"
            fill="none"
            stroke="#1e293b"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'Mercedes-Benz':
      return (
        <svg viewBox="0 0 26 26" className="w-6 h-6 shrink-0" aria-hidden="true">
          <circle cx="13" cy="13" r="10.5" fill="none" stroke="#334155" strokeWidth="1.8" />
          <path
            d="M13 3.2v9.8m0 0l-8.4 5m8.4-5l8.4 5"
            stroke="#334155"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
        </svg>
      );
    case 'BMW':
      return (
        <svg viewBox="0 0 26 26" className="w-6 h-6 shrink-0" aria-hidden="true">
          <circle cx="13" cy="13" r="11" fill="#0f172a" stroke="#94a3b8" strokeWidth="1.2" />
          <circle cx="13" cy="13" r="7.2" fill="#ffffff" />
          <path d="M13 5.8A7.2 7.2 0 0 0 5.8 13H13V5.8z" fill="#0284c7" />
          <path d="M13 20.2A7.2 7.2 0 0 0 20.2 13H13v7.2z" fill="#0284c7" />
        </svg>
      );
    case 'Land Rover':
      return (
        <svg viewBox="0 0 34 22" className="w-7 h-5 shrink-0" aria-hidden="true">
          <ellipse cx="17" cy="11" rx="15" ry="8.8" fill="#14532d" stroke="#94a3b8" strokeWidth="1.6" />
          <text
            x="17"
            y="10.2"
            textAnchor="middle"
            fontSize="4.6"
            fontWeight="800"
            fontFamily="sans-serif"
            fill="#ffffff"
          >
            LAND
          </text>
          <text
            x="17"
            y="15.2"
            textAnchor="middle"
            fontSize="4.6"
            fontWeight="800"
            fontFamily="sans-serif"
            fill="#ffffff"
          >
            ROVER
          </text>
        </svg>
      );
    case 'Volkswagen':
      return (
        <svg viewBox="0 0 26 26" className="w-6 h-6 shrink-0" aria-hidden="true">
          <circle cx="13" cy="13" r="10.5" fill="#1e3a8a" stroke="#94a3b8" strokeWidth="1.4" />
          <path
            d="M7.5 6.8L11.2 16l1.8-4.2 1.8 4.2 3.7-9.2M9.5 6.5L13 13.5l3.5-7"
            fill="none"
            stroke="#ffffff"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'Audi':
      return (
        <svg viewBox="0 0 36 16" className="w-7 h-4 shrink-0" aria-hidden="true">
          <circle cx="7.5" cy="8" r="4.8" fill="none" stroke="#334155" strokeWidth="1.6" />
          <circle cx="14.5" cy="8" r="4.8" fill="none" stroke="#334155" strokeWidth="1.6" />
          <circle cx="21.5" cy="8" r="4.8" fill="none" stroke="#334155" strokeWidth="1.6" />
          <circle cx="28.5" cy="8" r="4.8" fill="none" stroke="#334155" strokeWidth="1.6" />
        </svg>
      );
    case 'Jeep':
      return (
        <svg viewBox="0 0 34 20" className="w-7 h-5 shrink-0" aria-hidden="true">
          <rect x="1.5" y="3" width="31" height="14" rx="2.5" fill="#1e293b" />
          <circle cx="6.2" cy="10" r="2.2" fill="#fef08a" />
          <circle cx="27.8" cy="10" r="2.2" fill="#fef08a" />
          <rect x="10.5" y="6.2" width="1.3" height="7.6" rx="0.6" fill="#e2e8f0" />
          <rect x="12.8" y="6.2" width="1.3" height="7.6" rx="0.6" fill="#e2e8f0" />
          <rect x="15.1" y="6.2" width="1.3" height="7.6" rx="0.6" fill="#e2e8f0" />
          <rect x="17.4" y="6.2" width="1.3" height="7.6" rx="0.6" fill="#e2e8f0" />
          <rect x="19.7" y="6.2" width="1.3" height="7.6" rx="0.6" fill="#e2e8f0" />
          <rect x="22" y="6.2" width="1.3" height="7.6" rx="0.6" fill="#e2e8f0" />
        </svg>
      );
    default:
      return <Car className="w-5 h-5 text-slate-700 shrink-0" />;
  }
}

export function CatalogSidebar({
  filters,
  sourceMode = 'curated',
  onChange,
  onSelectCuratedCategory,
  onSelectLiveAuctions,
  makeCounts,
  bodyCounts,
  countsVerified = true,
}: CatalogSidebarProps) {
  const lookupMakeCount = (target: string): number => {
    if (makeCounts[target] !== undefined) return makeCounts[target];
    const lower = target.toLowerCase();
    for (const [k, v] of Object.entries(makeCounts)) {
      if (k.toLowerCase() === lower) return v;
    }
    return 0;
  };

  const lookupBodyCount = (target: string): number => {
    if (bodyCounts[target] !== undefined) return bodyCounts[target];
    const norm = target.toLowerCase().replace(/[\s_-]+/g, '');
    for (const [k, v] of Object.entries(bodyCounts)) {
      if (k.toLowerCase().replace(/[\s_-]+/g, '') === norm) return v;
    }
    return 0;
  };

  const handleCuratedCategory = (patch: Partial<CatalogFilterState>) => {
    if (onSelectCuratedCategory) {
      onSelectCuratedCategory(patch);
    } else {
      onChange(patch);
    }
  };

  const hasAnyMakeCounts = Object.values(makeCounts).some((c) => c > 0);
  const visibleMakes = EXPORT_MAKES.filter((make) => {
    const count = lookupMakeCount(make);
    const isActive = filters.make.toLowerCase() === make.toLowerCase();
    return !hasAnyMakeCounts || count > 0 || isActive;
  });

  return (
    <aside className="space-y-4">
      {/* 1. Shop By Make */}
      <div className="bg-white border border-[#E5E7EB] rounded-2xl overflow-hidden shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
        <div className="px-4 py-3.5 bg-[#0B1B33] text-white text-[13px] font-semibold tracking-tight flex items-center justify-between">
          <span className="inline-flex items-center gap-2">
            <Tag className="w-4 h-4 text-[#C8102E] shrink-0" strokeWidth={1.75} />
            <span>Shop By Make</span>
          </span>
          {filters.make !== 'ALL' && (
            <button
              type="button"
              onClick={() => onChange({ make: 'ALL', model: 'ALL' })}
              className="text-[12px] font-semibold text-[#CBD5E1] hover:text-white cursor-pointer"
            >
              Reset
            </button>
          )}
        </div>
        <ul className="divide-y divide-[#E5E7EB] max-h-[410px] overflow-y-auto">
          {visibleMakes.map((make) => {
            const count = lookupMakeCount(make);
            const isActive = filters.make.toLowerCase() === make.toLowerCase();
            return (
              <li key={make}>
                <button
                  type="button"
                  onClick={() =>
                    onChange({
                      make: isActive ? 'ALL' : make,
                      model: 'ALL',
                    })
                  }
                  className={`w-full px-4 py-2.5 flex items-center justify-between gap-2 text-left text-[13px] transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-[#C8102E]/5 text-[#C8102E] font-semibold'
                      : 'text-[#111827] hover:bg-[#F9FAFB]'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <span className="w-8 h-6 rounded-md bg-[#F7F8FA] border border-[#E5E7EB] inline-flex items-center justify-center shrink-0">
                      <MakeBrandLogo make={make} />
                    </span>
                    <span className="truncate font-semibold">{make}</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5 shrink-0">
                    {(countsVerified || count > 0) && (
                      <span
                        className={`auzio-badge tabular-nums ${
                          isActive
                            ? 'bg-[#C8102E] text-white'
                            : 'bg-[#F3F4F6] text-[#6B7280]'
                        }`}
                      >
                        {count.toLocaleString()}
                      </span>
                    )}
                    <ChevronRight className="w-4 h-4 text-[#6B7280]" strokeWidth={1.75} />
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>

      {/* 2. Shop By Price */}
      <div className="bg-white border border-[#E5E7EB] rounded-xl overflow-hidden shadow-xs">
        <div className="px-4 py-3 bg-[#0B1B33] border-b-2 border-[#C8102E] text-white text-[13px] font-bold tracking-tight flex items-center justify-between">
          <span className="inline-flex items-center gap-2">
            <Coins className="w-4 h-4 text-[#C8102E] shrink-0" />
            <span>Shop By Price (FOB)</span>
          </span>
          {(filters.priceRange !== 'ALL' || filters.priceMin || filters.priceMax) && (
            <button
              type="button"
              onClick={() => onChange({ priceRange: 'ALL', priceMin: '', priceMax: '' })}
              className="text-xs font-semibold text-red-300 hover:text-white underline cursor-pointer"
            >
              Reset
            </button>
          )}
        </div>
        <ul className="divide-y divide-[#E5E7EB]">
          {PRICE_TIERS.map((tier) => {
            const isActive = filters.priceRange === tier.id;
            return (
              <li key={tier.id}>
                <button
                  type="button"
                  onClick={() =>
                    onChange({
                      priceRange: isActive ? 'ALL' : tier.id,
                      priceMin: '',
                      priceMax: '',
                    })
                  }
                  className={`w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left text-xs transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-red-50 text-[#0B1B33] font-bold'
                      : 'text-[#111827] hover:bg-[#F7F8FA]'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <span className="w-5 h-5 rounded-full bg-[#0B1B33] text-white inline-flex items-center justify-center shrink-0">
                      <DollarSign className="w-3 h-3" />
                    </span>
                    <span className="text-xs font-medium tabular-nums">{tier.label}</span>
                  </span>
                  {isActive ? (
                    <Check className="w-3.5 h-3.5 text-[#C8102E] shrink-0" />
                  ) : (
                    <ChevronRight className="w-3.5 h-3.5 text-[#6B7280] shrink-0" />
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      </div>

      {/* 3. Shop By Type */}
      <div className="bg-white border border-[#E5E7EB] rounded-xl overflow-hidden shadow-xs">
        <div className="px-4 py-3 bg-[#0B1B33] border-b-2 border-[#C8102E] text-white text-[13px] font-bold tracking-tight flex items-center justify-between">
          <span className="inline-flex items-center gap-2">
            <Car className="w-4 h-4 text-[#C8102E] shrink-0" />
            <span>Shop By Type</span>
          </span>
          {filters.bodyType !== 'ALL' && (
            <button
              type="button"
              onClick={() => onChange({ bodyType: 'ALL' })}
              className="text-xs font-semibold text-red-300 hover:text-white underline cursor-pointer"
            >
              Reset
            </button>
          )}
        </div>
        <ul className="divide-y divide-[#E5E7EB]">
          {SIDEBAR_BODY_TYPES.map((type) => {
            const count = lookupBodyCount(type);
            const isActive =
              filters.bodyType.toLowerCase().replace(/[\s_-]+/g, '') ===
              type.toLowerCase().replace(/[\s_-]+/g, '');
            return (
              <li key={type}>
                <button
                  type="button"
                  onClick={() => onChange({ bodyType: isActive ? 'ALL' : type })}
                  className={`w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left text-xs transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-red-50 text-[#0B1B33] font-bold'
                      : 'text-[#111827] hover:bg-[#F7F8FA]'
                  }`}
                >
                  <span className="flex items-center gap-2.5 text-[#111827] font-medium">
                    <BodyTypeIcon type={type} />
                    <span>{type}</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5 shrink-0">
                    {(countsVerified || count > 0) && (
                      <span
                        className={`text-xs tabular-nums ${
                          count > 0 ? 'text-[#0B1B33] font-semibold' : 'text-[#6B7280]'
                        }`}
                      >
                        ({count.toLocaleString()})
                      </span>
                    )}
                    <ChevronRight className="w-3.5 h-3.5 text-[#6B7280]" />
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>

      {/* 4. Shop By Export Category & Condition */}
      <div className="bg-white border border-[#E5E7EB] rounded-xl overflow-hidden shadow-xs">
        <div className="px-4 py-3 bg-[#0B1B33] border-b-2 border-[#C8102E] text-white text-[13px] font-bold tracking-tight flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-[#C8102E] shrink-0" />
          <span>Shop By Category &amp; Grade</span>
        </div>
        <ul className="divide-y divide-[#E5E7EB] text-xs">
          <li>
            <button
              type="button"
              onClick={() =>
                handleCuratedCategory({ todaysOfferOnly: !filters.todaysOfferOnly })
              }
              className={`w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left transition-colors cursor-pointer ${
                filters.todaysOfferOnly
                  ? 'bg-red-50 text-[#0B1B33] font-bold'
                  : 'text-[#111827] hover:bg-[#F7F8FA]'
              }`}
            >
              <span className="flex items-center gap-2.5">
                <Sparkles className="w-4 h-4 text-[#C8102E] shrink-0" />
                <span>Today&apos;s Featured Offers</span>
              </span>
              {filters.todaysOfferOnly ? (
                <Check className="w-3.5 h-3.5 text-[#C8102E]" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5 text-[#6B7280]" />
              )}
            </button>
          </li>
          <li>
            <button
              type="button"
              onClick={() =>
                handleCuratedCategory({
                  listingType: filters.listingType === 'auzio_stock' ? 'ALL' : 'auzio_stock',
                  physicalStockOnly: filters.listingType !== 'auzio_stock',
                })
              }
              className={`w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left transition-colors cursor-pointer ${
                filters.listingType === 'auzio_stock'
                  ? 'bg-red-50 text-[#0B1B33] font-bold'
                  : 'text-[#111827] hover:bg-[#F7F8FA]'
              }`}
            >
              <span className="flex items-center gap-2.5">
                <ShieldCheck className="w-4 h-4 text-[#0B1B33] shrink-0" />
                <span>Auzio Physical Yard Stock</span>
              </span>
              {filters.listingType === 'auzio_stock' ? (
                <Check className="w-3.5 h-3.5 text-[#C8102E]" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5 text-[#6B7280]" />
              )}
            </button>
          </li>
          <li>
            <button
              type="button"
              onClick={() => {
                if (onSelectLiveAuctions) {
                  onSelectLiveAuctions();
                } else {
                  onChange({
                    listingType:
                      filters.listingType === 'auction_listing' ? 'ALL' : 'auction_listing',
                    physicalStockOnly: false,
                  });
                }
              }}
              className={`w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left transition-colors cursor-pointer ${
                sourceMode === 'live_auctions' || filters.listingType === 'auction_listing'
                  ? 'bg-red-50 text-[#0B1B33] font-bold'
                  : 'text-[#111827] hover:bg-[#F7F8FA]'
              }`}
            >
              <span className="flex items-center gap-2.5">
                <Gavel className="w-4 h-4 text-[#C8102E] shrink-0" />
                <span>Auction Lots</span>
              </span>
              {sourceMode === 'live_auctions' || filters.listingType === 'auction_listing' ? (
                <Check className="w-3.5 h-3.5 text-[#C8102E]" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5 text-[#6B7280]" />
              )}
            </button>
          </li>
          <li>
            <button
              type="button"
              onClick={() =>
                handleCuratedCategory({
                  listingType:
                    filters.listingType === 'partner_stock' ? 'ALL' : 'partner_stock',
                  physicalStockOnly: false,
                })
              }
              className={`w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left transition-colors cursor-pointer ${
                filters.listingType === 'partner_stock'
                  ? 'bg-red-50 text-[#0B1B33] font-bold'
                  : 'text-[#111827] hover:bg-[#F7F8FA]'
              }`}
            >
              <span className="flex items-center gap-2.5">
                <Truck className="w-4 h-4 text-[#0B1B33] shrink-0" />
                <span>Partner Dealer Stock</span>
              </span>
              {filters.listingType === 'partner_stock' ? (
                <Check className="w-3.5 h-3.5 text-[#C8102E]" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5 text-[#6B7280]" />
              )}
            </button>
          </li>
          <li>
            <button
              type="button"
              onClick={() => onChange({ highGradeOnly: !filters.highGradeOnly })}
              className={`w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left transition-colors cursor-pointer ${
                filters.highGradeOnly
                  ? 'bg-red-50 text-[#0B1B33] font-bold'
                  : 'text-[#111827] hover:bg-[#F7F8FA]'
              }`}
            >
              <span className="flex items-center gap-2.5">
                <Award className="w-4 h-4 text-[#0B1B33] shrink-0" />
                <span>Auction Grade 4.5 &amp; 5</span>
              </span>
              {filters.highGradeOnly ? (
                <Check className="w-3.5 h-3.5 text-[#C8102E]" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5 text-[#6B7280]" />
              )}
            </button>
          </li>
          <li>
            <button
              type="button"
              onClick={() =>
                onChange({ fuel: filters.fuel === 'Hybrid' ? 'ALL' : 'Hybrid' })
              }
              className={`w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left transition-colors cursor-pointer ${
                filters.fuel === 'Hybrid'
                  ? 'bg-red-50 text-[#0B1B33] font-bold'
                  : 'text-[#111827] hover:bg-[#F7F8FA]'
              }`}
            >
              <span className="flex items-center gap-2.5">
                <Leaf className="w-4 h-4 text-[#16A34A] shrink-0" />
                <span>Hybrid &amp; Fuel Savers</span>
              </span>
              {filters.fuel === 'Hybrid' ? (
                <Check className="w-3.5 h-3.5 text-[#C8102E]" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5 text-[#6B7280]" />
              )}
            </button>
          </li>
          <li>
            <button
              type="button"
              onClick={() => onChange({ steering: filters.steering === 'RHD' ? 'ALL' : 'RHD' })}
              className={`w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left transition-colors cursor-pointer ${
                filters.steering === 'RHD'
                  ? 'bg-red-50 text-[#0B1B33] font-bold'
                  : 'text-[#111827] hover:bg-[#F7F8FA]'
              }`}
            >
              <span className="flex items-center gap-2.5">
                <Car className="w-4 h-4 text-[#0B1B33] shrink-0" />
                <span>Right-Hand Drive (RHD)</span>
              </span>
              {filters.steering === 'RHD' ? (
                <Check className="w-3.5 h-3.5 text-[#C8102E]" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5 text-[#6B7280]" />
              )}
            </button>
          </li>
        </ul>
      </div>
    </aside>
  );
}
