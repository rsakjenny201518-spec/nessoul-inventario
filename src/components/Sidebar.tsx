import React from 'react';
import { ModuleTab } from '../types';
import { useInventory } from '../context/InventoryContext';
import { useTheme } from '../context/ThemeContext';
import {
  LayoutDashboard,
  Package,
  Layers,
  ShoppingBag,
  ArrowDownCircle,
  ArrowUpRight,
  RotateCcw,
  Users,
  UserCheck,
  BarChart3,
  Settings,
  Sparkles,
  Boxes,
  LogOut,
  X,
  ShieldCheck,
} from 'lucide-react';

interface SidebarProps {
  activeTab: ModuleTab;
  setActiveTab: (tab: ModuleTab) => void;
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  activeTab,
  setActiveTab,
  mobileOpen = false,
  onCloseMobile,
}) => {
  const {
    skus,
    ingresos,
    salidas,
    devoluciones,
    ventasDirectas,
    proveedores,
    clientes,
    collectionCounts,
    loadedModules,
    currentUser,
    logoutUser,
  } = useInventory();
  const { isDark } = useTheme();

  const isVendedor = currentUser?.role === 'Vendedor';

  const navItems = [
    {
      id: 'panel' as ModuleTab,
      label: 'Dashboard General',
      icon: LayoutDashboard,
      count: undefined,
      route: '/dashboard',
    },
    {
      id: 'inventario' as ModuleTab,
      label: 'Inventario General',
      icon: Package,
      count: skus.length > 0 ? skus.length : collectionCounts.skus || 0,
      route: '/inventario',
    },
    {
      id: 'catalogos' as ModuleTab,
      label: 'Productos & Catálogo',
      icon: Layers,
      count: undefined,
      route: '/productos',
    },
    {
      id: 'ventas_directas' as ModuleTab,
      label: 'Ventas Directas',
      icon: ShoppingBag,
      count: loadedModules.ventasDirectas ? ventasDirectas.length : collectionCounts.ventasDirectas || ventasDirectas.length || 0,
      route: '/ventas',
    },
    {
      id: 'ingresos' as ModuleTab,
      label: 'Compras / Ingresos',
      icon: ArrowDownCircle,
      count: loadedModules.ingresos ? ingresos.length : collectionCounts.ingresos || ingresos.length || 0,
      route: '/compras',
    },
    {
      id: 'salidas' as ModuleTab,
      label: 'Salidas de Stock',
      icon: ArrowUpRight,
      count: loadedModules.salidas ? salidas.length : collectionCounts.salidas || salidas.length || 0,
      route: '/salidas',
    },
    {
      id: 'devoluciones' as ModuleTab,
      label: 'Devoluciones & Casos',
      icon: RotateCcw,
      count: loadedModules.devoluciones ? devoluciones.length : collectionCounts.devoluciones || devoluciones.length || 0,
      route: '/devoluciones',
    },
    {
      id: 'clientes' as ModuleTab,
      label: 'Clientes',
      icon: UserCheck,
      count: loadedModules.clientes ? clientes.length : undefined,
      route: '/clientes',
    },
    {
      id: 'proveedores' as ModuleTab,
      label: 'Proveedores',
      icon: Users,
      count: loadedModules.proveedores ? proveedores.length : undefined,
      route: '/proveedores',
    },
    {
      id: 'reportes' as ModuleTab,
      label: 'Reportes & Auditoría',
      icon: BarChart3,
      count: undefined,
      route: '/reportes',
    },
    {
      id: 'configuracion' as ModuleTab,
      label: 'Configuración & Roles',
      icon: Settings,
      count: undefined,
      route: '/configuracion',
      adminOnly: true,
    },
    {
      id: 'diagnostico_ia' as ModuleTab,
      label: 'Diagnóstico IA',
      icon: Sparkles,
      count: undefined,
      badge: 'IA',
      route: '/diagnostico_ia',
    },
  ];

  const visibleNavItems = navItems.filter((item) => {
    if (isVendedor || currentUser?.role !== 'Administrador') {
      return item.id === 'panel' || item.id === 'inventario';
    }
    return true;
  });

  const renderSidebarContent = () => (
    <div className="corpness-sidebar flex flex-col h-full py-6 pl-4 pr-0 select-none">
      {/* Brand Lockup */}
      <div className="flex items-center justify-between pr-4 pl-2 mb-7">
        <button
          type="button"
          onClick={() => setActiveTab('panel')}
          className="flex items-center gap-3 text-left cursor-pointer group"
        >
          <div
            className={`w-10 h-10 rounded-2xl flex items-center justify-center transition-transform duration-200 group-hover:scale-105 ${
              isDark
                ? 'bg-[#199B98]/25 border border-[#20A6A1]/40 text-[#5CE1DC]'
                : 'bg-white/18 border border-white/25 text-[#FDE88A]'
            }`}
          >
            <Boxes className="w-5 h-5 stroke-[2.1]" />
          </div>
          <div>
            <div className="flex items-center gap-1.5">
              <span className="keep-white font-extrabold text-[17px] tracking-tight text-white leading-none">
                CorpNess
              </span>
              <span
                className={`text-[10px] font-extrabold px-1.5 py-0.5 rounded-md leading-none ${
                  isDark
                    ? 'bg-[#20A6A1]/30 text-[#7CECE8]'
                    : 'bg-[#FDE068] text-[#1B2149]'
                }`}
              >
                HD
              </span>
            </div>
            <p className="text-[11px] font-medium text-white/75 mt-1 leading-none">
              Control & Gestión Integral
            </p>
          </div>
        </button>

        {/* Close button on mobile drawer */}
        {onCloseMobile && (
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Cerrar menú"
            className="md:hidden p-1.5 rounded-xl bg-white/15 hover:bg-white/25 text-white cursor-pointer transition"
          >
            <X className="w-4 h-4 keep-white" />
          </button>
        )}
      </div>

      {/* Section Caption */}
      <div className="px-3 pr-5 mb-2.5 flex items-center justify-between">
        <span className="text-[10px] font-bold tracking-[0.12em] uppercase text-white/65">
          Módulos
        </span>
        <span
          className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
            isVendedor
              ? 'bg-[#FDE068] text-[#1B2149]'
              : 'bg-white/18 text-white keep-white'
          }`}
        >
          {currentUser?.role || 'Usuario'}
        </span>
      </div>

      {/* Navigation Items with PinHome Signature White Curved Active Tab */}
      <nav className="flex-1 flex flex-col gap-1 overflow-y-auto pr-0 pb-4">
        {visibleNavItems.map((item) => {
          const Icon = item.icon;
          const isActive =
            activeTab === item.id ||
            (item.id === 'catalogos' && activeTab === 'productos') ||
            (item.id === 'reportes' && activeTab === 'auditoria');

          return (
            <button
              key={item.id}
              id={`nav-tab-${item.id}`}
              onClick={() => setActiveTab(item.id)}
              className={`relative w-full flex items-center justify-between pl-3.5 pr-4 py-2.5 text-[13px] transition-all duration-200 cursor-pointer text-left group ${
                isActive
                  ? isDark
                    ? 'bg-[#0a101f] text-[#5CE1DC] font-bold rounded-l-full shadow-md'
                    : 'sidebar-active-tab bg-white text-[#1B2149] font-bold rounded-l-full shadow-[0_6px_18px_rgba(14,92,90,0.16)]'
                  : 'text-white/88 hover:text-white hover:bg-white/10 font-medium rounded-l-full mr-3 w-[calc(100%-12px)] rounded-r-xl'
              }`}
            >
              <div className="flex items-center gap-3 min-w-0">
                <Icon
                  strokeWidth={isActive ? 2.2 : 1.85}
                  className={`w-[18px] h-[18px] shrink-0 transition-transform duration-200 group-hover:scale-105 ${
                    isActive
                      ? isDark
                        ? 'text-[#20A6A1]'
                        : 'text-[#199B98]'
                      : 'text-[#FDE88A]/90 group-hover:text-[#FDE068]'
                  }`}
                />
                <span className={`truncate ${!isActive ? 'keep-white' : ''}`}>
                  {item.label}
                </span>
              </div>

              <div className="flex items-center gap-1.5 shrink-0 ml-2">
                {item.badge && (
                  <span
                    className={`text-[9px] font-extrabold px-1.5 py-0.5 rounded-md tracking-wide ${
                      isActive
                        ? 'bg-[#FEF7D6] text-[#9A7400]'
                        : 'bg-[#FDE068] text-[#1B2149]'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
                {item.count !== undefined && (
                  <span
                    className={`text-[11px] font-mono font-semibold px-2 py-0.5 rounded-full tabular-nums ${
                      isActive
                        ? isDark
                          ? 'bg-[#199B98]/25 text-[#5CE1DC]'
                          : 'bg-[#E5F6F8] text-[#147F7C]'
                        : 'bg-white/15 text-white keep-white'
                    }`}
                  >
                    {item.count}
                  </span>
                )}
              </div>
            </button>
          );
        })}
      </nav>

      {/* Bottom Profile & Logout Card (echoing PinHome reference footer rail) */}
      <div className="pr-4 pt-3 mt-auto border-t border-white/15 space-y-2.5">
        <div
          className={`rounded-2xl p-3.5 transition-colors ${
            isDark
              ? 'bg-white/5 border border-white/10'
              : 'bg-white/14 border border-white/15 backdrop-blur-xs'
          }`}
        >
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-[#FDE068] text-[#1B2149] flex items-center justify-center shrink-0 font-extrabold text-xs">
              <ShieldCheck className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="keep-white text-xs font-bold text-white truncate leading-tight">
                {currentUser?.nombre || 'Usuario Activo'}
              </p>
              <p className="text-[10px] text-white/75 truncate mt-0.5">
                Perfil: {currentUser?.role || 'Estándar'}
              </p>
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={logoutUser}
          className="w-full flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl text-xs font-semibold text-white/85 hover:text-white hover:bg-white/12 transition cursor-pointer"
        >
          <LogOut className="w-4 h-4 text-[#FDE88A]" />
          <span className="keep-white">Cerrar Sesión</span>
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Sticky Full-Height Turquoise Rail */}
      <aside className="hidden md:flex md:w-[248px] lg:w-[264px] shrink-0 flex-col md:sticky md:top-0 md:max-h-[calc(100vh-24px)] lg:max-h-[calc(100vh-40px)] z-20">
        {renderSidebarContent()}
      </aside>

      {/* Mobile Slide-Over Turquoise Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex">
          <div
            className="fixed inset-0 bg-[#1B2149]/45 backdrop-blur-xs"
            onClick={onCloseMobile}
          />
          <aside
            className={`relative w-[275px] max-w-[85vw] h-full z-10 shadow-2xl ${
              isDark ? 'bg-[#0b1824]' : 'bg-[#199B98]'
            }`}
          >
            {renderSidebarContent()}
          </aside>
        </div>
      )}
    </>
  );
};
