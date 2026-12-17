import React from 'react';
import { useInventory } from '../context/InventoryContext';
import { useTheme } from '../context/ThemeContext';
import { ModuleTab } from '../types';
import {
  Search,
  Scan,
  Bot,
  LogOut,
  User,
  Sun,
  Moon,
  Menu,
  KeyRound,
  X,
  CheckCircle2,
} from 'lucide-react';

interface NavbarProps {
  activeTab: ModuleTab;
  setActiveTab: (tab: ModuleTab) => void;
  onOpenMobileMenu?: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  activeTab: _activeTab,
  setActiveTab,
  onOpenMobileMenu,
}) => {
  const {
    searchTerm,
    setSearchTerm,
    currentUser,
    logoutUser,
    changeOwnPassword,
  } = useInventory();
  const { isDark, toggleTheme } = useTheme();
  const [scannerToast, setScannerToast] = React.useState(false);
  const [pwModalOpen, setPwModalOpen] = React.useState(false);
  const [pwCurrent, setPwCurrent] = React.useState('');
  const [pwNext, setPwNext] = React.useState('');
  const [pwConfirm, setPwConfirm] = React.useState('');
  const [pwLoading, setPwLoading] = React.useState(false);
  const [pwStatus, setPwStatus] = React.useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const handleNavbarPasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwStatus(null);
    if (pwNext.length < 8) {
      setPwStatus({ type: 'error', text: 'La nueva contraseña debe tener al menos 8 caracteres.' });
      return;
    }
    if (pwNext !== pwConfirm) {
      setPwStatus({ type: 'error', text: 'La confirmación no coincide con la nueva contraseña.' });
      return;
    }
    setPwLoading(true);
    try {
      const res = await changeOwnPassword(pwCurrent, pwNext);
      if (res.success) {
        setPwStatus({ type: 'success', text: 'Contraseña actualizada correctamente.' });
        setPwCurrent('');
        setPwNext('');
        setPwConfirm('');
      } else {
        setPwStatus({ type: 'error', text: res.error || 'No se pudo actualizar la contraseña.' });
      }
    } finally {
      setPwLoading(false);
    }
  };

  const handleScannerClick = () => {
    const input = document.getElementById('navbar-global-search-input') as HTMLInputElement | null;
    if (input) {
      input.focus();
      input.select();
    }
    setScannerToast(true);
    setTimeout(() => setScannerToast(false), 3500);
  };

  return (
    <header
      className={`sticky top-0 z-30 border-b transition-colors ${
        isDark
          ? 'bg-[#0b1220]/95 backdrop-blur-md text-white border-slate-800/80'
          : 'bg-white/95 backdrop-blur-md text-[#1B2149] border-[#E7F2F4]'
      }`}
    >
      <div className="w-full px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-[68px] gap-3">
          {/* Left: Mobile Menu Button + Clean Search Input */}
          <div className="flex items-center gap-3 flex-1 min-w-0 max-w-xl">
            {onOpenMobileMenu && (
              <button
                type="button"
                onClick={onOpenMobileMenu}
                aria-label="Abrir menú de navegación"
                className={`md:hidden p-2 rounded-xl border transition cursor-pointer shrink-0 ${
                  isDark
                    ? 'bg-slate-900 border-slate-700 text-slate-200 hover:bg-slate-800'
                    : 'bg-[#EFF9FA] border-[#D5EAEE] text-[#199B98] hover:bg-[#E1F4F6]'
                }`}
              >
                <Menu className="w-5 h-5" />
              </button>
            )}

            <div className="relative flex-1 max-w-md">
              <Search
                className={`w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none ${
                  isDark ? 'text-slate-400' : 'text-[#7E90A4]'
                }`}
              />
              <input
                id="navbar-global-search-input"
                type="text"
                placeholder="Buscar por SKU, Nombre, Serie, Marca..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className={`w-full pl-10 pr-4 py-2 rounded-full text-xs font-medium transition ${
                  isDark
                    ? 'bg-[#111a2e] border border-slate-700/80 text-slate-100 placeholder-slate-400 focus:border-[#20A6A1]'
                    : 'bg-[#F3FAFB] border border-[#DFEEF1] text-[#1B2149] placeholder-[#8A9BAE] focus:bg-white focus:border-[#199B98]'
                }`}
              />
            </div>
          </div>

          {/* Right: Clean Organized Actions & User Profile */}
          <div className="flex items-center gap-2 shrink-0">
            {/* Escáner SKU/Barras */}
            <button
              onClick={handleScannerClick}
              title="Activar foco en buscador para escáner USB de código de barras o IMEI"
              className={`hidden xl:flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-full border transition cursor-pointer whitespace-nowrap shrink-0 ${
                isDark
                  ? 'bg-[#111a2e] hover:bg-slate-800 text-slate-200 border-slate-700/80'
                  : 'bg-[#F4FBFC] hover:bg-[#E5F6F8] text-[#1B2149] border-[#DCECF0]'
              }`}
            >
              <Scan className="w-3.5 h-3.5 text-[#199B98]" />
              Escáner SKU/Barras
            </button>

            {/* Asistente IA (solo Administrador) */}
            {currentUser?.role === 'Administrador' && (
              <button
                onClick={() => setActiveTab('diagnostico_ia')}
                className="btn-brand-teal flex items-center gap-1.5 px-3.5 py-2 bg-[#20A6A1] hover:bg-[#168A86] text-white text-xs font-bold rounded-full shadow-sm transition cursor-pointer whitespace-nowrap shrink-0"
              >
                <Bot className="w-3.5 h-3.5 keep-white" />
                <span className="keep-white hidden sm:inline">Asistente IA</span>
              </button>
            )}

            {/* Selector de Modo Claro / Oscuro */}
            <button
              id="navbar-theme-toggle-btn"
              type="button"
              onClick={toggleTheme}
              title={isDark ? 'Cambiar a Modo Claro (Día)' : 'Cambiar a Modo Oscuro (Noche)'}
              aria-label={isDark ? 'Cambiar a Modo Claro' : 'Cambiar a Modo Oscuro'}
              className={`flex items-center gap-1.5 p-2 sm:px-3 sm:py-2 rounded-full border text-xs font-bold transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                isDark
                  ? 'bg-[#111a2e] hover:bg-slate-800 text-amber-300 border-amber-500/30'
                  : 'bg-[#FEF7D6] hover:bg-[#FDEEA8] text-[#8E6A00] border-[#F3DC86]'
              }`}
            >
              {isDark ? (
                <>
                  <Sun className="w-3.5 h-3.5 text-amber-400" />
                  <span className="hidden lg:inline text-[11px] font-bold">Modo Claro</span>
                </>
              ) : (
                <>
                  <Moon className="w-3.5 h-3.5 text-[#9A7400]" />
                  <span className="hidden lg:inline text-[11px] font-bold">Modo Oscuro</span>
                </>
              )}
            </button>

            {/* User Profile Chip */}
            {currentUser && (
              <div
                className={`flex items-center gap-2 pl-2.5 ml-0.5 border-l ${
                  isDark ? 'border-slate-800' : 'border-[#E6F1F4]'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <div className="hidden md:block text-right">
                    <p
                      className={`text-xs font-bold leading-none ${
                        isDark ? 'text-slate-100' : 'text-[#1B2149]'
                      }`}
                    >
                      {currentUser.nombre}
                    </p>
                    <p
                      className={`text-[10px] font-medium mt-0.5 ${
                        isDark ? 'text-slate-400' : 'text-[#73849A]'
                      }`}
                    >
                      {currentUser.role}
                    </p>
                  </div>
                  <div
                    className={`w-9 h-9 rounded-full flex items-center justify-center font-bold text-xs border ${
                      isDark
                        ? 'bg-[#199B98]/20 text-[#5CE1DC] border-[#20A6A1]/40'
                        : 'bg-[#E3F6F7] text-[#147F7C] border-[#BBE7E6]'
                    }`}
                  >
                    <User className="w-4 h-4" />
                  </div>
                </div>

                <button
                  id="navbar-change-password-btn"
                  type="button"
                  onClick={() => {
                    setPwStatus(null);
                    setPwModalOpen(true);
                  }}
                  title="Cambiar mi contraseña"
                  className={`p-2 rounded-full border transition cursor-pointer ${
                    isDark
                      ? 'bg-[#111a2e] hover:bg-slate-800 text-cyan-300 border-slate-700/80'
                      : 'bg-[#F4FBFC] hover:bg-[#E5F6F8] text-[#147F7C] border-[#DCECF0]'
                  }`}
                >
                  <KeyRound className="w-3.5 h-3.5" />
                </button>

                <button
                  id="navbar-logout-btn"
                  onClick={logoutUser}
                  title="Cerrar Sesión"
                  className={`p-2 rounded-full border transition cursor-pointer ${
                    isDark
                      ? 'bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border-rose-500/20'
                      : 'bg-[#FDECEF] hover:bg-[#FAD6DF] text-[#C42E50] border-[#F6C5D0]'
                  }`}
                >
                  <LogOut className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Non-intrusive USB Scanner Ready Toast */}
      {scannerToast && (
        <div
          className={`px-4 py-2 text-center text-xs flex items-center justify-center gap-2 font-medium border-t ${
            isDark
              ? 'bg-cyan-500/10 border-cyan-500/30 text-cyan-300'
              : 'bg-[#E5F6F8] border-[#C5EAEB] text-[#137F7C]'
          }`}
        >
          <Scan className="w-4 h-4 animate-pulse" />
          <span>Lector de código de barras / IMEI USB listo. El cursor está activo en el buscador.</span>
        </div>
      )}

      {/* Self-service Password Change Modal (available for Administrador and Vendedor) */}
      {pwModalOpen && currentUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm">
          <div
            className={`w-full max-w-md rounded-2xl border p-6 shadow-2xl space-y-4 ${
              isDark
                ? 'bg-[#0d1527] border-slate-700 text-white'
                : 'bg-white border-slate-200 text-slate-900'
            }`}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-cyan-500" />
                <h3 className="text-sm font-bold">Cambiar Mi Contraseña</h3>
              </div>
              <button
                type="button"
                onClick={() => setPwModalOpen(false)}
                className="p-1 rounded-lg hover:bg-slate-800/40 text-slate-400 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {pwStatus && (
              <div
                className={`p-3 rounded-xl text-xs font-semibold flex items-center gap-2 ${
                  pwStatus.type === 'success'
                    ? 'bg-emerald-500/10 border border-emerald-500/30 text-emerald-400'
                    : 'bg-rose-500/10 border border-rose-500/30 text-rose-400'
                }`}
              >
                {pwStatus.type === 'success' && <CheckCircle2 className="w-4 h-4 shrink-0" />}
                <span>{pwStatus.text}</span>
              </div>
            )}

            <form onSubmit={handleNavbarPasswordChange} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold mb-1 opacity-80">
                  Contraseña actual
                </label>
                <input
                  type="password"
                  required
                  value={pwCurrent}
                  onChange={(e) => setPwCurrent(e.target.value)}
                  className={`w-full px-3 py-2 rounded-xl border text-xs focus:outline-none focus:border-cyan-500 ${
                    isDark
                      ? 'bg-[#070b14] border-slate-700 text-white'
                      : 'bg-slate-50 border-slate-300 text-slate-900'
                  }`}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1 opacity-80">
                  Nueva contraseña (mín. 8 caracteres)
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={pwNext}
                  onChange={(e) => setPwNext(e.target.value)}
                  className={`w-full px-3 py-2 rounded-xl border text-xs focus:outline-none focus:border-cyan-500 ${
                    isDark
                      ? 'bg-[#070b14] border-slate-700 text-white'
                      : 'bg-slate-50 border-slate-300 text-slate-900'
                  }`}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1 opacity-80">
                  Confirmar nueva contraseña
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={pwConfirm}
                  onChange={(e) => setPwConfirm(e.target.value)}
                  className={`w-full px-3 py-2 rounded-xl border text-xs focus:outline-none focus:border-cyan-500 ${
                    isDark
                      ? 'bg-[#070b14] border-slate-700 text-white'
                      : 'bg-slate-50 border-slate-300 text-slate-900'
                  }`}
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPwModalOpen(false)}
                  className="px-3.5 py-2 rounded-xl text-xs font-semibold border border-slate-600/50 hover:bg-slate-800/30 cursor-pointer"
                >
                  Cerrar
                </button>
                <button
                  type="submit"
                  disabled={pwLoading}
                  className="px-4 py-2 rounded-xl text-xs font-bold bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-slate-950 cursor-pointer"
                >
                  {pwLoading ? 'Guardando...' : 'Guardar Contraseña'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </header>
  );
};
