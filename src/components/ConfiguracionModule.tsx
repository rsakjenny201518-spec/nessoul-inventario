import React, { useState } from 'react';
import { useInventory } from '../context/InventoryContext';
import {
  Settings,
  Shield,
  UserCheck,
  Building,
  Globe,
  Clock,
  Key,
  Copy,
  Check,
  AlertTriangle,
  ExternalLink,
  Save,
  UserPlus,
  RefreshCw,
  CheckCircle2,
  XCircle,
  ArrowRight,
  Lock,
  Server,
  Radio,
  Palette,
  Sun,
  Moon,
  Database,
  Download,
  Play,
  ShieldCheck,
  FileCheck2,
  Upload,
  Eye,
  EyeOff,
  KeyRound,
  Mail,
  AtSign,
  Shuffle,
} from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import {
  BackupIntegrityVerificationResult,
  FullBackupResult,
  ReconciliationSimulationReport,
} from '../types';
import { verifyBackupJsonIntegrity } from '../utils/inventoryReconciliation';
import { ETAPA2_REFERENCE_BACKUP } from '../utils/etapa2Migration';
import { isInternalUsernameEmail, isValidRealEmail, normalizeUsername } from '../lib/firebase';

export const ConfiguracionModule: React.FC = () => {
  const {
    currentUser,
    systemUsers,
    updateUserRole,
    toggleUserStatus,
    createSystemUser,
    sendAdminPasswordReset,
    changeOwnPassword,
    inactivityMinutes,
    setInactivityMinutes,
    empresaConfig,
    updateEmpresaConfig,
    runAdminPepsSimulation,
    createAdminFullBackup,
    dashboardStatsInitialized,
    dashboardFinancialSummary,
  } = useInventory();
  const { theme, isDark, setTheme } = useTheme();

  const [activeTab, setActiveTab] = useState<
    'usuarios' | 'empresa' | 'seguridad' | 'dominio' | 'apariencia' | 'conciliacion'
  >('apariencia');
  const [copiedText, setCopiedText] = useState<string | null>(null);

  // Admin-only Etapa 1 backup & read-only PEPS/FIFO simulation state (ZERO Firestore writes)
  const [backupRunning, setBackupRunning] = useState(false);
  const [backupProgress, setBackupProgress] = useState<{ label: string; pct: number } | null>(null);
  const [backupResult, setBackupResult] = useState<FullBackupResult | null>(null);
  const [backupError, setBackupError] = useState<string | null>(null);
  const [verifyLoading, setVerifyLoading] = useState(false);
  const [verifyResult, setVerifyResult] = useState<BackupIntegrityVerificationResult | null>(null);

  const [simRunning, setSimRunning] = useState(false);
  const [simProgress, setSimProgress] = useState<{ label: string; pct: number } | null>(null);
  const [simReport, setSimReport] = useState<ReconciliationSimulationReport | null>(null);
  const [simError, setSimError] = useState<string | null>(null);
  const [showEstadoUnidadDetail, setShowEstadoUnidadDetail] = useState(false);

  // Domain DNS live checker state
  const [selectedSubdomain, setSelectedSubdomain] = useState<'root' | 'www' | 'inventario'>('root');
  const [dnsCheckLoading, setDnsCheckLoading] = useState(false);
  const [dnsCheckResult, setDnsCheckResult] = useState<{
    testedHost: string;
    status: 'success' | 'warning' | 'pending' | 'error';
    message: string;
    records?: string[];
  } | null>(null);

  const checkDnsPropagation = async (subdomainKey: 'root' | 'www' | 'inventario') => {
    setDnsCheckLoading(true);
    setDnsCheckResult(null);
    const domainToCheck =
      subdomainKey === 'root'
        ? 'mi-inventario-corpness.com'
        : subdomainKey === 'www'
        ? 'www.mi-inventario-corpness.com'
        : 'inventario.mi-inventario-corpness.com';

    try {
      const type = subdomainKey === 'root' ? 'A' : 'CNAME';
      const response = await fetch(`https://dns.google/resolve?name=${domainToCheck}&type=${type}`);
      const data = await response.json();

      if (data.Status === 0 && data.Answer && data.Answer.length > 0) {
        const answers = data.Answer.map((a: any) => a.data);
        const pointsToFirebase = answers.some(
          (val: string) =>
            val.includes('199.36.158.100') ||
            val.includes('plexiform-star-g4wsx') ||
            val.includes('firebase')
        );
        if (pointsToFirebase) {
          setDnsCheckResult({
            testedHost: domainToCheck,
            status: 'success',
            message: `¡Excelente! Las DNS de ${domainToCheck} ya apuntan a los servidores de Firebase Hosting.`,
            records: answers,
          });
        } else {
          setDnsCheckResult({
            testedHost: domainToCheck,
            status: 'warning',
            message: `Se detectaron registros DNS (${answers.join(', ')}), pero aún no apuntan a Firebase Hosting (199.36.158.100 / plexiform-star-g4wsx.web.app).`,
            records: answers,
          });
        }
      } else if (data.Status === 3) {
        setDnsCheckResult({
          testedHost: domainToCheck,
          status: 'pending',
          message: `El dominio ${domainToCheck} aún no tiene registros DNS propagados (NXDOMAIN). Si acabas de agregarlos en tu proveedor, espera unos minutos a que finalice la propagación.`,
        });
      } else {
        setDnsCheckResult({
          testedHost: domainToCheck,
          status: 'pending',
          message: `Aún no se detectan respuestas para ${domainToCheck}. La propagación suele tomar entre 15 minutos y 2 horas.`,
        });
      }
    } catch (err: any) {
      setDnsCheckResult({
        testedHost: domainToCheck,
        status: 'error',
        message: `No se pudo consultar el servidor DNS público: ${err.message || 'Error de red'}.`,
      });
    } finally {
      setDnsCheckLoading(false);
    }
  };

  // New Email/Username + Password user creation state (Admin only; password never saved in Firestore)
  const [newNombre, setNewNombre] = useState('');
  const [newUsername, setNewUsername] = useState('');
  const [usernameTouched, setUsernameTouched] = useState(false);
  const [newEmail, setNewEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [newRole, setNewRole] = useState<'Administrador' | 'Vendedor'>('Vendedor');
  const [userCreateMsg, setUserCreateMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [createdCredentialNotice, setCreatedCredentialNotice] = useState<{
    username: string;
    loginEmail: string;
    temporaryPassword: string;
    role: 'Administrador' | 'Vendedor';
  } | null>(null);
  const [isCreatingUser, setIsCreatingUser] = useState(false);
  const [resetLoadingUid, setResetLoadingUid] = useState<string | null>(null);
  const [resetActionMsg, setResetActionMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Own password change state (Sesión & Seguridad tab)
  const [ownCurrentPw, setOwnCurrentPw] = useState('');
  const [ownNewPw, setOwnNewPw] = useState('');
  const [ownConfirmPw, setOwnConfirmPw] = useState('');
  const [ownPwLoading, setOwnPwLoading] = useState(false);
  const [ownPwMsg, setOwnPwMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const generateStrongPassword = () => {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%&*';
    const bytes = new Uint32Array(12);
    crypto.getRandomValues(bytes);
    const pwd = Array.from(bytes, (b) => chars[b % chars.length]).join('');
    setNewPassword(pwd);
    setShowNewPassword(true);
  };

  // Empresa form state
  const [nombreEmpresa, setNombreEmpresa] = useState(empresaConfig?.nombreEmpresa || 'CORPORACIÓN M&P S.A.C');
  const [ruc, setRuc] = useState(empresaConfig?.ruc || '20601234567');
  const [direccion, setDireccion] = useState(empresaConfig?.direccion || 'Av. Garcilaso de la Vega 1348, Lima');
  const [telefono, setTelefono] = useState(empresaConfig?.telefono || '01-423-8899 / 999-888-777');
  const [emailEmpresa, setEmailEmpresa] = useState(empresaConfig?.email || 'contacto@corporacionmyp.com');
  const [moneda, setMoneda] = useState(empresaConfig?.moneda || 'PEN (S/)');
  const [saveSuccess, setSaveSuccess] = useState(false);

  const isAdmin = currentUser?.role === 'Administrador';

  const copyToClipboard = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedText(id);
    setTimeout(() => setCopiedText(null), 2500);
  };

  const handleSaveEmpresa = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;
    await updateEmpresaConfig({
      nombreEmpresa,
      ruc,
      direccion,
      telefono,
      email: emailEmpresa,
      moneda,
    });
    setSaveSuccess(true);
    setTimeout(() => setSaveSuccess(false), 3000);
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;
    setUserCreateMsg(null);
    setCreatedCredentialNotice(null);

    const trimmedEmail = newEmail.trim().toLowerCase();
    if (!trimmedEmail) {
      setUserCreateMsg({
        type: 'error',
        text: 'El correo electrónico real es obligatorio para crear la cuenta y habilitar la recuperación de contraseña.',
      });
      return;
    }
    if (!isValidRealEmail(trimmedEmail)) {
      setUserCreateMsg({
        type: 'error',
        text: 'Ingresa un correo electrónico real con formato válido (ej: vendedor@empresa.com).',
      });
      return;
    }

    setIsCreatingUser(true);

    try {
      const submittedPassword = newPassword;
      const res = await createSystemUser({
        nombre: newNombre.trim(),
        username: newUsername.trim(),
        email: trimmedEmail,
        password: submittedPassword,
        role: newRole,
      });
      if (res.success && res.username && res.loginEmail) {
        setUserCreateMsg({
          type: 'success',
          text: `Usuario @${res.username} creado en Firebase Authentication con rol ${newRole}. La contraseña NO se guardó en Firestore.`,
        });
        setCreatedCredentialNotice({
          username: res.username,
          loginEmail: res.loginEmail,
          temporaryPassword: submittedPassword,
          role: newRole,
        });
        setNewNombre('');
        setNewUsername('');
        setUsernameTouched(false);
        setNewEmail('');
        setNewPassword('');
        setShowNewPassword(false);
      } else {
        setUserCreateMsg({
          type: 'error',
          text: res.error || 'Error al crear la cuenta del trabajador.',
        });
      }
    } catch (err: any) {
      setUserCreateMsg({
        type: 'error',
        text: err.message || 'Error al crear la cuenta del trabajador.',
      });
    } finally {
      setIsCreatingUser(false);
    }
  };

  const handleAdminPasswordReset = async (uid: string, label: string) => {
    if (!isAdmin || resetLoadingUid) return;
    setResetActionMsg(null);
    setResetLoadingUid(uid);
    try {
      const res = await sendAdminPasswordReset(uid);
      if (res.success) {
        setResetActionMsg({
          type: 'success',
          text: `Enlace de restablecimiento de contraseña enviado al correo registrado de ${label}.`,
        });
      } else {
        setResetActionMsg({
          type: 'error',
          text: res.error || 'No se pudo enviar el restablecimiento de contraseña.',
        });
      }
    } finally {
      setResetLoadingUid(null);
    }
  };

  const handleOwnPasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setOwnPwMsg(null);
    if (ownNewPw.length < 8) {
      setOwnPwMsg({ type: 'error', text: 'La nueva contraseña debe tener al menos 8 caracteres.' });
      return;
    }
    if (ownNewPw !== ownConfirmPw) {
      setOwnPwMsg({ type: 'error', text: 'La confirmación no coincide con la nueva contraseña.' });
      return;
    }
    setOwnPwLoading(true);
    try {
      const res = await changeOwnPassword(ownCurrentPw, ownNewPw);
      if (res.success) {
        setOwnPwMsg({
          type: 'success',
          text: 'Contraseña actualizada correctamente en Firebase Authentication.',
        });
        setOwnCurrentPw('');
        setOwnNewPw('');
        setOwnConfirmPw('');
      } else {
        setOwnPwMsg({
          type: 'error',
          text: res.error || 'No se pudo actualizar tu contraseña.',
        });
      }
    } finally {
      setOwnPwLoading(false);
    }
  };

  const handleRunAdminBackup = async () => {
    if (!isAdmin || backupRunning) return;
    setBackupRunning(true);
    setBackupError(null);
    setBackupProgress({ label: 'Iniciando lectura paginada de colecciones...', pct: 5 });
    try {
      const result = await createAdminFullBackup((label, pct) => {
        setBackupProgress({ label, pct });
      });
      setBackupResult(result);
    } catch (err: any) {
      setBackupError(err?.message || 'Error al generar el respaldo completo.');
    } finally {
      setBackupRunning(false);
    }
  };

  const handleRunAdminSimulation = async () => {
    if (!isAdmin || simRunning) return;
    setSimRunning(true);
    setSimError(null);
    setSimProgress({ label: 'Iniciando simulación PEPS/FIFO de solo lectura...', pct: 5 });
    try {
      const report = await runAdminPepsSimulation((label, pct) => {
        setSimProgress({ label, pct });
      });
      setSimReport(report);
    } catch (err: any) {
      setSimError(err?.message || 'Error al ejecutar la simulación PEPS/FIFO.');
    } finally {
      setSimRunning(false);
    }
  };

  const handleVerifyBackupFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!isAdmin || !file) return;
    setVerifyLoading(true);
    setVerifyResult(null);
    try {
      const text = await file.text();
      const res = await verifyBackupJsonIntegrity(text, file.name);
      setVerifyResult(res);
    } catch (err: any) {
      setVerifyResult({
        valid: false,
        fileName: file.name,
        expectedSha256: '',
        computedSha256: '',
        countsMatchArrays: false,
        totalCollections: 0,
        totalDocuments: 0,
        counts: {},
        mismatches: [err?.message || 'No se pudo leer el archivo seleccionado.'],
        error: err?.message,
      });
    } finally {
      setVerifyLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-[#0d1527] border border-slate-800/80 rounded-2xl p-6 shadow-xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-cyan-500/10 border border-cyan-500/30 flex items-center justify-center text-cyan-400 shadow-md">
            <Settings className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-black text-white tracking-wide">
              Configuración del Sistema
            </h1>
            <p className="text-xs text-slate-400">
              Gestión de usuarios, control de roles, datos de la empresa y dominio personalizado
            </p>
          </div>
        </div>

        {/* Tab switchers */}
        <div className="flex flex-wrap items-center bg-[#070b14] p-1.5 rounded-xl border border-slate-800">
          <button
            onClick={() => setActiveTab('usuarios')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer flex items-center gap-1.5 ${
              activeTab === 'usuarios'
                ? 'bg-cyan-500 text-slate-950 shadow-md'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <UserCheck className="w-3.5 h-3.5" />
            Usuarios & Roles
          </button>
          <button
            onClick={() => setActiveTab('empresa')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer flex items-center gap-1.5 ${
              activeTab === 'empresa'
                ? 'bg-cyan-500 text-slate-950 shadow-md'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <Building className="w-3.5 h-3.5" />
            Empresa
          </button>
          <button
            onClick={() => setActiveTab('seguridad')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer flex items-center gap-1.5 ${
              activeTab === 'seguridad'
                ? 'bg-cyan-500 text-slate-950 shadow-md'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <Clock className="w-3.5 h-3.5" />
            Sesión & Seguridad
          </button>
          <button
            onClick={() => setActiveTab('dominio')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer flex items-center gap-1.5 ${
              activeTab === 'dominio'
                ? 'bg-cyan-500 text-slate-950 shadow-md'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <Globe className="w-3.5 h-3.5" />
            Dominio .COM
          </button>
          <button
            id="tab-apariencia-btn"
            onClick={() => setActiveTab('apariencia')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer flex items-center gap-1.5 ${
              activeTab === 'apariencia'
                ? 'bg-cyan-500 text-slate-950 shadow-md'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <Palette className="w-3.5 h-3.5" />
            Tema & Color
          </button>
          {isAdmin && (
            <button
              id="tab-conciliacion-btn"
              onClick={() => setActiveTab('conciliacion')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer flex items-center gap-1.5 ${
                activeTab === 'conciliacion'
                  ? 'bg-cyan-500 text-slate-950 shadow-md'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Database className="w-3.5 h-3.5" />
              Conciliación & Respaldo
            </button>
          )}
        </div>
      </div>

      {/* Tab: Usuarios y Roles */}
      {activeTab === 'usuarios' && (
        <div className="space-y-6">
          {/* Admin restriction notice */}
          {!isAdmin && (
            <div className="p-4 bg-amber-500/10 border border-amber-500/30 rounded-2xl flex items-center gap-3 text-amber-300 text-xs">
              <AlertTriangle className="w-5 h-5 shrink-0 text-amber-400" />
              <p>
                Tu cuenta tiene rol <strong>Vendedor</strong>. Solo los usuarios con rol{' '}
                <strong>Administrador</strong> pueden modificar roles o crear usuarios.
              </p>
            </div>
          )}

          {/* Create Individual Email/Username + Password Account Form (Admin only) */}
          {isAdmin && (
            <div className="bg-[#0d1527] border border-slate-800/80 rounded-2xl p-6 shadow-xl space-y-4">
              <div>
                <h2 className="text-sm font-bold text-white flex items-center gap-2">
                  <UserPlus className="w-4 h-4 text-cyan-400" />
                  Crear Cuenta Individual (Correo / Usuario y Contraseña)
                </h2>
                <p className="text-xs text-slate-400 mt-1">
                  Crea una cuenta en Firebase Authentication sin cerrar tu sesión de Administrador. Todos los usuarios activos comparten la misma base de datos e inventario con permisos controlados desde el servidor.
                </p>
              </div>

              {userCreateMsg && (
                <div
                  className={`p-3 rounded-xl text-xs font-semibold ${
                    userCreateMsg.type === 'success'
                      ? 'bg-emerald-500/10 border border-emerald-500/30 text-emerald-400'
                      : 'bg-rose-500/10 border border-rose-500/30 text-rose-400'
                  }`}
                >
                  {userCreateMsg.text}
                </div>
              )}

              {createdCredentialNotice && (
                <div className="p-4 rounded-xl bg-cyan-500/10 border border-cyan-500/30 text-xs space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-cyan-300">
                      Credenciales iniciales (solo visibles ahora — no se guardan en Firestore):
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        copyToClipboard(
                          `Usuario: ${createdCredentialNotice.username}\nAcceso: ${
                            isInternalUsernameEmail(createdCredentialNotice.loginEmail)
                              ? createdCredentialNotice.username
                              : createdCredentialNotice.loginEmail
                          }\nContraseña temporal: ${createdCredentialNotice.temporaryPassword}\nRol: ${createdCredentialNotice.role}`,
                          'new-user-creds'
                        )
                      }
                      className="px-2.5 py-1 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-200 font-bold text-[11px] inline-flex items-center gap-1 cursor-pointer"
                    >
                      {copiedText === 'new-user-creds' ? (
                        <Check className="w-3.5 h-3.5 text-emerald-300" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      {copiedText === 'new-user-creds' ? 'Copiado' : 'Copiar credenciales'}
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 font-mono text-[11px] text-slate-200">
                    <div>
                      <span className="text-slate-400">Usuario: </span>
                      <strong>@{createdCredentialNotice.username}</strong>
                    </div>
                    <div>
                      <span className="text-slate-400">Correo: </span>
                      <strong>
                        {isInternalUsernameEmail(createdCredentialNotice.loginEmail)
                          ? '(Solo usuario)'
                          : createdCredentialNotice.loginEmail}
                      </strong>
                    </div>
                    <div>
                      <span className="text-slate-400">Clave inicial: </span>
                      <strong>{createdCredentialNotice.temporaryPassword}</strong>
                    </div>
                  </div>
                </div>
              )}

              <form onSubmit={handleCreateUser} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Nombre del Trabajador
                  </label>
                  <input
                    type="text"
                    required
                    value={newNombre}
                    onChange={(e) => {
                      const val = e.target.value;
                      setNewNombre(val);
                      if (!usernameTouched) {
                        const suggested = normalizeUsername(val.replace(/\s+/g, '.')).slice(0, 24);
                        setNewUsername(suggested);
                      }
                    }}
                    placeholder="Ej: Carlos Mendoza"
                    className="w-full px-3 py-2 bg-[#070b14] border border-slate-700 rounded-xl text-xs text-white focus:outline-none focus:border-cyan-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Nombre de Usuario
                  </label>
                  <div className="relative">
                    <AtSign className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      required
                      value={newUsername}
                      onChange={(e) => {
                        setUsernameTouched(true);
                        setNewUsername(e.target.value.toLowerCase());
                      }}
                      placeholder="carlos.ventas"
                      className="w-full pl-8 pr-3 py-2 bg-[#070b14] border border-slate-700 rounded-xl text-xs text-white font-mono focus:outline-none focus:border-cyan-500"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Correo Electrónico (obligatorio)
                  </label>
                  <input
                    type="email"
                    required
                    value={newEmail}
                    onChange={(e) => setNewEmail(e.target.value)}
                    placeholder="vendedor@empresa.com"
                    className="w-full px-3 py-2 bg-[#070b14] border border-slate-700 rounded-xl text-xs text-white focus:outline-none focus:border-cyan-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Contraseña Inicial (mín. 8)
                  </label>
                  <div className="flex gap-1.5">
                    <div className="relative flex-1">
                      <input
                        type={showNewPassword ? 'text' : 'password'}
                        required
                        minLength={8}
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        placeholder="••••••••"
                        className="w-full pl-3 pr-8 py-2 bg-[#070b14] border border-slate-700 rounded-xl text-xs text-white font-mono focus:outline-none focus:border-cyan-500"
                      />
                      <button
                        type="button"
                        onClick={() => setShowNewPassword((v) => !v)}
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
                        title={showNewPassword ? 'Ocultar' : 'Mostrar'}
                      >
                        {showNewPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={generateStrongPassword}
                      title="Generar contraseña segura en memoria"
                      className="px-2.5 py-2 bg-slate-800 hover:bg-slate-700 text-cyan-300 rounded-xl border border-slate-700 transition cursor-pointer"
                    >
                      <Shuffle className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Rol Asignado
                  </label>
                  <div className="flex gap-2">
                    <select
                      value={newRole}
                      onChange={(e) => setNewRole(e.target.value as 'Administrador' | 'Vendedor')}
                      className="flex-1 px-2.5 py-2 bg-[#070b14] border border-slate-700 rounded-xl text-xs text-white focus:outline-none focus:border-cyan-500 cursor-pointer"
                    >
                      <option value="Vendedor">Vendedor</option>
                      <option value="Administrador">Administrador</option>
                    </select>

                    <button
                      type="submit"
                      disabled={isCreatingUser}
                      className="px-3.5 py-2 bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-slate-950 font-bold text-xs rounded-xl shadow-md transition cursor-pointer whitespace-nowrap"
                    >
                      {isCreatingUser ? 'Creando...' : 'Crear'}
                    </button>
                  </div>
                </div>
              </form>
            </div>
          )}

          {/* System Users Table */}
          <div className="bg-[#0d1527] border border-slate-800/80 rounded-2xl shadow-xl overflow-hidden">
            <div className="p-4 border-b border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h3 className="font-bold text-sm text-white">Usuarios Registrados en Nessoul (Correo / Usuario y Contraseña)</h3>
                <p className="text-xs text-slate-400">
                  Gestiona roles, bloquea o reactiva cuentas y envía restablecimientos de contraseña con efecto inmediato en el servidor
                </p>
              </div>
              <span className="text-xs font-mono text-cyan-400 bg-cyan-500/10 px-3 py-1 rounded-lg border border-cyan-500/20 self-start sm:self-auto">
                {systemUsers.length} usuarios
              </span>
            </div>

            {resetActionMsg && (
              <div
                className={`mx-4 mt-3 p-3 rounded-xl text-xs font-semibold ${
                  resetActionMsg.type === 'success'
                    ? 'bg-emerald-500/10 border border-emerald-500/30 text-emerald-400'
                    : 'bg-rose-500/10 border border-rose-500/30 text-rose-400'
                }`}
              >
                {resetActionMsg.text}
              </div>
            )}

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="bg-[#080d1a] border-b border-slate-800 text-slate-400">
                    <th className="py-3 px-4 font-semibold">Trabajador / Usuario</th>
                    <th className="py-3 px-4 font-semibold">Correo de Acceso</th>
                    <th className="py-3 px-4 font-semibold">Rol Actual</th>
                    <th className="py-3 px-4 font-semibold">Estado</th>
                    <th className="py-3 px-4 font-semibold">Último Acceso</th>
                    {isAdmin && <th className="py-3 px-4 font-semibold text-right">Acciones</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {systemUsers.map((u) => {
                    const isPrimaryAdmin =
                      (u.email || '').trim().toLowerCase() === 'r.s.a.k.jenny201518@gmail.com';
                    const isActive = isPrimaryAdmin || u.activo === true;
                    const hasRealEmail = Boolean(u.email) && !isInternalUsernameEmail(u.email);
                    return (
                      <tr key={u.uid} className="hover:bg-slate-800/20">
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-2.5">
                            <div className="w-7 h-7 rounded-full bg-slate-800 text-cyan-400 flex items-center justify-center font-bold text-xs">
                              {(u.nombre || 'U').charAt(0).toUpperCase()}
                            </div>
                            <div>
                              <p className="font-bold text-slate-200">
                                {u.nombre}
                                {isPrimaryAdmin && (
                                  <span className="ml-2 px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-300 text-[9px] font-bold uppercase">
                                    Principal
                                  </span>
                                )}
                              </p>
                              <p className="text-[10px] text-slate-400 font-mono">
                                {u.username ? `@${u.username}` : `UID: ${u.uid.substring(0, 10)}...`}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-4 font-mono text-slate-300">
                          {hasRealEmail ? (
                            u.email
                          ) : (
                            <span className="text-slate-500 italic">
                              Solo usuario (@{u.username || 'interno'})
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`px-2.5 py-1 rounded-lg text-[10px] font-extrabold uppercase border ${
                              u.role === 'Administrador'
                                ? 'bg-cyan-500/10 text-cyan-400 border-cyan-500/30'
                                : 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                            }`}
                          >
                            {u.role}
                          </span>
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                              isActive
                                ? 'bg-emerald-500/10 text-emerald-400'
                                : 'bg-amber-500/15 text-amber-300'
                            }`}
                          >
                            {isActive ? 'Activo' : 'Pendiente / Bloqueado'}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-slate-400 text-[11px]">
                          {u.lastLoginAt || 'Registrado'}
                        </td>
                        {isAdmin && (
                          <td className="py-3 px-4 text-right">
                            <div className="flex items-center justify-end gap-2">
                              <select
                                value={u.role}
                                disabled={isPrimaryAdmin}
                                onChange={(e) =>
                                  updateUserRole(
                                    u.uid,
                                    e.target.value as 'Administrador' | 'Vendedor'
                                  )
                                }
                                className="px-2 py-1 bg-[#070b14] border border-slate-700 rounded-lg text-[11px] text-white focus:outline-none focus:border-cyan-500 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                              >
                                <option value="Administrador">Administrador</option>
                                <option value="Vendedor">Vendedor</option>
                              </select>

                              <button
                                type="button"
                                disabled={!hasRealEmail || resetLoadingUid === u.uid}
                                onClick={() => handleAdminPasswordReset(u.uid, u.nombre || u.email)}
                                title={
                                  hasRealEmail
                                    ? 'Enviar enlace de restablecimiento de contraseña por correo'
                                    : 'Esta cuenta no tiene correo externo; crea una cuenta nueva con correo real para restablecimiento automático'
                                }
                                className="px-2.5 py-1 rounded-lg text-[10px] font-bold border bg-cyan-500/10 text-cyan-300 hover:bg-cyan-500/20 border-cyan-500/30 transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center gap-1"
                              >
                                <Mail className="w-3 h-3" />
                                {resetLoadingUid === u.uid ? 'Enviando...' : 'Restablecer'}
                              </button>

                              <button
                                type="button"
                                disabled={isPrimaryAdmin}
                                onClick={() => toggleUserStatus(u.uid, !isActive)}
                                className={`px-2.5 py-1 rounded-lg text-[10px] font-bold border transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                                  isActive
                                    ? 'bg-rose-500/10 text-rose-400 hover:bg-rose-500/20 border-rose-500/30'
                                    : 'bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20 border-emerald-500/30'
                                }`}
                              >
                                {isActive ? 'Bloquear' : 'Aprobar y Activar'}
                              </button>
                            </div>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                  {systemUsers.length === 0 && (
                    <tr>
                      <td colSpan={6} className="py-6 text-center text-slate-500">
                        Aún no hay usuarios registrados en la colección `users`.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Tab: Empresa */}
      {activeTab === 'empresa' && (
        <div className="bg-[#0d1527] border border-slate-800/80 rounded-2xl p-6 shadow-xl space-y-6">
          <div className="flex items-center justify-between pb-4 border-b border-slate-800">
            <div>
              <h2 className="text-base font-bold text-white flex items-center gap-2">
                <Building className="w-5 h-5 text-cyan-400" />
                Datos de la Empresa y Facturación
              </h2>
              <p className="text-xs text-slate-400">
                Información para encabezados de comprobantes, reportes y cotizaciones
              </p>
            </div>
            {saveSuccess && (
              <span className="flex items-center gap-1.5 text-xs text-emerald-400 font-bold bg-emerald-500/10 px-3 py-1.5 rounded-xl border border-emerald-500/20 animate-fade-in">
                <Check className="w-4 h-4" /> Guardado en Firestore
              </span>
            )}
          </div>

          <form onSubmit={handleSaveEmpresa} className="space-y-4 max-w-2xl">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Razón Social / Empresa
                </label>
                <input
                  type="text"
                  disabled={!isAdmin}
                  value={nombreEmpresa}
                  onChange={(e) => setNombreEmpresa(e.target.value)}
                  className="w-full px-3 py-2 bg-[#070b14] border border-slate-700 rounded-xl text-xs text-white focus:outline-none focus:border-cyan-500 disabled:opacity-60"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  RUC
                </label>
                <input
                  type="text"
                  disabled={!isAdmin}
                  value={ruc}
                  onChange={(e) => setRuc(e.target.value)}
                  className="w-full px-3 py-2 bg-[#070b14] border border-slate-700 rounded-xl text-xs text-white focus:outline-none focus:border-cyan-500 disabled:opacity-60"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">
                Dirección Fiscal
              </label>
              <input
                type="text"
                disabled={!isAdmin}
                value={direccion}
                onChange={(e) => setDireccion(e.target.value)}
                className="w-full px-3 py-2 bg-[#070b14] border border-slate-700 rounded-xl text-xs text-white focus:outline-none focus:border-cyan-500 disabled:opacity-60"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Teléfonos de Contacto
                </label>
                <input
                  type="text"
                  disabled={!isAdmin}
                  value={telefono}
                  onChange={(e) => setTelefono(e.target.value)}
                  className="w-full px-3 py-2 bg-[#070b14] border border-slate-700 rounded-xl text-xs text-white focus:outline-none focus:border-cyan-500 disabled:opacity-60"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Email Corporativo
                </label>
                <input
                  type="email"
                  disabled={!isAdmin}
                  value={emailEmpresa}
                  onChange={(e) => setEmailEmpresa(e.target.value)}
                  className="w-full px-3 py-2 bg-[#070b14] border border-slate-700 rounded-xl text-xs text-white focus:outline-none focus:border-cyan-500 disabled:opacity-60"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Moneda Principal
                </label>
                <input
                  type="text"
                  disabled={!isAdmin}
                  value={moneda}
                  onChange={(e) => setMoneda(e.target.value)}
                  className="w-full px-3 py-2 bg-[#070b14] border border-slate-700 rounded-xl text-xs text-white focus:outline-none focus:border-cyan-500 disabled:opacity-60"
                />
              </div>
            </div>

            {isAdmin && (
              <div className="pt-4">
                <button
                  type="submit"
                  className="flex items-center gap-2 px-5 py-2.5 bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-xs rounded-xl shadow-lg transition cursor-pointer"
                >
                  <Save className="w-4 h-4" />
                  Guardar Configuración de Empresa
                </button>
              </div>
            )}
          </form>
        </div>
      )}

      {/* Tab: Sesion & Seguridad */}
      {activeTab === 'seguridad' && (
        <div className="bg-[#0d1527] border border-slate-800/80 rounded-2xl p-6 shadow-xl space-y-6">
          <div className="pb-4 border-b border-slate-800">
            <h2 className="text-base font-bold text-white flex items-center gap-2">
              <Clock className="w-5 h-5 text-cyan-400" />
              Seguridad de Sesión & Expiración Automática por Inactividad
            </h2>
            <p className="text-xs text-slate-400">
              Cierra automáticamente la sesión de los usuarios que no presenten actividad para evitar accesos no autorizados
            </p>
          </div>

          <div className="space-y-4 max-w-xl">
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-2">
                Tiempo de Espera antes de Cerrar Sesión (Inactividad):
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {[5, 15, 30, 60].map((mins) => (
                  <button
                    key={mins}
                    type="button"
                    onClick={() => setInactivityMinutes(mins)}
                    className={`py-3 px-4 rounded-xl text-xs font-bold border transition cursor-pointer flex flex-col items-center gap-1 ${
                      inactivityMinutes === mins
                        ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500 shadow-md shadow-cyan-500/10'
                        : 'bg-[#070b14] text-slate-400 border-slate-700/80 hover:text-white'
                    }`}
                  >
                    <span className="text-lg font-black font-mono">{mins}</span>
                    <span>Minutos</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="p-4 bg-[#070b14] border border-slate-800 rounded-xl text-xs text-slate-300 space-y-2">
              <p className="font-semibold text-slate-200">Políticas de Seguridad Implementadas:</p>
              <ul className="list-disc list-inside space-y-1 text-slate-400">
                <li>Autenticación exclusiva con Firebase Authentication (Email/Password + nombre de usuario); sin contraseñas en Firestore.</li>
                <li>Detección de eventos: ratón, teclado, toques táctiles y scroll con expiración automática por inactividad.</li>
                <li>Validación de roles y permisos en el servidor mediante Cloud Firestore Security Rules.</li>
              </ul>
            </div>

            {/* Change Own Password Card */}
            <div className="pt-4 border-t border-slate-800 space-y-4">
              <div>
                <h3 className="text-sm font-bold text-white flex items-center gap-2">
                  <KeyRound className="w-4 h-4 text-cyan-400" />
                  Cambiar Mi Contraseña
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Reautentica tu sesión actual y actualiza tu contraseña directamente en Firebase Authentication.
                </p>
              </div>

              {ownPwMsg && (
                <div
                  className={`p-3 rounded-xl text-xs font-semibold ${
                    ownPwMsg.type === 'success'
                      ? 'bg-emerald-500/10 border border-emerald-500/30 text-emerald-400'
                      : 'bg-rose-500/10 border border-rose-500/30 text-rose-400'
                  }`}
                >
                  {ownPwMsg.text}
                </div>
              )}

              <form onSubmit={handleOwnPasswordChange} className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Contraseña actual
                  </label>
                  <input
                    type="password"
                    required
                    value={ownCurrentPw}
                    onChange={(e) => setOwnCurrentPw(e.target.value)}
                    placeholder="••••••••"
                    className="w-full px-3 py-2 bg-[#070b14] border border-slate-700 rounded-xl text-xs text-white focus:outline-none focus:border-cyan-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Nueva contraseña (mín. 8)
                  </label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={ownNewPw}
                    onChange={(e) => setOwnNewPw(e.target.value)}
                    placeholder="••••••••"
                    className="w-full px-3 py-2 bg-[#070b14] border border-slate-700 rounded-xl text-xs text-white focus:outline-none focus:border-cyan-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Confirmar nueva contraseña
                  </label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={ownConfirmPw}
                    onChange={(e) => setOwnConfirmPw(e.target.value)}
                    placeholder="••••••••"
                    className="w-full px-3 py-2 bg-[#070b14] border border-slate-700 rounded-xl text-xs text-white focus:outline-none focus:border-cyan-500"
                  />
                </div>
                <div className="sm:col-span-3">
                  <button
                    type="submit"
                    disabled={ownPwLoading}
                    className="inline-flex items-center gap-2 px-4 py-2 bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-slate-950 font-bold text-xs rounded-xl shadow-md transition cursor-pointer"
                  >
                    <KeyRound className="w-3.5 h-3.5" />
                    {ownPwLoading ? 'Actualizando...' : 'Actualizar Contraseña'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* Tab: Dominio .COM y Despliegue */}
      {activeTab === 'dominio' && (
        <div className="bg-[#0d1527] border border-slate-800/80 rounded-2xl p-6 shadow-xl space-y-6">
          <div className="pb-4 border-b border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2">
                <Globe className="w-5 h-5 text-cyan-400" />
                <h2 className="text-base font-bold text-white">
                  Conexión de Dominio Personalizado: Mi-inventario-CorpNess.com
                </h2>
              </div>
              <p className="text-xs text-slate-400 mt-1">
                Configuración completa, registros DNS, verificación de propagación en tiempo real y despliegue corporativo
              </p>
            </div>
            <div className="flex items-center gap-2 bg-emerald-500/10 border border-emerald-500/30 px-3 py-1.5 rounded-xl text-emerald-400 text-xs font-semibold">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
              firebase.json configurado con SPA
            </div>
          </div>

          {/* Quick Info Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-[#070b14] border border-slate-800 p-4 rounded-xl space-y-1">
              <span className="text-[11px] font-semibold text-slate-400">Dominio Asignado</span>
              <p className="text-sm font-bold text-cyan-400 font-mono truncate">Mi-inventario-CorpNess.com</p>
              <p className="text-[10px] text-slate-500">Raíz y subdominio www</p>
            </div>
            <div className="bg-[#070b14] border border-slate-800 p-4 rounded-xl space-y-1">
              <span className="text-[11px] font-semibold text-slate-400">Subdominio Alternativo</span>
              <p className="text-sm font-bold text-indigo-400 font-mono truncate">inventario.mi-inventario-corpness.com</p>
              <p className="text-[10px] text-slate-500">Para acceso directo al sistema</p>
            </div>
            <div className="bg-[#070b14] border border-slate-800 p-4 rounded-xl space-y-1">
              <span className="text-[11px] font-semibold text-slate-400">Proyecto Firebase</span>
              <p className="text-sm font-bold text-amber-400 font-mono truncate">plexiform-star-g4wsx</p>
              <p className="text-[10px] text-slate-500">Google Cloud / Firebase Activo</p>
            </div>
            <div className="bg-[#070b14] border border-slate-800 p-4 rounded-xl space-y-1">
              <span className="text-[11px] font-semibold text-slate-400">Certificado SSL (HTTPS)</span>
              <p className="text-sm font-bold text-emerald-400 flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5" />
                Automático (Let's Encrypt)
              </p>
              <p className="text-[10px] text-slate-500">Sin costo por Firebase</p>
            </div>
          </div>

          {/* DNS Live Tester Tool */}
          <div className="p-5 bg-gradient-to-br from-[#091122] to-[#070b14] border border-cyan-500/20 rounded-2xl space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-cyan-500/10 border border-cyan-500/30 flex items-center justify-center text-cyan-400">
                  <Radio className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-white flex items-center gap-2">
                    Comprobador de Propagación DNS en Tiempo Real
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    Consulta los servidores mundiales de DNS para verificar si tu dominio ya está apuntando a Firebase
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <select
                  value={selectedSubdomain}
                  onChange={(e) => setSelectedSubdomain(e.target.value as any)}
                  className="px-3 py-1.5 bg-[#070b14] border border-slate-700 rounded-xl text-xs text-white focus:outline-none focus:border-cyan-500"
                >
                  <option value="root">mi-inventario-corpness.com (Raíz)</option>
                  <option value="www">www.mi-inventario-corpness.com</option>
                  <option value="inventario">inventario.mi-inventario-corpness.com</option>
                </select>

                <button
                  type="button"
                  onClick={() => checkDnsPropagation(selectedSubdomain)}
                  disabled={dnsCheckLoading}
                  className="flex items-center gap-1.5 px-4 py-1.5 bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-slate-950 font-bold text-xs rounded-xl shadow-md transition cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${dnsCheckLoading ? 'animate-spin' : ''}`} />
                  {dnsCheckLoading ? 'Consultando...' : 'Verificar DNS'}
                </button>
              </div>
            </div>

            {dnsCheckResult && (
              <div
                className={`p-3.5 rounded-xl border text-xs flex items-start gap-3 ${
                  dnsCheckResult.status === 'success'
                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                    : dnsCheckResult.status === 'warning'
                    ? 'bg-amber-500/10 border-amber-500/30 text-amber-300'
                    : dnsCheckResult.status === 'pending'
                    ? 'bg-blue-500/10 border-blue-500/30 text-blue-300'
                    : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
                }`}
              >
                {dnsCheckResult.status === 'success' ? (
                  <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
                ) : (
                  <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0" />
                )}
                <div className="space-y-1">
                  <p className="font-bold">{dnsCheckResult.message}</p>
                  {dnsCheckResult.records && dnsCheckResult.records.length > 0 && (
                    <p className="font-mono text-[11px] opacity-80">
                      Respuestas DNS detectadas: {dnsCheckResult.records.join(', ')}
                    </p>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Step by Step Configuration */}
          <div className="space-y-6">
            {/* Step 1: Registrar DNS */}
            <div className="p-5 bg-[#070b14] border border-slate-800 rounded-2xl space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <span className="w-7 h-7 rounded-xl bg-cyan-500/20 text-cyan-400 font-black text-xs flex items-center justify-center border border-cyan-500/40">
                    1
                  </span>
                  <div>
                    <h3 className="font-bold text-sm text-white">
                      Agregar los Registros DNS en tu Proveedor de Dominio
                    </h3>
                    <p className="text-xs text-slate-400">
                      Ingresa al panel donde compraste <strong className="text-cyan-400 font-mono">Mi-inventario-CorpNess.com</strong> (GoDaddy, Namecheap, Cloudflare, Hostinger, etc.) y añade estos registros en la sección <strong>DNS Management / Administrador de DNS</strong>:
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    copyToClipboard(
                      `Tipo: A | Nombre: @ | Valor: 199.36.158.100\nTipo: CNAME | Nombre: www | Valor: plexiform-star-g4wsx.web.app.\nTipo: CNAME | Nombre: inventario | Valor: plexiform-star-g4wsx.web.app.\nTipo: TXT | Nombre: @ | Valor: firebase=plexiform-star-g4wsx`,
                      'all-dns'
                    )
                  }
                  className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white rounded-xl text-xs font-semibold transition cursor-pointer"
                >
                  {copiedText === 'all-dns' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  Copiar Todo para Soporte
                </button>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left font-mono text-xs bg-slate-950 rounded-xl border border-slate-800">
                  <thead>
                    <tr className="border-b border-slate-800 text-slate-400">
                      <th className="p-3">Tipo</th>
                      <th className="p-3">Nombre / Host</th>
                      <th className="p-3">Valor / Destino</th>
                      <th className="p-3">TTL</th>
                      <th className="p-3 text-right">Acción</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800 text-slate-300">
                    <tr className="hover:bg-slate-900/50">
                      <td className="p-3 text-emerald-400 font-bold">A</td>
                      <td className="p-3 text-cyan-300">@ <span className="text-[10px] text-slate-500 font-sans">(o dejar en blanco)</span></td>
                      <td className="p-3 text-white font-bold">199.36.158.100</td>
                      <td className="p-3 text-slate-400">Auto / 3600</td>
                      <td className="p-3 text-right">
                        <button
                          onClick={() => copyToClipboard('199.36.158.100', 'dns-a1')}
                          className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg text-[11px] inline-flex items-center gap-1 cursor-pointer"
                        >
                          {copiedText === 'dns-a1' ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                          Copiar IP
                        </button>
                      </td>
                    </tr>
                    <tr className="hover:bg-slate-900/50">
                      <td className="p-3 text-indigo-400 font-bold">CNAME</td>
                      <td className="p-3 text-cyan-300">www</td>
                      <td className="p-3 text-white">plexiform-star-g4wsx.web.app.</td>
                      <td className="p-3 text-slate-400">Auto / 3600</td>
                      <td className="p-3 text-right">
                        <button
                          onClick={() => copyToClipboard('plexiform-star-g4wsx.web.app.', 'dns-cname1')}
                          className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg text-[11px] inline-flex items-center gap-1 cursor-pointer"
                        >
                          {copiedText === 'dns-cname1' ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                          Copiar Destino
                        </button>
                      </td>
                    </tr>
                    <tr className="hover:bg-slate-900/50">
                      <td className="p-3 text-indigo-400 font-bold">CNAME</td>
                      <td className="p-3 text-cyan-300">inventario</td>
                      <td className="p-3 text-white">plexiform-star-g4wsx.web.app.</td>
                      <td className="p-3 text-slate-400">Auto / 3600</td>
                      <td className="p-3 text-right">
                        <button
                          onClick={() => copyToClipboard('plexiform-star-g4wsx.web.app.', 'dns-cname2')}
                          className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg text-[11px] inline-flex items-center gap-1 cursor-pointer"
                        >
                          {copiedText === 'dns-cname2' ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                          Copiar Destino
                        </button>
                      </td>
                    </tr>
                    <tr className="hover:bg-slate-900/50">
                      <td className="p-3 text-amber-400 font-bold">TXT</td>
                      <td className="p-3 text-cyan-300">@</td>
                      <td className="p-3 text-white">firebase=plexiform-star-g4wsx</td>
                      <td className="p-3 text-slate-400">Auto / 3600</td>
                      <td className="p-3 text-right">
                        <button
                          onClick={() => copyToClipboard('firebase=plexiform-star-g4wsx', 'dns-txt')}
                          className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg text-[11px] inline-flex items-center gap-1 cursor-pointer"
                        >
                          {copiedText === 'dns-txt' ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                          Copiar TXT
                        </button>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>

            {/* Step 2: Vincular en Firebase Hosting Console */}
            <div className="p-5 bg-[#070b14] border border-slate-800 rounded-2xl space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <span className="w-7 h-7 rounded-xl bg-cyan-500/20 text-cyan-400 font-black text-xs flex items-center justify-center border border-cyan-500/40">
                    2
                  </span>
                  <div>
                    <h3 className="font-bold text-sm text-white">
                      Registrar el Dominio en Firebase Hosting
                    </h3>
                    <p className="text-xs text-slate-400">
                      Conecta el dominio a tu sitio en la consola oficial de Google Firebase
                    </p>
                  </div>
                </div>

                <a
                  href="https://console.firebase.google.com/project/plexiform-star-g4wsx/hosting/sites"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold rounded-xl text-xs transition cursor-pointer"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Abrir Firebase Hosting
                </a>
              </div>

              <div className="p-4 bg-slate-950 rounded-xl border border-slate-800 text-xs text-slate-300 space-y-2">
                <p>1. En la consola de Firebase Hosting, haz clic en el botón <strong>"Agregar dominio personalizado"</strong> (Add custom domain).</p>
                <p>2. Escribe exactamente: <code className="text-cyan-400 font-bold font-mono">mi-inventario-corpness.com</code> (y opcionalmente marca redirigir a <code className="text-cyan-400 font-mono">www.mi-inventario-corpness.com</code>).</p>
                <p>3. Firebase validará los registros DNS y emitirá el certificado SSL HTTPS Let's Encrypt de forma 100% automática.</p>
              </div>
            </div>

            {/* Step 3: Autorizar en Firebase Authentication */}
            <div className="p-5 bg-[#070b14] border border-slate-800 rounded-2xl space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <span className="w-7 h-7 rounded-xl bg-amber-500/20 text-amber-400 font-black text-xs flex items-center justify-center border border-amber-500/40">
                    3
                  </span>
                  <div>
                    <h3 className="font-bold text-sm text-white flex items-center gap-2">
                      <Shield className="w-4 h-4 text-amber-400" />
                      Autorizar el Dominio en Firebase Authentication (Requerido)
                    </h3>
                    <p className="text-xs text-slate-400">
                      Para que los usuarios puedan iniciar sesión desde <code className="text-cyan-400">Mi-inventario-CorpNess.com</code> sin errores de seguridad
                    </p>
                  </div>
                </div>

                <a
                  href="https://console.firebase.google.com/project/plexiform-star-g4wsx/authentication/settings"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold rounded-xl text-xs transition cursor-pointer"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Abrir Configuración de Auth
                </a>
              </div>

              <div className="p-4 bg-slate-950 rounded-xl border border-slate-800 text-xs text-slate-300 space-y-2">
                <p>1. Ve a la pestaña <strong>Dominios autorizados</strong> (Authorized domains) dentro de Firebase Authentication &gt; Configuración.</p>
                <p>2. Haz clic en <strong>"Agregar dominio"</strong> y añade:</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 my-2 font-mono">
                  <div className="p-2 bg-[#070b14] border border-slate-800 rounded-lg flex items-center justify-between text-cyan-300">
                    <span>mi-inventario-corpness.com</span>
                    <button
                      onClick={() => copyToClipboard('mi-inventario-corpness.com', 'auth-d1')}
                      className="text-slate-400 hover:text-white"
                    >
                      {copiedText === 'auth-d1' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                  <div className="p-2 bg-[#070b14] border border-slate-800 rounded-lg flex items-center justify-between text-cyan-300">
                    <span>www.mi-inventario-corpness.com</span>
                    <button
                      onClick={() => copyToClipboard('www.mi-inventario-corpness.com', 'auth-d2')}
                      className="text-slate-400 hover:text-white"
                    >
                      {copiedText === 'auth-d2' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>
                <p className="text-slate-400">
                  Esto evita el error <code className="text-rose-400 font-mono">auth/unauthorized-domain</code> al iniciar sesión con usuario/contraseña o Google.
                </p>
              </div>
            </div>

            {/* Step 4: Despliegue de Código */}
            <div className="p-5 bg-[#070b14] border border-slate-800 rounded-2xl space-y-3">
              <div className="flex items-center gap-3">
                <span className="w-7 h-7 rounded-xl bg-cyan-500/20 text-cyan-400 font-black text-xs flex items-center justify-center border border-cyan-500/40">
                  4
                </span>
                <div>
                  <h3 className="font-bold text-sm text-white">
                    Comando de Despliegue a Firebase Hosting
                  </h3>
                  <p className="text-xs text-slate-400">
                    El archivo <code className="text-cyan-400">firebase.json</code> ya está configurado con reescrituras SPA para que las rutas <code className="text-cyan-400">/login</code>, <code className="text-cyan-400">/dashboard</code>, <code className="text-cyan-400">/inventario</code> funcionen directamente al recargar
                  </p>
                </div>
              </div>

              <div className="flex items-center justify-between p-3.5 bg-slate-950 rounded-xl border border-slate-800 font-mono text-xs text-emerald-400">
                <code>npm run build && npm run deploy:hosting</code>
                <button
                  onClick={() => copyToClipboard('npm run build && npm run deploy:hosting', 'cmd-deploy')}
                  className="text-slate-400 hover:text-white cursor-pointer ml-2"
                >
                  {copiedText === 'cmd-deploy' ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Tab: Apariencia & Tema (Claro / Oscuro) */}
      {activeTab === 'apariencia' && (
        <div className="bg-[#0d1527] border border-slate-800/80 rounded-2xl p-6 shadow-xl space-y-6">
          <div className="flex items-start justify-between flex-wrap gap-4 pb-4 border-b border-slate-800/80">
            <div>
              <h2 className="text-base font-bold text-white flex items-center gap-2">
                <Palette className="w-5 h-5 text-cyan-400" />
                Configuración de Apariencia y Tema del Sistema
              </h2>
              <p className="text-xs text-slate-400 mt-1">
                Selecciona tu modo de visualización preferido. El tema seleccionado se guarda de forma persistente y se aplica automáticamente en todo el sistema.
              </p>
            </div>
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl border border-slate-700 bg-[#070b14] text-xs font-mono text-slate-300">
              <span>Tema Activo:</span>
              <strong className={isDark ? 'text-amber-400' : 'text-indigo-400'}>
                {isDark ? '🌙 Modo Oscuro (Noche)' : '☀️ Modo Claro (Día)'}
              </strong>
            </div>
          </div>

          {/* Theme Cards Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Dark Mode Card */}
            <div
              onClick={() => setTheme('dark')}
              className={`p-6 rounded-2xl border-2 transition-all cursor-pointer relative overflow-hidden group ${
                isDark
                  ? 'border-cyan-500 bg-[#090f1d] shadow-lg shadow-cyan-950/40 ring-1 ring-cyan-500/50'
                  : 'border-slate-800 bg-[#0b1220] hover:border-slate-700 opacity-80 hover:opacity-100'
              }`}
            >
              <div className="flex items-center justify-between mb-4">
                <div className="w-12 h-12 rounded-xl bg-slate-900 border border-slate-800 flex items-center justify-center text-amber-400 shadow-inner">
                  <Moon className="w-6 h-6" />
                </div>
                {isDark ? (
                  <span className="flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-extrabold bg-emerald-500/10 text-emerald-400 border border-emerald-500/30">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Activo
                  </span>
                ) : (
                  <span className="text-[11px] font-semibold text-slate-500 group-hover:text-slate-300">
                    Clic para activar
                  </span>
                )}
              </div>

              <h3 className="text-base font-bold text-white mb-1">
                Modo Oscuro (Navy & Slate)
              </h3>
              <p className="text-xs text-slate-400 mb-4">
                Fondo oscuro profundo (#0a0f1d) con acentos cian e índigo de alta tecnología. Diseñado para reducir el cansancio visual en jornadas prolongadas.
              </p>

              {/* Mini Preview Swatches */}
              <div className="p-3 bg-[#070b14] rounded-xl border border-slate-800/80 flex items-center justify-between text-[11px] text-slate-400 font-mono">
                <div className="flex items-center gap-2">
                  <div className="w-4 h-4 rounded bg-[#0a0f1d] border border-slate-700" />
                  <div className="w-4 h-4 rounded bg-[#11192e] border border-slate-700" />
                  <div className="w-4 h-4 rounded bg-cyan-500" />
                </div>
                <span>Ideal para baja luz</span>
              </div>
            </div>

            {/* Light Mode Card */}
            <div
              onClick={() => setTheme('light')}
              className={`p-6 rounded-2xl border-2 transition-all cursor-pointer relative overflow-hidden group ${
                !isDark
                  ? 'border-amber-500 bg-white shadow-lg shadow-amber-500/10 ring-1 ring-amber-500/50'
                  : 'border-slate-800 bg-[#0b1220] hover:border-slate-700 opacity-80 hover:opacity-100'
              }`}
            >
              <div className="flex items-center justify-between mb-4">
                <div className="w-12 h-12 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-600 shadow-inner">
                  <Sun className="w-6 h-6" />
                </div>
                {!isDark ? (
                  <span className="flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-extrabold bg-emerald-500/10 text-emerald-600 border border-emerald-500/30">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Activo
                  </span>
                ) : (
                  <span className="text-[11px] font-semibold text-slate-500 group-hover:text-slate-300">
                    Clic para activar
                  </span>
                )}
              </div>

              <h3 className="text-base font-bold text-slate-900 mb-1">
                Modo Claro (Clean Daylight)
              </h3>
              <p className="text-xs text-slate-600 mb-4">
                Superficies nítidas en blanco y pizarra suave (#f8fafc) con texto de alto contraste. Recomendado para ambientes muy iluminados y mostrador de atención.
              </p>

              {/* Mini Preview Swatches */}
              <div className="p-3 bg-slate-100 rounded-xl border border-slate-200 flex items-center justify-between text-[11px] text-slate-600 font-mono">
                <div className="flex items-center gap-2">
                  <div className="w-4 h-4 rounded bg-[#f8fafc] border border-slate-300" />
                  <div className="w-4 h-4 rounded bg-white border border-slate-300" />
                  <div className="w-4 h-4 rounded bg-cyan-600" />
                </div>
                <span>Luz natural y mostrador</span>
              </div>
            </div>
          </div>

          {/* Quick toggle info note */}
          <div className="p-4 bg-cyan-950/20 border border-cyan-800/40 rounded-xl text-xs text-slate-300 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <Sun className="w-4 h-4 text-amber-400 shrink-0" />
              <p>
                <strong>Acceso Rápido:</strong> También puedes cambiar de tema en cualquier momento haciendo clic en el botón de sol/luna ubicado en la barra superior (Navbar).
              </p>
            </div>
            <button
              onClick={() => setTheme(isDark ? 'light' : 'dark')}
              className="px-3 py-1.5 bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-xs rounded-lg transition shrink-0 cursor-pointer"
            >
              Alternar Tema Ahora
            </button>
          </div>
        </div>
      )}

      {/* Tab: Conciliación PEPS/FIFO & Respaldo (Solo Administrador — Etapa 1 Solo Lectura) */}
      {activeTab === 'conciliacion' && isAdmin && (
        <div className="space-y-6">
          {/* Header Status Card */}
          <div className="bg-[#0d1527] border border-slate-800/80 rounded-2xl p-6 shadow-xl space-y-4">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-slate-800">
              <div>
                <h2 className="text-base font-bold text-white flex items-center gap-2">
                  <ShieldCheck className="w-5 h-5 text-cyan-400" />
                  Conciliación PEPS/FIFO & Respaldo Completo (Solo Administrador)
                </h2>
                <p className="text-xs text-slate-400 mt-1">
                  Herramientas de auditoría de solo lectura para respaldar Firestore y verificar la valoración oficial PEPS/FIFO antes de cualquier migración.
                </p>
              </div>
              <span className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl text-xs font-bold bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 shrink-0">
                <Lock className="w-3.5 h-3.5" />
                {dashboardStatsInitialized
                  ? `Contadores Activos (${dashboardFinancialSummary.lastReconciledAt?.slice(0, 10) || 'Conciliado'})`
                  : 'Etapa 1: Solo Lectura (0 escrituras en Firebase)'}
              </span>
            </div>

            {/* Step 1: Full Backup */}
            <div className="p-5 bg-[#070b14] border border-slate-800 rounded-2xl space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-3">
                  <span className="w-7 h-7 rounded-xl bg-cyan-500/20 text-cyan-400 font-black text-xs flex items-center justify-center border border-cyan-500/40 shrink-0">
                    1
                  </span>
                  <div>
                    <h3 className="text-sm font-bold text-white">
                      Respaldo Completo de Base de Datos — 14 Colecciones (JSON + SHA-256)
                    </h3>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Exporta de forma paginada (500 docs/lote por <code className="text-cyan-400">documentId()</code>) las 14 colecciones completas con huella SHA-256 y verificación de integridad. No sobrescribe respaldos previos ni modifica Firebase.
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <label className="px-3.5 py-2 bg-slate-800 hover:bg-slate-700 text-cyan-300 border border-slate-700 font-bold text-xs rounded-xl transition cursor-pointer flex items-center gap-1.5">
                    <Upload className="w-3.5 h-3.5" />
                    <span>{verifyLoading ? 'Verificando...' : 'Verificar SHA-256 (.json)'}</span>
                    <input
                      type="file"
                      accept=".json,application/json"
                      onChange={handleVerifyBackupFile}
                      disabled={verifyLoading}
                      className="hidden"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={handleRunAdminBackup}
                    disabled={backupRunning}
                    className="px-4 py-2 bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-slate-950 font-bold text-xs rounded-xl shadow-md transition cursor-pointer flex items-center gap-2 shrink-0"
                  >
                    {backupRunning ? (
                      <RefreshCw className="w-4 h-4 animate-spin" />
                    ) : (
                      <Download className="w-4 h-4" />
                    )}
                    {backupRunning ? 'Generando respaldo...' : 'Descargar Respaldo Completo (14 Col.)'}
                  </button>
                </div>
              </div>

              {backupRunning && backupProgress && (
                <div className="space-y-1.5">
                  <div className="flex justify-between text-[11px] text-cyan-300 font-mono">
                    <span>{backupProgress.label}</span>
                    <span>{Math.round(backupProgress.pct)}%</span>
                  </div>
                  <div className="w-full h-2 bg-slate-900 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-cyan-500 transition-all duration-300"
                      style={{ width: `${Math.min(100, Math.max(5, backupProgress.pct))}%` }}
                    />
                  </div>
                </div>
              )}

              {backupError && (
                <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{backupError}</span>
                </div>
              )}

              {backupResult && (
                <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30 space-y-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-emerald-300 font-bold">
                      <FileCheck2 className="w-4 h-4" />
                      <span>Respaldo descargado: {backupResult.fileName}</span>
                    </div>
                    <span className="text-[11px] font-mono text-emerald-200">
                      {backupResult.totalCollections} colecciones |{' '}
                      <strong>{backupResult.totalDocuments.toLocaleString('es-PE')}</strong> docs |{' '}
                      {(backupResult.sizeBytes / (1024 * 1024)).toFixed(2)} MB
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 p-2.5 bg-slate-950 rounded-lg border border-slate-800 font-mono text-[11px] text-cyan-300">
                    <span className="truncate">SHA-256: {backupResult.sha256}</span>
                    <button
                      type="button"
                      onClick={() => copyToClipboard(backupResult.sha256, 'backup-sha256')}
                      className="px-2 py-1 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-md inline-flex items-center gap-1 shrink-0 cursor-pointer"
                    >
                      {copiedText === 'backup-sha256' ? (
                        <Check className="w-3 h-3 text-emerald-400" />
                      ) : (
                        <Copy className="w-3 h-3" />
                      )}
                      Copiar
                    </button>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2 font-mono text-[11px]">
                    {[
                      ['skus', backupResult.counts.skus],
                      ['ingresos', backupResult.counts.ingresos],
                      ['salidas', backupResult.counts.salidas],
                      ['devoluciones', backupResult.counts.devoluciones],
                      ['ventasDirectas', backupResult.counts.ventasDirectas],
                      ['ventasDirectasAbonos', backupResult.counts.ventasDirectasAbonos],
                      ['despachos_masivos', backupResult.counts.despachos_masivos],
                      ['proveedores', backupResult.counts.proveedores],
                      ['marcas', backupResult.counts.marcas],
                      ['categorias', backupResult.counts.categorias],
                      ['clientes', backupResult.counts.clientes],
                      ['configuracion', backupResult.counts.configuracion],
                      ['audit_logs', backupResult.counts.audit_logs],
                      ['backups_reconciliacion', backupResult.counts.backups_reconciliacion],
                    ].map(([colName, colCount]) => (
                      <div
                        key={String(colName)}
                        className="p-2 bg-slate-950/70 rounded-lg border border-slate-800 text-slate-300 truncate"
                        title={`${colName}: ${colCount}`}
                      >
                        <span className="block text-[10px] text-slate-400 truncate">{colName}</span>
                        <strong className="text-white">{colCount}</strong>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {verifyResult && (
                <div
                  className={`p-4 rounded-xl border space-y-2 text-xs ${
                    verifyResult.valid
                      ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
                      : 'bg-rose-500/10 border-rose-500/30 text-rose-200'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 font-bold">
                    <div className="flex items-center gap-2">
                      {verifyResult.valid ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                      ) : (
                        <XCircle className="w-4 h-4 text-rose-400" />
                      )}
                      <span>
                        {verifyResult.valid
                          ? `Integridad SHA-256 VERIFICADA (${verifyResult.fileName || 'archivo'})`
                          : `Verificación FALLIDA (${verifyResult.fileName || 'archivo'})`}
                      </span>
                    </div>
                    <span className="font-mono text-[11px]">
                      {verifyResult.totalCollections} colecciones / {verifyResult.totalDocuments.toLocaleString('es-PE')} docs
                    </span>
                  </div>
                  {verifyResult.computedSha256 && (
                    <p className="font-mono text-[11px] truncate text-cyan-300">
                      SHA-256 calculado: {verifyResult.computedSha256}
                    </p>
                  )}
                  {verifyResult.mismatches.length > 0 && (
                    <ul className="list-disc list-inside text-[11px] text-rose-300 space-y-0.5">
                      {verifyResult.mismatches.map((m, idx) => (
                        <li key={idx}>{m}</li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>

            {/* Step 2: Read-Only PEPS/FIFO Simulation */}
            <div className="p-5 bg-[#070b14] border border-slate-800 rounded-2xl space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-3">
                  <span className="w-7 h-7 rounded-xl bg-cyan-500/20 text-cyan-400 font-black text-xs flex items-center justify-center border border-cyan-500/40 shrink-0">
                    2
                  </span>
                  <div>
                    <h3 className="text-sm font-bold text-white">
                      Simulación de Conciliación PEPS/FIFO (Solo Lectura — 0 escrituras)
                    </h3>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Ejecuta el motor oficial de Identificación Específica + PEPS/FIFO sobre todo el historial, verifica invariantes y lista excepciones pendientes.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleRunAdminSimulation}
                  disabled={simRunning}
                  className="px-4 py-2 bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-bold text-xs rounded-xl shadow-md transition cursor-pointer flex items-center gap-2 shrink-0"
                >
                  {simRunning ? (
                    <RefreshCw className="w-4 h-4 animate-spin" />
                  ) : (
                    <Play className="w-4 h-4" />
                  )}
                  {simRunning ? 'Simulando...' : 'Ejecutar Simulación PEPS/FIFO'}
                </button>
              </div>

              {simRunning && simProgress && (
                <div className="space-y-1.5">
                  <div className="flex justify-between text-[11px] text-emerald-300 font-mono">
                    <span>{simProgress.label}</span>
                    <span>{Math.round(simProgress.pct)}%</span>
                  </div>
                  <div className="w-full h-2 bg-slate-900 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-emerald-500 transition-all duration-300"
                      style={{ width: `${Math.min(100, Math.max(5, simProgress.pct))}%` }}
                    />
                  </div>
                </div>
              )}

              {simError && (
                <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{simError}</span>
                </div>
              )}

              {simReport && (
                <div className="space-y-4 pt-2">
                  {/* Invariants Bar */}
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold border ${
                        simReport.invariants.allPassed
                          ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                          : 'bg-rose-500/10 text-rose-400 border-rose-500/30'
                      }`}
                    >
                      {simReport.invariants.allPassed ? (
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      ) : (
                        <XCircle className="w-3.5 h-3.5" />
                      )}
                      {simReport.invariants.allPassed
                        ? 'Todas las invariantes verificadas'
                        : 'Revisar invariantes'}
                    </span>
                    <span className="px-2.5 py-1 rounded-lg text-[11px] font-mono bg-slate-900 border border-slate-800 text-slate-300">
                      Suma SKU = Unidades:{' '}
                      <strong className={simReport.invariants.sumSkuStockMatchesTotalUnits ? 'text-emerald-400' : 'text-rose-400'}>
                        {simReport.invariants.sumSkuStockMatchesTotalUnits ? 'OK' : 'FALLO'}
                      </strong>
                    </span>
                    <span className="px-2.5 py-1 rounded-lg text-[11px] font-mono bg-slate-900 border border-slate-800 text-slate-300">
                      Buckets = Total SKUs:{' '}
                      <strong className={simReport.invariants.bucketsSumMatchesTotalSkus ? 'text-emerald-400' : 'text-rose-400'}>
                        {simReport.invariants.bucketsSumMatchesTotalSkus ? 'OK' : 'FALLO'}
                      </strong>
                    </span>
                    <span className="px-2.5 py-1 rounded-lg text-[11px] font-mono bg-slate-900 border border-slate-800 text-slate-300">
                      Lotes Multi-Unidad:{' '}
                      <strong className={simReport.invariants.zeroMultiUnitCorrupted ? 'text-emerald-400' : 'text-amber-400'}>
                        {simReport.exceptions.multiUnitLots.length} lote(s) /{' '}
                        {simReport.exceptions.estadoUnidadSummary.multiUnitAffectedCount} afectados
                      </strong>
                    </span>
                    <span className="px-2.5 py-1 rounded-lg text-[11px] font-mono bg-slate-900 border border-slate-800 text-slate-300">
                      Dual-IMEI 1 Unidad Física:{' '}
                      <strong className={simReport.invariants.dualImeiSingleUnitVerified ? 'text-emerald-400' : 'text-rose-400'}>
                        {simReport.invariants.dualImeiSingleUnitVerified
                          ? `OK (${simReport.kpis.activeImeiPhysicalUnitsCount} eq. / ${simReport.kpis.activeImeiLockDocsCount} locks)`
                          : 'FALLO'}
                      </strong>
                    </span>
                  </div>

                  {/* Executive KPI Cards */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    <div className="p-3.5 rounded-xl bg-slate-950 border border-cyan-500/30">
                      <span className="text-[10px] font-bold uppercase text-cyan-400">
                        Valoración Oficial PEPS/FIFO
                      </span>
                      <p className="text-lg font-extrabold text-white font-mono mt-1">
                        S/{' '}
                        {simReport.kpis.valorInventarioPeps.toLocaleString('es-PE', {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}
                      </p>
                      <p className="text-[10px] text-slate-400 mt-1 font-mono">
                        Ref. FIFO puro: S/{' '}
                        {simReport.kpis.valorFifoCronologicoPuro.toLocaleString('es-PE', {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}
                      </p>
                    </div>

                    <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800">
                      <span className="text-[10px] font-bold uppercase text-slate-400">
                        Catálogo & Existencias
                      </span>
                      <p className="text-lg font-extrabold text-white font-mono mt-1">
                        {simReport.kpis.totalSkus} SKUs / {simReport.kpis.totalUnidadesDisponibles} u.
                      </p>
                      <p className="text-[10px] text-slate-400 mt-1 font-mono">
                        Normal: {simReport.kpis.skusStockNormal} | Bajo: {simReport.kpis.skusStockBajo} | Agot: {simReport.kpis.skusAgotados}
                      </p>
                    </div>

                    <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800">
                      <span className="text-[10px] font-bold uppercase text-slate-400">
                        Históricos Independientes (Literal)
                      </span>
                      <p className="text-xs font-bold text-emerald-400 font-mono mt-1">
                        Ingresos: S/{' '}
                        {simReport.kpis.totalHistoricoIngresosMonto.toLocaleString('es-PE', {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}{' '}
                        ({simReport.kpis.totalHistoricoIngresosUnidades} u.)
                      </p>
                      <p className="text-[10px] text-cyan-300 font-mono mt-0.5">
                        Ajuste devol. sin cant.: +S/{' '}
                        {simReport.kpis.ajusteDevolucionesSinCantidadMonto.toLocaleString('es-PE', {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}{' '}
                        ({simReport.kpis.ajusteDevolucionesSinCantidadCount} reg.)
                      </p>
                      <p className="text-xs font-bold text-amber-300 font-mono mt-1">
                        Salidas: S/{' '}
                        {simReport.kpis.totalHistoricoSalidasMonto.toLocaleString('es-PE', {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}{' '}
                        ({simReport.kpis.totalHistoricoSalidasUnidades} u., {simReport.kpis.salidasHistoricasSinCostoCount} sin costo)
                      </p>
                    </div>

                    <div className="p-3.5 rounded-xl bg-slate-950 border border-amber-500/30">
                      <span className="text-[10px] font-bold uppercase text-amber-400">
                        Excepciones Detectadas
                      </span>
                      <p className="text-xs text-slate-200 font-mono mt-1">
                        Sin costo: <strong className="text-amber-300">{simReport.kpis.unidadesSinCostoCount} unds</strong> ({simReport.kpis.skusSinCostoCount} SKUs)
                      </p>
                      <p className="text-xs text-slate-200 font-mono mt-0.5">
                        Stock negativo: <strong className="text-rose-400">{simReport.exceptions.negativeStockSkus.length} SKUs</strong>
                      </p>
                      <p className="text-xs text-slate-200 font-mono mt-0.5">
                        Devol. sin enlace / dañadas:{' '}
                        <strong className="text-cyan-300">
                          {simReport.exceptions.unlinkedAcceptedDevoluciones.length} / {simReport.exceptions.damagedDevolucionesWithIngreso.length}
                        </strong>
                      </p>
                    </div>
                  </div>

                  {/* Exception Details: Zero-cost units & Negative stock SKUs */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-2">
                      <h4 className="text-xs font-bold text-amber-400">
                        Unidades Físicas Disponibles Sin Costo ({simReport.kpis.unidadesSinCostoCount} unds)
                      </h4>
                      {simReport.exceptions.zeroCostUnits.length === 0 ? (
                        <p className="text-xs text-slate-500">Sin unidades disponibles con costo S/ 0.</p>
                      ) : (
                        <div className="overflow-x-auto">
                          <table className="w-full text-left text-[11px] font-mono">
                            <thead>
                              <tr className="text-slate-400 border-b border-slate-800">
                                <th className="py-1.5 pr-2">SKU</th>
                                <th className="py-1.5 pr-2">Ingreso</th>
                                <th className="py-1.5 pr-2">Serie/IMEI</th>
                                <th className="py-1.5 text-right">Unds</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-800/60 text-slate-300">
                              {simReport.exceptions.zeroCostUnits.map((u) => (
                                <tr key={u.unitId}>
                                  <td className="py-1.5 pr-2 text-cyan-300">{u.sku}</td>
                                  <td className="py-1.5 pr-2 truncate max-w-[140px]">{u.ingresoId}</td>
                                  <td className="py-1.5 pr-2">{u.imei1 || u.serie || '—'}</td>
                                  <td className="py-1.5 text-right font-bold text-amber-300">
                                    {u.cantidadDisponible}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>

                    <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-2">
                      <h4 className="text-xs font-bold text-rose-400">
                        SKUs con Stock Matemático Negativo ({simReport.exceptions.negativeStockSkus.length})
                      </h4>
                      {simReport.exceptions.negativeStockSkus.length === 0 ? (
                        <p className="text-xs text-slate-500">No se detectaron SKUs con stock negativo.</p>
                      ) : (
                        <div className="overflow-x-auto">
                          <table className="w-full text-left text-[11px] font-mono">
                            <thead>
                              <tr className="text-slate-400 border-b border-slate-800">
                                <th className="py-1.5 pr-2">SKU</th>
                                <th className="py-1.5 pr-2">Producto</th>
                                <th className="py-1.5 text-right">Ing / Sal</th>
                                <th className="py-1.5 text-right">Raw</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-800/60 text-slate-300">
                              {simReport.exceptions.negativeStockSkus.map((item) => (
                                <tr key={item.sku}>
                                  <td className="py-1.5 pr-2 text-cyan-300">{item.sku}</td>
                                  <td className="py-1.5 pr-2 truncate max-w-[160px] font-sans">
                                    {item.producto}
                                  </td>
                                  <td className="py-1.5 text-right">
                                    {item.ingresosUnidades}/{item.salidasUnidades}
                                  </td>
                                  <td className="py-1.5 text-right font-bold text-rose-400">
                                    {item.stockMatematicoRaw}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* estadoUnidad Audit Breakdown */}
                  <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h4 className="text-xs font-bold text-white">
                          Auditoría Individual de estadoUnidad (Solo Lectura)
                        </h4>
                        <p className="text-[11px] text-slate-400 font-mono mt-0.5">
                          Firestore DISPONIBLE: {simReport.exceptions.estadoUnidadSummary.firestoreDisponibleUnits} u. | Motor PEPS: {simReport.exceptions.estadoUnidadSummary.engineAvailableUnits} u. | Diferencia neta: +{simReport.exceptions.estadoUnidadSummary.netDifference} u.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowEstadoUnidadDetail((v) => !v)}
                        className="px-3 py-1 bg-slate-800 hover:bg-slate-700 text-cyan-300 text-[11px] font-bold rounded-lg cursor-pointer"
                      >
                        {showEstadoUnidadDetail
                          ? 'Ocultar detalle'
                          : `Ver detalle (${simReport.exceptions.estadoUnidadItems.length} registros)`}
                      </button>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-[11px] font-mono">
                      <div className="p-2 bg-[#070b14] rounded-lg border border-slate-800 text-slate-300">
                        Exceso vendido: <strong className="text-amber-300">{simReport.exceptions.estadoUnidadSummary.excessSoldCount}</strong>
                      </div>
                      <div className="p-2 bg-[#070b14] rounded-lg border border-slate-800 text-slate-300">
                        Huérfanos: <strong className="text-slate-200">{simReport.exceptions.estadoUnidadSummary.orphanBlankCount}</strong>
                      </div>
                      <div className="p-2 bg-[#070b14] rounded-lg border border-slate-800 text-slate-300">
                        Devol. dañada: <strong className="text-rose-400">{simReport.exceptions.estadoUnidadSummary.damagedDevCount}</strong>
                      </div>
                      <div className="p-2 bg-[#070b14] rounded-lg border border-slate-800 text-slate-300">
                        Swap mismo SKU: <strong className="text-cyan-300">{simReport.exceptions.estadoUnidadSummary.sameSkuSwapCount}</strong>
                      </div>
                      <div className="p-2 bg-[#070b14] rounded-lg border border-slate-800 text-slate-300">
                        Déficit SALIDA: <strong className="text-indigo-300">{simReport.exceptions.estadoUnidadSummary.deficitSalCount}</strong>
                      </div>
                    </div>

                    {showEstadoUnidadDetail && simReport.exceptions.estadoUnidadItems.length > 0 && (
                      <div className="overflow-x-auto max-h-64 overflow-y-auto border border-slate-800 rounded-lg">
                        <table className="w-full text-left text-[11px] font-mono">
                          <thead className="sticky top-0 bg-[#080d1a] text-slate-400 border-b border-slate-800">
                            <tr>
                              <th className="p-2">Ingreso</th>
                              <th className="p-2">SKU</th>
                              <th className="p-2">Actual</th>
                              <th className="p-2">Esperado</th>
                              <th className="p-2">Categoría</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-800/60 text-slate-300">
                            {simReport.exceptions.estadoUnidadItems.slice(0, 100).map((row) => (
                              <tr key={`${row.ingresoId}-${row.categoriaDiscrepancia}`}>
                                <td className="p-2">{row.ingresoId}</td>
                                <td className="p-2 text-cyan-300">{row.sku || '—'}</td>
                                <td className="p-2">{row.estadoFirestore}</td>
                                <td className="p-2 text-emerald-400">{row.estadoEsperado}</td>
                                <td className="p-2 text-amber-300">{row.categoriaDiscrepancia}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Step 3: Etapa 2 Code Prepared — Execution Explicitly Locked Until Final Production Authorization */}
            <div className="p-5 bg-[#070b14] border border-amber-500/30 rounded-2xl space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-start gap-3">
                  <span className="w-7 h-7 rounded-xl bg-amber-500/20 text-amber-400 font-black text-xs flex items-center justify-center border border-amber-500/40 shrink-0">
                    3
                  </span>
                  <div>
                    <h3 className="text-sm font-bold text-amber-300 flex items-center gap-2">
                      <Lock className="w-4 h-4" />
                      Migración Etapa 2 en Firebase (Código Preparado — Ejecución Bloqueada)
                    </h3>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Motor Etapa 2, detección delta T0/T1 (altas, cambios y eliminaciones), bloqueos dual-IMEI y recuperación en 2 niveles preparados y verificados con 0 escrituras. La ejecución en Firebase permanece bloqueada hasta tu autorización expresa final.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled
                  className="px-4 py-2 bg-slate-800 text-slate-500 border border-slate-700 font-bold text-xs rounded-xl cursor-not-allowed shrink-0 flex items-center gap-2"
                >
                  <Lock className="w-3.5 h-3.5" />
                  Bloqueado hasta Autorización Final
                </button>
              </div>
              <div className="p-2.5 bg-slate-950 rounded-lg border border-slate-800 font-mono text-[11px] text-slate-300 flex flex-wrap items-center justify-between gap-2">
                <span>
                  Respaldo Ref. (14 col. / {ETAPA2_REFERENCE_BACKUP.totalDocuments.toLocaleString('es-PE')} docs):{' '}
                  <strong className="text-cyan-300">{ETAPA2_REFERENCE_BACKUP.fileName}</strong>
                </span>
                <span className="text-emerald-400 truncate">
                  SHA-256: {ETAPA2_REFERENCE_BACKUP.sha256}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
