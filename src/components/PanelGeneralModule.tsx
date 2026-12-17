import React, { useState, useMemo } from 'react';
import { useInventory } from '../context/InventoryContext';
import { ModuleTab, SKUItem, IngresoItem } from '../types';
import { computePepsReconciliationFromDataset } from '../utils/inventoryReconciliation';
import {
  DollarSign,
  Package,
  AlertTriangle,
  XCircle,
  Download,
  Sparkles,
  PlusCircle,
  ArrowUpRight,
  TrendingUp,
  Boxes,
  CheckCircle2,
  RefreshCw,
  Clock,
  ShieldCheck,
} from 'lucide-react';

interface PanelGeneralModuleProps {
  setActiveTab: (tab: ModuleTab) => void;
  onOpenQuickIngreso?: (sku: string) => void;
}

export const PanelGeneralModule: React.FC<PanelGeneralModuleProps> = ({
  setActiveTab,
  onOpenQuickIngreso,
}) => {
  const {
    skus,
    ingresos,
    salidas,
    devoluciones,
    getCalculatedStock,
    exportDataToCSV,
    dashboardFinancialSummary,
    dashboardStatsInitialized,
    collectionCounts,
    currentUser,
  } = useInventory();

  const isAdmin = currentUser?.role === 'Administrador';
  const isVendedor = !isAdmin;

  // Synthesize catalog: skus + any model present in ingresos that isn't yet in skus
  const allSkus = useMemo(() => {
    const existingSkuUpper = new Set<string>();
    const synthesized: SKUItem[] = [];
    skus.forEach((s) => {
      const u = (s.sku || '').trim().toUpperCase();
      if (u) {
        existingSkuUpper.add(u);
        synthesized.push(s);
      }
    });
    const orphanMap = new Map<string, IngresoItem>();
    ingresos.forEach((ing) => {
      const u = (ing.sku || '').trim().toUpperCase() || (ing.producto ? ing.producto.trim().toUpperCase() : '');
      if (u && !existingSkuUpper.has(u) && !orphanMap.has(u)) {
        orphanMap.set(u, ing);
      }
    });
    orphanMap.forEach((ing, skuUpper) => {
      synthesized.push({
        id: `sku-syn-${skuUpper}`,
        sku: skuUpper,
        producto: ing.producto || skuUpper,
        categoria: (ing.categoria || 'GENERAL').trim().toUpperCase(),
        marca: (ing.marca || 'GENÉRICO').trim().toUpperCase(),
        precioVenta: ing.precioCompra ? Math.round(ing.precioCompra * 1.25) : 0,
        precioPase: ing.precioCompra || 0,
        stockMinimo: 1,
        tipoControl: ing.tipoControl,
        createdAt: ing.fechaIngreso || new Date().toISOString().split('T')[0],
      });
    });
    return synthesized;
  }, [skus, ingresos]);

  // Calculate stats dynamically with useMemo (legacy fallback before Etapa 2 reconciliation)
  const { totalUnits, stockBajoCount, stockAgotadoCount, priorityItems } = useMemo(() => {
    let units = 0;
    let bajo = 0;
    let agotado = 0;
    const items: Array<{
      id: string;
      sku: string;
      producto: string;
      stock: number;
      stockMinimo: number;
      status: 'AGOTADO' | 'STOCK BAJO';
    }> = [];

    allSkus.forEach((s) => {
      const currentStock = getCalculatedStock(s.sku);
      units += currentStock;

      if (currentStock === 0) {
        agotado++;
        items.push({
          id: s.id,
          sku: s.sku,
          producto: s.producto,
          stock: currentStock,
          stockMinimo: s.stockMinimo,
          status: 'AGOTADO',
        });
      } else if (currentStock <= s.stockMinimo) {
        bajo++;
        items.push({
          id: s.id,
          sku: s.sku,
          producto: s.producto,
          stock: currentStock,
          stockMinimo: s.stockMinimo,
          status: 'STOCK BAJO',
        });
      }
    });

    return {
      totalUnits: units,
      stockBajoCount: bajo,
      stockAgotadoCount: agotado,
      priorityItems: items,
    };
  }, [allSkus, getCalculatedStock]);

  // Authoritative PEPS/FIFO valuation & stock summary computed over the complete loaded dataset
  const livePepsKpis = useMemo(() => {
    if (dashboardStatsInitialized) return null;
    if (skus.length === 0 && ingresos.length === 0) return null;
    return computePepsReconciliationFromDataset({
      skus,
      ingresos,
      salidas,
      devoluciones,
    }).report.kpis;
  }, [dashboardStatsInitialized, skus, ingresos, salidas, devoluciones]);

  // Display KPIs: PEPS/FIFO distributed counters when initialized, or exact live PEPS computation over full records
  const displayedValuation = dashboardStatsInitialized
    ? dashboardFinancialSummary.valorInventarioPeps
    : (livePepsKpis?.valorInventarioPeps ?? 0);
  const displayedTotalSkus = dashboardStatsInitialized
    ? dashboardFinancialSummary.totalSkus
    : (livePepsKpis?.totalSkus ?? (collectionCounts.skus || skus.length));
  const displayedTotalUnits = dashboardStatsInitialized
    ? dashboardFinancialSummary.totalUnidadesDisponibles
    : (livePepsKpis?.totalUnidadesDisponibles ?? totalUnits);
  const displayedStockBajo = dashboardStatsInitialized
    ? dashboardFinancialSummary.skusStockBajo
    : (livePepsKpis?.skusStockBajo ?? stockBajoCount);
  const displayedStockAgotado = dashboardStatsInitialized
    ? dashboardFinancialSummary.skusAgotados
    : (livePepsKpis?.skusAgotados ?? stockAgotadoCount);
  const displayedStockNormal = dashboardStatsInitialized
    ? dashboardFinancialSummary.skusStockNormal
    : (livePepsKpis?.skusStockNormal ?? Math.max(0, displayedTotalSkus - displayedStockBajo - displayedStockAgotado));
  const displayedIngresosHistorico = dashboardStatsInitialized
    ? dashboardFinancialSummary.totalHistoricoIngresosMonto
    : (livePepsKpis?.totalHistoricoIngresosMonto ?? 0);
  const displayedIngresosUnidades = dashboardStatsInitialized
    ? dashboardFinancialSummary.totalHistoricoIngresosUnidades
    : (livePepsKpis?.totalHistoricoIngresosUnidades ?? 0);
  const displayedAjusteDevMonto = dashboardStatsInitialized
    ? dashboardFinancialSummary.ajusteDevolucionesSinCantidadMonto
    : (livePepsKpis?.ajusteDevolucionesSinCantidadMonto ?? 0);
  const displayedAjusteDevCount = dashboardStatsInitialized
    ? dashboardFinancialSummary.ajusteDevolucionesSinCantidadCount
    : (livePepsKpis?.ajusteDevolucionesSinCantidadCount ?? 0);
  const displayedSalidasHistorico = dashboardStatsInitialized
    ? dashboardFinancialSummary.totalHistoricoSalidasMonto
    : (livePepsKpis?.totalHistoricoSalidasMonto ?? 0);
  const displayedSalidasUnidades = dashboardStatsInitialized
    ? dashboardFinancialSummary.totalHistoricoSalidasUnidades
    : (livePepsKpis?.totalHistoricoSalidasUnidades ?? 0);
  const displayedUnidadesSinCosto = dashboardStatsInitialized
    ? dashboardFinancialSummary.unidadesSinCostoTotal
    : (livePepsKpis?.unidadesSinCostoCount ?? 0);

  // Latest Movements feed (memoized)
  const allMovements = useMemo(() => {
    return [
      ...ingresos.map((i) => ({
        id: i.id,
        title: i.producto,
        type: 'Recepción de Compra',
        typeColor: 'text-emerald-400',
        badge: `+${i.cantidad}`,
        badgeBg: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30',
        date: i.fechaIngreso,
        user: 'JENNY',
        timestamp: i.createdAt || i.fechaIngreso,
      })),
      ...salidas.map((s) => ({
        id: s.id,
        title: s.producto,
        type: 'Despacho de Venta',
        typeColor: 'text-sky-400',
        badge: `-1`,
        badgeBg: 'bg-rose-500/20 text-rose-300 border-rose-500/30',
        date: s.fechaSalida,
        user: 'JENNY',
        timestamp: s.createdAt || s.fechaSalida,
      })),
    ]
      .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
      .slice(0, 8);
  }, [ingresos, salidas]);

  return (
    <div className="space-y-6 animate-soft-in">
      {/* Clean Modern Dashboard Header */}
      <div className="bg-[#EDF9FA] dark:bg-[#111a2e] border border-[#D4ECEF] dark:border-cyan-900/40 rounded-3xl p-6 relative overflow-hidden">
        <div className="absolute -top-16 -right-16 w-64 h-64 bg-[#20A6A1]/10 rounded-full blur-2xl pointer-events-none" />

        <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-5 relative z-10">
          <div>
            <div className="flex items-center gap-2 mb-2.5 flex-wrap">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-bold bg-[#DFF6F4] dark:bg-emerald-500/10 text-[#0F7D79] dark:text-emerald-400 border border-[#B5E8E2] dark:border-emerald-500/30">
                <span className="w-1.5 h-1.5 rounded-full bg-[#199B98] dark:bg-emerald-400 animate-pulse" />
                Sincronizado & Activo
              </span>
              {dashboardStatsInitialized && isAdmin && (
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-bold bg-cyan-500/10 text-[#147F7C] dark:text-cyan-300 border border-[#B5E8E2] dark:border-cyan-500/30">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  Valuación PEPS/FIFO Activa
                </span>
              )}
              {isVendedor && (
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-bold bg-[#FEF7D6] dark:bg-amber-500/15 text-[#9A7400] dark:text-amber-300 border border-[#F3DC86] dark:border-amber-500/30">
                  Modo Consulta (Solo Lectura)
                </span>
              )}
            </div>
            <h1 className="text-2xl sm:text-[28px] font-extrabold text-[#1B2149] dark:text-white tracking-tight leading-tight">
              Control de Inventarios & Almacén
            </h1>
            <p className="text-xs sm:text-[13px] text-[#5B6B82] dark:text-slate-400 mt-1.5 max-w-2xl leading-relaxed">
              {isVendedor
                ? 'Consulta en tiempo real de existencias, disponibilidad de stock e indicadores operativos para Corporación M&P.'
                : 'Monitoreo en tiempo real de existencias, valuación de stock disponible y margen financiero para Corporación M&P.'}
            </p>
          </div>

          {isAdmin && (
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                onClick={() => exportDataToCSV()}
                className="px-4 py-2.5 bg-white dark:bg-slate-800 hover:bg-[#F3FAFB] dark:hover:bg-slate-700 text-[#1B2149] dark:text-cyan-300 text-xs font-bold rounded-full border border-[#CDE5E9] dark:border-cyan-800/50 flex items-center gap-2 transition cursor-pointer shadow-xs whitespace-nowrap"
              >
                <Download className="w-4 h-4 text-[#199B98] dark:text-cyan-400" />
                Exportar Reporte (CSV)
              </button>
              <button
                onClick={() => setActiveTab('diagnostico_ia')}
                className="btn-brand-teal px-5 py-2.5 bg-[#20A6A1] hover:bg-[#168A86] text-white font-bold text-xs rounded-full shadow-md shadow-[#199B98]/20 flex items-center gap-2 transition cursor-pointer whitespace-nowrap"
              >
                <Sparkles className="w-4 h-4 keep-white" />
                <span className="keep-white">Auditoría de Stock con IA</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* 4 KPI Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* CARD 1: EVALUACION TOTAL (Admin) / STOCK OPTIMO (Vendedor, sin costos ni reportes financieros) */}
        {isVendedor ? (
          <div className="bg-white dark:bg-[#11192e] p-5 rounded-2xl border border-[#E2EFF2] dark:border-slate-800/80 shadow-[0_4px_20px_rgba(27,33,73,0.04)] relative overflow-hidden group hover:border-[#9BD6D4] dark:hover:border-cyan-500/40 transition-all">
            <div className="flex justify-between items-start gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#6B7B90] dark:text-slate-400">
                Productos en Stock Óptimo
              </span>
              <div className="p-2.5 bg-[#E0F7F4] dark:bg-emerald-500/10 text-[#0F7D79] dark:text-emerald-400 rounded-xl border border-[#B8EAE3] dark:border-emerald-500/20 shrink-0">
                <CheckCircle2 className="w-4 h-4" />
              </div>
            </div>
            <div className="mt-3 flex items-baseline justify-between">
              <div className="text-3xl font-extrabold text-[#0F7D79] dark:text-emerald-400 font-mono tabular-nums">
                {displayedStockNormal}
              </div>
              <button
                onClick={() => setActiveTab('inventario')}
                className="text-xs text-[#199B98] dark:text-cyan-300 hover:underline font-bold flex items-center gap-1 cursor-pointer"
              >
                Consultar <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>
            <p className="mt-2 text-[11px] text-[#64748B] dark:text-slate-400 font-medium">
              Modelos disponibles sobre stock mínimo
            </p>
          </div>
        ) : (
          <div className="bg-white dark:bg-[#11192e] p-5 rounded-2xl border border-[#E2EFF2] dark:border-slate-800/80 shadow-[0_4px_20px_rgba(27,33,73,0.04)] relative overflow-hidden group hover:border-[#9BD6D4] dark:hover:border-cyan-500/40 transition-all">
            <div className="flex justify-between items-start gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#6B7B90] dark:text-slate-400">
                Valoración Stock Disponible (PEPS)
              </span>
              <div className="p-2.5 bg-[#E3F6F7] dark:bg-cyan-500/10 text-[#199B98] dark:text-cyan-400 rounded-xl border border-[#C6ECEC] dark:border-cyan-500/20 shrink-0">
                <DollarSign className="w-4 h-4" />
              </div>
            </div>
            <div className="mt-3">
              <div className="text-2xl font-extrabold text-[#1B2149] dark:text-white font-mono tracking-tight tabular-nums">
                S/ {displayedValuation.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </div>
              <div className="mt-2.5 inline-flex items-center gap-1.5 text-[11px] text-[#0F7D79] dark:text-emerald-400 font-bold bg-[#E0F7F4] dark:bg-emerald-500/10 px-2.5 py-0.5 rounded-full border border-[#B8EAE3] dark:border-emerald-500/20">
                <TrendingUp className="w-3.5 h-3.5" />
                PEPS/FIFO (Lotes Disponibles)
              </div>
              <div className="text-[10px] text-[#7A8BA0] dark:text-slate-400 mt-2 font-mono tabular-nums space-y-0.5">
                <p>
                  Ingresos: S/{' '}
                  {displayedIngresosHistorico.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  {displayedIngresosUnidades > 0 && ` (${displayedIngresosUnidades.toLocaleString('es-PE')} u.)`}
                </p>
                {displayedAjusteDevMonto > 0 && (
                  <p className="text-[#0F7D79] dark:text-cyan-400">
                    Ajuste devol. sin cant.: +S/{' '}
                    {displayedAjusteDevMonto.toLocaleString('es-PE', {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}{' '}
                    ({displayedAjusteDevCount} reg.)
                  </p>
                )}
                <p>
                  Salidas: S/{' '}
                  {displayedSalidasHistorico.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  {displayedSalidasUnidades > 0 && ` (${displayedSalidasUnidades.toLocaleString('es-PE')} u.)`}
                </p>
              </div>
              {displayedUnidadesSinCosto > 0 && (
                <p className="mt-1.5 text-[10px] font-semibold text-[#9A7400] dark:text-amber-400">
                  Aviso: {displayedUnidadesSinCosto} unds físicas sin costo (S/ 0.00)
                </p>
              )}
            </div>
          </div>
        )}

        {/* CARD 2: PRODUCTOS Y EXISTENCIAS */}
        <div className="bg-white dark:bg-[#11192e] p-5 rounded-2xl border border-[#E2EFF2] dark:border-slate-800/80 shadow-[0_4px_20px_rgba(27,33,73,0.04)] relative overflow-hidden group hover:border-[#9BD6D4] dark:hover:border-cyan-500/40 transition-all">
          <div className="flex justify-between items-start gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#6B7B90] dark:text-slate-400">
              Productos y Existencias
            </span>
            <div className="p-2.5 bg-[#E0F7F4] dark:bg-emerald-500/10 text-[#0F7D79] dark:text-emerald-400 rounded-xl border border-[#B8EAE3] dark:border-emerald-500/20 shrink-0">
              <Boxes className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3">
            <div className="text-2xl font-extrabold text-[#1B2149] dark:text-white font-mono tracking-tight tabular-nums">
              {displayedTotalSkus} <span className="text-sm font-semibold text-[#7A8BA0] dark:text-slate-400 font-sans">SKUs</span>
            </div>
            <p className="mt-2.5 text-xs text-[#64748B] dark:text-slate-400 font-medium">
              Total de <span className="text-[#199B98] dark:text-emerald-400 font-extrabold tabular-nums">{displayedTotalUnits}</span> unidades físicas disponibles
            </p>
          </div>
        </div>

        {/* CARD 3: STOCK BAJO */}
        <div className="bg-white dark:bg-[#11192e] p-5 rounded-2xl border border-[#F3DC86] dark:border-amber-900/50 shadow-[0_4px_20px_rgba(27,33,73,0.04)] relative overflow-hidden group hover:border-[#E7C64E] dark:hover:border-amber-500/60 transition-all">
          <div className="flex justify-between items-start gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#9A7400] dark:text-amber-400">
              Stock Bajo (Al Límite)
            </span>
            <div className="p-2.5 bg-[#FEF7D6] dark:bg-amber-500/10 text-[#A87D00] dark:text-amber-400 rounded-xl border border-[#F3DC86] dark:border-amber-500/20 shrink-0">
              <AlertTriangle className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline justify-between">
            <div className="text-3xl font-extrabold text-[#9A7400] dark:text-amber-400 font-mono tabular-nums">
              {displayedStockBajo}
            </div>
            <button
              onClick={() => setActiveTab('inventario')}
              className="text-xs text-[#199B98] dark:text-amber-300 hover:underline font-bold flex items-center gap-1 cursor-pointer"
            >
              Revisar <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <p className="mt-2 text-[11px] text-[#8E6A00] dark:text-amber-300/80 font-medium">
            Existencias ≤ stock mínimo requerido
          </p>
        </div>

        {/* CARD 4: PRODUCTOS AGOTADOS */}
        <div className="bg-white dark:bg-[#11192e] p-5 rounded-2xl border border-[#F6C5D0] dark:border-rose-900/50 shadow-[0_4px_20px_rgba(27,33,73,0.04)] relative overflow-hidden group hover:border-[#EA9BAE] dark:hover:border-rose-500/60 transition-all">
          <div className="flex justify-between items-start gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#C42E50] dark:text-rose-400">
              Productos Agotados
            </span>
            <div className="p-2.5 bg-[#FDECEF] dark:bg-rose-500/10 text-[#C42E50] dark:text-rose-400 rounded-xl border border-[#F6C5D0] dark:border-rose-500/20 shrink-0">
              <XCircle className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline justify-between">
            <div className="text-3xl font-extrabold text-[#C42E50] dark:text-rose-400 font-mono tabular-nums">
              {displayedStockAgotado}
            </div>
            <button
              onClick={() => setActiveTab('inventario')}
              className="text-xs text-[#199B98] dark:text-rose-300 hover:underline font-bold flex items-center gap-1 cursor-pointer"
            >
              Ver SKUs <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <p className="mt-2 text-[11px] text-[#A93550] dark:text-rose-300/80 font-medium">
            Sin existencias disponibles en almacén
          </p>
        </div>
      </div>



      {/* Main Grid: Priority Attention & Recent Movements (clean divider rows matching reference) */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left Col (2 cols wide): Atención Prioritaria */}
        <div className="lg:col-span-2 bg-white dark:bg-[#11192e] rounded-3xl border border-[#E2EFF2] dark:border-slate-800 p-6 shadow-[0_4px_24px_rgba(27,33,73,0.04)] flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between border-b border-[#EAF3F5] dark:border-slate-800 pb-4 mb-4">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-[#FEF7D6] dark:bg-amber-500/10 text-[#A87D00] dark:text-amber-400 flex items-center justify-center">
                  <AlertTriangle className="w-4 h-4" />
                </div>
                <h3 className="text-[15px] font-extrabold text-[#1B2149] dark:text-white tracking-tight">
                  Atención Prioritaria: Stock Bajo y Agotados
                </h3>
              </div>
              <button
                onClick={() => setActiveTab('inventario')}
                className="text-xs text-[#199B98] dark:text-cyan-400 hover:text-[#137F7C] dark:hover:text-cyan-300 font-bold flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                Ver todos ({priorityItems.length}) <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="divide-y divide-[#EFF6F8] dark:divide-slate-800/80">
              {priorityItems.length === 0 ? (
                <div className="py-12 text-center text-[#7A8BA0] dark:text-slate-500 text-xs font-medium">
                  <CheckCircle2 className="w-8 h-8 text-[#199B98] mx-auto mb-2 opacity-75" />
                  Todos los productos se encuentran con stock óptimo.
                </div>
              ) : (
                priorityItems.slice(0, 6).map((item) => (
                  <div
                    key={item.id}
                    className="py-3.5 px-2.5 -mx-2.5 rounded-2xl flex items-center justify-between gap-3 hover:bg-[#F4FBFC] dark:hover:bg-[#0b1324] transition"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="px-2.5 py-1.5 bg-[#EBF7F8] dark:bg-slate-800 rounded-xl text-[11px] font-mono font-bold text-[#147F7C] dark:text-cyan-300 shrink-0 border border-[#D4ECEF] dark:border-slate-700">
                        {item.sku}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-[13px] font-bold text-[#1B2149] dark:text-white truncate max-w-xs">
                            {item.producto}
                          </span>
                          <span
                            className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase shrink-0 ${
                              item.status === 'AGOTADO'
                                ? 'bg-[#FDECEF] text-[#C42E50] dark:bg-rose-500/20 dark:text-rose-400'
                                : 'bg-[#FEF7D6] text-[#9A7400] dark:bg-amber-500/20 dark:text-amber-400'
                            }`}
                          >
                            {item.status}
                          </span>
                        </div>
                        <p className="text-[11px] text-[#7A8BA0] dark:text-slate-400 mt-0.5">
                          Ubicación: <span className="text-[#4B5D74] dark:text-slate-300 font-semibold">Almacén General</span>
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-4 shrink-0">
                      <div className="text-right hidden sm:block">
                        <span className="text-[10px] text-[#7A8BA0] dark:text-slate-400 uppercase font-bold block">
                          Actual / Mínimo
                        </span>
                        <span className="text-xs font-mono font-bold text-[#1B2149] dark:text-white tabular-nums">
                          <span className={item.stock === 0 ? 'text-[#C42E50] dark:text-rose-400 font-extrabold' : 'text-[#A87D00] dark:text-amber-400'}>
                            {item.stock}
                          </span>{' '}
                          / {item.stockMinimo} Unds
                        </span>
                      </div>

                      {isAdmin && (
                        <button
                          onClick={() => {
                            if (onOpenQuickIngreso) {
                              onOpenQuickIngreso(item.sku);
                            } else {
                              setActiveTab('ingresos');
                            }
                          }}
                          className="px-3.5 py-1.5 bg-[#E0F7F4] dark:bg-emerald-500/20 hover:bg-[#CBEFE9] dark:hover:bg-emerald-500/30 text-[#0F7D79] dark:text-emerald-300 border border-[#B5EAE3] dark:border-emerald-500/40 rounded-full text-xs font-bold flex items-center gap-1.5 transition cursor-pointer shrink-0"
                        >
                          <PlusCircle className="w-3.5 h-3.5" />
                          + Stock
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>

        {/* Right Col (1 col wide): Últimos Movimientos (Admin) / Resumen de Disponibilidad (Vendedor solo lectura) */}
        {isVendedor ? (
          <div className="bg-white dark:bg-[#11192e] rounded-3xl border border-[#E2EFF2] dark:border-slate-800 p-6 shadow-[0_4px_24px_rgba(27,33,73,0.04)] flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between border-b border-[#EAF3F5] dark:border-slate-800 pb-4 mb-4">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-xl bg-[#E3F6F7] dark:bg-cyan-500/10 text-[#199B98] dark:text-cyan-400 flex items-center justify-center">
                    <Package className="w-4 h-4" />
                  </div>
                  <h3 className="text-[15px] font-extrabold text-[#1B2149] dark:text-white tracking-tight">
                    Resumen de Disponibilidad
                  </h3>
                </div>
              </div>

              <div className="space-y-3 text-xs">
                <div className="flex items-center justify-between p-3 rounded-2xl bg-[#F4FBFC] dark:bg-[#0b1324] border border-[#E2EFF2] dark:border-slate-800">
                  <span className="font-semibold text-[#4B5D74] dark:text-slate-300">Catálogo Total</span>
                  <span className="font-mono font-extrabold text-[#1B2149] dark:text-white tabular-nums">
                    {displayedTotalSkus} SKUs
                  </span>
                </div>
                <div className="flex items-center justify-between p-3 rounded-2xl bg-[#E0F7F4]/60 dark:bg-emerald-500/10 border border-[#B8EAE3] dark:border-emerald-500/20">
                  <span className="font-semibold text-[#0F7D79] dark:text-emerald-300">Unidades Disponibles</span>
                  <span className="font-mono font-extrabold text-[#0F7D79] dark:text-emerald-400 tabular-nums">
                    {displayedTotalUnits} u.
                  </span>
                </div>
                <div className="flex items-center justify-between p-3 rounded-2xl bg-[#FEF7D6]/70 dark:bg-amber-500/10 border border-[#F3DC86] dark:border-amber-500/20">
                  <span className="font-semibold text-[#9A7400] dark:text-amber-300">Stock Bajo</span>
                  <span className="font-mono font-extrabold text-[#9A7400] dark:text-amber-400 tabular-nums">
                    {displayedStockBajo} SKUs
                  </span>
                </div>
                <div className="flex items-center justify-between p-3 rounded-2xl bg-[#FDECEF]/70 dark:bg-rose-500/10 border border-[#F6C5D0] dark:border-rose-500/20">
                  <span className="font-semibold text-[#C42E50] dark:text-rose-300">Agotados</span>
                  <span className="font-mono font-extrabold text-[#C42E50] dark:text-rose-400 tabular-nums">
                    {displayedStockAgotado} SKUs
                  </span>
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setActiveTab('inventario')}
              className="mt-5 w-full py-2.5 px-4 rounded-xl bg-[#20A6A1] hover:bg-[#168A86] text-white text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer"
            >
              <span className="keep-white">Consultar Inventario General</span>
              <ArrowUpRight className="w-3.5 h-3.5 keep-white" />
            </button>
          </div>
        ) : (
          <div className="bg-white dark:bg-[#11192e] rounded-3xl border border-[#E2EFF2] dark:border-slate-800 p-6 shadow-[0_4px_24px_rgba(27,33,73,0.04)] flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between border-b border-[#EAF3F5] dark:border-slate-800 pb-4 mb-4">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-xl bg-[#E3F6F7] dark:bg-cyan-500/10 text-[#199B98] dark:text-cyan-400 flex items-center justify-center">
                    <Clock className="w-4 h-4" />
                  </div>
                  <h3 className="text-[15px] font-extrabold text-[#1B2149] dark:text-white tracking-tight">
                    Últimos Movimientos
                  </h3>
                </div>
                <button
                  onClick={() => setActiveTab('ingresos')}
                  className="text-xs text-[#199B98] dark:text-cyan-400 hover:text-[#137F7C] dark:hover:text-cyan-300 font-bold flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  Ver Todo <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="divide-y divide-[#EFF6F8] dark:divide-slate-800/80">
                {allMovements.length === 0 ? (
                  <div className="py-8 text-center text-[#7A8BA0] dark:text-slate-500 text-xs">
                    Sin movimientos recientes registrados.
                  </div>
                ) : (
                  allMovements.map((m) => (
                    <div
                      key={m.id}
                      className="py-3 px-2 -mx-2 rounded-xl flex items-center justify-between gap-2.5 hover:bg-[#F4FBFC] dark:hover:bg-[#0b1324] transition"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span
                            className={`w-2 h-2 rounded-full shrink-0 ${
                              m.badge.startsWith('+') ? 'bg-[#199B98]' : 'bg-[#F5CE4E]'
                            }`}
                          />
                          <p className="text-xs font-bold text-[#1B2149] dark:text-white truncate">{m.title}</p>
                        </div>
                        <p className="text-[11px] text-[#7A8BA0] dark:text-slate-400 mt-0.5 pl-4">
                          {m.type} • <span className="text-[#4B5D74] dark:text-slate-300 font-semibold">{m.date}</span> • {m.user}
                        </p>
                      </div>

                      <span
                        className={`px-2.5 py-0.5 rounded-full text-xs font-mono font-bold border shrink-0 tabular-nums ${m.badgeBg}`}
                      >
                        {m.badge}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
