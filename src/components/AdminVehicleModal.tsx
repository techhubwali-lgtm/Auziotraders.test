import { FileText, ImagePlus, Loader2, Lock, Plus, Trash2, Upload, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { compressVehicleImage } from '../lib/imageCompressor';
import { uploadFileAsset } from '../lib/firebase';
import { saveVehicle } from '../services/firestoreService';
import {
  generateNextStockCode,
  saveVehicleInternalCost,
} from '../services/enterpriseService';
import { FieldError } from './ui/DesignSystem';
import { isValidChassisCode, isValidYear } from '../utils/formatters';
import type {
  BodyPanelKey,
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
  existingInternalCost?: VehicleInternalCost | null;
  canManageCost?: boolean;
  jpyRate?: number;
  actorRole?: UserRole;
  actorName?: string;
  isImportMode?: boolean;
  onClose: () => void;
  onSaved: (message: string) => void;
}

const EDITABLE_PANELS: { key: BodyPanelKey; label: string }[] = [
  { key: 'frontBumper', label: 'Front Bumper' },
  { key: 'hood', label: 'Bonnet / Hood' },
  { key: 'frontLeftDoor', label: 'Front Left Door' },
  { key: 'rearLeftDoor', label: 'Rear Left Door' },
  { key: 'frontRightDoor', label: 'Front Right Door' },
  { key: 'rearRightDoor', label: 'Rear Right Door' },
  { key: 'rearBumper', label: 'Rear Bumper' },
];

const MARK_OPTIONS = ['', 'A1', 'A2', 'U1', 'U2', 'W1', 'W2', 'XX', 'S1'];

export function AdminVehicleModal({
  vehicle,
  existingVehicles = [],
  existingInternalCost = null,
  canManageCost = false,
  jpyRate = 152,
  actorRole = 'manager',
  actorName = 'Staff',
  isImportMode = false,
  onClose,
  onSaved,
}: AdminVehicleModalProps) {
  const safeJpyRate = jpyRate > 0 ? jpyRate : 152;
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
  const [fobPriceJpy, setFobPriceJpy] = useState(
    Math.round((vehicle?.fobPriceUsd || 12000) * safeJpyRate)
  );
  const [status, setStatus] = useState<VehicleStatus>(vehicle?.status || 'available');
  const [showOnWebsite, setShowOnWebsite] = useState(vehicle?.showOnWebsite !== false);
  const [featured, setFeatured] = useState(Boolean(vehicle?.featured));

  // Private cost price in JPY ¥ (Owner / Admin / Manager / Finance only)
  const [costPriceJpy, setCostPriceJpy] = useState<number>(
    Math.round((existingInternalCost?.costPriceUsd ?? vehicle?.costPriceUsd ?? 0) * safeJpyRate)
  );
  const [auctionFeeJpy, setAuctionFeeJpy] = useState<number>(
    Math.round((existingInternalCost?.auctionFeeUsd ?? 0) * safeJpyRate)
  );
  const [inlandTransportJpy, setInlandTransportJpy] = useState<number>(
    Math.round((existingInternalCost?.inlandTransportUsd ?? 0) * safeJpyRate)
  );
  const [supplierName, setSupplierName] = useState<string>(
    existingInternalCost?.supplierName || ''
  );

  const [images, setImages] = useState<string[]>(
    vehicle?.images?.length ? vehicle.images : []
  );
  const [auctionSheetUrl, setAuctionSheetUrl] = useState<string>(
    vehicle?.auctionSheetUrl || vehicle?.auctionSourceMeta?.auctionSheetUrl || ''
  );
  const [imageUrlInput, setImageUrlInput] = useState('');
  const [featuresText, setFeaturesText] = useState(
    vehicle?.features?.join('\n') || ''
  );

  // Auction Report fields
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
  const [panelMarks, setPanelMarks] = useState<Partial<Record<BodyPanelKey, string>>>(
    vehicle?.auctionReport?.panelMarks || {}
  );

  const [uploading, setUploading] = useState(false);
  const [uploadingSheet, setUploadingSheet] = useState(false);
  const [saving, setSaving] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState('');

  const handleFileUpload = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setError('');
    setUploading(true);
    try {
      const remaining = Math.max(0, 10 - images.length);
      const batch = Array.from(files).slice(0, remaining);
      const uploaded: string[] = [];
      for (const file of batch) {
        try {
          const asset = await uploadFileAsset('vehicles/photos', file);
          uploaded.push(asset.url);
        } catch {
          const compressed = await compressVehicleImage(file);
          uploaded.push(compressed);
        }
      }
      setImages((prev) => [...prev, ...uploaded].slice(0, 10));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to upload vehicle photo.');
    } finally {
      setUploading(false);
    }
  };

  const handleAuctionSheetUpload = async (file: File | null) => {
    if (!file) return;
    setError('');
    setUploadingSheet(true);
    try {
      const asset = await uploadFileAsset('vehicles/auction-sheets', file);
      setAuctionSheetUrl(asset.url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to upload auction sheet.');
    } finally {
      setUploadingSheet(false);
    }
  };

  const handleAddUrl = () => {
    const cleaned = imageUrlInput.trim();
    if (!cleaned) return;
    if (images.length >= 10) {
      setError('Maximum 10 photos allowed per vehicle.');
      return;
    }
    setImages((prev) => [...prev, cleaned]);
    setImageUrlInput('');
  };

  const handlePanelChange = (key: BodyPanelKey, val: string) => {
    setPanelMarks((prev) => {
      const next = { ...prev };
      if (!val) delete next[key];
      else next[key] = val;
      return next;
    });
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
    if (!Number.isFinite(Number(fobPriceJpy)) || Number(fobPriceJpy) < 50000) {
      errs.fobPriceUsd = 'Selling price must be at least ¥50,000 JPY.';
    }
    if (canManageCost && costPriceJpy < 0) {
      errs.costPriceUsd = 'Cost price cannot be negative.';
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

    const inlineBytes =
      images.reduce((sum, img) => sum + (img.startsWith('data:') ? img.length : 0), 0) +
      (auctionSheetUrl.startsWith('data:') ? auctionSheetUrl.length : 0);
    if (inlineBytes > 820_000) {
      setError(
        'Combined uploaded photos exceed database document size limit. Please remove a few photos or use external image URLs.'
      );
      return;
    }

    setSaving(true);
    try {
      const safeStockCode = stockCode
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9-]/g, '')
        .slice(0, 32);

      const savedId = await saveVehicle(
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
          fobPriceUsd: Math.round(Number(fobPriceJpy) / safeJpyRate),
          sellingCurrency: 'JPY' as CurrencyCode,
          showOnWebsite,
          auctionSheetUrl,
          status,
          featured,
          archived: status === 'archived',
          images: images.slice(0, 10),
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
            panelMarks,
          },
        },
        isImportMode ? undefined : vehicle?.id,
        isImportMode ? undefined : vehicle?.createdAt
      );

      if (canManageCost) {
        await saveVehicleInternalCost(
          savedId,
          {
            costPriceUsd: Math.round((Number(costPriceJpy) || 0) / safeJpyRate),
            costCurrency: 'JPY',
            auctionFeeUsd: Math.round((Number(auctionFeeJpy) || 0) / safeJpyRate),
            inlandTransportUsd: Math.round((Number(inlandTransportJpy) || 0) / safeJpyRate),
            repairCostUsd: existingInternalCost?.repairCostUsd || 0,
            supplierName: supplierName.trim(),
          },
          actorRole,
          actorName
        );
      }

      onSaved(
        isImportMode
          ? `Imported ${safeStockCode} into inventory`
          : vehicle
            ? `Updated ${safeStockCode}`
            : `Added ${safeStockCode} to inventory`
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

  const estMarginJpy = canManageCost
    ? Math.round(
        Number(fobPriceJpy || 0) -
          (Number(costPriceJpy || 0) + Number(auctionFeeJpy || 0) + Number(inlandTransportJpy || 0))
      )
    : 0;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const modalTitle =
    isImportMode && vehicle
      ? `Import Auction Lot — ${vehicle.stockCode}`
      : vehicle
        ? `Edit Vehicle — ${vehicle.stockCode}`
        : 'Add Vehicle to Inventory';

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
              Update vehicle specifications, status, JPY pricing, photos, and auction inspection sheet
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
        {/* 1. Core Specs & Pricing */}
        <section className="space-y-4">
          <h3 className="text-[16px] font-semibold text-[#111827] border-b border-[#E5E7EB] pb-2">
            1. Identification & Pricing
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
                  value={fobPriceJpy}
                  onChange={(e) => setFobPriceJpy(Number(e.target.value))}
                  placeholder="1850000"
                  className="w-full h-10 px-3 text-[13.5px] bg-white tabular-nums font-semibold text-[#0F172A] focus:outline-none"
                />
              </div>
              {fobPriceJpy > 0 && (
                <p className="mt-1 text-[11px] font-medium text-[#64748B] tabular-nums">
                  ¥{Math.round(fobPriceJpy).toLocaleString()}
                </p>
              )}
              <FieldError error={fieldErrors.fobPriceUsd} />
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

          {/* Private Cost Block — strictly restricted to Manager / Owner / Finance */}
          {canManageCost && (
            <div className="rounded-xl border border-[#D97706]/30 bg-[#D97706]/5 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-[12px] font-semibold text-[#111827]">
                  <Lock className="h-3.5 w-3.5 text-[#D97706]" />
                  Internal Cost &amp; Acquisition (JPY ¥ — Management / Admin / Super Admin Only)
                </div>
                {costPriceJpy > 0 && (
                  <span
                    className={`text-[12px] font-semibold tabular-nums ${
                      estMarginJpy >= 0 ? 'text-[#16A34A]' : 'text-[#DC2626]'
                    }`}
                  >
                    Est. Margin: ¥{estMarginJpy.toLocaleString()}
                  </span>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-[12px] text-[#6B7280] mb-1">Cost Price (JPY ¥)</label>
                  <div className="flex items-stretch rounded-lg border border-[#CBD5E1] bg-white overflow-hidden">
                    <span className="inline-flex items-center px-2 bg-[#F1F5F9] border-r border-[#CBD5E1] text-[11px] font-bold text-[#0B1426]">
                      ¥
                    </span>
                    <input
                      type="number"
                      min={0}
                      step="1"
                      value={costPriceJpy}
                      onChange={(e) => setCostPriceJpy(Number(e.target.value))}
                      className="w-full h-10 px-2.5 text-[13px] bg-white tabular-nums focus:outline-none"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-[12px] text-[#6B7280] mb-1">Auction Fee (JPY ¥)</label>
                  <div className="flex items-stretch rounded-lg border border-[#CBD5E1] bg-white overflow-hidden">
                    <span className="inline-flex items-center px-2 bg-[#F1F5F9] border-r border-[#CBD5E1] text-[11px] font-bold text-[#0B1426]">
                      ¥
                    </span>
                    <input
                      type="number"
                      min={0}
                      step="1"
                      value={auctionFeeJpy}
                      onChange={(e) => setAuctionFeeJpy(Number(e.target.value))}
                      className="w-full h-10 px-2.5 text-[13px] bg-white tabular-nums focus:outline-none"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-[12px] text-[#6B7280] mb-1">Inland Transport (JPY ¥)</label>
                  <div className="flex items-stretch rounded-lg border border-[#CBD5E1] bg-white overflow-hidden">
                    <span className="inline-flex items-center px-2 bg-[#F1F5F9] border-r border-[#CBD5E1] text-[11px] font-bold text-[#0B1426]">
                      ¥
                    </span>
                    <input
                      type="number"
                      min={0}
                      step="1"
                      value={inlandTransportJpy}
                      onChange={(e) => setInlandTransportJpy(Number(e.target.value))}
                      className="w-full h-10 px-2.5 text-[13px] bg-white tabular-nums focus:outline-none"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-[12px] text-[#6B7280] mb-1">Supplier / Yard</label>
                  <input
                    type="text"
                    value={supplierName}
                    onChange={(e) => setSupplierName(e.target.value)}
                    placeholder="USS / Partner"
                    className="auzio-input"
                  />
                </div>
              </div>
            </div>
          )}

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
              2. Vehicle Photos ({images.length}/10) & Auction Sheet
            </h3>
            <label className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[#C8102E] hover:underline cursor-pointer">
              {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
              Upload Photos
              <input
                type="file"
                accept="image/*"
                multiple
                disabled={uploading || images.length >= 10}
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
                <img src={src} alt={`Vehicle ${idx + 1}`} referrerPolicy="no-referrer" className="h-full w-full object-cover" />
                <button
                  type="button"
                  onClick={() => setImages((prev) => prev.filter((_, i) => i !== idx))}
                  className="absolute top-1.5 right-1.5 flex h-6 w-6 items-center justify-center rounded-md bg-[#0B1B33]/80 text-white hover:bg-[#DC2626]"
                  aria-label="Remove photo"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
            {images.length < 10 && (
              <label className="aspect-[4/3] rounded-lg border border-dashed border-[#D1D5DB] bg-[#F7F8FA] hover:bg-[#F3F4F6] flex flex-col items-center justify-center text-[#6B7280] text-[12px] cursor-pointer">
                <ImagePlus className="h-5 w-5 mb-1" />
                <span>Add Photo</span>
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  disabled={uploading || images.length >= 10}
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

          {/* Auction Sheet Upload */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#E5E7EB] bg-[#F7F8FA] px-4 py-3">
            <div className="flex items-center gap-2.5">
              <FileText className="h-4 w-4 text-[#0B1B33]" />
              <div>
                <p className="text-[14px] font-medium text-[#111827]">Japanese Auction Sheet</p>
                <p className="text-[12px] text-[#6B7280]">
                  {auctionSheetUrl ? 'Auction sheet attached' : 'Upload original auction sheet scan (JPG, PNG, PDF)'}
                </p>
              </div>
            </div>
            <label className="auzio-btn-secondary cursor-pointer">
              {uploadingSheet ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
              {auctionSheetUrl ? 'Replace Sheet' : 'Upload Sheet'}
              <input
                type="file"
                accept="image/*,application/pdf"
                disabled={uploadingSheet}
                onChange={(e) => {
                  const selected = e.target.files?.[0] || null;
                  e.target.value = '';
                  void handleAuctionSheetUpload(selected);
                }}
                className="hidden"
              />
            </label>
          </div>
        </section>

        {/* 3. Auction Condition & Notes */}
        <section className="space-y-4">
          <h3 className="text-[16px] font-semibold text-[#111827] border-b border-[#E5E7EB] pb-2">
            3. Auction Grade & Condition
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

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {EDITABLE_PANELS.map((panel) => (
              <div key={panel.key}>
                <label className="block text-[12px] text-[#6B7280] mb-1">{panel.label}</label>
                <select
                  value={panelMarks[panel.key] || ''}
                  onChange={(e) => handlePanelChange(panel.key, e.target.value)}
                  className="auzio-input"
                >
                  {MARK_OPTIONS.map((opt) => (
                    <option key={opt || 'clean'} value={opt}>
                      {opt || 'Clean'}
                    </option>
                  ))}
                </select>
              </div>
            ))}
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
    </div>
  );
}
