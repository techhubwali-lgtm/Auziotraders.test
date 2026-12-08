import {
  ArrowRight,
  Building2,
  CheckCircle2,
  Eye,
  EyeOff,
  ShieldAlert,
  User,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { OFFICIAL_LOGO_URL } from '../data/landingDefaults';
import { WORLD_COUNTRIES } from '../data/worldCountriesPorts';
import type { UserProfile } from '../types/portal';
import { isValidEmail, isValidIntlPhone } from '../utils/formatters';
import { useModalEscapeAndLock } from './ui/DesignSystem';

interface UniversalLoginModalProps {
  initialMode?: 'login' | 'signup';
  isAuthenticated: boolean;
  needsProfileCompletion: boolean;
  currentEmail: string;
  currentDisplayName: string;
  userProfile: UserProfile | null;
  authError: string;
  isSigningIn: boolean;
  onEmailSignUp: (input: {
    fullName: string;
    email: string;
    password: string;
  }) => Promise<void>;
  onEmailSignIn: (input: { email: string; password: string }) => Promise<void>;
  onResetPassword: (email: string) => Promise<boolean>;
  onGoogleSignIn: () => Promise<void>;
  onCompleteBuyerProfile: (input: {
    accountType: 'customer' | 'dealer';
    displayName: string;
    companyName: string;
    country: string;
    defaultPortId: string;
    phone: string;
    consigneeAddress: string;
  }) => Promise<void>;
  onClearError?: () => void;
  onClose: () => void;
}

export function UniversalLoginModal({
  initialMode = 'login',
  isAuthenticated,
  needsProfileCompletion,
  currentEmail,
  currentDisplayName,
  authError,
  isSigningIn,
  onEmailSignUp,
  onEmailSignIn,
  onResetPassword,
  onGoogleSignIn,
  onCompleteBuyerProfile,
  onClearError,
  onClose,
}: UniversalLoginModalProps) {
  const [authTab, setAuthTab] = useState<'login' | 'signup'>(initialMode);

  const [regName, setRegName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirmPassword, setRegConfirmPassword] = useState('');
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [showRegPassword, setShowRegPassword] = useState(false);
  const [showRegConfirm, setShowRegConfirm] = useState(false);

  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);
  const [resetSentMessage, setResetSentMessage] = useState('');

  const [localError, setLocalError] = useState('');

  // Buyer profile completion defaults to United Kingdom / Southampton
  const [accountType, setAccountType] = useState<'customer' | 'dealer'>('dealer');
  const [displayName, setDisplayName] = useState(currentDisplayName || '');
  const [companyName, setCompanyName] = useState('');
  const [countryCode, setCountryCode] = useState('GB');
  const [phone, setPhone] = useState('');
  const [consigneeAddress, setConsigneeAddress] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);

  useEffect(() => {
    setAuthTab(initialMode);
    setLocalError('');
    setResetSentMessage('');
  }, [initialMode]);

  useEffect(() => {
    if (currentDisplayName && !displayName) {
      setDisplayName(currentDisplayName);
    }
  }, [currentDisplayName, displayName]);

  const selectedCountry =
    WORLD_COUNTRIES.find((c) => c.code === countryCode) || WORLD_COUNTRIES[0];
  const [portId, setPortId] = useState(selectedCountry.ports[0]?.id || 'southampton-uk');

  const combinedError = localError || authError;
  const isSuspendedError = combinedError.toLowerCase().includes('suspended');

  const switchTab = (next: 'login' | 'signup') => {
    setAuthTab(next);
    setLocalError('');
    setResetSentMessage('');
    onClearError?.();
  };

  const handleCountryChange = (code: string) => {
    setCountryCode(code);
    const next = WORLD_COUNTRIES.find((c) => c.code === code) || WORLD_COUNTRIES[0];
    setPortId(next.ports[0]?.id || 'southampton-uk');
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError('');
    onClearError?.();

    const trimmedName = regName.trim();
    const trimmedEmail = regEmail.trim();

    if (trimmedName.length < 2) {
      setLocalError('Please enter your full name.');
      return;
    }
    if (!isValidEmail(trimmedEmail)) {
      setLocalError('Please enter a valid email address.');
      return;
    }
    if (regPassword.length < 8) {
      setLocalError('Password must be at least 8 characters long.');
      return;
    }
    if (regPassword !== regConfirmPassword) {
      setLocalError('Passwords do not match.');
      return;
    }
    if (!acceptedTerms) {
      setLocalError('Please accept the Terms & Conditions to register.');
      return;
    }

    await onEmailSignUp({
      fullName: trimmedName,
      email: trimmedEmail,
      password: regPassword,
    });
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError('');
    setResetSentMessage('');
    onClearError?.();

    const trimmedEmail = loginEmail.trim();
    if (!isValidEmail(trimmedEmail)) {
      setLocalError('Please enter a valid email address.');
      return;
    }
    if (!loginPassword) {
      setLocalError('Please enter your password.');
      return;
    }

    await onEmailSignIn({
      email: trimmedEmail,
      password: loginPassword,
    });
  };

  const handleForgotPassword = async () => {
    setLocalError('');
    setResetSentMessage('');
    onClearError?.();

    const trimmedEmail = loginEmail.trim();
    if (!isValidEmail(trimmedEmail)) {
      setLocalError('Enter your email above first, then click Forgot password.');
      return;
    }
    const ok = await onResetPassword(trimmedEmail);
    if (ok) {
      setResetSentMessage(`Password reset link sent to ${trimmedEmail}. Check your inbox.`);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError('');
    if (displayName.trim().length < 2) {
      setLocalError('Please enter your full name.');
      return;
    }
    if (!isValidIntlPhone(phone)) {
      setLocalError('Please enter a valid phone/WhatsApp number with country code (e.g. +44 7700 900000).');
      return;
    }
    setSavingProfile(true);
    try {
      await onCompleteBuyerProfile({
        accountType,
        displayName: displayName.trim(),
        companyName:
          companyName.trim() ||
          (accountType === 'dealer' ? 'UK Motor Dealer' : 'Individual Buyer'),
        country: selectedCountry.name,
        defaultPortId: portId,
        phone: phone.trim(),
        consigneeAddress: consigneeAddress.trim(),
      });
      onClose();
    } catch (err) {
      setLocalError(
        err instanceof Error
          ? err.message
          : 'Unable to save your buyer profile right now. Please sign in and try again.'
      );
    } finally {
      setSavingProfile(false);
    }
  };

  useModalEscapeAndLock(true, onClose);

  return (
    <div
      className="fixed inset-0 z-[100] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="universal-login-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="auzio-modal-in relative bg-white rounded-2xl max-w-md w-full max-h-[90vh] flex flex-col border border-slate-200 shadow-2xl overflow-hidden">
        <div className="shrink-0 px-6 py-4 flex items-center justify-between border-b border-[#E5E7EB] bg-[#0B1B33] text-white">
          <span className="h-9 px-2 rounded-md bg-white flex items-center justify-center">
            <img
              src={OFFICIAL_LOGO_URL}
              alt="Auzio Traders"
              className="h-7 w-auto object-contain"
            />
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto px-6 py-6">
          {combinedError && (
            <div className="mb-4 px-3.5 py-3 rounded-lg border border-red-200 bg-red-50 text-[#DC2626] text-xs flex items-start gap-2.5">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                {isSuspendedError && (
                  <div className="font-bold mb-0.5">Account Access Suspended</div>
                )}
                <span>{combinedError}</span>
              </div>
            </div>
          )}

          {resetSentMessage && (
            <div className="mb-4 px-3.5 py-3 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-900 text-xs flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-[#16A34A] shrink-0 mt-0.5" />
              <span>{resetSentMessage}</span>
            </div>
          )}

          {isAuthenticated && needsProfileCompletion ? (
            <form onSubmit={handleSaveProfile} className="space-y-4" noValidate>
              <div>
                <h2
                  id="universal-login-title"
                  className="text-lg font-bold text-[#111827]"
                >
                  Complete Buyer Profile
                </h2>
                <p className="text-xs text-[#6B7280] mt-1">
                  Signed in as <strong className="text-[#111827]">{currentEmail}</strong>. Confirm
                  your trade details to activate your portal.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setAccountType('dealer')}
                  className={`flex items-center justify-center gap-2 px-3 py-2 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                    accountType === 'dealer'
                      ? 'border-[#C8102E] bg-red-50 text-[#111827]'
                      : 'border-[#E5E7EB] bg-white text-[#6B7280] hover:bg-[#F7F8FA]'
                  }`}
                >
                  <Building2 className="w-3.5 h-3.5 text-[#C8102E]" />
                  UK / Trade Dealer
                </button>
                <button
                  type="button"
                  onClick={() => setAccountType('customer')}
                  className={`flex items-center justify-center gap-2 px-3 py-2 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                    accountType === 'customer'
                      ? 'border-[#C8102E] bg-red-50 text-[#111827]'
                      : 'border-[#E5E7EB] bg-white text-[#6B7280] hover:bg-[#F7F8FA]'
                  }`}
                >
                  <User className="w-3.5 h-3.5 text-[#C8102E]" />
                  Individual Buyer
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#111827] mb-1">
                    Full Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Your full name"
                    className="auzio-input"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#111827] mb-1">
                    {accountType === 'dealer' ? 'Dealership / Company *' : 'Company (Optional)'}
                  </label>
                  <input
                    type="text"
                    required={accountType === 'dealer'}
                    value={companyName}
                    onChange={(e) => setCompanyName(e.target.value)}
                    placeholder="Company name"
                    className="auzio-input"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#111827] mb-1">
                    Destination Country
                  </label>
                  <select
                    value={countryCode}
                    onChange={(e) => handleCountryChange(e.target.value)}
                    className="auzio-input"
                  >
                    {WORLD_COUNTRIES.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#111827] mb-1">
                    Preferred Port
                  </label>
                  <select
                    value={portId}
                    onChange={(e) => setPortId(e.target.value)}
                    className="auzio-input"
                  >
                    {selectedCountry.ports.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.unLocode})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#111827] mb-1">
                    WhatsApp / Phone *
                  </label>
                  <input
                    type="tel"
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+44 7700 900000"
                    className="auzio-input"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#111827] mb-1">
                    Consignee Address
                  </label>
                  <input
                    type="text"
                    value={consigneeAddress}
                    onChange={(e) => setConsigneeAddress(e.target.value)}
                    placeholder="Street, City, Postcode"
                    className="auzio-input"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={savingProfile}
                className="auzio-btn-primary w-full"
              >
                {savingProfile ? 'Saving Profile...' : 'Save & Enter Portal'}
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>
          ) : authTab === 'signup' ? (
            <div>
              <div className="mb-5">
                <h2 id="universal-login-title" className="text-lg font-bold text-[#111827]">
                  Create Buyer Account
                </h2>
                <p className="text-xs text-[#6B7280] mt-1">
                  A verification email will be sent to confirm your address.
                </p>
              </div>

              <form onSubmit={handleRegisterSubmit} className="space-y-3.5" noValidate>
                <input
                  type="text"
                  required
                  autoComplete="name"
                  value={regName}
                  onChange={(e) => setRegName(e.target.value)}
                  placeholder="Full name"
                  className="auzio-input"
                />

                <input
                  type="email"
                  required
                  autoComplete="email"
                  value={regEmail}
                  onChange={(e) => setRegEmail(e.target.value)}
                  placeholder="Work or personal email"
                  className="auzio-input"
                />

                <div className="relative">
                  <input
                    type={showRegPassword ? 'text' : 'password'}
                    required
                    minLength={8}
                    autoComplete="new-password"
                    value={regPassword}
                    onChange={(e) => setRegPassword(e.target.value)}
                    placeholder="Create password (min. 8 characters)"
                    className="auzio-input pr-10"
                  />
                  <button
                    type="button"
                    onClick={() => setShowRegPassword((v) => !v)}
                    aria-label={showRegPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#6B7280] hover:text-[#111827] p-1 cursor-pointer"
                  >
                    {showRegPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>

                <div className="relative">
                  <input
                    type={showRegConfirm ? 'text' : 'password'}
                    required
                    minLength={8}
                    autoComplete="new-password"
                    value={regConfirmPassword}
                    onChange={(e) => setRegConfirmPassword(e.target.value)}
                    placeholder="Confirm password"
                    className="auzio-input pr-10"
                  />
                  <button
                    type="button"
                    onClick={() => setShowRegConfirm((v) => !v)}
                    aria-label={showRegConfirm ? 'Hide confirm password' : 'Show confirm password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#6B7280] hover:text-[#111827] p-1 cursor-pointer"
                  >
                    {showRegConfirm ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>

                <label className="flex items-center gap-2 text-xs text-[#6B7280] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={acceptedTerms}
                    onChange={(e) => setAcceptedTerms(e.target.checked)}
                    className="w-4 h-4 rounded border-[#E5E7EB] accent-[#C8102E] cursor-pointer"
                  />
                  <span>I accept the Terms &amp; Conditions and Privacy Policy</span>
                </label>

                <button
                  type="submit"
                  disabled={isSigningIn}
                  className="auzio-btn-primary w-full"
                >
                  {isSigningIn ? 'Creating Account...' : 'Create Account'}
                </button>
              </form>

              <div className="my-4 flex items-center gap-3">
                <div className="h-px flex-1 bg-[#E5E7EB]" />
                <span className="text-xs text-[#6B7280]">or</span>
                <div className="h-px flex-1 bg-[#E5E7EB]" />
              </div>

              <button
                type="button"
                disabled={isSigningIn}
                onClick={() => void onGoogleSignIn()}
                className="auzio-btn-secondary w-full"
              >
                <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#EA4335"
                    d="M12 5.04c1.64 0 3.12.56 4.28 1.66l3.2-3.2C17.53 1.69 14.98.7 12 .7 7.39.7 3.4 3.35 1.46 7.21l3.73 2.9C6.07 7.15 8.8 5.04 12 5.04z"
                  />
                  <path
                    fill="#4285F4"
                    d="M23.49 12.27c0-.79-.07-1.55-.2-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58l3.71 2.88c2.17-2 3.71-4.94 3.71-8.7z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.19 14.89a7.17 7.17 0 0 1 0-4.78L1.46 7.21a11.98 11.98 0 0 0 0 10.58l3.73-2.9z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 23.3c3.24 0 5.95-1.07 7.93-2.91l-3.71-2.88c-1.07.72-2.44 1.15-4.22 1.15-3.2 0-5.93-2.11-6.81-5.07l-3.73 2.9C3.4 20.65 7.39 23.3 12 23.3z"
                  />
                </svg>
                Continue with Google
              </button>

              <p className="mt-5 text-center text-xs text-[#6B7280]">
                Already have an account?{' '}
                <button
                  type="button"
                  onClick={() => switchTab('login')}
                  className="font-semibold text-[#C8102E] hover:underline cursor-pointer"
                >
                  Login
                </button>
              </p>
            </div>
          ) : (
            <div>
              <div className="mb-5">
                <h2 id="universal-login-title" className="text-lg font-bold text-[#111827]">
                  Sign In
                </h2>
                <p className="text-xs text-[#6B7280] mt-1">
                  Sign in to access your Customer Portal or Staff Workspace.
                </p>
              </div>

              <form onSubmit={handleLoginSubmit} className="space-y-3.5" noValidate>
                <input
                  type="email"
                  required
                  autoComplete="email"
                  value={loginEmail}
                  onChange={(e) => setLoginEmail(e.target.value)}
                  placeholder="Email address"
                  className="auzio-input"
                />

                <div className="relative">
                  <input
                    type={showLoginPassword ? 'text' : 'password'}
                    required
                    autoComplete="current-password"
                    value={loginPassword}
                    onChange={(e) => setLoginPassword(e.target.value)}
                    placeholder="Password"
                    className="auzio-input pr-10"
                  />
                  <button
                    type="button"
                    onClick={() => setShowLoginPassword((v) => !v)}
                    aria-label={showLoginPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#6B7280] hover:text-[#111827] p-1 cursor-pointer"
                  >
                    {showLoginPassword ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>

                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => void handleForgotPassword()}
                    disabled={isSigningIn}
                    className="text-xs font-medium text-[#C8102E] hover:underline cursor-pointer"
                  >
                    Forgot password?
                  </button>
                </div>

                <button
                  type="submit"
                  disabled={isSigningIn}
                  className="auzio-btn-primary w-full"
                >
                  {isSigningIn ? 'Signing In...' : 'Sign In'}
                </button>
              </form>

              <div className="my-4 flex items-center gap-3">
                <div className="h-px flex-1 bg-[#E5E7EB]" />
                <span className="text-xs text-[#6B7280]">or</span>
                <div className="h-px flex-1 bg-[#E5E7EB]" />
              </div>

              <button
                type="button"
                disabled={isSigningIn}
                onClick={() => void onGoogleSignIn()}
                className="auzio-btn-secondary w-full"
              >
                <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#EA4335"
                    d="M12 5.04c1.64 0 3.12.56 4.28 1.66l3.2-3.2C17.53 1.69 14.98.7 12 .7 7.39.7 3.4 3.35 1.46 7.21l3.73 2.9C6.07 7.15 8.8 5.04 12 5.04z"
                  />
                  <path
                    fill="#4285F4"
                    d="M23.49 12.27c0-.79-.07-1.55-.2-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58l3.71 2.88c2.17-2 3.71-4.94 3.71-8.7z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.19 14.89a7.17 7.17 0 0 1 0-4.78L1.46 7.21a11.98 11.98 0 0 0 0 10.58l3.73-2.9z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 23.3c3.24 0 5.95-1.07 7.93-2.91l-3.71-2.88c-1.07.72-2.44 1.15-4.22 1.15-3.2 0-5.93-2.11-6.81-5.07l-3.73 2.9C3.4 20.65 7.39 23.3 12 23.3z"
                  />
                </svg>
                Continue with Google
              </button>

              <p className="mt-5 text-center text-xs text-[#6B7280]">
                Need a buyer account?{' '}
                <button
                  type="button"
                  onClick={() => switchTab('signup')}
                  className="font-semibold text-[#C8102E] hover:underline cursor-pointer"
                >
                  Sign Up
                </button>
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
