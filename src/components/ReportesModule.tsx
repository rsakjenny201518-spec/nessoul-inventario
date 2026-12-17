import React, { useState, useMemo } from 'react';
import { useInventory } from '../context/InventoryContext';
import {
  BarChart3,
  ShieldCheck,
  FileSpreadsheet,
  Search,
  Filter,
  ArrowUpRight,
  ArrowDownCircle,
  Package,
  ShoppingBag,
  DollarSign,
  TrendingUp,
  Clock,
  User,
  History,
  CheckCircle,
  AlertCircle,
  Layers,
} from 'lucide-react';
import { TipoAccionAuditoria } from '../types';

export const ReportesModule: React.FC = () => {
  const {
    skus,
    ingresos,
    salidas,
    ventasDirectas,
    devoluciones,
    auditLogs,
    getCalculatedStock,
    currentUser,
    paginationState,
    collectionCounts,
    loadMoreAuditLogs,
  } = useInventory();

  const [activeSubTab, setActiveSubTab] = useState<'kpis' | 'auditoria'>('kpis');
  const [auditSearch, setAuditSearch] = useState('');
  const [selectedAccion, setSelectedAccion] = useState<string>('todas');
  const [selectedModulo, setSelectedModulo] = useState<string>('todos');

  // Total valuation calculation
  const totalStockValuation = useMemo(() => {
    return skus.reduce((acc, sku) => {
      const skuCode = (sku?.sku || '').trim().toUpperCase();
      if (!skuCode) return acc;
      const stock = getCalculatedStock(skuCode);
      // Try to find purchase price from ingresos or pase
      const matchingIngreso = ingresos.find(
        (i) => (i?.sku || '').trim().toUpperCase() === skuCode
      );
      const unitCost = matchingIngreso?.precioCompra || sku?.precioPase || 0;
      return acc + stock * unitCost;
    }, 0);
  }, [skus, ingresos, getCalculatedStock]);

  const totalSaleValuation = useMemo(() => {
    return skus.reduce((acc, sku) => {
      const skuCode = (sku?.sku || '').trim().toUpperCase();
      if (!skuCode) return acc;
      const stock = getCalculatedStock(skuCode);
      return acc + stock * (sku?.precioVenta || 0);
    }, 0);
  }, [skus, getCalculatedStock]);

  const totalUnitsInStock = useMemo(() => {
    return skus.reduce((acc, sku) => {
      const skuCode = (sku?.sku || '').trim().toUpperCase();
      return acc + (skuCode ? getCalculatedStock(skuCode) : 0);
    }, 0);
  }, [skus, getCalculatedStock]);

  const totalVentasMonto = useMemo(() => {
    const directas = ventasDirectas.reduce((acc, v) => acc + (v.precioVenta || 0), 0);
    const salidasMonto = salidas.reduce((acc, s) => acc + (s.precioVenta || 0), 0);
    return directas + salidasMonto;
  }, [ventasDirectas, salidas]);

  // Filtered audit logs
  const filteredAuditLogs = useMemo(() => {
    const q = (auditSearch || '').trim().toLowerCase();
    return auditLogs.filter((log) => {
      const u = (log.usuario || '').toLowerCase();
      const r = (log.registroAfectado || '').toLowerCase();
      const d = (log.detalles || '').toLowerCase();
      const m = (log.modulo || '').toLowerCase();

      const matchesSearch =
        q === '' ||
        u.includes(q) ||
        r.includes(q) ||
        d.includes(q) ||
        m.includes(q);

      const matchesAccion =
        selectedAccion === 'todas' || log.accion === selectedAccion;

      const matchesModulo =
        selectedModulo === 'todos' ||
        m === selectedModulo.toLowerCase();

      return matchesSearch && matchesAccion && matchesModulo;
    });
  }, [auditLogs, auditSearch, selectedAccion, selectedModulo]);

  // Export audit logs to CSV
  const exportAuditCSV = () => {
    if (filteredAuditLogs.length === 0) return;
    const headers = ['Fecha/Hora', 'Usuario', 'Rol', 'Accion', 'Modulo', 'Registro Afectado', 'Detalles'];
    const rows = filteredAuditLogs.map((log) => [
      `"${log.fechaHora || ''}"`,
      `"${log.usuario || ''}"`,
      `"${log.rol || ''}"`,
      `"${log.accion || ''}"`,
      `"${log.modulo || ''}"`,
      `"${(log.registroAfectado || '').replace(/"/g, '""')}"`,
      `"${(log.detalles || '').replace(/"/g, '""')}"`,
    ]);

    const csvContent = 'data:text/csv;charset=utf-8,\uFEFF' + [headers.join(','), ...rows.map((e) => e.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `auditoria_inventario_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const getActionBadgeColor = (accion: TipoAccionAuditoria | string) => {
    switch (accion) {
      case 'creación':
      case 'ingreso':
      case 'compra':
        return 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20';
      case 'modificación':
        return 'bg-cyan-500/10 text-cyan-400 border-cyan-500/20';
      case 'eliminación':
        return 'bg-rose-500/10 text-rose-400 border-rose-500/20';
      case 'salida':
      case 'venta':
        return 'bg-blue-500/10 text-blue-400 border-blue-500/20';
      case 'cambios_usuario':
      case 'inicio_sesion':
        return 'bg-amber-500/10 text-amber-400 border-amber-500/20';
      default:
        return 'bg-slate-700/50 text-slate-300 border-slate-600/50';
    }
  };

  return (
    <div className="space-y-6 animate-soft-in">
      {/* Header */}
      <div className="bg-[#EDF9FA] dark:bg-[#0d1527] border border-[#D4ECEF] dark:border-slate-800/80 rounded-3xl p-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-3.5">
            <div className="w-11 h-11 rounded-2xl bg-[#199B98] text-[#FDE88A] flex items-center justify-center shadow-sm shrink-0">
              <BarChart3 className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl font-extrabold text-[#1B2149] dark:text-white tracking-tight">
                Reportes & Auditoría del Sistema
              </h1>
              <p className="text-xs text-[#5B6B82] dark:text-slate-400 mt-0.5">
                Métricas financieras consolidadas, rotación y registro inmutable de trazabilidad
              </p>
            </div>
          </div>
        </div>

        {/* Subtab Switcher */}
        <div className="flex items-center bg-white dark:bg-[#070b14] p-1.5 rounded-full border border-[#D4ECEF] dark:border-slate-800 shadow-xs">
          <button
            onClick={() => setActiveSubTab('kpis')}
            className={`flex items-center gap-2 px-4 py-2 rounded-full text-xs font-bold transition cursor-pointer whitespace-nowrap ${
              activeSubTab === 'kpis'
                ? 'btn-brand-teal bg-[#20A6A1] text-white shadow-sm'
                : 'text-[#5B6B82] dark:text-slate-400 hover:text-[#1B2149] dark:hover:text-white'
            }`}
          >
            <TrendingUp className="w-4 h-4" />
            <span>Métricas & KPIs</span>
          </button>
          <button
            onClick={() => setActiveSubTab('auditoria')}
            className={`flex items-center gap-2 px-4 py-2 rounded-full text-xs font-bold transition cursor-pointer whitespace-nowrap ${
              activeSubTab === 'auditoria'
                ? 'btn-brand-teal bg-[#20A6A1] text-white shadow-sm'
                : 'text-[#5B6B82] dark:text-slate-400 hover:text-[#1B2149] dark:hover:text-white'
            }`}
          >
            <History className="w-4 h-4" />
            <span>Registro de Auditoría ({auditLogs.length})</span>
          </button>
        </div>
      </div>

      {/* View: KPIs & Metricas */}
      {activeSubTab === 'kpis' && (
        <div className="space-y-6">
          {/* Top 4 Financial Metric Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-[#0d1527] border border-slate-800/80 rounded-2xl p-5 shadow-lg relative overflow-hidden group hover:border-cyan-500/30 transition">
              <div className="flex items-center justify-between mb-3">
                <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">
                  Valorización Costo
                </span>
                <div className="w-8 h-8 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 flex items-center justify-center">
                  <DollarSign className="w-4 h-4" />
                </div>
              </div>
              <p className="text-2xl font-black text-white font-mono">
                S/ {totalStockValuation.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </p>
              <p className="text-[11px] text-slate-400 mt-1">Costo total de stock actual</p>
            </div>

            <div className="bg-[#0d1527] border border-slate-800/80 rounded-2xl p-5 shadow-lg relative overflow-hidden group hover:border-cyan-500/30 transition">
              <div className="flex items-center justify-between mb-3">
                <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">
                  Valorización Venta
                </span>
                <div className="w-8 h-8 rounded-lg bg-cyan-500/10 border border-cyan-500/20 text-cyan-400 flex items-center justify-center">
                  <TrendingUp className="w-4 h-4" />
                </div>
              </div>
              <p className="text-2xl font-black text-white font-mono">
                S/ {totalSaleValuation.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </p>
              <p className="text-[11px] text-slate-400 mt-1">Precio venta proyectado</p>
            </div>

            <div className="bg-[#0d1527] border border-slate-800/80 rounded-2xl p-5 shadow-lg relative overflow-hidden group hover:border-cyan-500/30 transition">
              <div className="flex items-center justify-between mb-3">
                <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">
                  Unidades en Stock
                </span>
                <div className="w-8 h-8 rounded-lg bg-blue-500/10 border border-blue-500/20 text-blue-400 flex items-center justify-center">
                  <Package className="w-4 h-4" />
                </div>
              </div>
              <p className="text-2xl font-black text-white font-mono">{totalUnitsInStock} Unds</p>
              <p className="text-[11px] text-slate-400 mt-1">En {skus.length} SKUs activos</p>
            </div>

            <div className="bg-[#0d1527] border border-slate-800/80 rounded-2xl p-5 shadow-lg relative overflow-hidden group hover:border-cyan-500/30 transition">
              <div className="flex items-center justify-between mb-3">
                <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">
                  Margen Estimado
                </span>
                <div className="w-8 h-8 rounded-lg bg-purple-500/10 border border-purple-500/20 text-purple-400 flex items-center justify-center">
                  <BarChart3 className="w-4 h-4" />
                </div>
              </div>
              <p className="text-2xl font-black text-purple-400 font-mono">
                S/ {Math.max(0, totalSaleValuation - totalStockValuation).toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </p>
              <p className="text-[11px] text-slate-400 mt-1">
                {totalStockValuation > 0
                  ? `${(((totalSaleValuation - totalStockValuation) / totalStockValuation) * 100).toFixed(1)}% margen bruto`
                  : 'N/A'}
              </p>
            </div>
          </div>

          {/* Module summary cards */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Movimientos resumen */}
            <div className="bg-[#0d1527] border border-slate-800/80 rounded-2xl p-5 shadow-lg">
              <h3 className="text-sm font-bold text-white mb-4 flex items-center gap-2">
                <Layers className="w-4 h-4 text-cyan-400" />
                Resumen de Movimientos
              </h3>
              <div className="space-y-3">
                <div className="flex items-center justify-between p-3 bg-[#070b14] rounded-xl border border-slate-800">
                  <div className="flex items-center gap-2.5">
                    <ArrowDownCircle className="w-4 h-4 text-emerald-400" />
                    <span className="text-xs font-medium text-slate-300">Ingresos Registrados</span>
                  </div>
                  <span className="text-xs font-bold text-white font-mono">{ingresos.length}</span>
                </div>
                <div className="flex items-center justify-between p-3 bg-[#070b14] rounded-xl border border-slate-800">
                  <div className="flex items-center gap-2.5">
                    <ArrowUpRight className="w-4 h-4 text-blue-400" />
                    <span className="text-xs font-medium text-slate-300">Salidas Despachadas</span>
                  </div>
                  <span className="text-xs font-bold text-white font-mono">{salidas.length}</span>
                </div>
                <div className="flex items-center justify-between p-3 bg-[#070b14] rounded-xl border border-slate-800">
                  <div className="flex items-center gap-2.5">
                    <ShoppingBag className="w-4 h-4 text-purple-400" />
                    <span className="text-xs font-medium text-slate-300">Ventas Directas</span>
                  </div>
                  <span className="text-xs font-bold text-white font-mono">{ventasDirectas.length}</span>
                </div>
                <div className="flex items-center justify-between p-3 bg-[#070b14] rounded-xl border border-slate-800">
                  <div className="flex items-center gap-2.5">
                    <History className="w-4 h-4 text-amber-400" />
                    <span className="text-xs font-medium text-slate-300">Devoluciones / Casos</span>
                  </div>
                  <span className="text-xs font-bold text-white font-mono">{devoluciones.length}</span>
                </div>
              </div>
            </div>

            {/* Top SKUs by Stock */}
            <div className="bg-[#0d1527] border border-slate-800/80 rounded-2xl p-5 shadow-lg lg:col-span-2">
              <h3 className="text-sm font-bold text-white mb-4 flex items-center justify-between">
                <span className="flex items-center gap-2">
                  <Package className="w-4 h-4 text-cyan-400" />
                  Top SKUs con Mayor Stock
                </span>
                <span className="text-[11px] text-slate-400">Total {skus.length} productos</span>
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-800 text-slate-400">
                      <th className="pb-2 font-semibold">SKU / Modelo</th>
                      <th className="pb-2 font-semibold">Categoría</th>
                      <th className="pb-2 font-semibold text-right">Stock</th>
                      <th className="pb-2 font-semibold text-right">P. Venta</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {skus
                      .map((sku) => ({ ...sku, stock: getCalculatedStock(sku?.sku || '') }))
                      .sort((a, b) => b.stock - a.stock)
                      .slice(0, 5)
                      .map((sku) => (
                        <tr key={sku.id} className="hover:bg-slate-800/20">
                          <td className="py-2.5 pr-2">
                            <p className="font-bold text-slate-200">{sku.sku || '—'}</p>
                            <p className="text-[11px] text-slate-400 truncate max-w-xs">{sku.producto || '—'}</p>
                          </td>
                          <td className="py-2.5 text-slate-300">{sku.categoria || '—'}</td>
                          <td className="py-2.5 text-right font-mono font-bold">
                            <span className={`px-2 py-0.5 rounded text-[11px] ${
                              sku.stock <= (sku.stockMinimo || 1)
                                ? 'bg-rose-500/10 text-rose-400 border border-rose-500/20'
                                : 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                            }`}>
                              {sku.stock}
                            </span>
                          </td>
                          <td className="py-2.5 text-right font-mono text-cyan-400 font-bold">
                            S/ {(sku.precioVenta || 0).toFixed(2)}
                          </td>
                        </tr>
                      ))}
                    {skus.length === 0 && (
                      <tr>
                        <td colSpan={4} className="py-4 text-center text-slate-500">
                          No hay SKUs registrados aún.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* View: Auditoría Completa */}
      {activeSubTab === 'auditoria' && (
        <div className="space-y-4">
          {/* Controls Bar */}
          <div className="bg-[#0d1527] border border-slate-800/80 rounded-2xl p-4 shadow-xl flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
            <div className="flex-1 flex flex-col sm:flex-row items-center gap-3">
              {/* Search */}
              <div className="relative w-full sm:w-72">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Buscar usuario, registro, detalle..."
                  value={auditSearch}
                  onChange={(e) => setAuditSearch(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 bg-[#070b14] border border-slate-700/80 rounded-xl text-xs text-white placeholder-slate-400 focus:outline-none focus:border-cyan-500"
                />
              </div>

              {/* Accion Filter */}
              <select
                value={selectedAccion}
                onChange={(e) => setSelectedAccion(e.target.value)}
                className="w-full sm:w-auto px-3 py-2 bg-[#070b14] border border-slate-700/80 rounded-xl text-xs text-white focus:outline-none focus:border-cyan-500 cursor-pointer"
              >
                <option value="todas">Todas las Acciones</option>
                <option value="creación">Creación</option>
                <option value="modificación">Modificación</option>
                <option value="eliminación">Eliminación</option>
                <option value="ingreso">Ingreso</option>
                <option value="salida">Salida</option>
                <option value="venta">Venta</option>
                <option value="cambios_usuario">Cambios Usuario</option>
                <option value="inicio_sesion">Inicio Sesión</option>
              </select>

              {/* Modulo Filter */}
              <select
                value={selectedModulo}
                onChange={(e) => setSelectedModulo(e.target.value)}
                className="w-full sm:w-auto px-3 py-2 bg-[#070b14] border border-slate-700/80 rounded-xl text-xs text-white focus:outline-none focus:border-cyan-500 cursor-pointer"
              >
                <option value="todos">Todos los Módulos</option>
                <option value="inventario">Inventario</option>
                <option value="productos">Productos / SKUs</option>
                <option value="ingresos">Ingresos</option>
                <option value="salidas">Salidas</option>
                <option value="ventas">Ventas Directas</option>
                <option value="proveedores">Proveedores</option>
                <option value="clientes">Clientes</option>
                <option value="seguridad">Seguridad / Usuarios</option>
              </select>
            </div>

            {/* Export button */}
            <button
              onClick={exportAuditCSV}
              disabled={filteredAuditLogs.length === 0}
              className="flex items-center justify-center gap-2 px-4 py-2 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-bold rounded-xl shadow-md transition cursor-pointer"
            >
              <FileSpreadsheet className="w-4 h-4" />
              Exportar CSV
            </button>
          </div>

          {/* Audit Logs Table */}
          <div className="bg-[#0d1527] border border-slate-800/80 rounded-2xl shadow-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="bg-[#080d1a] border-b border-slate-800 text-slate-400">
                    <th className="py-3 px-4 font-semibold">Fecha / Hora</th>
                    <th className="py-3 px-4 font-semibold">Usuario</th>
                    <th className="py-3 px-4 font-semibold">Acción</th>
                    <th className="py-3 px-4 font-semibold">Módulo</th>
                    <th className="py-3 px-4 font-semibold">Registro Afectado</th>
                    <th className="py-3 px-4 font-semibold">Detalles</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {filteredAuditLogs.map((log) => (
                    <tr key={log.id} className="hover:bg-slate-800/20 transition">
                      <td className="py-3 px-4 font-mono text-[11px] text-slate-300 whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <Clock className="w-3.5 h-3.5 text-slate-500" />
                          {log.fechaHora}
                        </div>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="flex items-center gap-2">
                          <div className="w-6 h-6 rounded-full bg-slate-800 text-cyan-400 font-bold flex items-center justify-center text-[10px]">
                            {(log.usuario || 'U').charAt(0).toUpperCase()}
                          </div>
                          <div>
                            <p className="font-bold text-slate-200">{log.usuario || 'Desconocido'}</p>
                            <p className="text-[10px] text-slate-400">{log.rol || 'Sistema'}</p>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-lg border text-[10px] font-extrabold capitalize ${getActionBadgeColor(
                            log.accion
                          )}`}
                        >
                          {log.accion}
                        </span>
                      </td>
                      <td className="py-3 px-4 font-medium text-slate-300 whitespace-nowrap">
                        {log.modulo}
                      </td>
                      <td className="py-3 px-4 font-mono font-semibold text-cyan-300">
                        {log.registroAfectado}
                      </td>
                      <td className="py-3 px-4 text-slate-300 max-w-xs truncate" title={log.detalles}>
                        {log.detalles}
                      </td>
                    </tr>
                  ))}
                  {filteredAuditLogs.length === 0 && (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-slate-400">
                        No se encontraron registros de auditoría que coincidan con los filtros.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <div className="p-3 bg-[#080d1a] border-t border-slate-800 text-[11px] text-slate-500 flex flex-wrap justify-between items-center gap-2">
              <span>
                Mostrando {filteredAuditLogs.length} registros
                {collectionCounts.auditLogs > auditLogs.length && (
                  <span className="ml-1 text-slate-400">
                    (total nube: {collectionCounts.auditLogs.toLocaleString()})
                  </span>
                )}
              </span>
              <div className="flex items-center gap-3">
                {paginationState.auditLogs.hasMore && (
                  <button
                    type="button"
                    onClick={loadMoreAuditLogs}
                    disabled={paginationState.auditLogs.isLoadingMore}
                    className="px-3 py-1 rounded-lg bg-[#199B98]/15 border border-[#199B98]/40 text-[#4FD1C5] hover:bg-[#199B98]/25 font-semibold text-xs transition cursor-pointer disabled:opacity-50"
                  >
                    {paginationState.auditLogs.isLoadingMore ? 'Cargando...' : 'Cargar más registros'}
                  </button>
                )}
                <span className="font-mono text-[10px]">Almacenado permanentemente en Cloud Firestore (audit_logs)</span>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
