import React, { useState, useEffect, useMemo, useDeferredValue } from 'react';
import { useInventory } from '../context/InventoryContext';
import { SKUItem, IngresoItem } from '../types';
import { SkuDetailModal } from './SkuDetailModal';
import { SkuEditModal } from './SkuEditModal';
import { ConfirmDeleteModal } from './ConfirmDeleteModal';
import { Pagination } from './Pagination';
import {
  Eye,
  Edit,
  Trash2,
  Search,
  Box,
  AlertTriangle,
  Tag,
  DollarSign,
  TrendingUp,
  Package,
  List,
  LayoutGrid,
  Download,
  ShieldCheck,
  CheckCircle2,
} from 'lucide-react';

export const InventarioGeneral: React.FC = () => {
  const {
    skus,
    ingresos,
    inventoryUnits,
    getCalculatedStock,
    deleteSkuDefinitive,
    searchTerm,
    setSearchTerm,
    currentUser,
    exportDataToCSV,
    reconciliarEstadosSalidas,
    paginationState,
    collectionCounts,
    loadMoreSkus,
  } = useInventory();
  const isVendedor = currentUser?.role !== 'Administrador';

  const [auditNotice, setAuditNotice] = useState<string | null>(null);
  const [isAuditing, setIsAuditing] = useState(false);

  const handleAuditReconcile = async () => {
    setIsAuditing(true);
    try {
      const fixedCount = await reconciliarEstadosSalidas();
      if (fixedCount > 0) {
        setAuditNotice(`Conciliación exitosa: Se sincronizaron coherentemente ${fixedCount} productos de inventario en todas las categorías con sus movimientos reales.`);
      } else {
        setAuditNotice('Auditoría completada: Todos los productos y equipos en todas las categorías están 100% verificados y coherentes con sus salidas.');
      }
      setTimeout(() => setAuditNotice(null), 8000);
    } catch (e: any) {
      setAuditNotice('Error en auditoría: ' + (e.message || 'Desconocido'));
    } finally {
      setIsAuditing(false);
    }
  };

  const [selectedSkuDetail, setSelectedSkuDetail] = useState<SKUItem | null>(null);
  const [selectedSkuEdit, setSelectedSkuEdit] = useState<SKUItem | null>(null);
  const [skuToDelete, setSkuToDelete] = useState<SKUItem | null>(null);

  const [stockFilter, setStockFilter] = useState<'todos' | 'normal' | 'bajo' | 'agotados'>('todos');
  const [sortBy, setSortBy] = useState<string>('nombre-asc');
  const [viewMode, setViewMode] = useState<'list' | 'grid'>('list');

  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(10);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, stockFilter, sortBy, itemsPerPage]);

  const deferredSearchTerm = useDeferredValue(searchTerm);

  // Fast O(N) Set-based index of serials/IMEIs per SKU for instant search
  const skuSerialsMap = useMemo(() => {
    const map = new Map<string, Set<string>>();

    const addTokens = (skuKey: string, val?: string) => {
      if (!skuKey || !val) return;
      const clean = val.toLowerCase().trim();
      if (!clean || clean === 'n/a' || clean === 's/n' || clean === '-') return;
      let set = map.get(skuKey);
      if (!set) {
        set = new Set<string>();
        map.set(skuKey, set);
      }
      set.add(clean);

      if (clean.includes('/') || clean.includes(',') || clean.includes(' ') || clean.includes('-')) {
        const sub = clean.split(/[/,\s-]+/);
        for (let j = 0; j < sub.length; j++) {
          const token = sub[j].trim();
          if (token.length >= 4) set.add(token);
        }
      }
    };

    for (let i = 0; i < inventoryUnits.length; i++) {
      const u = inventoryUnits[i];
      const skuUpper = (u.sku || '').trim().toUpperCase() || (u.producto || '').trim().toUpperCase();
      if (!skuUpper) continue;
      if (u.serie) addTokens(skuUpper, u.serie);
      if (u.imei1) addTokens(skuUpper, u.imei1);
      if (u.imei2) addTokens(skuUpper, u.imei2);
    }

    return map;
  }, [inventoryUnits]);

  // Synthesize catalog: skus + any model present in ingresos that isn't in skus catalog
  const allCatalogSkus = useMemo(() => {
    const existingSkuUpper = new Set<string>();
    const synthesized: SKUItem[] = [];

    skus.forEach((s) => {
      const u = (s.sku || '').trim().toUpperCase();
      if (u) {
        existingSkuUpper.add(u);
        synthesized.push(s);
      }
    });

    const orphanIngresosBySku = new Map<string, IngresoItem>();
    ingresos.forEach((ing) => {
      const skuUpper = (ing.sku || '').trim().toUpperCase() || (ing.producto ? ing.producto.trim().toUpperCase() : '');
      if (skuUpper && !existingSkuUpper.has(skuUpper) && !orphanIngresosBySku.has(skuUpper)) {
        orphanIngresosBySku.set(skuUpper, ing);
      }
    });

    orphanIngresosBySku.forEach((ing, skuUpper) => {
      synthesized.push({
        id: `sku-syn-${skuUpper}`,
        sku: skuUpper,
        producto: ing.producto ? ing.producto.trim() : skuUpper,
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

  // High-performance stock cache map: computed once per allCatalogSkus/getCalculatedStock change
  const skuStockMap = useMemo(() => {
    const map = new Map<string, number>();
    for (let i = 0; i < allCatalogSkus.length; i++) {
      const item = allCatalogSkus[i];
      map.set(item.sku, getCalculatedStock(item.sku));
    }
    return map;
  }, [allCatalogSkus, getCalculatedStock]);

  // Unified single-pass metrics and stock counts computation
  const { normalStockCount, lowStockCount, outOfStockCount, totalSkusCount, totalStock, totalValor } = useMemo(() => {
    let normal = 0;
    let low = 0;
    let out = 0;
    let stockSum = 0;
    let valorSum = 0;

    for (let i = 0; i < allCatalogSkus.length; i++) {
      const item = allCatalogSkus[i];
      const s = skuStockMap.get(item.sku) ?? 0;
      stockSum += s;
      valorSum += s * (item.precioVenta || 0);

      if (s <= 0) {
        out++;
      } else if (s <= item.stockMinimo) {
        low++;
      } else {
        normal++;
      }
    }

    return {
      normalStockCount: normal,
      lowStockCount: low,
      outOfStockCount: out,
      totalSkusCount: allCatalogSkus.length,
      totalStock: stockSum,
      totalValor: valorSum,
    };
  }, [allCatalogSkus, skuStockMap]);

  // Memoized Filter & Sort SKUs using O(1) stock map + deferred query
  const filteredSkus = useMemo(() => {
    const query = deferredSearchTerm.toLowerCase().trim();
    const result: SKUItem[] = [];

    for (let i = 0; i < allCatalogSkus.length; i++) {
      const item = allCatalogSkus[i];
      if (query) {
        let matches =
          item.sku.toLowerCase().includes(query) ||
          item.producto.toLowerCase().includes(query) ||
          item.marca.toLowerCase().includes(query) ||
          item.categoria.toLowerCase().includes(query);

        if (!matches) {
          const skuKey = item.sku.trim().toUpperCase();
          const prodKey = item.producto.trim().toUpperCase();
          const serialTokens = skuSerialsMap.get(skuKey) || skuSerialsMap.get(prodKey);
          if (serialTokens) {
            if (serialTokens.has(query)) {
              matches = true;
            } else {
              for (const tok of serialTokens) {
                if (tok.includes(query) || query.includes(tok)) {
                  matches = true;
                  break;
                }
              }
            }
          }
        }
        if (!matches) continue;
      }

      const stock = skuStockMap.get(item.sku) ?? 0;
      if (stockFilter === 'normal' && stock <= item.stockMinimo) continue;
      if (stockFilter === 'bajo' && (stock <= 0 || stock > item.stockMinimo)) continue;
      if (stockFilter === 'agotados' && stock > 0) continue;

      result.push(item);
    }

    // Fast sort with O(1) stock lookup
    if (sortBy === 'nombre-asc') result.sort((a, b) => a.producto.localeCompare(b.producto));
    else if (sortBy === 'nombre-desc') result.sort((a, b) => b.producto.localeCompare(a.producto));
    else if (sortBy === 'precio-asc') result.sort((a, b) => a.precioVenta - b.precioVenta);
    else if (sortBy === 'precio-desc') result.sort((a, b) => b.precioVenta - a.precioVenta);
    else if (sortBy === 'stock-asc') result.sort((a, b) => (skuStockMap.get(a.sku) ?? 0) - (skuStockMap.get(b.sku) ?? 0));
    else if (sortBy === 'stock-desc') result.sort((a, b) => (skuStockMap.get(b.sku) ?? 0) - (skuStockMap.get(a.sku) ?? 0));

    return result;
  }, [allCatalogSkus, deferredSearchTerm, stockFilter, sortBy, skuStockMap, skuSerialsMap]);

  return (
    <div className="space-y-6 text-slate-100">
      {isVendedor && (
        <div className="bg-amber-500/10 border border-amber-500/30 rounded-2xl p-4 text-amber-300 text-xs font-medium flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse" />
            <span>
              <strong>Modo Vendedor (Solo Lectura):</strong> Consulta exclusiva de productos, modelos, cantidades, precios de venta/pase y stock disponible. Las modificaciones, movimientos y costos están restringidos.
            </span>
          </div>
          <span className="text-[10px] uppercase font-bold bg-amber-500/20 text-amber-200 px-2.5 py-1 rounded-md border border-amber-500/40">
            Solo Lectura
          </span>
        </div>
      )}

      {auditNotice && (
        <div className="p-4 bg-emerald-500/15 border border-emerald-500/40 rounded-2xl flex items-center justify-between text-xs text-emerald-200 animate-fadeIn">
          <div className="flex items-center gap-2.5">
            <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
            <span className="font-semibold">{auditNotice}</span>
          </div>
          <button
            onClick={() => setAuditNotice(null)}
            className="text-emerald-400 hover:text-white font-bold text-xs cursor-pointer ml-3"
          >
            ✕
          </button>
        </div>
      )}

      {/* Top Banner / Stats Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[#11192e] p-5 rounded-2xl border border-slate-800 shadow-md flex items-center justify-between">
          <div>
            <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Total SKUs</p>
            <p className="text-2xl font-black text-white mt-1">{totalSkusCount}</p>
          </div>
          <div className="w-12 h-12 rounded-xl bg-slate-800 flex items-center justify-center text-cyan-400 border border-slate-700">
            <Package className="w-6 h-6" />
          </div>
        </div>

        <div className="bg-[#11192e] p-5 rounded-2xl border border-slate-800 shadow-md flex items-center justify-between">
          <div>
            <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Stock Disponible Total</p>
            <p className="text-2xl font-black text-emerald-400 mt-1">{totalStock} <span className="text-xs font-normal text-slate-400">u.</span></p>
          </div>
          <div className="w-12 h-12 rounded-xl bg-emerald-500/10 flex items-center justify-center text-emerald-400 border border-emerald-500/20">
            <Box className="w-6 h-6" />
          </div>
        </div>

        {isVendedor ? (
          <div className="bg-[#11192e] p-5 rounded-2xl border border-slate-800 shadow-md flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider">En Stock Normal</p>
              <p className="text-2xl font-black text-cyan-400 mt-1">
                {normalStockCount} <span className="text-xs font-normal text-slate-400">modelos</span>
              </p>
            </div>
            <div className="w-12 h-12 rounded-xl bg-cyan-500/10 flex items-center justify-center text-cyan-400 border border-cyan-500/20">
              <CheckCircle2 className="w-6 h-6" />
            </div>
          </div>
        ) : (
          <div className="bg-[#11192e] p-5 rounded-2xl border border-slate-800 shadow-md flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Valor Inv. (Venta)</p>
              <p className="text-2xl font-black text-white mt-1">S/ {totalValor.toLocaleString('es-PE', { minimumFractionDigits: 2 })}</p>
            </div>
            <div className="w-12 h-12 rounded-xl bg-cyan-500/10 flex items-center justify-center text-cyan-400 border border-cyan-500/20">
              <TrendingUp className="w-6 h-6" />
            </div>
          </div>
        )}

        <div className="bg-[#11192e] p-5 rounded-2xl border border-amber-900/50 shadow-md flex items-center justify-between">
          <div>
            <p className="text-xs font-semibold text-amber-400 uppercase tracking-wider">Alertas Stock Mínimo</p>
            <p className={`text-2xl font-black mt-1 ${lowStockCount > 0 ? 'text-amber-400' : 'text-slate-400'}`}>
              {lowStockCount} <span className="text-xs font-normal text-slate-400">modelos</span>
            </p>
          </div>
          <div className={`w-12 h-12 rounded-xl flex items-center justify-center ${lowStockCount > 0 ? 'bg-amber-500/10 text-amber-400 border border-amber-500/20' : 'bg-slate-800 text-slate-400'}`}>
            <AlertTriangle className="w-6 h-6" />
          </div>
        </div>
      </div>

      {/* Control Filters Panel (Exact structure from image) */}
      <div className="bg-[#0b1329] rounded-2xl border border-[#1d293d] p-5 shadow-lg space-y-4">
        {/* Top Controls Row */}
        <div className="flex flex-col md:flex-row gap-4 items-stretch md:items-end justify-between">
          {/* Search Box */}
          <div className="flex-1">
            <label htmlFor="inventario-search-input" className="block text-[10px] font-extrabold text-cyan-400 uppercase tracking-wider mb-1.5 flex items-center gap-1.5">
              <Search className="w-3.5 h-3.5 text-cyan-400" />
              <span>BUSCAR POR PRODUCTO, SKU, MARCA, SERIE O IMEI</span>
            </label>
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="inventario-search-input"
                type="text"
                placeholder="Ej. ZTE Blade, RF8N20..., 69021760..., 86533806..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full pl-10 pr-4 py-2.5 bg-[#101a30] border border-slate-700/80 rounded-xl text-xs font-medium text-slate-100 placeholder-slate-500 focus:border-cyan-400 focus:ring-1 focus:ring-cyan-400 outline-none transition shadow-inner"
              />
            </div>
          </div>

          {/* Sort Dropdown */}
          <div className="w-full md:w-64">
            <label htmlFor="inventario-sort-select" className="block text-[10px] font-extrabold text-slate-400 uppercase tracking-wider mb-1.5">
              ORDENAR POR
            </label>
            <select
              id="inventario-sort-select"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value)}
              className="w-full px-3.5 py-2.5 bg-[#101a30] border border-slate-700/80 rounded-xl text-xs font-bold text-slate-100 focus:border-cyan-400 focus:ring-1 focus:ring-cyan-400 outline-none transition cursor-pointer"
            >
              <option value="nombre-asc">Nombre (A-Z)</option>
              <option value="nombre-desc">Nombre (Z-A)</option>
              <option value="precio-asc">Precio Venta (Menor a Mayor)</option>
              <option value="precio-desc">Precio Venta (Mayor a Menor)</option>
              <option value="stock-asc">Stock (Menor a Mayor)</option>
              <option value="stock-desc">Stock (Mayor a Menor)</option>
            </select>
          </div>

          {/* Export Button & View Mode Switcher */}
          <div className="flex items-end justify-end gap-2.5">
            {!isVendedor && (
              <>
                <button
                  id="audit-inventario-btn"
                  type="button"
                  disabled={isAuditing}
                  onClick={handleAuditReconcile}
                  className="px-3 py-2.5 bg-[#101a30] hover:bg-[#16223e] text-cyan-300 text-xs font-bold rounded-xl border border-cyan-500/40 hover:border-cyan-400 flex items-center gap-1.5 transition cursor-pointer shadow-sm active:scale-95 disabled:opacity-50"
                  title="Auditar y conciliar el stock físico según movimientos reales en todas las categorías"
                >
                  <ShieldCheck className="w-4 h-4 text-cyan-400 shrink-0" />
                  <span className="hidden sm:inline">{isAuditing ? 'Auditando...' : 'Auditar y Reconciliar Stock'}</span>
                </button>

                <button
                  id="export-inventario-btn"
                  type="button"
                  onClick={() => exportDataToCSV(filteredSkus)}
                  className="px-3.5 py-2.5 bg-[#101a30] hover:bg-[#16223e] text-cyan-300 text-xs font-bold rounded-xl border border-cyan-500/40 hover:border-cyan-400 flex items-center gap-2 transition cursor-pointer shadow-sm active:scale-95"
                  title="Exportar inventario mostrado a archivo CSV / Excel"
                >
                  <Download className="w-4 h-4 text-cyan-400 shrink-0" />
                  <span className="hidden sm:inline">Exportar Datos</span>
                  <span className="text-[10px] bg-cyan-500/20 text-cyan-200 px-1.5 py-0.5 rounded font-mono">
                    {filteredSkus.length}
                  </span>
                </button>
              </>
            )}

            <div className="bg-[#101a30] border border-slate-700/80 p-1 rounded-xl flex items-center gap-1 shadow-inner">
              <button
                type="button"
                onClick={() => setViewMode('list')}
                title="Vista de Lista"
                className={`p-2 rounded-lg transition-all cursor-pointer ${
                  viewMode === 'list'
                    ? 'bg-[#00f0ff] text-slate-950 font-bold shadow'
                    : 'text-slate-400 hover:text-white hover:bg-slate-800/50'
                }`}
              >
                <List className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setViewMode('grid')}
                title="Vista de Cuadrícula"
                className={`p-2 rounded-lg transition-all cursor-pointer ${
                  viewMode === 'grid'
                    ? 'bg-[#00f0ff] text-slate-950 font-bold shadow'
                    : 'text-slate-400 hover:text-white hover:bg-slate-800/50'
                }`}
              >
                <LayoutGrid className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        {/* Bottom Row - Stock Status Pills */}
        <div className="pt-3 border-t border-slate-800/60 flex flex-wrap items-center gap-2.5">
          <span className="text-xs font-bold text-slate-300 mr-1">Estado de Stock:</span>

          {/* Button Todos */}
          <button
            type="button"
            onClick={() => setStockFilter('todos')}
            className={`px-3.5 py-1.5 rounded-lg text-xs transition-all font-extrabold cursor-pointer ${
              stockFilter === 'todos'
                ? 'bg-[#00f0ff] text-slate-950 shadow-md ring-1 ring-cyan-300'
                : 'border border-cyan-500/30 text-cyan-400 bg-cyan-950/20 hover:bg-cyan-500/20'
            }`}
          >
            Todos ({totalSkusCount})
          </button>

          {/* Button En Stock Normal */}
          <button
            type="button"
            onClick={() => setStockFilter('normal')}
            className={`px-3.5 py-1.5 rounded-lg text-xs transition-all font-bold cursor-pointer ${
              stockFilter === 'normal'
                ? 'bg-emerald-500 text-slate-950 shadow-md ring-1 ring-emerald-300'
                : 'border border-emerald-500/40 text-emerald-400 bg-emerald-950/20 hover:bg-emerald-500/20'
            }`}
          >
            En Stock Normal ({normalStockCount})
          </button>

          {/* Button Stock Bajo */}
          <button
            type="button"
            onClick={() => setStockFilter('bajo')}
            className={`px-3.5 py-1.5 rounded-lg text-xs transition-all font-bold cursor-pointer ${
              stockFilter === 'bajo'
                ? 'bg-amber-500 text-slate-950 shadow-md ring-1 ring-amber-300'
                : 'border border-amber-500/40 text-amber-400 bg-amber-950/20 hover:bg-amber-500/20'
            }`}
          >
            Stock Bajo ({lowStockCount})
          </button>

          {/* Button Agotados */}
          <button
            type="button"
            onClick={() => setStockFilter('agotados')}
            className={`px-3.5 py-1.5 rounded-lg text-xs transition-all font-bold cursor-pointer ${
              stockFilter === 'agotados'
                ? 'bg-rose-500 text-white shadow-md ring-1 ring-rose-300'
                : 'border border-rose-500/40 text-rose-400 bg-rose-950/20 hover:bg-rose-500/20'
            }`}
          >
            Agotados ({outOfStockCount})
          </button>
        </div>
      </div>

      {/* Main Content Area: Table vs Grid */}
      {viewMode === 'grid' ? (
        <div className="bg-[#0d1527] rounded-2xl border border-[#1d293d] p-5 shadow-md">
          {filteredSkus.length === 0 ? (
            <div className="py-12 text-center text-slate-500 text-xs">
              No se encontraron productos en el inventario general con los filtros aplicados.
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                {filteredSkus
                  .slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage)
                  .map((item) => {
                    const stock = skuStockMap.get(item.sku) ?? 0;
                    const isLowStock = stock <= item.stockMinimo;

                    return (
                      <div
                        key={item.id}
                        className="bg-[#11192e] border border-slate-800 rounded-xl p-4 flex flex-col justify-between hover:border-slate-700 transition shadow"
                      >
                        <div>
                          <div className="flex items-center justify-between mb-2">
                            <span className="font-mono text-xs font-bold bg-slate-800 text-cyan-300 px-2 py-0.5 rounded border border-slate-700">
                              {item.sku}
                            </span>
                            <span
                              className={`inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-0.5 rounded-full ${
                                stock <= 0
                                  ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                                  : isLowStock
                                  ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                                  : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                              }`}
                            >
                              {stock} u.
                              {isLowStock && <AlertTriangle className="w-3 h-3 text-amber-400" />}
                            </span>
                          </div>

                          <h3 className="font-bold text-white text-sm line-clamp-2 mb-1">{item.producto}</h3>
                          <div className="text-[11px] text-slate-400 flex items-center gap-2 mb-3">
                            <span className="bg-slate-800/80 px-1.5 py-0.5 rounded text-slate-300 font-medium">{item.marca}</span>
                            <span>•</span>
                            <span>{item.categoria}</span>
                          </div>

                          <div className="bg-[#0a1122] rounded-lg p-2.5 border border-slate-800/80 space-y-1 mb-3 text-xs">
                            <div className="flex justify-between items-center">
                              <span className="text-slate-400">P. Venta:</span>
                              <span className="font-extrabold text-emerald-400">S/ {(item.precioVenta || 0).toFixed(2)}</span>
                            </div>
                            <div className="flex justify-between items-center">
                              <span className="text-slate-400">P. Pase:</span>
                              <span className="font-bold text-purple-300">S/ {(item.precioPase || 0).toFixed(2)}</span>
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-800/60">
                          <button
                            id={`view-sku-btn-${item.sku}`}
                            onClick={() => setSelectedSkuDetail(item)}
                            title="Ver Detalle de SKU"
                            className="p-1.5 text-cyan-300 bg-cyan-500/10 hover:bg-cyan-500/20 rounded-lg transition-colors cursor-pointer border border-cyan-500/20"
                          >
                            <Eye className="w-4 h-4" />
                          </button>

                          {!isVendedor && (
                            <>
                              <button
                                id={`edit-sku-btn-${item.sku}`}
                                onClick={() => setSelectedSkuEdit(item)}
                                title="Corregir Precios (Venta y Pase) / Editar SKU"
                                className="p-1.5 text-amber-300 bg-amber-500/10 hover:bg-amber-500/20 rounded-lg transition-colors cursor-pointer border border-amber-500/20"
                              >
                                <Edit className="w-4 h-4" />
                              </button>

                              <button
                                id={`delete-sku-btn-${item.sku}`}
                                onClick={() => setSkuToDelete(item)}
                                title="Eliminar Definitivamente"
                                className="p-1.5 text-rose-400 bg-rose-500/10 hover:bg-rose-500/20 rounded-lg transition-colors cursor-pointer border border-rose-500/20"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}
              </div>

              {filteredSkus.length > 0 && (
                <div className="mt-4">
                  <Pagination
                    currentPage={currentPage}
                    totalItems={filteredSkus.length}
                    itemsPerPage={itemsPerPage}
                    onPageChange={setCurrentPage}
                    onItemsPerPageChange={setItemsPerPage}
                    labelEntries="registros"
                    hasMoreFromServer={paginationState.skus.hasMore}
                    isLoadingMore={paginationState.skus.isLoadingMore}
                    onLoadMore={loadMoreSkus}
                    serverTotalCount={collectionCounts.skus}
                  />
                </div>
              )}
            </>
          )}
        </div>
      ) : (
        /* Table View Card */
        <div className="bg-[#0d1527] rounded-2xl border border-[#1d293d] shadow-md overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs text-slate-200">
              <thead className="bg-[#0d1527] uppercase text-[11px] font-bold text-white tracking-wider border-b border-[#1d293d]">
                <tr>
                  <th className="px-4 py-3.5 font-bold">SKU</th>
                  <th className="px-4 py-3.5 font-bold">Categoría</th>
                  <th className="px-4 py-3.5 font-bold">Marca</th>
                  <th className="px-4 py-3.5 font-bold">Producto</th>
                  <th className="px-4 py-3.5 font-bold text-right">Precio Venta</th>
                  <th className="px-4 py-3.5 font-bold text-right">Precio Pase</th>
                  <th className="px-4 py-3.5 font-bold text-center">Stock Disponible</th>
                  <th className="px-4 py-3.5 font-bold text-center">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {filteredSkus.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-12 text-center text-slate-500 text-xs">
                      No se encontraron productos en el inventario general con los filtros aplicados.
                    </td>
                  </tr>
                ) : (
                  filteredSkus
                    .slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage)
                    .map((item) => {
                      const stock = skuStockMap.get(item.sku) ?? 0;
                      const isLowStock = stock <= item.stockMinimo;

                      return (
                        <tr key={item.id} className="hover:bg-[#11192e] transition-colors">
                          <td className="px-4 py-3.5 font-mono font-bold text-cyan-300 whitespace-nowrap">
                            <span className="bg-slate-800 text-cyan-300 px-2 py-1 rounded-md border border-slate-700">
                              {item.sku}
                            </span>
                          </td>
                          <td className="px-4 py-3.5 font-medium text-slate-300 whitespace-nowrap">
                            {item.categoria}
                          </td>
                          <td className="px-4 py-3.5 font-semibold text-slate-200 whitespace-nowrap">
                            {item.marca}
                          </td>
                          <td className="px-4 py-3.5 font-medium text-white max-w-xs truncate">
                            {item.producto}
                          </td>
                          <td className="px-4 py-3.5 text-right font-extrabold text-emerald-400 whitespace-nowrap">
                            S/ {(item.precioVenta || 0).toFixed(2)}
                          </td>
                          <td className="px-4 py-3.5 text-right font-bold text-purple-300 whitespace-nowrap">
                            S/ {(item.precioPase || 0).toFixed(2)}
                          </td>
                          <td className="px-4 py-3.5 text-center whitespace-nowrap">
                            <span
                              className={`inline-flex items-center gap-1 font-bold px-2.5 py-1 rounded-full text-xs ${
                                stock <= 0
                                  ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                                  : isLowStock
                                  ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                                  : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                              }`}
                            >
                              {stock} u.
                              {isLowStock && (
                                <AlertTriangle className="w-3 h-3 text-amber-400 inline ml-0.5" />
                              )}
                            </span>
                          </td>

                          {/* Botones de accion */}
                          <td className="px-4 py-3.5 text-center whitespace-nowrap">
                            <div className="flex items-center justify-center gap-1.5">
                              <button
                                id={`view-sku-btn-${item.sku}`}
                                onClick={() => setSelectedSkuDetail(item)}
                                title="Ver Detalle de SKU"
                                className="p-1.5 text-cyan-300 bg-cyan-500/10 hover:bg-cyan-500/20 rounded-lg transition-colors cursor-pointer border border-cyan-500/20"
                              >
                                <Eye className="w-4 h-4" />
                              </button>

                              {!isVendedor && (
                                <>
                                  <button
                                    id={`edit-sku-btn-${item.sku}`}
                                    onClick={() => setSelectedSkuEdit(item)}
                                    title="Corregir Precios (Venta y Pase) / Editar SKU"
                                    className="p-1.5 text-amber-300 bg-amber-500/10 hover:bg-amber-500/20 rounded-lg transition-colors cursor-pointer border border-amber-500/20"
                                  >
                                    <Edit className="w-4 h-4" />
                                  </button>
                                  <button
                                    id={`delete-sku-btn-${item.sku}`}
                                    onClick={() => setSkuToDelete(item)}
                                    title="Eliminar Definitivamente"
                                    className="p-1.5 text-rose-400 bg-rose-500/10 hover:bg-rose-500/20 rounded-lg transition-colors cursor-pointer border border-rose-500/20"
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </button>
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                )}
              </tbody>
            </table>
          </div>

          {/* Pagination Footer */}
          {filteredSkus.length > 0 && (
            <Pagination
              currentPage={currentPage}
              totalItems={filteredSkus.length}
              itemsPerPage={itemsPerPage}
              onPageChange={setCurrentPage}
              onItemsPerPageChange={setItemsPerPage}
              labelEntries="registros"
              hasMoreFromServer={paginationState.skus.hasMore}
              isLoadingMore={paginationState.skus.isLoadingMore}
              onLoadMore={loadMoreSkus}
              serverTotalCount={collectionCounts.skus}
            />
          )}
        </div>
      )}

      {/* Modals */}
      <SkuDetailModal
        sku={selectedSkuDetail}
        onClose={() => setSelectedSkuDetail(null)}
        onEditSku={
          !isVendedor
            ? (skuToEdit) => {
                setSelectedSkuDetail(null);
                setSelectedSkuEdit(skuToEdit);
              }
            : undefined
        }
      />

      {!isVendedor && (
        <>
          <SkuEditModal
            sku={selectedSkuEdit}
            onClose={() => setSelectedSkuEdit(null)}
          />

          <ConfirmDeleteModal
            isOpen={!!skuToDelete}
            title="Eliminar SKU Definitivamente"
            message={`¿Está seguro de eliminar de forma definitiva el SKU "${skuToDelete?.sku}" (${skuToDelete?.producto})?`}
            onConfirm={() => {
              if (skuToDelete) {
                deleteSkuDefinitive(skuToDelete.id);
                setSkuToDelete(null);
              }
            }}
            onClose={() => setSkuToDelete(null)}
          />
        </>
      )}
    </div>
  );
};

