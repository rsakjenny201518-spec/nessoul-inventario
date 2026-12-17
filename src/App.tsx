import React, { useEffect, useMemo, useState } from 'react';
import { InventoryProvider, useInventory } from './context/InventoryContext';
import { ThemeProvider, useTheme } from './context/ThemeContext';
import { ModuleTab } from './types';
import { Navbar } from './components/Navbar';
import { Sidebar } from './components/Sidebar';
import { PanelGeneralModule } from './components/PanelGeneralModule';
import { InventarioGeneral } from './components/InventarioGeneral';
import { IngresosModule } from './components/IngresosModule';
import { SalidasModule } from './components/SalidasModule';
import { DevolucionesModule } from './components/DevolucionesModule';
import { VentasDirectasModule } from './components/VentasDirectasModule';
import { ProveedoresModule } from './components/ProveedoresModule';
import { CatalogosModule } from './components/CatalogosModule';
import { DiagnosticoIAModule } from './components/DiagnosticoIAModule';
import { ClientesModule } from './components/ClientesModule';
import { ReportesModule } from './components/ReportesModule';
import { ConfiguracionModule } from './components/ConfiguracionModule';
import { LoginModule } from './components/LoginModule';
import { useRouter, ROUTE_TO_TAB, TAB_TO_ROUTE } from './utils/router';

interface ModuleErrorBoundaryProps {
  resetKey: string;
  children: React.ReactNode;
}

interface ModuleErrorBoundaryState {
  hasError: boolean;
}

class ModuleErrorBoundary extends React.Component<
  ModuleErrorBoundaryProps,
  ModuleErrorBoundaryState
