import {
  Eye,
  FileText,
  ImagePlus,
  Loader2,
  Plus,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { uploadVehicleAssetToStorage } from '../lib/firebase';
import { useResolvedMediaUrl } from '../lib/vehicleMedia';
import { saveVehicle } from '../services/firestoreService';
import { generateNextStockCode } from '../services/enterpriseService';
import { FieldError } from './ui/DesignSystem';
import { VehicleImage } from './VehicleImage';
import {
  getVehicleFixedPriceJpy,
  isValidChassisCode,
  isValidYear,
} from '../utils/formatters';
import type {
  BodyType,
  CurrencyCode,
  DrivetrainType,
  FuelType,
  ListingType,
  OriginPort,
  SteeringType,
  TransmissionType,
  UserRole,
  Vehicle,
  VehicleInternalCost,
  VehicleStatus,
} from '../types/portal';

interface AdminVehicleModalProps {
  vehicle: Vehicle | null;
  existingVehicles?: Vehicle[];
  /** @deprecated Internal cost block removed from vehicle modal */
  existingInternalCost?: VehicleInternalCost | null;
  /** @deprecated Internal cost block removed from vehicle modal */
  canManageCost?: boolean;
  jpyRate?: number;
  actorRole?: UserRole;
  actorName?: string;
  isImportMode?: boolean;
  onClose: () => void;
  onSaved: (message: string) => void;
}

function isPdfAsset(url: string, fileName: string): boolean {
  return (
    url.startsWith('data:application/pdf') ||
    /\.pdf(\?|#|$)/i.test(url) ||
    /\.pdf$/i.test(fileName)
  );
}

function inferSheetFileName(url?: string, explicitName?: string): string {
  if (explicitName && explicitName.trim()) return explicitName.trim();
  if (!url) return '';
  if (url.startsWith('data:application/pdf')) return 'auction-sheet.pdf';
  if (url.startsWith('data:image/')) return 'auction-sheet.jpg';
  try {
    const clean = decodeURIComponent(url.split('?')[0].split('/').pop() || '');
    return clean.replace(/^\d+_/, '') || 'auction-sheet';
  } catch {
    return 'auction-sheet';
  }
}

export function AdminVehicleModal({
  vehicle,
  existingVehicles = [],
  jpyRate = 152,
  isImportMode = false,
  onClose,
  onSaved,
}: AdminVehicleModalProps) {
  const sheetInputRef = useRef<HTMLInputElement | null>(null);

  const initialFixedJpy = vehicle
    ? getVehicleFixedPriceJpy(vehicle, jpyRate)
    : 1850000;

  const [stockCode, setStockCode] = useState(
    vehicle?.stockCode || generateNextStockCode(existingVehicles)
  );
  const [listingType, setListingType] = useState<ListingType>(
    vehicle?.listingType || 'auzio_stock'
  );
  const [auctionDate, setAuctionDate] = useState(vehicle?.auctionDate || '');
  const [make, setMake] = useState(vehicle?.make || 'Toyota');
  const [model, setModel] = useState(vehicle?.model || '');
  const [trim, setTrim] = useState(vehicle?.trim || '');
  const [year, setYear] = useState(vehicle?.year || new Date().getFullYear() - 3);
  const [chassisCode, setChassisCode] = useState(vehicle?.chassisCode || '');
  const [mileageKm, setMileageKm] = useState(vehicle?.mileageKm ?? 35000);
  const [engineCc, setEngineCc] = useState(vehicle?.engineCc || 2000);
  const [fuelType, setFuelType] = useState<FuelType>(vehicle?.fuelType || 'Hybrid');
  const [transmission, setTransmission] = useState<TransmissionType>(
    vehicle?.transmission || 'Automatic'
  );
  const [drivetrain, setDrivetrain] = useState<DrivetrainType>(
    vehicle?.drivetrain || '2WD'
  );
  const [steering, setSteering] = useState<SteeringType>(vehicle?.steering || 'RHD');
  const [exteriorColor, setExteriorColor] = useState(
    vehicle?.exteriorColor || 'Pearl White'
  );
  const [bodyType, setBodyType] = useState<BodyType>(vehicle?.bodyType || 'SUV');
  const [originPort, setOriginPort] = useState<OriginPort>(
    vehicle?.originPort || 'Yokohama'
  );
  const [volumeM3, setVolumeM3] = useState(vehicle?.volumeM3 || 14.5);
  const [fobPriceJpyInput, setFobPriceJpyInput] = useState<string>(
    initialFixedJpy > 0 ? String(initialFixedJpy) : ''
  );
  const [status, setStatus] = useState<VehicleStatus>(vehicle?.status || 'available');
  const [showOnWebsite, setShowOnWebsite] = useState(vehicle?.showOnWebsite !== false);
  const [featured, setFeatured] = useState(Boolean(vehicle?.featured));

  const [images, setImages] = useState<string[]>(
    vehicle?.images?.length ? vehicle.images : []
  );
  const initialSheetUrl =
    vehicle?.auctionSheetUrl || vehicle?.auctionSourceMeta?.auctionSheetUrl || '';
  const [auctionSheetUrl, setAuctionSheetUrl] = useState<string>(initialSheetUrl);
  const [auctionSheetName, setAuctionSheetName] = useState<string>(
    inferSheetFileName(initialSheetUrl, vehicle?.auctionSheetName)
  );
  const [sheetPreviewOpen, setSheetPreviewOpen] = useState(false);
  const [sheetError, setSheetError] = useState('');

  const [imageUrlInput, setImageUrlInput] = useState('');
  const [featuresText, setFeaturesText] = useState(
    vehicle?.features?.join('\n') || ''
  );

  // Auction Report fields (essentials only)
  const [exteriorGrade, setExteriorGrade] = useState(
    vehicle?.auctionReport?.exteriorGrade || '4.5'
  );
  const [interiorGrade, setInteriorGrade] = useState(
    vehicle?.auctionReport?.interiorGrade || 'B'
  );
  const [auctionHouse, setAuctionHouse] = useState(
    vehicle?.auctionReport?.auctionHouse || ''
  );
  const [lotNumber, setLotNumber] = useState(
    vehicle?.auctionReport?.lotNumber || ''
  );
  const [inspectionDate, setInspectionDate] = useState(
    vehicle?.auctionReport?.inspectionDate || new Date().toISOString().slice(0, 10)
  );
  const [inspectorNotes, setInspectorNotes] = useState(
    vehicle?.auctionReport?.inspectorNotes || ''
  );

  const MAX_VEHICLE_PHOTOS = 24;
  const [uploading, setUploading] = useState(false);
  const [uploadProgressText, setUploadProgressText] = useState('');
  const [uploadingSheet, setUploadingSheet] = useState(false);
  const [sheetProgressPct, setSheetProgressPct] = useState<number>(0);
  const [saving, setSaving] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState('');

  const parsedFobPriceJpy = Math.max(0, Math.round(Number(fobPriceJpyInput) || 0));

  const handleFileUpload = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setError('');
    const remaining = Math.max(0, MAX_VEHICLE_PHOTOS - images.length);
    const batch = Array.from(files).slice(0, remaining);
    if (batch.length === 0) {
      setError(`Maximum ${MAX_VEHICLE_PHOTOS} photos allowed per vehicle.`);
      return;
    }

    setUploading(true);
    setUploadProgressText(`Uploading 0/${batch.length}...`);
    const uploaded: string[] = [];
    const failedFiles: string[] = [];
    try {
      for (let i = 0; i < batch.length; i++) {
        const file = batch[i];
        try {
          const asset = await uploadVehicleAssetToStorage(stockCode, file, (pct) => {
            setUploadProgressText(`Uploading ${i + 1}/${batch.length} (${pct}%)`);
          });
          uploaded.push(asset.url);
        } catch (fileErr) {
          failedFiles.push(
            `${file.name}: ${fileErr instanceof Error ? fileErr.message : 'Upload failed'}`
          );
        }
      }
      if (uploaded.length > 0) {
        setImages((prev) => [...prev, ...uploaded].slice(0, MAX_VEHICLE_PHOTOS));
      }
      if (failedFiles.length > 0) {
        setError(failedFiles[0]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to upload vehicle photos.');
    } finally {
      setUploading(false);
      setUploadProgressText('');
    }
  };

  const handleAuctionSheetUpload = async (file: File | null) => {
    if (!file) return;
    setSheetError('');
    setError('');

    const validType =
      file.type === 'application/pdf' ||
      file.type === 'image/jpeg' ||
      file.type === 'image/png' ||
      file.type === 'image/webp' ||
      /\.(jpe?g|png|pdf|webp)$/i.test(file.name);
    if (!validType) {
      setSheetError('Please upload a JPG, PNG, or PDF auction sheet.');
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      setSheetError('Auction sheet file must be 15 MB or smaller.');
      return;
    }

    setUploadingSheet(true);
    setSheetProgressPct(0);
    try {
      const asset = await uploadVehicleAssetToStorage(stockCode, file, (pct) => {
        setSheetProgressPct(pct);
      });
      setAuctionSheetUrl(asset.url);
      setAuctionSheetName(asset.fileName || file.name);
    } catch (err) {
      setSheetError(
        err instanceof Error
          ? err.message
          : 'Failed to upload auction sheet. Please try again with a JPG, PNG, or PDF.'
      );
    } finally {
      setUploadingSheet(false);
      setSheetProgressPct(0);
    }
  };

  const handleRemoveAuctionSheet = () => {
    setAuctionSheetUrl('');
    setAuctionSheetName('');
    setSheetError('');
    setSheetPreviewOpen(false);
  };

  const handleAddUrl = () => {
    const cleaned = imageUrlInput.trim();
    if (!cleaned) return;
    if (images.length >= MAX_VEHICLE_PHOTOS) {
      setError(`Maximum ${MAX_VEHICLE_PHOTOS} photos allowed per vehicle.`);
      return;
    }
    setImages((prev) => [...prev, cleaned]);
    setImageUrlInput('');
  };

  const validate = (): boolean => {
    const errs: Record<string, string> = {};
    if (!stockCode.trim() || stockCode.trim().length < 4) {
      errs.stockCode = 'Stock code is required (e.g. AUZ-JP-0001).';
    }
    if (!make.trim()) errs.make = 'Make is required.';
    if (!model.trim()) errs.model = 'Model is required.';
    if (!isValidChassisCode(chassisCode)) {
      errs.chassisCode = 'Enter a valid chassis / VIN code (5–25 letters/numbers/hyphens).';
    }
    if (!isValidYear(Number(year))) {
      errs.year = `Enter a valid year between 1980 and ${new Date().getFullYear() + 1}.`;
    }
    if (!Number.isFinite(Number(fobPriceJpyInput)) || parsedFobPriceJpy < 1) {
      errs.fobPriceJpy = 'Enter a valid Selling Price in JPY (¥).';
    }
    if (!vehicle && images.length === 0) {
      errs.images = 'Upload at least one real vehicle photo.';
    }
    setFieldErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!validate()) return;

    setSaving(true);
    try {
      const safeStockCode = stockCode
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9-]/g, '')
        .slice(0, 32);

      // Save the exact JPY integer verbatim — never multiplied or recalculated by global FX rates.
      const exactJpy = Math.max(0, Math.round(Number(fobPriceJpyInput) || 0));
      const compatUsd = Math.max(0, Math.round(exactJpy / 152));

      await saveVehicle(
        {
          stockCode: safeStockCode,
          listingType,
          auctionDate: auctionDate.trim().slice(0, 32),
          make: make.trim().slice(0, 40),
          model: model.trim().slice(0, 60),
          trim: trim.trim().slice(0, 60),
          year: Math.round(Number(year)),
          chassisCode: chassisCode.trim().toUpperCase().slice(0, 40),
          mileageKm: Math.max(0, Math.min(999999, Math.round(Number(mileageKm)))),
          engineCc: Math.max(500, Math.min(10000, Math.round(Number(engineCc)))),
          fuelType,
          transmission,
          drivetrain,
          steering,
          exteriorColor: (exteriorColor.trim() || 'Metallic').slice(0, 40),
          bodyType,
          originPort,
          volumeM3: Math.max(5, Math.min(40, Number(volumeM3))),
          fobPriceJpy: exactJpy,
          fobPriceUsd: compatUsd,
          sellingCurrency: 'JPY' as CurrencyCode,
          showOnWebsite,
          auctionSheetUrl,
          auctionSheetName: auctionSheetUrl ? auctionSheetName.trim().slice(0, 160) : '',
          status,
          featured,
          archived: status === 'archived',
          images: images.slice(0, MAX_VEHICLE_PHOTOS),
          features: featuresText
            .split('\n')
            .map((line) => line.trim().slice(0, 80))
            .filter(Boolean)
            .slice(0, 20),
          auctionReport: {
            exteriorGrade: (exteriorGrade || '4').slice(0, 10),
            interiorGrade: (interiorGrade || 'B').slice(0, 10),
            auctionHouse: auctionHouse.trim().slice(0, 60),
            lotNumber: lotNumber.trim().slice(0, 30),
            inspectionDate: (inspectionDate || new Date().toISOString().slice(0, 10)).slice(0, 24),
            inspectorNotes: inspectorNotes.trim().slice(0, 600),
            mechanicalStatus: {
              engine: vehicle?.auctionReport?.mechanicalStatus?.engine || 'Pass',
              transmission: vehicle?.auctionReport?.mechanicalStatus?.transmission || 'Pass',
              suspension: vehicle?.auctionReport?.mechanicalStatus?.suspension || 'Pass',
              airConditioning: vehicle?.auctionReport?.mechanicalStatus?.airConditioning || 'Pass',
              frame: vehicle?.auctionReport?.mechanicalStatus?.frame || 'Pass',
            },
            panelMarks: vehicle?.auctionReport?.panelMarks || {},
          },
        },
        isImportMode ? undefined : vehicle?.id,
        isImportMode ? undefined : vehicle?.createdAt
      );

      onSaved(
        isImportMode
          ? `Imported ${safeStockCode} into inventory at ¥${exactJpy.toLocaleString()}`
          : vehicle
            ? `Updated ${safeStockCode} (¥${exactJpy.toLocaleString()})`
            : `Added ${safeStockCode} to inventory at ¥${exactJpy.toLocaleString()}`
      );
      onClose();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Failed to save vehicle. Verify all required fields and permissions.'
      );
    } finally {
      setSaving(false);
    }
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (sheetPreviewOpen) {
          setSheetPreviewOpen(false);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, sheetPreviewOpen]);

  const modalTitle =
    isImportMode && vehicle
      ? `Import Auction Lot — ${vehicle.stockCode}`
      : vehicle
        ? `Edit Vehicle — ${vehicle.stockCode}`
        : 'Add Vehicle to Inventory';

  const { resolvedUrl: resolvedSheetUrl, loading: loadingSheetPreview } =
    useResolvedMediaUrl(auctionSheetUrl);
  const sheetIsPdf =
    isPdfAsset(auctionSheetUrl, auctionSheetName) ||
    resolvedSheetUrl.startsWith('data:application/pdf') ||
    resolvedSheetUrl.startsWith('blob:');

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/55 backdrop-blur-[2px] p-3 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={modalTitle}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-4xl max-h-[92vh] bg-white border border-[#E2E8F0] rounded-xl shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Modal Header */}
        <div className="flex items-start justify-between gap-4 px-5 sm:px-6 py-4 border-b border-[#E2E8F0] bg-[#F8FAFC] shrink-0">
          <div>
            <h2 className="text-[18px] font-bold text-[#0F172A] tracking-tight">{modalTitle}</h2>
            <p className="text-[12.5px] text-[#64748B] mt-0.5">
              Update vehicle specifications, status, fixed JPY (¥) price, photos, and Japanese auction sheet
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 rounded-lg text-[#64748B] hover:text-[#0F172A] hover:bg-[#E2E8F0]/60 cursor-pointer transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Form Body */}
        <div className="flex-1 overflow-y-auto px-5 sm:px-6 py-5">
          <form id="vehicle-editor-form" onSubmit={handleSubmit} className="space-y-6">
            {/* 1. Core Specs & Fixed JPY Pricing */}
            <section className="space-y-4">
              <h3 className="text-[16px] font-semibold text-[#111827] border-b border-[#E5E7EB] pb-2">
                1. Identification &amp; Pricing
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-[12px] font-medium text-[#6B7280] mb-1">
                    Listing Type *
                  </label>
                  <select
                    value={listingType}
                    onChange={(e) => setListingType(e.target.value as ListingType)}
                    className="auzio-input"
                  >
                    <option value="auzio_stock">Auzio Physical Stock</option>
                    <option value="auction_listing">Auction Listing (Estimate)</option>
                    <option value="partner_stock">Partner / Dealer Stock</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[12px] font-medium text-[#6B7280] mb-1">
                    Stock Code *
                  </label>
                  <input
                    type="text"
                    value={stockCode}
                    onChange={(e) => setStockCode(e.target.value.toUpperCase())}
                    className="auzio-input tabular-nums"
                  />
                  <FieldError error={fieldErrors.stockCode} />
                </div>
                <div>
                  <label className="block text-[12px] font-medium text-[#6B7280] mb-1">
                    Status
                  </label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as VehicleStatus)}
                    className="auzio-input"
                  >
                    <option value="available">Available</option>
                    <option value="reserved">Reserved</option>
                    <option value="sold">Sold</option>
                    <option value="archived">Archived</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[12px] font-medium text-[#6B7280] mb-1">Make *</label>
                  <input
                    type="text"
                    value={make}
                    onChange={(e) => setMake(e.target.value)}
                    className="auzio-input"
                  />
                  <FieldError error={fieldErrors.make} />
                </div>
                <div>
                  <label className="block text-[12px] font-medium text-[#6B7280] mb-1">Model *</label>
                  <input
                    type="text"
                    value={model}
                    onChange={(e) => setModel(e.target.value)}
                    placeholder="Prius / Vezel / Land Cruiser"
                    className="auzio-input"
                  />
                  <FieldError error={fieldErrors.model} />
                </div>
                <div>
                  <label className="block text-[12px] font-medium text-[#6B7280] mb-1">
                    Trim / Package
                  </label>
                  <input
                    type="text"
                    value={trim}
                    onChange={(e) => setTrim(e.target.value)}
                    placeholder="S Touring / TX-L"
                    className="auzio-input"
                  />
                </div>

                <div>
                  <label className="block text-[12px] font-medium text-[#6B7280] mb-1">
                    Chassis / VIN *
                  </label>
                  <input
                    type="text"
                    value={chassisCode}
                    onChange={(e) => setChassisCode(e.target.value.toUpperCase())}
                    placeholder="ZVW50-6048219"
                    className="auzio-input tabular-nums"
                  />
                  <FieldError error={fieldErrors.chassisCode} />
                </div>
                <div>
                  <label className="block text-[12px] font-medium text-[#6B7280] mb-1">
                    {listingType === 'auction_listing'
                      ? 'Estimated Auction Price (JPY ¥) *'
                      : 'Selling Price (JPY ¥) *'}
                  </label>
                  <div className="flex items-stretch rounded-lg border border-[#CBD5E1] bg-white overflow-hidden focus-within:border-[#0B1426]">
                    <span className="inline-flex items-center px-2.5 bg-[#F1F5F9] border-r border-[#CBD5E1] text-[12px] font-bold text-[#0B1426] shrink-0">
                      ¥ JPY
                    </span>
                    <input
                      type="number"
                      min={0}
                      step="1"
                      inputMode="numeric"
                      value={fobPriceJpyInput}
                      onChange={(e) => setFobPriceJpyInput(e.target.value)}
                      placeholder="1936803"
                      className="w-full h-10 px-3 text-[13.5px] bg-white tabular-nums font-semibold text-[#0F172A] focus:outline-none"
                    />
                  </div>
                  {parsedFobPriceJpy > 0 && (
                    <p className="mt-1 text-[11px] font-medium text-[#64748B] tabular-nums">
                      Saved verbatim as ¥{parsedFobPriceJpy.toLocaleString()} (fixed JPY)
                    </p>
                  )}
                  <FieldError error={fieldErrors.fobPriceJpy} />
                </div>
                <div>
                  <label className="block text-[12px] font-medium text-[#6B7280] mb-1">
                    Input Currency
                  </label>
                  <div className="auzio-input bg-[#F8FAFC] flex items-center justify-between font-semibold text-[#0B1426]">
                    <span>JPY (¥) — Japanese Yen</span>
                    <span className="rounded bg-[#0B1426] px-1.5 py-0.5 text-[10px] font-bold text-white uppercase">
                      Locked
                    </span>
                  </div>
                </div>
              </div>

              {/* Specs Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                <div>
                  <label className="block text-[12px] font-medium text-[#6B7280] mb-1">Year *</label>
                  <input
                    type="number"
                    value={year}
                    onChange={(e) => setYear(Number(e.target.value))}
                    className="auzio-input tabular-nums"
                  />
                  <FieldError error={fieldErrors.year} />
                </div>
                <div>
                  <label className="block text-[12px] font-medium text-[#6B7280] mb-1">Mileage (km)</label>
                  <input
                    type="number"
                    min={0}
                    step="1"
                    value={mileageKm}
                    onChange={(e) => setMileageKm(Number(e.target.value))}
                    className="auzio-input tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[12px] font-medium text-[#6B7280] mb-1">Engine (cc)</label>
                  <input
                    type="number"
                    min={500}
                    step="1"
                    value={engineCc}
                    onChange={(e) => setEngineCc(Number(e.target.value))}
                    className="auzio-input tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[12px] font-medium text-[#6B7280] mb-1">Volume (m³)</label>
                  <input
                    type="number"
                    step="0.1"
                    min={5}
                    value={volumeM3}
                    onChange={(e) => setVolumeM3(Number(e.target.value))}
                    className="auzio-input tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[12px] font-medium text-[#6B7280] mb-1">Fuel</label>
                  <select value={fuelType} onChange={(e) => setFuelType(e.target.value as FuelType)} className="auzio-input">
                    <option value="Hybrid">Hybrid</option>
                    <option value="Petrol">Petrol</option>
                    <option value="Diesel">Diesel</option>
                    <option value="Electric">Electric</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[12px] font-medium text-[#6B7280] mb-1">Transmission</label>
                  <select value={transmission} onChange={(e) => setTransmission(e.target.value as TransmissionType)} className="auzio-input">
                    <option value="Automatic">Automatic</option>
                    <option value="CVT">CVT</option>
                    <option value="Manual">Manual</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[12px] font-medium text-[#6B7280] mb-1">Drivetrain</label>
                  <select value={drivetrain} onChange={(e) => setDrivetrain(e.target.value as DrivetrainType)} className="auzio-input">
                    <option value="2WD">2WD</option>
                    <option value="4WD">4WD</option>
                    <option value="AWD">AWD</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[12px] font-medium text-[#6B7280] mb-1">Steering</label>
                  <select value={steering} onChange={(e) => setSteering(e.target.value as SteeringType)} className="auzio-input">
                    <option value="RHD">RHD (UK Ready)</option>
                    <option value="LHD">LHD</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[12px] font-medium text-[#6B7280] mb-1">Body Type</label>
                  <select value={bodyType} onChange={(e) => setBodyType(e.target.value as BodyType)} className="auzio-input">
                    <option value="SUV">SUV</option>
                    <option value="Hatchback">Hatchback</option>
                    <option value="Sedan">Sedan</option>
                    <option value="Van">Van / MPV</option>
                    <option value="Wagon">Wagon</option>
                    <option value="Pickup">Pickup</option>
                    <option value="Coupe">Coupe</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[12px] font-medium text-[#6B7280] mb-1">Japan Port</label>
                  <select value={originPort} onChange={(e) => setOriginPort(e.target.value as OriginPort)} className="auzio-input">
                    <option value="Yokohama">Yokohama</option>
                    <option value="Nagoya">Nagoya</option>
                    <option value="Kobe">Kobe</option>
                    <option value="Osaka">Osaka</option>
                    <option value="Hakata">Hakata</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[12px] font-medium text-[#6B7280] mb-1">Color</label>
                  <input type="text" value={exteriorColor} onChange={(e) => setExteriorColor(e.target.value)} className="auzio-input" />
                </div>
                <div>
                  <label className="block text-[12px] font-medium text-[#6B7280] mb-1">Auction Date</label>
                  <input type="date" value={auctionDate} onChange={(e) => setAuctionDate(e.target.value)} className="auzio-input" />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-6 pt-1">
                <label className="inline-flex items-center gap-2 text-[14px] font-medium text-[#111827] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showOnWebsite}
                    onChange={(e) => setShowOnWebsite(e.target.checked)}
                    className="h-4 w-4 rounded accent-[#C8102E]"
                  />
                  Show on public website
                </label>
                <label className="inline-flex items-center gap-2 text-[14px] font-medium text-[#111827] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={featured}
                    onChange={(e) => setFeatured(e.target.checked)}
                    className="h-4 w-4 rounded accent-[#C8102E]"
                  />
                  Feature on homepage
                </label>
              </div>
            </section>

            {/* 2. Photos & Auction Sheet */}
            <section className="space-y-3">
              <div className="flex items-center justify-between border-b border-[#E5E7EB] pb-2">
                <h3 className="text-[16px] font-semibold text-[#111827]">
                  2. Vehicle Photos ({images.length}/{MAX_VEHICLE_PHOTOS}) &amp; Auction Sheet
                </h3>
                <label className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[#C8102E] hover:underline cursor-pointer">
                  {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                  {uploading && uploadProgressText ? uploadProgressText : 'Upload Photos'}
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    disabled={uploading || images.length >= MAX_VEHICLE_PHOTOS}
                    onChange={(e) => {
                      const files = e.target.files;
                      void handleFileUpload(files).finally(() => {
                        e.target.value = '';
                      });
                    }}
                    className="hidden"
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                {images.map((src, idx) => (
                  <div
                    key={`${src.slice(0, 28)}-${idx}`}
                    className="relative aspect-[4/3] rounded-lg overflow-hidden border border-[#E5E7EB] bg-[#F7F8FA]"
                  >
                    <VehicleImage src={src} alt={`Vehicle ${idx + 1}`} className="h-full w-full object-cover" />
                    <button
                      type="button"
                      onClick={() => setImages((prev) => prev.filter((_, i) => i !== idx))}
                      className="absolute top-1.5 right-1.5 flex h-6 w-6 items-center justify-center rounded-md bg-[#0B1B33]/80 text-white hover:bg-[#DC2626] cursor-pointer"
                      aria-label="Remove photo"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
                {images.length < MAX_VEHICLE_PHOTOS && (
                  <label className="aspect-[4/3] rounded-lg border border-dashed border-[#D1D5DB] bg-[#F7F8FA] hover:bg-[#F3F4F6] flex flex-col items-center justify-center text-[#6B7280] text-[12px] cursor-pointer">
                    <ImagePlus className="h-5 w-5 mb-1" />
                    <span>{uploading ? 'Uploading...' : 'Add Photos'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      disabled={uploading || images.length >= MAX_VEHICLE_PHOTOS}
                      onChange={(e) => {
                        const files = e.target.files;
                        void handleFileUpload(files).finally(() => {
                          e.target.value = '';
                        });
                      }}
                      className="hidden"
                    />
                  </label>
                )}
              </div>
              <FieldError error={fieldErrors.images} />

              <div className="flex gap-2">
                <input
                  type="url"
                  value={imageUrlInput}
                  onChange={(e) => setImageUrlInput(e.target.value)}
                  placeholder="Or paste an image URL..."
                  className="auzio-input flex-1"
                />
                <button type="button" onClick={handleAddUrl} className="auzio-btn-secondary">
                  <Plus className="h-4 w-4" /> Add URL
                </button>
              </div>

              {/* Japanese Auction Sheet Upload */}
              <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="h-9 w-9 rounded-lg bg-white border border-[#E2E8F0] flex items-center justify-center shrink-0">
                      <FileText className="h-4 w-4 text-[#0F172A]" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-[14px] font-semibold text-[#0F172A]">Japanese Auction Sheet</p>
                      <p className="text-[12px] text-[#64748B]">
                        {auctionSheetUrl
                          ? 'Original auction sheet attached — saved with this vehicle'
                          : 'Upload original auction sheet scan (JPG, PNG, or PDF)'}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      ref={sheetInputRef}
                      type="file"
                      accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf"
                      disabled={uploadingSheet}
                      onChange={(e) => {
                        const selected = e.target.files?.[0] || null;
                        e.target.value = '';
                        void handleAuctionSheetUpload(selected);
                      }}
                      className="hidden"
                    />
                    <button
                      type="button"
                      disabled={uploadingSheet}
                      onClick={() => sheetInputRef.current?.click()}
                      className="auzio-btn-secondary cursor-pointer"
                    >
                      {uploadingSheet ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Upload className="h-4 w-4" />
                      )}
                      {uploadingSheet
                        ? `Uploading${sheetProgressPct > 0 ? ` (${sheetProgressPct}%)` : '...'}`
                        : auctionSheetUrl
                          ? 'Replace Sheet'
                          : 'Upload Sheet'}
                    </button>
                  </div>
                </div>

                {sheetError && (
                  <div className="rounded-lg border border-[#DC2626]/30 bg-[#FEF2F2] px-3 py-2 text-[12.5px] text-[#DC2626]">
                    {sheetError}
                  </div>
                )}

                {auctionSheetUrl && (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#CBD5E1] bg-white px-3 py-2.5">
                    <div className="flex items-center gap-3 min-w-0">
                      {sheetIsPdf ? (
                        <div className="h-11 w-11 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-[#DC2626] flex flex-col items-center justify-center shrink-0">
                          <FileText className="h-4 w-4" />
                          <span className="text-[9px] font-bold uppercase tracking-wider">PDF</span>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setSheetPreviewOpen(true)}
                          className="h-11 w-14 rounded-lg overflow-hidden border border-[#E2E8F0] bg-[#F8FAFC] shrink-0 cursor-pointer hover:opacity-90"
                          title="Preview auction sheet"
                        >
                          {resolvedSheetUrl ? (
                            <img
                              src={resolvedSheetUrl}
                              alt="Auction sheet preview"
                              referrerPolicy="no-referrer"
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <div className="h-full w-full flex items-center justify-center bg-[#F8FAFC]">
                              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#64748B]" />
                            </div>
                          )}
                        </button>
                      )}
                      <div className="min-w-0">
                        <p className="text-[13px] font-semibold text-[#0F172A] truncate max-w-[260px] sm:max-w-[360px]">
                          {auctionSheetName || 'Japanese Auction Sheet'}
                        </p>
                        <p className="text-[11.5px] font-medium text-[#16A34A]">
                          Ready to save
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => setSheetPreviewOpen(true)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-white px-2.5 py-1.5 text-[12px] font-semibold text-[#334155] hover:bg-[#F8FAFC] cursor-pointer"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        View
                      </button>
                      <button
                        type="button"
                        onClick={handleRemoveAuctionSheet}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-2.5 py-1.5 text-[12px] font-semibold text-[#DC2626] hover:bg-[#FEE2E2] cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Remove
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </section>

            {/* 3. Auction Grade & Condition (Essentials Only) */}
            <section className="space-y-4">
              <h3 className="text-[16px] font-semibold text-[#111827] border-b border-[#E5E7EB] pb-2">
                3. Auction Grade &amp; Condition
              </h3>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                <div>
                  <label className="block text-[12px] text-[#6B7280] mb-1">Ext Grade</label>
                  <select value={exteriorGrade} onChange={(e) => setExteriorGrade(e.target.value)} className="auzio-input">
                    <option value="S">S</option>
                    <option value="5">5</option>
                    <option value="4.5">4.5</option>
                    <option value="4">4</option>
                    <option value="3.5">3.5</option>
                    <option value="3">3</option>
                    <option value="R">R</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[12px] text-[#6B7280] mb-1">Int Grade</label>
                  <select value={interiorGrade} onChange={(e) => setInteriorGrade(e.target.value)} className="auzio-input">
                    <option value="A">A</option>
                    <option value="B">B</option>
                    <option value="C">C</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[12px] text-[#6B7280] mb-1">Auction House</label>
                  <input type="text" value={auctionHouse} onChange={(e) => setAuctionHouse(e.target.value)} placeholder="USS Tokyo" className="auzio-input" />
                </div>
                <div>
                  <label className="block text-[12px] text-[#6B7280] mb-1">Lot No.</label>
                  <input type="text" value={lotNumber} onChange={(e) => setLotNumber(e.target.value)} placeholder="45210" className="auzio-input tabular-nums" />
                </div>
                <div>
                  <label className="block text-[12px] text-[#6B7280] mb-1">Inspect Date</label>
                  <input type="date" value={inspectionDate} onChange={(e) => setInspectionDate(e.target.value)} className="auzio-input" />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-[12px] font-medium text-[#6B7280] mb-1">Inspector Notes</label>
                  <textarea
                    rows={3}
                    maxLength={600}
                    value={inspectorNotes}
                    onChange={(e) => setInspectorNotes(e.target.value)}
                    className="w-full rounded-lg border border-[#E5E7EB] p-3 text-[14px] text-[#111827] focus:border-[#0B1B33] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[12px] font-medium text-[#6B7280] mb-1">Equipment (one per line)</label>
                  <textarea
                    rows={3}
                    value={featuresText}
                    onChange={(e) => setFeaturesText(e.target.value)}
                    placeholder="Smart Key&#10;360 Camera&#10;Apple CarPlay"
                    className="w-full rounded-lg border border-[#E5E7EB] p-3 text-[14px] text-[#111827] focus:border-[#0B1B33] focus:outline-none"
                  />
                </div>
              </div>
            </section>

            {error && (
              <div className="rounded-lg border border-[#DC2626]/30 bg-[#DC2626]/5 px-4 py-3 text-[14px] text-[#DC2626]">
                {error}
              </div>
            )}
          </form>
        </div>

        {/* Sticky Footer */}
        <div className="flex items-center justify-end gap-2.5 px-5 sm:px-6 py-3.5 border-t border-[#E2E8F0] bg-[#F8FAFC] shrink-0">
          <button type="button" onClick={onClose} className="auzio-btn-secondary">
            Cancel
          </button>
          <button
            type="submit"
            form="vehicle-editor-form"
            disabled={saving || uploading || uploadingSheet}
            className="auzio-btn-primary"
          >
            {saving && <Loader2 className="h-4 w-4 animate-spin" />}
            {isImportMode
              ? 'Import to Inventory'
              : vehicle
                ? 'Save Changes'
                : 'Add Vehicle'}
          </button>
        </div>
      </div>

      {/* Inline Auction Sheet Lightbox Preview */}
      {sheetPreviewOpen && auctionSheetUrl && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-[#0F172A]/75 p-4"
          onClick={(e) => {
            e.stopPropagation();
            setSheetPreviewOpen(false);
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-3xl max-h-[88vh] bg-white rounded-xl border border-[#E2E8F0] shadow-2xl flex flex-col overflow-hidden"
          >
            <div className="flex items-center justify-between px-4 py-3 border-b border-[#E2E8F0] bg-[#F8FAFC]">
              <div className="flex items-center gap-2 min-w-0">
                <FileText className="h-4 w-4 text-[#0F172A] shrink-0" />
                <span className="text-[14px] font-semibold text-[#0F172A] truncate">
                  {auctionSheetName || 'Japanese Auction Sheet'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setSheetPreviewOpen(false)}
                className="p-1.5 rounded-lg text-[#64748B] hover:text-[#0F172A] hover:bg-[#E2E8F0]/60 cursor-pointer"
                aria-label="Close preview"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 overflow-auto bg-[#F1F5F9] p-4 flex items-center justify-center">
              {loadingSheetPreview || !resolvedSheetUrl ? (
                <div className="py-12 flex items-center gap-2 text-[13px] text-[#475569]">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Loading auction sheet...
                </div>
              ) : sheetIsPdf ? (
                <iframe
                  src={resolvedSheetUrl}
                  title={auctionSheetName || 'Auction Sheet PDF'}
                  className="w-full h-[70vh] rounded-lg border border-[#CBD5E1] bg-white"
                />
              ) : (
                <img
                  src={resolvedSheetUrl}
                  alt={auctionSheetName || 'Japanese Auction Sheet'}
                  referrerPolicy="no-referrer"
                  className="max-w-full max-h-[74vh] object-contain rounded-lg border border-[#CBD5E1] bg-white"
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
