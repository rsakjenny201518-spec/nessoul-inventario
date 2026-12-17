import React, { useState } from 'react';
import {
  ShieldAlert,
  Lock,
  Sun,
  Moon,
  Boxes,
  Clock,
  RefreshCw,
  LogOut,
  ShieldCheck,
  User,
  KeyRound,
  Eye,
  EyeOff,
  Mail,
  ArrowLeft,
  CheckCircle2,
  Ban,
} from 'lucide-react';
import { useInventory } from '../context/InventoryContext';
import { useTheme } from '../context/ThemeContext';
import { getQueryParam } from '../utils/router';

interface LoginModuleProps {
  onLoginSuccess?: (targetRoute?: string) => void;
}

type AuthViewMode = 'login' | 'reset' | 'register';

export const LoginModule: React.FC<LoginModuleProps> = ({ onLoginSuccess }) => {
  const {
    loginWithEmailOrUsername,
    registerFirstAccessAccount,
    requestPasswordReset,
    resendVerificationEmail,
    pendingAuthUser,
    recheckPendingApproval,
    logoutUser,
    sessionExpiredMessage,
    clearSessionExpiredMessage,
  } = useInventory();
  const { isDark, toggleTheme } = useTheme();

  const [mode, setMode] = useState<AuthViewMode>('login');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // First-access / registration fields
  const [regNombre, setRegNombre] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirmPassword, setRegConfirmPassword] = useState('');

  // Reset password field
  const [resetIdentifier, setResetIdentifier] = useState('');

  const [errorMsg, setErrorMsg] = useState('');
  const [infoMsg, setInfoMsg] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isRechecking, setIsRechecking] = useState(false);
  const [isResending, setIsResending] = useState(false);

  const nextRoute = getQueryParam('next') || '/dashboard';

  const switchMode = (nextMode: AuthViewMode) => {
    setMode(nextMode);
    setErrorMsg('');
    setInfoMsg('');
  };

  const handleFinishLogin = () => {
    clearSessionExpiredMessage();
    if (onLoginSuccess) {
      onLoginSuccess(nextRoute);
    } else {
      window.history.pushState(null, '', nextRoute);
      window.dispatchEvent(new PopStateEvent('popstate'));
    }
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setInfoMsg('');
    setIsLoading(true);
    try {
      const result = await loginWithEmailOrUsername(identifier, password);
      if (result.success) {
        setPassword('');
        handleFinishLogin();
      } else if (result.pending) {
        setPassword('');
        setInfoMsg(
          result.error ||
            'Tu cuenta requiere verificación o aprobación del Administrador.'
        );
      } else {
        setErrorMsg(result.error || 'No se pudo iniciar sesión.');
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Error inesperado al iniciar sesión.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleResetSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setInfoMsg('');
    setIsLoading(true);
    try {
      const res = await requestPasswordReset(resetIdentifier);
      if (res.success) {
        setInfoMsg(
          res.info ||
            'Se envió el correo de restablecimiento si la cuenta existe.'
        );
      } else {
        setErrorMsg(res.error || 'No se pudo enviar el correo de restablecimiento.');
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Error al solicitar restablecimiento.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setInfoMsg('');
    if (regPassword.length < 8) {
      setErrorMsg('La contraseña debe tener al menos 8 caracteres.');
      return;
    }
    if (regPassword !== regConfirmPassword) {
      setErrorMsg('Las contraseñas no coinciden.');
      return;
    }
    setIsLoading(true);
    try {
      const res = await registerFirstAccessAccount({
        email: regEmail,
        password: regPassword,
        nombre: regNombre,
      });
      if (res.success) {
        setRegPassword('');
        setRegConfirmPassword('');
        handleFinishLogin();
      } else if (res.pending) {
        setRegPassword('');
        setRegConfirmPassword('');
        setInfoMsg(
          res.info ||
            'Cuenta registrada correctamente. Completa la verificación o espera aprobación del Administrador.'
        );
      } else {
        setErrorMsg(res.error || 'No se pudo registrar la cuenta.');
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Error inesperado al crear la cuenta.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleRecheck = async () => {
    setIsRechecking(true);
    setErrorMsg('');
    try {
      await recheckPendingApproval();
    } catch (err: any) {
      setErrorMsg(err?.message || 'No se pudo verificar el estado de tu cuenta.');
    } finally {
      setIsRechecking(false);
    }
  };

  const handleResendVerification = async () => {
    setIsResending(true);
    setErrorMsg('');
    setInfoMsg('');
    try {
      const res = await resendVerificationEmail();
      if (res.success) {
        setInfoMsg(res.info || 'Correo de verificación enviado.');
      } else {
        setErrorMsg(res.error || 'No se pudo reenviar el correo de verificación.');
      }
    } finally {
      setIsResending(false);
    }
  };

  const inputBaseClass = isDark
    ? 'w-full pl-10 pr-3.5 py-2.5 rounded-xl bg-[#070d19] border border-slate-700 text-xs font-medium text-white placeholder-slate-500 focus:outline-none focus:border-[#20A6A1]'
    : 'w-full pl-10 pr-3.5 py-2.5 rounded-xl bg-[#F4FBFC] border border-[#CDE6EA] text-xs font-medium text-[#1B2149] placeholder-[#8295A8] focus:outline-none focus:bg-white focus:border-[#199B98]';

  const labelClass = `block text-[11px] font-bold mb-1.5 ${
    isDark ? 'text-slate-300' : 'text-[#31415A]'
  }`;

  const sectionTitle = pendingAuthUser
    ? pendingAuthUser.reason === 'UNVERIFIED_ADMIN_EMAIL'
      ? 'Verificar Correo'
      : pendingAuthUser.reason === 'SUSPENDED'
        ? 'Cuenta Bloqueada'
        : 'Acceso Pendiente'
    : mode === 'reset'
      ? 'Restablecer Contraseña'
      : mode === 'register'
        ? 'Primer Acceso'
        : 'Iniciar Sesión';

  return (
    <div
      className={`min-h-screen w-full flex items-center justify-center p-4 relative overflow-hidden font-sans select-none transition-colors duration-200 ${
        isDark ? 'bg-[#070d19] text-slate-100' : 'bg-[#DCF3F6] text-[#1B2149]'
      }`}
    >
      {/* Top right theme toggle */}
      <div className="absolute top-5 right-5 z-20">
        <button
          type="button"
          onClick={toggleTheme}
          title={isDark ? 'Cambiar a Modo Claro' : 'Cambiar a Modo Oscuro'}
          aria-label={isDark ? 'Cambiar a Modo Claro' : 'Cambiar a Modo Oscuro'}
          className={`flex items-center gap-1.5 px-3.5 py-2 rounded-full border text-xs font-bold transition-all cursor-pointer shadow-xs ${
            isDark
              ? 'bg-[#111a2e] hover:bg-slate-800 text-amber-300 border-amber-500/30'
              : 'bg-white hover:bg-[#FEF7D6] text-[#1B2149] border-[#CBE5E9]'
          }`}
        >
          {isDark ? (
            <>
              <Sun className="w-3.5 h-3.5 text-amber-400" />
              <span className="text-[11px] font-bold">Modo Claro</span>
            </>
          ) : (
            <>
              <Moon className="w-3.5 h-3.5 text-[#199B98]" />
              <span className="text-[11px] font-bold">Modo Oscuro</span>
            </>
          )}
        </button>
      </div>

      {/* Subtle aqua organic decorative curves */}
      <div className="absolute -top-32 -left-24 w-[520px] h-[520px] rounded-full bg-[#199B98]/12 blur-3xl pointer-events-none" />
      <div className="absolute -bottom-32 -right-24 w-[560px] h-[560px] rounded-full bg-[#20A6A1]/15 blur-3xl pointer-events-none" />
      <div className="absolute top-1/4 -right-28 w-[580px] h-[580px] rounded-full border border-[#199B98]/15 pointer-events-none" />
      <div className="absolute bottom-1/4 -left-28 w-[480px] h-[480px] rounded-full border border-[#199B98]/12 pointer-events-none" />

      {/* Main Framed Card Container */}
      <div
        className={`w-full max-w-[440px] rounded-[28px] p-8 sm:p-10 relative z-10 border transition-all ${
          isDark
            ? 'bg-[#0d1626] border-slate-800 shadow-2xl'
            : 'bg-white border-[#D6ECEF] shadow-[0_24px_60px_-15px_rgba(25,155,152,0.2)]'
        }`}
      >
        {/* Brand Header */}
        <div className="flex items-center justify-center gap-3 mb-7">
          <div className="w-11 h-11 bg-[#199B98] rounded-2xl flex items-center justify-center shadow-md shadow-[#199B98]/25">
            <Boxes className="w-6 h-6 text-[#FDE88A]" />
          </div>
          <div>
            <h1
              className={`text-2xl font-extrabold tracking-tight leading-none ${
                isDark ? 'text-white' : 'text-[#1B2149]'
              }`}
            >
              Inventario Corp-Ness
            </h1>
            <p className="text-[11px] font-semibold text-[#199B98] mt-1">
              Plataforma Empresarial de Gestión
            </p>
          </div>
        </div>

        {/* Section title & Security Badge */}
        <div className="flex items-center justify-between mb-6">
          <h2
            className={`text-lg font-extrabold flex items-center gap-1.5 ${
              isDark ? 'text-white' : 'text-[#1B2149]'
            }`}
          >
            {sectionTitle}
          </h2>
          <div
            className={`flex items-center gap-1.5 px-3 py-1 rounded-full border text-[11px] font-semibold ${
              isDark
                ? 'bg-slate-800/80 border-slate-700 text-slate-300'
                : 'bg-[#E5F6F8] border-[#C6E8EB] text-[#137F7C]'
            }`}
          >
            <Lock className="w-3.5 h-3.5" />
            <span>Acceso Seguro</span>
          </div>
        </div>

        {/* Session Expired Banner */}
        {sessionExpiredMessage && !pendingAuthUser && (
          <div className="mb-5 p-3.5 bg-[#FEF7D6] border border-[#F3DC86] rounded-2xl text-xs text-[#8E6A00] flex items-start gap-2.5">
            <ShieldAlert className="w-4 h-4 text-[#B8860B] shrink-0 mt-0.5" />
            <div>
              <p className="font-bold text-[#6E5100]">{sessionExpiredMessage}</p>
              <p className="text-[11px] text-[#8E6A00] mt-0.5">
                Por seguridad, vuelva a ingresar su usuario y contraseña.
              </p>
            </div>
          </div>
        )}

        {/* Error Alert */}
        {errorMsg && (
          <div className="mb-4 p-3.5 bg-[#FDECEF] border border-[#F6C5D0] rounded-2xl text-xs font-semibold text-[#C42E50]">
            {errorMsg}
          </div>
        )}

        {/* Info / Success Alert */}
        {infoMsg && !pendingAuthUser && (
          <div className="mb-4 p-3.5 bg-emerald-500/10 border border-emerald-500/30 rounded-2xl text-xs font-semibold text-emerald-600 dark:text-emerald-300 flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{infoMsg}</span>
          </div>
        )}

        {/* Pending Approval / Unverified Admin Email / Suspended State */}
        {pendingAuthUser ? (
          <div className="space-y-5">
            <div
              className={`p-4 rounded-2xl border space-y-2.5 ${
                pendingAuthUser.reason === 'SUSPENDED'
                  ? isDark
                    ? 'bg-rose-500/10 border-rose-500/30 text-rose-200'
                    : 'bg-[#FDECEF] border-[#F6C5D0] text-[#9E1C3D]'
                  : isDark
                    ? 'bg-amber-500/10 border-amber-500/30 text-amber-200'
                    : 'bg-[#FEF7D6] border-[#F3DC86] text-[#6E5100]'
              }`}
            >
              <div className="flex items-center gap-2 font-bold text-sm">
                {pendingAuthUser.reason === 'SUSPENDED' ? (
                  <Ban className="w-4 h-4 shrink-0 text-rose-500" />
                ) : (
                  <Clock className="w-4 h-4 shrink-0 text-amber-500" />
                )}
                <span>
                  {pendingAuthUser.reason === 'UNVERIFIED_ADMIN_EMAIL'
                    ? 'Verifica tu correo de Administrador Principal'
                    : pendingAuthUser.reason === 'SUSPENDED'
                      ? 'Tu cuenta está bloqueada por el Administrador'
                      : 'Cuenta esperando autorización del Administrador'}
                </span>
              </div>
              <p className="text-xs leading-relaxed opacity-90">
                {pendingAuthUser.reason === 'UNVERIFIED_ADMIN_EMAIL'
                  ? 'Para proteger el acceso de Administrador Principal, revisa tu bandeja de entrada, haz clic en el enlace de verificación enviado por Firebase y luego pulsa "Ya verifiqué mi correo".'
                  : pendingAuthUser.reason === 'SUSPENDED'
                    ? 'El acceso al inventario fue suspendido temporalmente para esta cuenta. Comunícate con el Administrador para reactivarla.'
                    : 'Tu cuenta fue creada correctamente. Solicita al Administrador que active tu acceso y asigne tu rol en Configuración → Usuarios & Roles.'}
              </p>
              <div
                className={`mt-2 px-3 py-2 rounded-xl text-xs font-mono font-semibold break-all ${
                  isDark ? 'bg-slate-900/70 text-cyan-300' : 'bg-white/80 text-[#1B2149]'
                }`}
              >
                {pendingAuthUser.nombre} • {pendingAuthUser.email}
              </div>
            </div>

            {infoMsg && (
              <p className="text-xs text-center text-[#199B98] font-semibold">{infoMsg}</p>
            )}

            <div className="flex flex-col gap-2.5">
              <button
                type="button"
                onClick={handleRecheck}
                disabled={isRechecking}
                className="w-full py-3 px-4 bg-[#20A6A1] hover:bg-[#168A86] text-white font-bold text-sm rounded-full shadow-md shadow-[#199B98]/25 transition-all cursor-pointer flex items-center justify-center gap-2 disabled:opacity-60"
              >
                <RefreshCw className={`w-4 h-4 ${isRechecking ? 'animate-spin' : ''}`} />
                <span className="keep-white">
                  {isRechecking
                    ? 'Verificando estado...'
                    : pendingAuthUser.reason === 'UNVERIFIED_ADMIN_EMAIL'
                      ? 'Ya verifiqué mi correo'
                      : 'Verificar si ya fui aprobado'}
                </span>
              </button>

              {pendingAuthUser.reason === 'UNVERIFIED_ADMIN_EMAIL' && (
                <button
                  type="button"
                  onClick={handleResendVerification}
                  disabled={isResending}
                  className={`w-full py-2.5 px-4 rounded-full text-xs font-bold border transition cursor-pointer flex items-center justify-center gap-2 disabled:opacity-60 ${
                    isDark
                      ? 'border-cyan-500/40 text-cyan-300 hover:bg-cyan-500/10'
                      : 'border-[#199B98]/40 text-[#137F7C] hover:bg-[#E5F6F8]'
                  }`}
                >
                  <Mail className="w-3.5 h-3.5" />
                  <span>
                    {isResending ? 'Enviando correo...' : 'Reenviar correo de verificación'}
                  </span>
                </button>
              )}

              <button
                type="button"
                onClick={logoutUser}
                className={`w-full py-2.5 px-4 rounded-full text-xs font-bold border transition cursor-pointer flex items-center justify-center gap-2 ${
                  isDark
                    ? 'border-slate-700 text-slate-300 hover:bg-slate-800'
                    : 'border-[#D4E8EC] text-[#4B5D74] hover:bg-[#F3FAFB]'
                }`}
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Cambiar de usuario / Cerrar sesión</span>
              </button>
            </div>
          </div>
        ) : mode === 'reset' ? (
          <form onSubmit={handleResetSubmit} className="space-y-4">
            <p className={`text-xs leading-relaxed ${isDark ? 'text-slate-300' : 'text-[#4B5D74]'}`}>
              Ingresa tu <strong>usuario</strong> o <strong>correo electrónico</strong> y te
              enviaremos un enlace seguro para restablecer tu contraseña.
            </p>

            <div>
              <label className={labelClass}>Usuario o correo electrónico</label>
              <div className="relative">
                <Mail className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#199B98]" />
                <input
                  type="text"
                  required
                  autoComplete="username"
                  value={resetIdentifier}
                  onChange={(e) => setResetIdentifier(e.target.value)}
                  placeholder="@admi, @vendedor1 o correo@empresa.com"
                  className={inputBaseClass}
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={isLoading}
              className="btn-brand-teal w-full py-3 px-5 bg-[#20A6A1] hover:bg-[#168A86] text-white font-bold text-sm rounded-full shadow-md shadow-[#199B98]/25 transition-all cursor-pointer flex items-center justify-center gap-2 disabled:opacity-60"
            >
              {isLoading ? (
                <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
              ) : (
                <Mail className="w-4 h-4" />
              )}
              <span className="keep-white">
                {isLoading ? 'Enviando...' : 'Enviar enlace de restablecimiento'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => switchMode('login')}
              className="w-full py-2 text-xs font-bold text-[#199B98] hover:underline cursor-pointer flex items-center justify-center gap-1.5"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Volver a iniciar sesión</span>
            </button>
          </form>
        ) : mode === 'register' ? (
          <form onSubmit={handleRegisterSubmit} className="space-y-4">
            <p className={`text-xs leading-relaxed ${isDark ? 'text-slate-300' : 'text-[#4B5D74]'}`}>
              Activa tu contraseña individual en <strong>Firebase Authentication</strong>. El
              Administrador Principal activa su acceso tras verificar su correo; cualquier otra
              cuenta queda <strong>Pendiente</strong> hasta aprobación administrativa.
            </p>

            <div>
              <label className={labelClass}>Nombre completo</label>
              <div className="relative">
                <User className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#199B98]" />
                <input
                  type="text"
                  required
                  value={regNombre}
                  onChange={(e) => setRegNombre(e.target.value)}
                  placeholder="Ej: Jenny Marin"
                  className={inputBaseClass}
                />
              </div>
            </div>

            <div>
              <label className={labelClass}>Correo electrónico</label>
              <div className="relative">
                <Mail className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#199B98]" />
                <input
                  type="email"
                  required
                  autoComplete="email"
                  value={regEmail}
                  onChange={(e) => setRegEmail(e.target.value)}
                  placeholder="tu.correo@ejemplo.com"
                  className={inputBaseClass}
                />
              </div>
            </div>

            <div>
              <label className={labelClass}>Contraseña (mínimo 8 caracteres)</label>
              <div className="relative">
                <KeyRound className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#199B98]" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={regPassword}
                  onChange={(e) => setRegPassword(e.target.value)}
                  placeholder="Mínimo 8 caracteres"
                  className={`${inputBaseClass} pr-10`}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((p) => !p)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-[#199B98] cursor-pointer"
                  aria-label="Mostrar u ocultar contraseña"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div>
              <label className={labelClass}>Confirmar contraseña</label>
              <div className="relative">
                <KeyRound className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#199B98]" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={regConfirmPassword}
                  onChange={(e) => setRegConfirmPassword(e.target.value)}
                  placeholder="Repite tu contraseña"
                  className={inputBaseClass}
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={isLoading}
              className="btn-brand-teal w-full py-3 px-5 bg-[#20A6A1] hover:bg-[#168A86] text-white font-bold text-sm rounded-full shadow-md shadow-[#199B98]/25 transition-all cursor-pointer flex items-center justify-center gap-2 disabled:opacity-60"
            >
              {isLoading ? (
                <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
              ) : (
                <ShieldCheck className="w-4 h-4" />
              )}
              <span className="keep-white">
                {isLoading ? 'Creando cuenta...' : 'Crear contraseña de acceso'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => switchMode('login')}
              className="w-full py-2 text-xs font-bold text-[#199B98] hover:underline cursor-pointer flex items-center justify-center gap-1.5"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Ya tengo cuenta, iniciar sesión</span>
            </button>
          </form>
        ) : (
          <form onSubmit={handleLoginSubmit} className="space-y-4">
            {/* Usuario Field */}
            <div>
              <label htmlFor="login-identifier" className={labelClass}>
                Usuario
              </label>
              <div className="relative">
                <User className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#199B98]" />
                <input
                  id="login-identifier"
                  type="text"
                  required
                  autoComplete="username"
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder="admi, @admi, @vendedor1 o correo"
                  className={inputBaseClass}
                />
              </div>
            </div>

            {/* Contraseña Field with Show/Hide Icon */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label
                  htmlFor="login-password"
                  className={`text-[11px] font-bold ${isDark ? 'text-slate-300' : 'text-[#31415A]'}`}
                >
                  Contraseña
                </label>
                <button
                  type="button"
                  onClick={() => switchMode('reset')}
                  className="text-[11px] font-semibold text-[#199B98] hover:underline cursor-pointer"
                >
                  ¿Olvidaste tu contraseña?
                </button>
              </div>
              <div className="relative">
                <Lock className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#199B98]" />
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className={`${inputBaseClass} pr-10`}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((p) => !p)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-[#199B98] cursor-pointer"
                  aria-label="Mostrar u ocultar contraseña"
                  title={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {/* Primary Turquoise Submit Button */}
            <button
              id="login-submit-btn"
              type="submit"
              disabled={isLoading}
              className="btn-brand-teal w-full py-3.5 px-5 bg-[#20A6A1] hover:bg-[#168A86] active:scale-[0.99] text-white font-bold text-sm rounded-full shadow-md shadow-[#199B98]/25 transition-all cursor-pointer flex items-center justify-center gap-2.5 disabled:opacity-60 mt-2"
            >
              {isLoading ? (
                <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
              ) : (
                <ShieldCheck className="w-4 h-4 shrink-0" />
              )}
              <span className="keep-white">
                {isLoading ? 'Verificando credenciales...' : 'Ingresar al Sistema'}
              </span>
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
