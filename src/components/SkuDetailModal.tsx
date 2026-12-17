import React, { useState, useMemo } from 'react';
import { SKUItem, UnidadInventario } from '../types';
import { useInventory } from '../context/InventoryContext';
import {
  X,
  Eye,
  Tag,
  DollarSign,
  Layers,
  Hash,
  Building2,
  Edit3,
  CheckCircle2,
  ArrowUpRight,
  RotateCcw,
  Search,
  Barcode,
  Smartphone,
  ShieldCheck,
} from 'lucide-react';

interface SkuDetailModalProps {
  sku: SKUItem | null;
  onClose: () => void;
  onEditSku?: (sku: SKUItem) => void;
}

export const SkuDetailModal: React.FC<SkuDetailModalProps> = ({ sku, onClose, onEditSku }) => {
  const { getCalculatedStock, getAvailableUnits, inventoryUnits, ingresos, currentUser } = useInventory();
  const isVendedor = currentUser?.role !== 'Administrador';
  const [activeTab, setActiveTab] = useState<'disponibles' | 'salidas'>('disponibles');
  const [serialSearch, setSerialSearch] = useState('');

  const skuUpper = sku ? (sku.sku || '').trim().toUpperCase() : '';
  const stockActual = sku ? getCalculatedStock(sku.sku || '') : 0;

  // All movement logs for pricing reference
  const skuIngresos = useMemo(() => {
    if (!skuUpper) return [];
    return ingresos.filter(
      (ing) => (ing.sku || '').trim().toUpperCase() === skuUpper || (ing.producto || '').trim().toUpperCase() === skuUpper
    );
  }, [ingresos, skuUpper]);

  // Physical units strictly DISPONIBLE in stock for this SKU
  const availableUnits = useMemo(() => {
    if (!skuUpper) return [];
    return getAvailableUnits(skuUpper);
  }, [skuUpper, getAvailableUnits]);

  // Guarantee that only units physically available in stock are shown
  const unitsInStock = useMemo(() => {
    if (!sku) return [];
    const seenInStockSerials = new Set<string>();
    const uniqueAvailableUnits = availableUnits.filter((unit) => {
      const s = (unit.serie || '').trim().toUpperCase();
      const i1 = (unit.imei1 || '').trim();
      const i2 = (unit.imei2 || '').trim();

      let key = '';
      if (unit.tipoControl === 'IMEI_SERIE') {
        key = i1 && i1 !== 'N/A' ? `IMEI:${i1}` : (i2 && i2 !== 'N/A' ? `IMEI2:${i2}` : `UNIT:${unit.id}`);
      } else if (unit.tipoControl === 'SOLO_SERIE') {
        key = s && s !== 'N/A' && s !== 'S/N' && s !== '-' ? `SERIE:${s}` : `UNIT:${unit.id}`;
      } else {
        key = `UNIT:${unit.id}`;
      }

      if (key) {
        if (seenInStockSerials.has(key)) return false;
        seenInStockSerials.add(key);
      }
      return true;
    });

    const allAvailableList = [...uniqueAvailableUnits];
    if (stockActual > allAvailableList.length) {
      const missing = stockActual - allAvailableList.length;
      const lastPCompra = skuIngresos[0]?.precioCompra || sku.precioPase || 0;
      for (let m = 0; m < missing; m++) {
        allAvailableList.push({
          id: `extra-stock-${skuUpper}-${m}`,
          sku: sku.sku || '',
          producto: sku.producto || '',
          categoria: sku.categoria || '',
          marca: sku.marca || '',
          tipoControl: sku.tipoControl || 'NINGUNO',
          serie: '',
          imei1: '',
          imei2: '',
          estado: 'DISPONIBLE',
          precioCompra: lastPCompra,
          ingresoId: skuIngresos[0]?.id || '',
          fechaIngreso: skuIngresos[0]?.fechaIngreso || sku.createdAt?.split('T')[0] || '',
          proveedor: skuIngresos[0]?.proveedor || 'ALMACÉN PRINCIPAL',
        });
      }
    }
    return allAvailableList;
  }, [availableUnits, stockActual, skuIngresos, sku, skuUpper]);

  // Physical units that already left the inventory (salieron / despachadas / vendidas)
  const unitsOut = useMemo(() => {
    if (!skuUpper) return [];
    const seenOutSerials = new Set<string>();
    return inventoryUnits.filter((u) => {
      const uSku = (u.sku || '').trim().toUpperCase();
      const uProd = (u.producto || '').trim().toUpperCase();
      if (uSku !== skuUpper && uProd !== skuUpper) return false;
      if (u.estado !== 'VENDIDO' && u.estado !== 'SALIDA') return false;

      const s = (u.serie || '').trim().toUpperCase();
      const i1 = (u.imei1 || '').trim();

      let key = '';
      if (i1 && i1 !== 'N/A') {
        key = `IMEI:${i1}`;
      } else if (s && s !== 'N/A' && s !== 'S/N' && s !== '-') {
        key = `SERIE:${s}`;
      }

      if (key) {
        if (seenOutSerials.has(key)) return false;
        seenOutSerials.add(key);
      }
      return true;
    });
  }, [inventoryUnits, skuUpper]);

  const filteredUnitsInStock = useMemo(() => {
    if (!serialSearch.trim()) return unitsInStock;
    const q = serialSearch.toLowerCase().trim();
    return unitsInStock.filter((u) => {
      const s = (u.serie || '').toLowerCase();
      const i1 = (u.imei1 || '').toLowerCase();
      const i2 = (u.imei2 || '').toLowerCase();
      const prov = (u.proveedor || '').toLowerCase();
      return s.includes(q) || i1.includes(q) || i2.includes(q) || prov.includes(q);
    });
  }, [unitsInStock, serialSearch]);

  const filteredUnitsOut = useMemo(() => {
    if (!serialSearch.trim()) return unitsOut;
    const q = serialSearch.toLowerCase().trim();
    return unitsOut.filter((u) => {
      const s = (u.serie || '').toLowerCase();
      const i1 = (u.imei1 || '').toLowerCase();
      const i2 = (u.imei2 || '').toLowerCase();
      const doc = (u.documentoOc || '').toLowerCase();
      return s.includes(q) || i1.includes(q) || i2.includes(q) || doc.includes(q);
    });
  }, [unitsOut, serialSearch]);

  if (!sku) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-4 overflow-y-auto">
      <div className="bg-[#0d1527] border border-[#1d293d] rounded-2xl shadow-2xl w-full max-w-3xl overflow-hidden text-slate-100 animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="bg-[#090f1d] p-5 border-b border-[#1d293d] flex items-start justify-between">
          <div>
            <div className="flex items-center gap-2 mb-1.5 flex-wrap">
              <span className="bg-cyan-500/10 text-cyan-400 text-xs font-mono font-extrabold px-2.5 py-1 rounded-md border border-cyan-500/30">
                SKU: {sku.sku}
              </span>
              <span className="bg-slate-800 text-slate-300 text-xs px-2.5 py-1 rounded-md font-semibold border border-slate-700">
                {sku.marca}
              </span>
              <span className="bg-slate-800/60 text-slate-400 text-xs px-2 py-1 rounded-md">
                {sku.categoria}
              </span>
            </div>
            <h2 className="text-lg font-extrabold tracking-tight text-white">{sku.producto}</h2>
          </div>
          <div className="flex items-center gap-2">
            {!isVendedor && onEditSku && (
              <button
                id="sku-detail-edit-prices-btn"
                onClick={() => {
                  onEditSku(sku);
                  onClose();
                }}
                className="px-3 py-1.5 bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 border border-amber-500/30 rounded-xl text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
                title="Corregir Precio Venta y Pase"
              >
                <Edit3 className="w-3.5 h-3.5 text-amber-400" /> Corregir Precios
              </button>
            )}
            <button
              id="close-sku-detail-btn"
              onClick={onClose}
              className="text-slate-400 hover:text-white bg-[#11192e] hover:bg-slate-800 p-2 rounded-xl border border-slate-700/80 transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Content */}
        <div className="p-6 space-y-6">
          {/* Metrics summary */}
          <div className={`grid grid-cols-2 ${isVendedor ? 'sm:grid-cols-3' : 'sm:grid-cols-4'} gap-3`}>
            <div className="bg-[#0a1122] p-3.5 rounded-xl border border-slate-800/80">
              <span className="text-xs text-slate-400 font-medium flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-cyan-400" /> Stock Dispon.
              </span>
              <p
                className={`text-xl font-black mt-1 ${
                  stockActual <= sku.stockMinimo ? 'text-amber-400' : 'text-emerald-400'
                }`}
              >
                {stockActual}{' '}
                <span className="text-xs font-normal text-slate-400">u.</span>
              </p>
            </div>

            <div className="bg-[#0a1122] p-3.5 rounded-xl border border-slate-800/80">
              <span className="text-xs text-slate-400 font-medium flex items-center gap-1.5">
                <DollarSign className="w-3.5 h-3.5 text-emerald-400" /> P. Venta
              </span>
              <p className="text-xl font-black text-emerald-400 mt-1">
                S/ {sku.precioVenta.toFixed(2)}
              </p>
            </div>

            <div className="bg-[#0a1122] p-3.5 rounded-xl border border-slate-800/80">
              <span className="text-xs text-slate-400 font-medium flex items-center gap-1.5">
                <Tag className="w-3.5 h-3.5 text-purple-400" /> P. Pase
              </span>
              <p className="text-xl font-black text-purple-300 mt-1">
                S/ {sku.precioPase.toFixed(2)}
              </p>
            </div>

            {!isVendedor && (
              <div className="bg-[#0a1122] p-3.5 rounded-xl border border-slate-800/80">
                <span className="text-xs text-slate-400 font-medium flex items-center gap-1.5">
                  <Hash className="w-3.5 h-3.5 text-amber-400" /> P. Compra
                </span>
                <p className="text-xl font-black text-amber-400 mt-1">
                  {skuIngresos.length > 0
                    ? `S/ ${(skuIngresos[0].precioCompra || 0).toFixed(2)}`
                    : 'S/ 0.00'}
                </p>
              </div>
            )}
          </div>

          {/* Section: Table of series with filtering (Vendedor sees stock availability without providers, costs, or salidas) */}
          <div className="space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <h3 className="text-xs font-extrabold text-cyan-400 uppercase tracking-wider flex items-center gap-1.5">
                <Eye className="w-4 h-4 text-cyan-400" />{' '}
                {isVendedor
                  ? 'Disponibilidad de Stock del Producto'
                  : 'Detalle de Proveedor, Series y Precios de Compra'}
              </h3>

              {/* View Selector Tabs */}
              {!isVendedor && (
                <div className="flex items-center gap-1.5 bg-[#070d19] p-1 rounded-xl border border-slate-800">
                  <button
                    type="button"
                    onClick={() => setActiveTab('disponibles')}
                    className={`px-3 py-1 rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
                      activeTab === 'disponibles'
                        ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 shadow-xs'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                    Series Disponibles ({unitsInStock.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('salidas')}
                    className={`px-3 py-1 rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
                      activeTab === 'salidas'
                        ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40 shadow-xs'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    <ArrowUpRight className="w-3.5 h-3.5 text-rose-400" />
                    Ya Salieron ({unitsOut.length})
                  </button>
                </div>
              )}
            </div>

            {/* Quick search inside modal (Admin only) */}
            {!isVendedor && (
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="sku-detail-serial-search-input"
                  type="text"
                  placeholder="Filtrar por Serie, IMEI o Proveedor en este modelo..."
                  value={serialSearch}
                  onChange={(e) => setSerialSearch(e.target.value)}
                  className="w-full pl-9 pr-4 py-2 bg-[#070d19] border border-slate-700/80 rounded-xl text-xs text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none transition"
                />
              </div>
            )}

            {/* Notice banner */}
            <div className="bg-[#070d19] border border-cyan-500/20 rounded-xl px-3.5 py-2 flex items-center justify-between text-xs text-slate-300">
              <span className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                {isVendedor ? (
                  <span>
                    Existencias disponibles en catálogo: <strong>{stockActual} unidades</strong> (consulta de solo lectura).
                  </span>
                ) : activeTab === 'disponibles' ? (
                  <span>
                    Mostrando <strong>{filteredUnitsInStock.length} unidades disponibles</strong> en stock actual.
                  </span>
                ) : (
                  <span>
                    Historial de <strong>{filteredUnitsOut.length} unidades despachadas</strong> que ya salieron de inventario.
                  </span>
                )}
              </span>
              <span className="text-[11px] font-mono text-cyan-400 font-bold">
                Stock Total: {stockActual} u.
              </span>
            </div>

            {/* Table (Admin sees full unit/provider/cost breakdown; Vendedor sees read-only SKU spec card) */}
            {isVendedor ? (
              <div className="bg-[#090f1d] rounded-xl border border-[#1d293d] p-4 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="flex justify-between items-center p-2.5 rounded-lg bg-[#0b1329] border border-slate-800/80">
                  <span className="text-slate-400">Código SKU</span>
                  <span className="font-mono font-bold text-cyan-300">{sku.sku}</span>
                </div>
                <div className="flex justify-between items-center p-2.5 rounded-lg bg-[#0b1329] border border-slate-800/80">
                  <span className="text-slate-400">Stock Mínimo</span>
                  <span className="font-mono font-bold text-slate-200">{sku.stockMinimo} u.</span>
                </div>
                <div className="flex justify-between items-center p-2.5 rounded-lg bg-[#0b1329] border border-slate-800/80">
                  <span className="text-slate-400">Categoría</span>
                  <span className="font-semibold text-slate-200">{sku.categoria}</span>
                </div>
                <div className="flex justify-between items-center p-2.5 rounded-lg bg-[#0b1329] border border-slate-800/80">
                  <span className="text-slate-400">Marca</span>
                  <span className="font-semibold text-slate-200">{sku.marca}</span>
                </div>
              </div>
            ) : (
            <div className="bg-[#090f1d] rounded-xl border border-[#1d293d] overflow-hidden shadow-lg max-h-[380px] overflow-y-auto">
              <table className="w-full text-left text-xs text-slate-200">
                <thead className="bg-[#0b1329] uppercase text-[11px] font-bold text-slate-400 tracking-wider border-b border-[#1d293d] sticky top-0 z-10 shadow-xs">
                  <tr>
                    <th className="px-4 py-3 font-bold text-slate-300">SKU</th>
                    <th className="px-4 py-3 font-bold text-slate-300">PROVEEDOR</th>
                    <th className="px-4 py-3 font-bold text-slate-300">SERIE / IDENTIFICADOR IMEI</th>
                    <th className="px-4 py-3 font-bold text-slate-300">ESTADO</th>
                    <th className="px-4 py-3 font-bold text-right text-slate-300">PRECIO COMPRA</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60 bg-[#080e1e]">
                  {activeTab === 'disponibles' ? (
                    filteredUnitsInStock.length === 0 ? (
                      <tr className="hover:bg-[#0f1a33] transition-colors">
                        <td className="px-4 py-4 font-mono font-bold text-cyan-400 whitespace-nowrap">
                          {sku.sku}
                        </td>
                        <td className="px-4 py-4 text-slate-400 italic" colSpan={4}>
                          {serialSearch ? 'No se encontraron unidades que coincidan con la búsqueda.' : `Sin series disponibles en stock (${stockActual} unidades disponibles)`}
                        </td>
                      </tr>
                    ) : (
                      filteredUnitsInStock.map((unit, index) => {
                        return (
                          <tr key={unit.id || index} className="hover:bg-[#0f1a33] transition-colors">
                            <td className="px-4 py-3.5 font-mono font-bold text-cyan-400 whitespace-nowrap">
                              {unit.sku || sku.sku}
                            </td>
                            <td className="px-4 py-3.5 font-bold text-white whitespace-nowrap">
                              <div className="flex items-center gap-2">
                                <Building2 className="w-4 h-4 text-slate-400 shrink-0" />
                                <span>{unit.proveedor || 'ALMACÉN PRINCIPAL'}</span>
                              </div>
                            </td>
                            <td className="px-4 py-3.5 text-slate-300">
                              <div className="flex flex-col gap-1 py-0.5">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  {unit.serie && (
                                    <span className="inline-flex items-center gap-1 bg-amber-500/15 border border-amber-500/35 text-amber-300 text-[11px] font-mono font-bold px-2 py-0.5 rounded">
                                      <Barcode className="w-3 h-3 text-amber-400 shrink-0" />
                                      <span>Serie: {unit.serie}</span>
                                    </span>
                                  )}
                                  {unit.imei1 && unit.imei1 !== 'N/A' && (
                                    <span className="inline-flex items-center gap-1 bg-cyan-500/15 border border-cyan-500/35 text-cyan-300 text-[11px] font-mono px-2 py-0.5 rounded">
                                      <Smartphone className="w-3 h-3 text-cyan-400 shrink-0" />
                                      <span>IMEI: {unit.imei1}</span>
                                    </span>
                                  )}
                                  {unit.imei2 && unit.imei2 !== 'N/A' && (
                                    <span className="inline-flex items-center gap-1 bg-slate-800 border border-slate-700 text-slate-300 text-[10px] font-mono px-1.5 py-0.5 rounded">
                                      <span>IMEI 2: {unit.imei2}</span>
                                    </span>
                                  )}
                                  {!unit.serie && (!unit.imei1 || unit.imei1 === 'N/A') && (
                                    <span className="text-slate-400 italic text-xs">Unidad física en stock</span>
                                  )}
                                </div>
                                <div className="flex items-center gap-2 text-[10px] text-slate-400 mt-0.5">
                                  {unit.fechaIngreso && (
                                    <span>Ingreso: <strong className="text-slate-300">{unit.fechaIngreso}</strong></span>
                                  )}
                                  {unit.estadoListaBlanca === 'REGISTRADO' && (
                                    <span className="inline-flex items-center gap-0.5 text-emerald-400 font-bold bg-emerald-500/10 px-1.5 py-0.2 rounded border border-emerald-500/20">
                                      <ShieldCheck className="w-2.5 h-2.5" /> LISTA BLANCA
                                    </span>
                                  )}
                                  {unit.esDevolucion && (
                                    <span className="inline-flex items-center gap-0.5 text-amber-300 font-bold bg-amber-500/20 px-1.5 py-0.2 rounded border border-amber-500/30">
                                      <RotateCcw className="w-2.5 h-2.5" /> REINGRESO DEV
                                    </span>
                                  )}
                                </div>
                              </div>
                            </td>
                            <td className="px-4 py-3.5 whitespace-nowrap">
                              <span className="inline-flex items-center gap-1 bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 text-[11px] font-extrabold px-2 py-0.5 rounded-md">
                                <CheckCircle2 className="w-3 h-3" /> DISPONIBLE
                              </span>
                            </td>
                            <td className="px-4 py-3.5 text-right font-extrabold text-amber-400 font-mono text-sm whitespace-nowrap">
                              S/ {(unit.precioCompra || 0).toFixed(2)}
                            </td>
                          </tr>
                        );
                      })
                    )
                  ) : (
                    /* Tab: Series que ya salieron */
                    filteredUnitsOut.length === 0 ? (
                      <tr className="hover:bg-[#0f1a33] transition-colors">
                        <td className="px-4 py-4 font-mono font-bold text-cyan-400 whitespace-nowrap">
                          {sku.sku}
                        </td>
                        <td className="px-4 py-4 text-slate-400 italic" colSpan={4}>
                          {serialSearch ? 'No se encontraron registros de salidas con ese término.' : 'No hay registro de series que hayan salido para este modelo.'}
                        </td>
                      </tr>
                    ) : (
                      filteredUnitsOut.map((unit, index) => {
                        const serieParts = [unit.serie, unit.imei1, unit.imei2].filter(
                          (s) => s && s.trim() !== '' && s !== 'N/A'
                        );
                        const serieImei = serieParts.join(' / ');

                        return (
                          <tr key={unit.id || index} className="hover:bg-[#0f1a33] transition-colors bg-rose-950/10">
                            <td className="px-4 py-3.5 font-mono font-bold text-slate-400 whitespace-nowrap">
                              {unit.sku || sku.sku}
                            </td>
                            <td className="px-4 py-3.5 text-slate-300 whitespace-nowrap">
                              <div className="flex items-center gap-2">
                                <Building2 className="w-4 h-4 text-slate-500 shrink-0" />
                                <span>{unit.proveedor || '-'}</span>
                              </div>
                            </td>
                            <td className="px-4 py-3.5 text-slate-400">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="font-mono line-through text-slate-400">{serieImei || 'Sin Serie'}</span>
                                {unit.documentoOc && (
                                  <span className="text-[10px] font-mono bg-slate-800 text-slate-300 px-1.5 py-0.5 rounded">
                                    {unit.documentoOc}
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="px-4 py-3.5 whitespace-nowrap">
                              <span className="inline-flex items-center gap-1 bg-rose-500/10 text-rose-400 border border-rose-500/30 text-[11px] font-bold px-2 py-0.5 rounded-md">
                                <ArrowUpRight className="w-3 h-3" /> SALIDA / VENDIDO
                              </span>
                            </td>
                            <td className="px-4 py-3.5 text-right font-medium text-slate-400 font-mono text-xs whitespace-nowrap">
                              S/ {(unit.precioCompra || 0).toFixed(2)}
                            </td>
                          </tr>
                        );
                      })
                    )
                  )}
                </tbody>
              </table>
            </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="bg-[#090f1d] px-6 py-4 border-t border-[#1d293d] flex justify-between items-center">
          <span className="text-xs text-slate-400">
            Total en inventario: <strong className="text-emerald-400">{stockActual} disponibles</strong>
            {!isVendedor && unitsOut.length > 0 && ` (${unitsOut.length} despachadas)`}
          </span>
          <button
            id="close-sku-modal-footer-btn"
            onClick={onClose}
            className="px-5 py-2 text-xs font-extrabold text-slate-200 bg-[#11192e] border border-slate-700/80 rounded-xl hover:bg-slate-800 transition-colors cursor-pointer shadow-xs"
          >
            Cerrar Detalle
          </button>
        </div>
      </div>
    </div>
  );
};