> {
  declare props: Readonly<ModuleErrorBoundaryProps>;
  state: ModuleErrorBoundaryState = { hasError: false };
  declare setState: (
    state:
      | ModuleErrorBoundaryState
      | ((prev: ModuleErrorBoundaryState) => ModuleErrorBoundaryState)
  ) => void;

  static getDerivedStateFromError(): ModuleErrorBoundaryState {
    return { hasError: true };
  }

  componentDidUpdate(prevProps: ModuleErrorBoundaryProps) {
    if (prevProps.resetKey !== this.props.resetKey && this.state.hasError) {
      this.setState({ hasError: false });
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex flex-col items-center justify-center py-16 px-4 text-center gap-4">
          <div className="text-sm font-semibold text-rose-500">
            No se pudo renderizar este módulo temporalmente.
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => this.setState({ hasError: false })}
              className="px-4 py-2 rounded-xl bg-[#199B98] hover:bg-[#14827f] text-white text-xs font-semibold transition-colors cursor-pointer"
            >
              Reintentar
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              Recargar página
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function MainApp() {
  const { authReady, currentUser, activateModule, maintenanceWriteLock } = useInventory();
  const { theme } = useTheme();
  const { currentPath, navigate, queryParam } = useRouter();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Route protection: wait for Firebase Auth readiness before redirecting
  useEffect(() => {
    if (!authReady) return;
    if (!currentUser) {
      if (currentPath !== '/login') {
        const nextTarget = currentPath && currentPath !== '/' ? currentPath : '/dashboard';
        navigate(`/login?next=${encodeURIComponent(nextTarget)}`, true);
      }
    } else {
      // If authenticated and on /login, redirect to next or /dashboard
      if (currentPath === '/login') {
        const nextParam = queryParam('next');
        const destination = nextParam && nextParam !== '/login' ? nextParam : '/dashboard';
        navigate(destination, true);
      }
    }
  }, [authReady, currentUser, currentPath, navigate, queryParam]);

  // Derive current ModuleTab from URL (Vendedor is strictly limited to Dashboard General & Inventario General)
  const activeTab: ModuleTab = useMemo(() => {
    if (!currentUser) return 'panel';
    const tab = ROUTE_TO_TAB[currentPath] || 'panel';
    if (currentUser.role !== 'Administrador') {
      if (tab !== 'panel' && tab !== 'inventario') {
        return 'panel';
      }
    }
    return tab;
  }, [currentPath, currentUser]);

  // Redirect non-Admin users back to /dashboard if they manually type a restricted URL
  useEffect(() => {
    if (!authReady || !currentUser) return;
    if (currentUser.role !== 'Administrador') {
      if (currentPath !== '/dashboard' && currentPath !== '/inventario' && currentPath !== '/login') {
        navigate('/dashboard', true);
      }
    }
  }, [authReady, currentUser, currentPath, navigate]);

  // Lazy-load Firestore listeners & reference collections strictly for the active module
  useEffect(() => {
    if (!currentUser) return;
    activateModule(activeTab);
  }, [currentUser, activeTab, activateModule]);

  const handleTabChange = (newTab: ModuleTab) => {
    const route = TAB_TO_ROUTE[newTab] || '/dashboard';
    navigate(route);
    setMobileMenuOpen(false);
  };

  if (!authReady) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-[#070d19] text-slate-200 gap-3">
        <span className="w-7 h-7 rounded-full border-2 border-[#199B98] border-t-transparent animate-spin" />
        <span className="text-xs font-semibold text-slate-400">Verificando sesión segura...</span>
      </div>
    );
  }

  // If user is not logged in, render enterprise Login screen
  if (!currentUser) {
    return (
      <LoginModule
        onLoginSuccess={(targetRoute) => {
          navigate(targetRoute || '/dashboard');
        }}
      />
    );
  }

  const isLight = theme === 'light';

  return (
    <div
      className={`min-h-screen font-sans antialiased transition-colors duration-200 selection:bg-[#20A6A1] selection:text-white ${
        isLight
          ? 'bg-[#DCF3F6] text-[#1B2149] md:p-3 lg:p-5'
          : 'bg-[#070d19] text-slate-100 md:p-3 lg:p-5'
      }`}
    >
      {/* Framed Modern Application Shell */}
      <div
        className={`min-h-[calc(100vh-0px)] md:min-h-[calc(100vh-24px)] lg:min-h-[calc(100vh-40px)] w-full flex flex-col md:flex-row md:rounded-[28px] overflow-x-clip transition-colors duration-200 ${
          isLight
            ? 'bg-[#199B98] md:shadow-[0_24px_60px_-15px_rgba(25,155,152,0.28)] md:ring-1 md:ring-[#199B98]/25'
            : 'bg-[#0b1824] md:shadow-[0_24px_60px_-15px_rgba(0,0,0,0.65)] md:ring-1 md:ring-slate-800/80'
        }`}
      >
        {/* Left Turquoise Vertical Sidebar */}
        <Sidebar
          activeTab={activeTab}
          setActiveTab={handleTabChange}
          mobileOpen={mobileMenuOpen}
          onCloseMobile={() => setMobileMenuOpen(false)}
        />

        {/* Right Pure White Workspace Panel */}
        <div
          className={`flex-1 min-w-0 flex flex-col md:rounded-[26px] md:m-1.5 overflow-hidden transition-colors duration-200 ${
            isLight
              ? 'bg-white text-[#1B2149] shadow-[0_8px_32px_rgba(27,33,73,0.06)]'
              : 'bg-[#0a101f] text-slate-100 border border-slate-800/80'
          }`}
        >
          {/* Clean Top Header Bar */}
          <Navbar
            activeTab={activeTab}
            setActiveTab={handleTabChange}
            onOpenMobileMenu={() => setMobileMenuOpen(true)}
          />

          {maintenanceWriteLock && (
            <div className="mx-4 sm:mx-6 lg:mx-8 mt-4 px-4 py-3 rounded-2xl bg-amber-500/15 border border-amber-500/40 text-amber-800 dark:text-amber-300 text-xs font-semibold flex items-center justify-between gap-3">
              <span>
                Modo de conciliación activo: el registro de nuevos ingresos, salidas y devoluciones está bloqueado temporalmente para proteger la integridad del inventario.
              </span>
            </div>
          )}

          {/* Main Active Module Viewport */}
          <main className="flex-1 min-w-0 px-4 sm:px-6 lg:px-8 py-6">
            <ModuleErrorBoundary resetKey={activeTab}>
              {activeTab === 'panel' && <PanelGeneralModule setActiveTab={handleTabChange} />}
              {activeTab === 'inventario' && <InventarioGeneral />}
              {currentUser.role === 'Administrador' && (activeTab === 'catalogos' || activeTab === 'productos') && <CatalogosModule />}
              {currentUser.role === 'Administrador' && activeTab === 'ventas_directas' && <VentasDirectasModule />}
              {currentUser.role === 'Administrador' && activeTab === 'ingresos' && <IngresosModule />}
              {currentUser.role === 'Administrador' && activeTab === 'salidas' && <SalidasModule />}
              {currentUser.role === 'Administrador' && activeTab === 'devoluciones' && <DevolucionesModule />}
              {currentUser.role === 'Administrador' && activeTab === 'clientes' && <ClientesModule />}
              {currentUser.role === 'Administrador' && activeTab === 'proveedores' && <ProveedoresModule />}
              {currentUser.role === 'Administrador' && (activeTab === 'reportes' || activeTab === 'auditoria') && <ReportesModule />}
              {currentUser.role === 'Administrador' && activeTab === 'configuracion' && <ConfiguracionModule />}
              {currentUser.role === 'Administrador' && activeTab === 'diagnostico_ia' && <DiagnosticoIAModule />}
            </ModuleErrorBoundary>
          </main>

          {/* Subtle Clean Footer */}
          <footer
            className={`py-4 px-4 sm:px-6 lg:px-8 mt-auto text-xs border-t transition-colors ${
              isLight
                ? 'bg-[#F6FCFD] border-[#E5F1F3] text-[#6B7B90]'
                : 'bg-[#080d1a] border-slate-800/80 text-slate-400'
            }`}
          >
            <div className="w-full flex flex-col sm:flex-row items-center justify-between gap-2">
              <p className="font-mono text-[11px] font-medium">
                © {new Date().getFullYear()} INVENTARIO HD • Corporación M&P • Nessoul • Nessa Shop • Kangsan Shop Peru
              </p>
              <p className="text-[11px] opacity-80">
                Sistema Empresarial de Inventarios, Series, IMEIs, Ventas, Compras y Auditoría en Tiempo Real
              </p>
            </div>
          </footer>
        </div>
      </div>
    </div>
  );
}

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; message: string }
> {
  declare props: Readonly<{ children: React.ReactNode }>;
  state = { hasError: false, message: '' };
  declare setState: (
    state:
      | { hasError: boolean; message: string }
      | ((prev: { hasError: boolean; message: string }) => { hasError: boolean; message: string })
  ) => void;

  static getDerivedStateFromError(error: unknown) {
    return {
      hasError: true,
      message: error instanceof Error ? error.message : String(error || 'Error inesperado de carga.'),
    };
  }

  componentDidCatch(error: unknown) {
    console.error('Error crítico al renderizar Nessoul:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen w-full flex flex-col items-center justify-center p-6 bg-[#DCF3F6] text-[#1B2149] text-center gap-4">
          <div className="max-w-md w-full rounded-3xl bg-white border border-[#D6ECEF] p-8 shadow-xl space-y-4">
            <h1 className="text-lg font-extrabold text-[#1B2149]">
              Inventario Corp-Ness • Recuperación de Vista
            </h1>
            <p className="text-xs text-[#4B5D74] leading-relaxed">
              Ocurrió un error al iniciar la aplicación en el navegador:
            </p>
            <div className="p-3 rounded-xl bg-[#FDECEF] border border-[#F6C5D0] text-xs font-mono text-[#C42E50] break-words">
              {this.state.message}
            </div>
            <div className="flex items-center justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => this.setState({ hasError: false, message: '' })}
                className="px-4 py-2 rounded-full bg-[#20A6A1] hover:bg-[#168A86] text-white text-xs font-bold cursor-pointer"
              >
                Reintentar
              </button>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="px-4 py-2 rounded-full border border-[#CDE6EA] text-[#1B2149] text-xs font-bold hover:bg-[#F4FBFC] cursor-pointer"
              >
                Recargar
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  return (
    <AppErrorBoundary>
      <ThemeProvider>
        <InventoryProvider>
          <MainApp />
        </InventoryProvider>
      </ThemeProvider>
    </AppErrorBoundary>
  );
}
