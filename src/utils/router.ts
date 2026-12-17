import { useState, useEffect, useCallback } from 'react';
import { AppRoute, ModuleTab } from '../types';

// Map between clean URL paths and system ModuleTabs
export const ROUTE_TO_TAB: Record<string, ModuleTab> = {
  '/dashboard': 'panel',
  '/inventario': 'inventario',
  '/productos': 'catalogos',
  '/ventas': 'ventas_directas',
  '/compras': 'ingresos',
  '/clientes': 'clientes',
  '/proveedores': 'proveedores',
  '/reportes': 'reportes',
  '/configuracion': 'configuracion',
  '/salidas': 'salidas',
  '/devoluciones': 'devoluciones',
  '/auditoria': 'auditoria',
  '/diagnostico_ia': 'diagnostico_ia',
  '/catalogos': 'catalogos',
};

export const TAB_TO_ROUTE: Record<ModuleTab, AppRoute> = {
  panel: '/dashboard',
  inventario: '/inventario',
  productos: '/productos',
  ventas_directas: '/ventas',
  ingresos: '/compras',
  clientes: '/clientes',
  proveedores: '/proveedores',
  reportes: '/reportes',
  configuracion: '/configuracion',
  salidas: '/salidas',
  devoluciones: '/devoluciones',
  auditoria: '/auditoria',
  diagnostico_ia: '/diagnostico_ia',
  catalogos: '/productos',
};

// Normalize any arbitrary pathname to a known application route
export function normalizePathname(pathname: string): string {
  let cleaned = pathname.trim().replace(/\/+$/, ''); // Remove trailing slashes
  if (!cleaned) return '/dashboard';

  // Support patterns like /accounts/login/ or /login/
  if (cleaned.includes('/login') || cleaned.includes('/accounts/login')) {
    return '/login';
  }

  // Support /inventario/index -> /inventario
  if (cleaned === '/inventario/index') return '/inventario';
  if (cleaned === '/dashboard/index' || cleaned === '/') return '/dashboard';

  // Direct matching
  if (ROUTE_TO_TAB[cleaned]) return cleaned;

  // Prefix matching
  for (const route of Object.keys(ROUTE_TO_TAB)) {
    if (cleaned.startsWith(route)) {
      return route;
    }
  }

  return cleaned;
}

export function getQueryParam(paramName: string): string | null {
  try {
    const urlParams = new URLSearchParams(window.location.search);
    return urlParams.get(paramName);
  } catch {
    return null;
  }
}

export function useRouter() {
  const [currentPath, setCurrentPath] = useState<string>(() => {
    return normalizePathname(window.location.pathname);
  });

  useEffect(() => {
    const handlePopState = () => {
      setCurrentPath(normalizePathname(window.location.pathname));
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const navigate = useCallback((to: string, replace = false) => {
    const target = to.startsWith('/') ? to : `/${to}`;
    const normalized = normalizePathname(target.split('?')[0]);
    const queryString = target.includes('?') ? target.substring(target.indexOf('?')) : '';
    const fullTarget = normalized + queryString;

    try {
      if (replace) {
        window.history.replaceState(null, '', fullTarget);
      } else {
        window.history.pushState(null, '', fullTarget);
      }
    } catch {
      // Fallback to in-memory route state when iframe history manipulation is restricted
    }

    setCurrentPath(normalized);
  }, []);

  return {
    currentPath,
    navigate,
    queryParam: getQueryParam,
  };
}
