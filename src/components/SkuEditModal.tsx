import React, { useState, useEffect } from 'react';
import { SKUItem, TipoControlSerieImei } from '../types';
import { useInventory } from '../context/InventoryContext';
import { detectTipoControl } from '../utils/serieImeiValidation';
import { X, Edit3, Package, Layers, Tag, ShieldAlert, DollarSign, BadgePercent, QrCode } from 'lucide-react';

interface SkuEditModalProps {
  sku: SKUItem | null;
  onClose: () => void;
}

export const SkuEditModal: React.FC<SkuEditModalProps> = ({ sku, onClose }) => {
  const { updateSku, categorias, marcas } = useInventory();
  const [producto, setProducto] = useState('');
  const [categoria, setCategoria] = useState('');
  const [marca, setMarca] = useState('');
  const [precioVenta, setPrecioVenta] = useState<number | string>(0);
  const [precioPase, setPrecioPase] = useState<number | string>(0);
  const [stockMinimo, setStockMinimo] = useState<number>(1);
  const [tipoControl, setTipoControl] = useState<TipoControlSerieImei>('SOLO_SERIE');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (sku) {
      setProducto(sku.producto || '');
      setCategoria(sku.categoria || '');
      setMarca(sku.marca || '');
      setPrecioVenta(sku.precioVenta ?? 0);
      setPrecioPase(sku.precioPase ?? 0);
      setStockMinimo(sku.stockMinimo || 1);
      const initialTipo = sku.tipoControl || detectTipoControl(sku, sku.categoria, sku.producto);
      setTipoControl(initialTipo);
      setError(null);
    }
  }, [sku]);

  if (!sku) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanProducto = producto.trim();
    const cleanCat = categoria.trim().toUpperCase();
    const cleanMarca = marca.trim().toUpperCase();

    if (!cleanProducto || !cleanCat || !cleanMarca) {
      setError('Por favor complete todos los campos obligatorios.');
      return;
    }

    const numPrecioVenta = Math.max(0, Number(precioVenta) || 0);
    const numPrecioPase = Math.max(0, Number(precioPase) || 0);

    updateSku(sku.id, {
      producto: cleanProducto,
      categoria: cleanCat,
      marca: cleanMarca,
      precioVenta: numPrecioVenta,
      precioPase: numPrecioPase,
      stockMinimo: Number(stockMinimo) || 1,
      tipoControl,
    });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-4 overflow-y-auto">
      <div className="bg-[#0d1527] rounded-2xl shadow-2xl border border-[#1d293d] w-full max-w-lg overflow-hidden animate-in fade-in zoom-in-95 duration-150 text-slate-100 my-auto">
        {/* Header */}
        <div className="bg-[#090f1d] text-white p-5 flex items-center justify-between border-b border-[#1d293d]">
          <div className="flex items-center gap-2.5">
            <div className="p-2.5 bg-amber-500/10 rounded-xl border border-amber-500/20 text-amber-400">
              <Edit3 className="w-5 h-5 text-amber-400" />
            </div>
            <div>
              <h3 className="font-bold text-base text-white">Corregir Precios y Datos del SKU</h3>
              <p className="text-[11px] text-slate-400">Actualice el precio de venta, precio de pase y ficha del producto</p>
            </div>
          </div>
          <button
            id="close-sku-edit-modal-btn"
            onClick={onClose}
            className="text-slate-400 hover:text-white bg-[#11192e] hover:bg-slate-800 p-2 rounded-xl border border-slate-700/80 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {error && (
            <div className="p-3 bg-red-950/50 border border-red-500/40 text-red-200 text-xs rounded-xl font-medium">
              {error}
            </div>
          )}

          {/* SKU identifier badge */}
          <div className="bg-[#0a1122] p-3.5 rounded-xl border border-slate-800/80 flex items-center justify-between">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Código SKU</p>
              <p className="text-base font-mono font-black text-cyan-300">{sku.sku}</p>
            </div>
            <span className="px-3 py-1 bg-cyan-500/10 text-cyan-400 border border-cyan-500/30 text-xs font-bold rounded-lg font-mono">
              Registrado
            </span>
          </div>

          {/* Precios (Venta y Pase) Destacados */}
          <div className="bg-[#0a1122] p-4 rounded-xl border border-slate-800/80 space-y-2">
            <h4 className="text-[11px] font-extrabold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
              <DollarSign className="w-4 h-4 text-emerald-400" /> Precios Oficiales de Venta y Pase
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1 flex items-center gap-1">
                  <DollarSign className="w-3.5 h-3.5 text-emerald-400" /> Precio Venta (S/)
                </label>
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400">S/</span>
                  <input
                    id="edit-precio-venta-input"
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={precioVenta}
                    onChange={(e) => setPrecioVenta(e.target.value)}
                    placeholder="0.00"
                    className="w-full pl-8 pr-3 py-2 bg-[#0d1527] border border-slate-700/80 rounded-xl text-sm font-black text-emerald-400 focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 outline-none transition placeholder:text-slate-500"
                  />
                </div>
                <p className="text-[10px] text-slate-400 mt-1">Precio sugerido al cliente en salidas</p>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1 flex items-center gap-1">
                  <BadgePercent className="w-3.5 h-3.5 text-purple-400" /> Precio Pase (S/)
                </label>
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400">S/</span>
                  <input
                    id="edit-precio-pase-input"
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={precioPase}
                    onChange={(e) => setPrecioPase(e.target.value)}
                    placeholder="0.00"
                    className="w-full pl-8 pr-3 py-2 bg-[#0d1527] border border-slate-700/80 rounded-xl text-sm font-black text-purple-400 focus:ring-2 focus:ring-purple-500 focus:border-purple-500 outline-none transition placeholder:text-slate-500"
                  />
                </div>
                <p className="text-[10px] text-slate-400 mt-1">Precio interno / pase de mercadería</p>
              </div>
            </div>
          </div>

          {/* Nombre del Producto */}
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1 flex items-center gap-1">
              <Package className="w-3.5 h-3.5 text-cyan-400" /> Nombre del Producto / Modelo
            </label>
            <input
              id="edit-producto-input"
              type="text"
              required
              value={producto}
              onChange={(e) => setProducto(e.target.value)}
              placeholder="Ej. LAPTOP FA607NUQ-WS73"
              className="w-full px-3 py-2 bg-[#0d1527] border border-slate-700/80 rounded-xl text-sm font-medium text-white focus:ring-2 focus:ring-cyan-500 focus:border-cyan-500 outline-none transition placeholder:text-slate-500"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1 flex items-center gap-1">
                <Layers className="w-3.5 h-3.5 text-indigo-400" /> Categoría
              </label>
              <input
                id="edit-categoria-input"
                type="text"
                list="edit-categorias-list"
                required
                value={categoria}
                onChange={(e) => setCategoria(e.target.value)}
                placeholder="Ej. LAPTOPS"
                className="w-full px-3 py-2 bg-[#0d1527] border border-slate-700/80 rounded-xl text-sm font-medium uppercase text-white focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-none transition placeholder:text-slate-500"
              />
              <datalist id="edit-categorias-list">
                {categorias.map((c) => (
                  <option key={c.id} value={c.nombre} />
                ))}
              </datalist>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1 flex items-center gap-1">
                <Tag className="w-3.5 h-3.5 text-purple-400" /> Marca
              </label>
              <input
                id="edit-marca-input"
                type="text"
                list="edit-marcas-list"
                required
                value={marca}
                onChange={(e) => setMarca(e.target.value)}
                placeholder="Ej. ASUS"
                className="w-full px-3 py-2 bg-[#0d1527] border border-slate-700/80 rounded-xl text-sm font-medium uppercase text-white focus:ring-2 focus:ring-purple-500 focus:border-purple-500 outline-none transition placeholder:text-slate-500"
              />
              <datalist id="edit-marcas-list">
                {marcas.map((m) => (
                  <option key={m.id} value={m.nombre} />
                ))}
              </datalist>
            </div>
          </div>

          {/* Control de Identificación (Serie / IMEI) */}
          <div className="bg-[#0a1122] p-4 rounded-xl border border-slate-800/80 space-y-1.5">
            <label className="block text-xs font-bold text-slate-300 flex items-center gap-1.5">
              <QrCode className="w-3.5 h-3.5 text-cyan-400" /> Control de Identificación (Serie / IMEI)
            </label>
            <select
              id="edit-tipo-control-select"
              value={tipoControl}
              onChange={(e) => setTipoControl(e.target.value as TipoControlSerieImei)}
              className="w-full px-3 py-2 bg-[#0d1527] border border-slate-700/80 rounded-xl text-xs font-bold text-white focus:ring-2 focus:ring-cyan-500 outline-none transition cursor-pointer"
            >
              <option value="IMEI_SERIE" className="bg-[#0d1527] text-white">
                📱 CELULAR / TABLET (Requiere IMEI único y Serie opcional)
              </option>
              <option value="SOLO_SERIE" className="bg-[#0d1527] text-white">
                📺 ELECTRODOMÉSTICO / EQUIPO (Requiere Serie única)
              </option>
              <option value="NINGUNO" className="bg-[#0d1527] text-white">
                📦 ACCESORIO / ESTÁNDAR (Sin Serie ni IMEI obligatorio)
              </option>
            </select>
            <p className="text-[11px] text-slate-400 leading-tight">
              {tipoControl === 'IMEI_SERIE' &&
                'Permite series repetidas para el mismo modelo, pero bloquea IMEIs duplicados en todo el sistema.'}
              {tipoControl === 'SOLO_SERIE' &&
                'Cada unidad física debe tener una serie irrepetible en todo el sistema.'}
              {tipoControl === 'NINGUNO' &&
                'Control de inventario estándar por cantidades sin rastreo de serie/IMEI.'}
            </p>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1 flex items-center gap-1">
              <ShieldAlert className="w-3.5 h-3.5 text-amber-400" /> Stock Mínimo Alerta
            </label>
            <input
              id="edit-stock-minimo-input"
              type="number"
              min="1"
              required
              value={stockMinimo}
              onChange={(e) => setStockMinimo(parseInt(e.target.value, 10) || 1)}
              className="w-full px-3 py-2 bg-[#0d1527] border border-slate-700/80 rounded-xl text-sm font-medium text-amber-300 focus:ring-2 focus:ring-amber-500 focus:border-amber-500 outline-none transition placeholder:text-slate-500"
            />
          </div>

          <div className="pt-3 flex justify-end gap-2 border-t border-[#1d293d]">
            <button
              type="button"
              id="cancel-sku-edit-btn"
              onClick={onClose}
              className="px-4 py-2 text-xs font-semibold text-slate-300 bg-slate-800/80 hover:bg-slate-700 border border-slate-700/70 rounded-xl transition cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              id="save-sku-edit-btn"
              className="px-5 py-2 text-xs font-bold text-slate-950 bg-cyan-400 hover:bg-cyan-300 rounded-xl transition cursor-pointer shadow-md shadow-cyan-950 flex items-center gap-1.5"
            >
              <Edit3 className="w-4 h-4 text-slate-950" /> Guardar Precios y Datos
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
