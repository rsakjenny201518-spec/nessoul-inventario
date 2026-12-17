import React, { useState } from 'react';
import { useInventory } from '../context/InventoryContext';
import { SKUItem, MarcaItem, CategoriaItem } from '../types';
import { ConfirmDeleteModal } from './ConfirmDeleteModal';
import { Pagination } from './Pagination';
import {
  Tag,
  FolderPlus,
  BookmarkPlus,
  PackagePlus,
  Plus,
  Trash2,
  Edit,
  Search,
  CheckCircle,
  Layers,
  Box,
  AlertCircle,
  X,
  Save,
  DollarSign,
} from 'lucide-react';

export const CatalogosModule: React.FC = () => {
  const {
    skus,
    marcas,
    categorias,
    addSku,
    updateSku,
    deleteSkuDefinitive,
    addMarca,
    updateMarca,
    deleteMarca,
    addCategoria,
    updateCategoria,
    deleteCategoria,
    currentUser,
  } = useInventory();

  const isAdmin = currentUser?.role === 'Administrador';

  const [activeSubTab, setActiveSubTab] = useState<'skus' | 'marcas' | 'categorias'>('skus');
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(10);

  // Search query state for filtering SKUs, Marcas, and Categorías
  const [searchQuery, setSearchQuery] = useState('');

  // Form states for SKU registration
  const [skuCode, setSkuCode] = useState('');
  const [nombreProducto, setNombreProducto] = useState('');
  const [skuCat, setSkuCat] = useState('');
  const [skuMarca, setSkuMarca] = useState('');
  const [stockMinimo, setStockMinimo] = useState<number>(3);
  const [skuPrecioVenta, setSkuPrecioVenta] = useState<number | string>(0);
  const [skuPrecioPase, setSkuPrecioPase] = useState<number | string>(0);

  // Error states for duplicate validation
  const [skuError, setSkuError] = useState<string | null>(null);
  const [marcaError, setMarcaError] = useState<string | null>(null);
  const [catError, setCatError] = useState<string | null>(null);

  // Form states for Marca registration
  const [nuevaMarca, setNuevaMarca] = useState('');

  // Form states for Categoria registration
  const [nuevaCategoria, setNuevaCategoria] = useState('');

  // Delete targets
  const [deleteSkuTarget, setDeleteSkuTarget] = useState<SKUItem | null>(null);
  const [deleteMarcaTarget, setDeleteMarcaTarget] = useState<MarcaItem | null>(null);
  const [deleteCatTarget, setDeleteCatTarget] = useState<CategoriaItem | null>(null);

  // Edit SKU target & states
  const [editSkuTarget, setEditSkuTarget] = useState<SKUItem | null>(null);
  const [editSkuCode, setEditSkuCode] = useState('');
  const [editNombreProducto, setEditNombreProducto] = useState('');
  const [editSkuCat, setEditSkuCat] = useState('');
  const [editSkuMarca, setEditSkuMarca] = useState('');
  const [editStockMinimo, setEditStockMinimo] = useState<number>(3);
  const [editSkuPrecioVenta, setEditSkuPrecioVenta] = useState<number | string>(0);
  const [editSkuPrecioPase, setEditSkuPrecioPase] = useState<number | string>(0);
  const [editSkuError, setEditSkuError] = useState<string | null>(null);

  // Edit Marca target & states
  const [editMarcaTarget, setEditMarcaTarget] = useState<MarcaItem | null>(null);
  const [editMarcaNombre, setEditMarcaNombre] = useState('');
  const [editMarcaError, setEditMarcaError] = useState<string | null>(null);

  // Edit Categoria target & states
  const [editCatTarget, setEditCatTarget] = useState<CategoriaItem | null>(null);
  const [editCatNombre, setEditCatNombre] = useState('');
  const [editCatError, setEditCatError] = useState<string | null>(null);

  const handleCreateSku = (e: React.FormEvent) => {
    e.preventDefault();
    setSkuError(null);

    const cleanCode = skuCode.trim().toUpperCase();
    const cleanProducto = nombreProducto.trim();
    const cleanCat = skuCat.trim().toUpperCase();
    const cleanMarca = skuMarca.trim().toUpperCase();

    if (!cleanCode || !cleanProducto || !cleanCat || !cleanMarca) {
      setSkuError('Por favor complete todos los campos obligatorios para registrar el SKU.');
      return;
    }

    // Check 1: Duplicate SKU code
    const codeExists = skus.some((s) => (s?.sku || '').trim().toUpperCase() === cleanCode);
    if (codeExists) {
      setSkuError(`⚠️ El código de SKU "${cleanCode}" ya se encuentra registrado.`);
      return;
    }

    // Check 2: Duplicate product name under same brand and category
    const prodExists = skus.some(
      (s) =>
        (s?.producto || '').trim().toUpperCase() === cleanProducto.toUpperCase() &&
        (s?.marca || '').trim().toUpperCase() === cleanMarca &&
        (s?.categoria || '').trim().toUpperCase() === cleanCat
    );
    if (prodExists) {
      setSkuError(
        `⚠️ Ya existe un registro para "${cleanProducto}" con la marca "${cleanMarca}" y categoría "${cleanCat}".`
      );
      return;
    }

    addSku({
      sku: cleanCode,
      producto: cleanProducto,
      categoria: cleanCat,
      marca: cleanMarca,
      stockMinimo: Number(stockMinimo) || 1,
      precioVenta: Math.max(0, Number(skuPrecioVenta) || 0),
      precioPase: Math.max(0, Number(skuPrecioPase) || 0),
    });

    // Reset SKU form
    setSkuCode('');
    setNombreProducto('');
    setSkuCat('');
    setSkuMarca('');
    setStockMinimo(3);
    setSkuPrecioVenta(0);
    setSkuPrecioPase(0);
    setSkuError(null);
  };

  const handleCreateMarca = (e: React.FormEvent) => {
    e.preventDefault();
    setMarcaError(null);

    const clean = nuevaMarca.trim().toUpperCase();
    if (!clean) return;

    const exists = marcas.some((m) => m.nombre.trim().toUpperCase() === clean);
    if (exists) {
      setMarcaError(`⚠️ La marca "${clean}" ya se encuentra registrada en el sistema.`);
      return;
    }

    addMarca(clean);
    setNuevaMarca('');
    setMarcaError(null);
  };

  const handleCreateCategoria = (e: React.FormEvent) => {
    e.preventDefault();
    setCatError(null);

    const clean = nuevaCategoria.trim().toUpperCase();
    if (!clean) return;

    const exists = categorias.some((c) => c.nombre.trim().toUpperCase() === clean);
    if (exists) {
      setCatError(`⚠️ La categoría "${clean}" ya se encuentra registrada en el sistema.`);
      return;
    }

    addCategoria(clean);
    setNuevaCategoria('');
    setCatError(null);
  };

  // Open Edit SKU
  const handleOpenEditSku = (item: SKUItem) => {
    setEditSkuTarget(item);
    setEditSkuCode(item.sku);
    setEditNombreProducto(item.producto);
    setEditSkuCat(item.categoria);
    setEditSkuMarca(item.marca);
    setEditStockMinimo(item.stockMinimo || 1);
    setEditSkuPrecioVenta(item.precioVenta ?? 0);
    setEditSkuPrecioPase(item.precioPase ?? 0);
    setEditSkuError(null);
  };

  // Save Edit SKU
  const handleSaveEditSku = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editSkuTarget) return;

    const cleanCode = editSkuCode.trim().toUpperCase();
    const cleanProducto = editNombreProducto.trim();
    const cleanCat = editSkuCat.trim().toUpperCase();
    const cleanMarca = editSkuMarca.trim().toUpperCase();

    if (!cleanCode || !cleanProducto || !cleanCat || !cleanMarca) {
      setEditSkuError('Por favor complete todos los campos obligatorios.');
      return;
    }

    // Check code collision if code changed
    if (cleanCode !== (editSkuTarget.sku || '').trim().toUpperCase()) {
      const codeExists = skus.some(
        (s) => s.id !== editSkuTarget.id && (s.sku || '').trim().toUpperCase() === cleanCode
      );
      if (codeExists) {
        setEditSkuError(`⚠️ El código de SKU "${cleanCode}" ya está registrado.`);
        return;
      }
    }

    updateSku(editSkuTarget.id, {
      sku: cleanCode,
      producto: cleanProducto,
      categoria: cleanCat,
      marca: cleanMarca,
      stockMinimo: Number(editStockMinimo) || 1,
      precioVenta: Math.max(0, Number(editSkuPrecioVenta) || 0),
      precioPase: Math.max(0, Number(editSkuPrecioPase) || 0),
    });

    setEditSkuTarget(null);
    setEditSkuError(null);
  };

  // Open Edit Marca
  const handleOpenEditMarca = (item: MarcaItem) => {
    setEditMarcaTarget(item);
    setEditMarcaNombre(item.nombre || '');
    setEditMarcaError(null);
  };

  // Save Edit Marca
  const handleSaveEditMarca = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editMarcaTarget) return;

    const clean = editMarcaNombre.trim().toUpperCase();
    if (!clean) {
      setEditMarcaError('El nombre de la marca no puede estar vacío.');
      return;
    }

    if (clean !== (editMarcaTarget.nombre || '').trim().toUpperCase()) {
      const exists = marcas.some((m) => m.id !== editMarcaTarget.id && (m.nombre || '').trim().toUpperCase() === clean);
      if (exists) {
        setEditMarcaError(`⚠️ La marca "${clean}" ya existe.`);
        return;
      }
    }

    updateMarca(editMarcaTarget.id, clean);
    setEditMarcaTarget(null);
    setEditMarcaError(null);
  };

  // Open Edit Categoria
  const handleOpenEditCategoria = (item: CategoriaItem) => {
    setEditCatTarget(item);
    setEditCatNombre(item.nombre || '');
    setEditCatError(null);
  };

  // Save Edit Categoria
  const handleSaveEditCategoria = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editCatTarget) return;

    const clean = editCatNombre.trim().toUpperCase();
    if (!clean) {
      setEditCatError('El nombre de la categoría no puede estar vacío.');
      return;
    }

    if (clean !== (editCatTarget.nombre || '').trim().toUpperCase()) {
      const exists = categorias.some((c) => c.id !== editCatTarget.id && (c.nombre || '').trim().toUpperCase() === clean);
      if (exists) {
        setEditCatError(`⚠️ La categoría "${clean}" ya existe.`);
        return;
      }
    }

    updateCategoria(editCatTarget.id, clean);
    setEditCatTarget(null);
    setEditCatError(null);
  };

  // Unique lists deduplicated by code / name to ensure no repeated items in UI
  const uniqueSkus = Array.from(
    new Map<string, SKUItem>(
      skus
        .filter((s) => (s?.sku || '').trim())
        .map((s) => [(s.sku || '').trim().toUpperCase(), s])
    ).values()
  );
  const uniqueMarcas = Array.from(
    new Map<string, MarcaItem>(
      marcas
        .filter((m) => (m?.nombre || '').trim())
        .map((m) => [(m.nombre || '').trim().toUpperCase(), m])
    ).values()
  );
  const uniqueCategorias = Array.from(
    new Map<string, CategoriaItem>(
      categorias
        .filter((c) => (c?.nombre || '').trim())
        .map((c) => [(c.nombre || '').trim().toUpperCase(), c])
    ).values()
  );

  // Filtered lists based on searchQuery
  const filteredSkus = uniqueSkus.filter((s) => {
    const q = (searchQuery || '').trim().toLowerCase();
    if (!q) return true;
    const sku = (s.sku || '').toLowerCase();
    const prod = (s.producto || '').toLowerCase();
    const cat = (s.categoria || '').toLowerCase();
    const mar = (s.marca || '').toLowerCase();
    return sku.includes(q) || prod.includes(q) || cat.includes(q) || mar.includes(q);
  });

  const filteredMarcas = uniqueMarcas.filter((m) => {
    const q = (searchQuery || '').trim().toLowerCase();
    if (!q) return true;
    return (m.nombre || '').toLowerCase().includes(q);
  });

  const filteredCategorias = uniqueCategorias.filter((c) => {
    const q = (searchQuery || '').trim().toLowerCase();
    if (!q) return true;
    return (c.nombre || '').toLowerCase().includes(q);
  });

  return (
    <div className="space-y-6">
      {/* Module Title */}
      <div className="bg-[#0d1527] p-5 rounded-2xl border border-[#1d293d] shadow-lg flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <div className="flex items-center gap-2">
            <div className="p-2 bg-[#0b122c] text-cyan-400 rounded-xl border border-cyan-500/30">
              <Layers className="w-5 h-5" />
            </div>
            <h2 className="text-lg font-bold text-white">
              Módulo de Categorías, Marcas y SKUs
            </h2>
          </div>
          <p className="text-xs text-white mt-1 opacity-90">
            Configuración, edición y búsqueda en los catálogos base del sistema.
          </p>
        </div>

        {/* Sub-tab Navigation */}
        <div className="flex bg-[#0d1527] p-1 rounded-xl border border-[#1d293d]">
          <button
            id="subtab-skus-btn"
            onClick={() => {
              setActiveSubTab('skus');
              setSkuError(null);
              setCurrentPage(1);
            }}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
              activeSubTab === 'skus'
                ? 'bg-[#0a2336] text-[#53eafd] shadow-xs border border-cyan-500/40'
                : 'text-white hover:text-cyan-300'
            }`}
          >
            SKUs ({filteredSkus.length})
          </button>
          <button
            id="subtab-marcas-btn"
            onClick={() => {
              setActiveSubTab('marcas');
              setMarcaError(null);
            }}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
              activeSubTab === 'marcas'
                ? 'bg-[#0a2336] text-[#53eafd] shadow-xs border border-cyan-500/40'
                : 'text-white hover:text-cyan-300'
            }`}
          >
            Marcas ({filteredMarcas.length})
          </button>
          <button
            id="subtab-categorias-btn"
            onClick={() => {
              setActiveSubTab('categorias');
              setCatError(null);
            }}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
              activeSubTab === 'categorias'
                ? 'bg-[#0a2336] text-[#53eafd] shadow-xs border border-cyan-500/40'
                : 'text-white hover:text-cyan-300'
            }`}
          >
            Categorías ({filteredCategorias.length})
          </button>
        </div>
      </div>

      {/* SEARCH BAR (BUSCADOR DE CATÁLOGOS) */}
      <div className="bg-[#0d1527] p-4 rounded-2xl border border-[#1d293d] shadow-md flex items-center gap-3">
        <Search className="w-5 h-5 text-cyan-400 shrink-0" />
        <input
          id="catalogos-search-input"
          type="text"
          placeholder={
            activeSubTab === 'skus'
              ? 'Buscar por código SKU, nombre de producto, marca o categoría...'
              : activeSubTab === 'marcas'
              ? 'Buscar por nombre de marca...'
              : 'Buscar por nombre de categoría...'
          }
          value={searchQuery}
          onChange={(e) => {
            setSearchQuery(e.target.value);
            setCurrentPage(1);
          }}
          className="w-full bg-transparent text-xs font-medium text-white placeholder-slate-400 focus:outline-none"
        />
        {searchQuery && (
          <button
            type="button"
            onClick={() => {
              setSearchQuery('');
              setCurrentPage(1);
            }}
            className="p-1 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800/60 transition cursor-pointer"
            title="Limpiar búsqueda"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* SUBTAB: SKUS */}
      {activeSubTab === 'skus' && (
        <div className="space-y-6">
          {/* Create SKU Form (Admin only) */}
          {isAdmin && (
            <form
              onSubmit={handleCreateSku}
            className="bg-[#0d1527] p-6 rounded-2xl border border-[#1d293d] shadow-md space-y-4"
          >
            <h3 className="font-bold text-white text-sm flex items-center gap-2 border-b border-slate-800 pb-3">
              <PackagePlus className="w-4 h-4 text-cyan-400" />
              Registrar Nuevo SKU
            </h3>

            {skuError && (
              <div className="p-3 bg-rose-500/10 border border-rose-500/40 rounded-xl flex items-center gap-2.5 text-xs text-rose-300 font-semibold animate-fadeIn">
                <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
                <span>{skuError}</span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <label className="block text-xs font-semibold text-[#cad5e2] mb-1">
                  CÓDIGO DE SKU
                </label>
                <input
                  id="sku-code-input"
                  type="text"
                  required
                  placeholder="Ej. SAM-S24U-256"
                  value={skuCode}
                  onChange={(e) => {
                    setSkuCode(e.target.value.toUpperCase());
                    if (skuError) setSkuError(null);
                  }}
                  className="w-full px-3 py-2 bg-[#0d1527] border border-slate-700/80 rounded-xl text-xs font-bold text-cyan-300 uppercase focus:ring-2 focus:ring-cyan-500 outline-none"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-[#cad5e2] mb-1">
                  NOMBRE DEL PRODUCTO
                </label>
                <input
                  id="sku-nombre-producto-input"
                  type="text"
                  required
                  placeholder="Ej. SAMSUNG GALAXY S24 ULTRA 256GB"
                  value={nombreProducto}
                  onChange={(e) => {
                    setNombreProducto(e.target.value);
                    if (skuError) setSkuError(null);
                  }}
                  className="w-full px-3 py-2 bg-[#0d1527] border border-slate-700/80 rounded-xl text-xs font-medium text-white focus:ring-2 focus:ring-cyan-500 outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#cad5e2] mb-1">
                  CATEGORÍA
                </label>
                <select
                  id="sku-categoria-select"
                  required
                  value={skuCat}
                  onChange={(e) => {
                    setSkuCat(e.target.value);
                    if (skuError) setSkuError(null);
                  }}
                  className="w-full px-3 py-2 bg-[#0d1527] border border-slate-700/80 rounded-xl text-xs font-medium text-white focus:ring-2 focus:ring-cyan-500 outline-none"
                >
                  <option value="" className="bg-[#0d1527]">-- Seleccionar --</option>
                  {uniqueCategorias.map((c) => (
                    <option key={c.id} value={c.nombre} className="bg-[#0d1527]">
                      {c.nombre}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#cad5e2] mb-1">MARCA</label>
                <select
                  id="sku-marca-select"
                  required
                  value={skuMarca}
                  onChange={(e) => {
                    setSkuMarca(e.target.value);
                    if (skuError) setSkuError(null);
                  }}
                  className="w-full px-3 py-2 bg-[#0d1527] border border-slate-700/80 rounded-xl text-xs font-medium text-white focus:ring-2 focus:ring-cyan-500 outline-none"
                >
                  <option value="" className="bg-[#0d1527]">-- Seleccionar --</option>
                  {uniqueMarcas.map((m) => (
                    <option key={m.id} value={m.nombre} className="bg-[#0d1527]">
                      {m.nombre}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#cad5e2] mb-1">
                  STOCK MÍNIMO
                </label>
                <input
                  id="sku-stock-minimo-input"
                  type="number"
                  min="1"
                  required
                  value={stockMinimo}
                  onChange={(e) => setStockMinimo(parseInt(e.target.value) || 1)}
                  className="w-full px-3 py-2 bg-[#0d1527] border border-slate-700/80 rounded-xl text-xs font-bold text-amber-400 focus:ring-2 focus:ring-cyan-500 outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#cad5e2] mb-1 flex items-center gap-1">
                  <DollarSign className="w-3.5 h-3.5 text-emerald-400" /> PRECIO VENTA (S/)
                </label>
                <input
                  id="sku-precio-venta-input"
                  type="number"
                  step="0.01"
                  min="0"
                  value={skuPrecioVenta}
                  onChange={(e) => setSkuPrecioVenta(e.target.value)}
                  placeholder="0.00"
                  className="w-full px-3 py-2 bg-[#0d1527] border border-slate-700/80 rounded-xl text-xs font-bold text-emerald-400 focus:ring-2 focus:ring-emerald-500 outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#cad5e2] mb-1 flex items-center gap-1">
                  <Tag className="w-3.5 h-3.5 text-purple-400" /> PRECIO PASE (S/)
                </label>
                <input
                  id="sku-precio-pase-input"
                  type="number"
                  step="0.01"
                  min="0"
                  value={skuPrecioPase}
                  onChange={(e) => setSkuPrecioPase(e.target.value)}
                  placeholder="0.00"
                  className="w-full px-3 py-2 bg-[#0d1527] border border-slate-700/80 rounded-xl text-xs font-bold text-purple-400 focus:ring-2 focus:ring-purple-500 outline-none"
                />
              </div>
            </div>

            <div className="pt-2 flex justify-end">
              <button
                type="submit"
                id="submit-create-sku-btn"
                className="px-6 py-2.5 bg-cyan-600 hover:bg-cyan-500 text-slate-950 font-black text-xs rounded-xl shadow-md transition cursor-pointer flex items-center gap-2"
              >
                <Plus className="w-4 h-4" /> Guardar Código SKU
              </button>
            </div>
          </form>
          )}

          {/* List SKUs */}
          <div className="bg-[#0d1527] rounded-2xl border border-[#1d293d] shadow-md overflow-hidden">
            <div className="p-4 border-b border-[#1d293d] bg-[#0d1527] flex justify-between items-center">
              <h4 className="text-xs font-bold text-white">Catálogo General de SKUs</h4>
              <span className="text-[11px] text-slate-400 font-mono">
                Mostrando {filteredSkus.length} de {uniqueSkus.length}
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs text-slate-200">
                <thead className="bg-[#0d1527] uppercase text-[11px] font-bold text-white tracking-wider border-b border-[#1d293d]">
                  <tr>
                    <th className="px-4 py-3 font-bold bg-[#0d1527] border-b border-[#1d293d] text-white">SKU</th>
                    <th className="px-4 py-3 font-bold bg-[#0d1527] border-b border-[#1d293d] text-white">Producto</th>
                    <th className="px-4 py-3 font-bold bg-[#0d1527] border-b border-[#1d293d] text-white">Categoría</th>
                    <th className="px-4 py-3 font-bold bg-[#0d1527] border-b border-[#1d293d] text-white">Marca</th>
                    <th className="px-4 py-3 font-bold bg-[#0d1527] border-b border-[#1d293d] text-white text-center">Stock Mínimo</th>
                    <th className="px-4 py-3 font-bold bg-[#0d1527] border-b border-[#1d293d] text-emerald-400 text-right">P. Venta</th>
                    <th className="px-4 py-3 font-bold bg-[#0d1527] border-b border-[#1d293d] text-purple-400 text-right">P. Pase</th>
                    <th className="px-4 py-3 font-bold bg-[#0d1527] border-b border-[#1d293d] text-white text-center">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {filteredSkus.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="text-center py-8 text-slate-400 text-xs">
                        No se encontraron SKUs que coincidan con la búsqueda.
                      </td>
                    </tr>
                  ) : (
                    filteredSkus
                      .slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage)
                      .map((s) => (
                        <tr key={s.id} className="hover:bg-[#11192e]">
                          <td className="px-4 py-3 font-mono font-bold text-cyan-300 border-b border-[#1d293d]">{s.sku}</td>
                          <td className="px-4 py-3 font-medium text-white max-w-xs truncate border-b border-[#1d293d]">{s.producto}</td>
                          <td className="px-4 py-3 font-medium text-slate-300 border-b border-[#1d293d]">{s.categoria}</td>
                          <td className="px-4 py-3 font-semibold text-slate-200 border-b border-[#1d293d]">{s.marca}</td>
                          <td className="px-4 py-3 text-center font-bold text-amber-400 border-b border-[#1d293d]">{s.stockMinimo} u.</td>
                          <td className="px-4 py-3 text-right font-mono font-bold text-emerald-400 border-b border-[#1d293d]">
                            S/ {(s.precioVenta ?? 0).toFixed(2)}
                          </td>
                          <td className="px-4 py-3 text-right font-mono font-bold text-purple-300 border-b border-[#1d293d]">
                            S/ {(s.precioPase ?? 0).toFixed(2)}
                          </td>
                          <td className="px-4 py-3 text-center border-b border-[#1d293d]">
                            {isAdmin ? (
                              <div className="flex items-center justify-center gap-1">
                                <button
                                  id={`edit-cat-sku-btn-${s.id}`}
                                  onClick={() => handleOpenEditSku(s)}
                                  className="p-1 text-cyan-400 hover:bg-cyan-500/20 rounded-lg transition-colors cursor-pointer"
                                  title="Editar SKU"
                                >
                                  <Edit className="w-4 h-4" />
                                </button>
                                <button
                                  id={`delete-cat-sku-btn-${s.id}`}
                                  onClick={() => setDeleteSkuTarget(s)}
                                  className="p-1 text-rose-400 hover:bg-rose-500/20 rounded-lg transition-colors cursor-pointer"
                                  title="Eliminar SKU Definitivo"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>
                            ) : (
                              <span className="text-[10px] text-slate-500 font-mono">Solo consulta</span>
                            )}
                          </td>
                        </tr>
                      ))
                  )}
                </tbody>
              </table>
            </div>

            {/* Pagination Footer */}
            {filteredSkus.length > 0 && (
              <div className="px-4 pb-2 border-t border-[#1d293d] bg-[#11192e]/40">
                <Pagination
                  currentPage={currentPage}
                  totalItems={filteredSkus.length}
                  itemsPerPage={itemsPerPage}
                  onPageChange={setCurrentPage}
                  onItemsPerPageChange={setItemsPerPage}
                  labelEntries="registros"
                />
              </div>
            )}
          </div>
        </div>
      )}

      {/* SUBTAB: MARCAS */}
      {activeSubTab === 'marcas' && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {isAdmin && (
            <form
              onSubmit={handleCreateMarca}
              className="bg-[#0d1527] p-6 rounded-2xl border border-[#1d293d] shadow-md space-y-4 md:col-span-1 h-fit"
            >
              <h3 className="font-bold text-white text-sm flex items-center gap-2 border-b border-slate-800 pb-3">
                <BookmarkPlus className="w-4 h-4 text-cyan-400" />
                Registrar Marca
              </h3>

              {marcaError && (
                <div className="p-3 bg-rose-500/10 border border-rose-500/40 rounded-xl flex items-center gap-2.5 text-xs text-rose-300 font-semibold animate-fadeIn">
                  <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
                  <span>{marcaError}</span>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-[#cad5e2] mb-1">
                  NOMBRE DE LA MARCA
                </label>
                <input
                  id="nueva-marca-input"
                  type="text"
                  required
                  placeholder="Ej. SAMSUNG, APPLE, SONY..."
                  value={nuevaMarca}
                  onChange={(e) => {
                    setNuevaMarca(e.target.value.toUpperCase());
                    if (marcaError) setMarcaError(null);
                  }}
                  className="w-full px-3 py-2 bg-[#0d1527] border border-slate-700/80 rounded-xl text-xs font-bold text-white uppercase focus:ring-2 focus:ring-cyan-500 outline-none"
                />
              </div>
              <button
                type="submit"
                id="submit-nueva-marca-btn"
                className="w-full py-2 bg-cyan-600 hover:bg-cyan-500 text-slate-950 font-black text-xs rounded-xl shadow-md transition cursor-pointer flex items-center justify-center gap-2"
              >
                <Plus className="w-4 h-4" /> Registrar Marca
              </button>
            </form>
          )}

          <div className={`bg-[#0d1527] rounded-2xl border border-[#1d293d] shadow-md overflow-hidden ${isAdmin ? 'md:col-span-2' : 'md:col-span-3'}`}>
            <div className="p-4 border-b border-[#1d293d] bg-[#0d1527] flex justify-between items-center">
              <h4 className="text-xs font-bold text-white">Listado de Marcas</h4>
              <span className="text-[11px] text-slate-400 font-mono">
                {filteredMarcas.length} marcas
              </span>
            </div>
            <div className="divide-y divide-slate-800/80">
              {filteredMarcas.length === 0 ? (
                <div className="p-8 text-center text-slate-400 text-xs">
                  No se encontraron marcas que coincidan con la búsqueda.
                </div>
              ) : (
                filteredMarcas.map((m) => (
                  <div key={m.id} className="p-4 hover:bg-[#11192e] flex items-center justify-between text-xs border-b border-[#1d293d]">
                    <span className="font-bold text-white">{m.nombre}</span>
                    {isAdmin ? (
                      <div className="flex items-center gap-1">
                        <button
                          id={`edit-marca-btn-${m.id}`}
                          onClick={() => handleOpenEditMarca(m)}
                          className="p-1 text-cyan-400 hover:bg-cyan-500/20 rounded-lg transition cursor-pointer"
                          title="Editar Marca"
                        >
                          <Edit className="w-4 h-4" />
                        </button>
                        <button
                          id={`delete-marca-btn-${m.id}`}
                          onClick={() => setDeleteMarcaTarget(m)}
                          className="p-1 text-rose-400 hover:bg-rose-500/20 rounded-lg transition cursor-pointer"
                          title="Eliminar Marca"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ) : (
                      <span className="text-[10px] text-slate-500 font-mono">Registrado</span>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* SUBTAB: CATEGORIAS */}
      {activeSubTab === 'categorias' && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {isAdmin && (
            <form
              onSubmit={handleCreateCategoria}
              className="bg-[#0d1527] p-6 rounded-2xl border border-[#1d293d] shadow-md space-y-4 md:col-span-1 h-fit"
            >
              <h3 className="font-bold text-white text-sm flex items-center gap-2 border-b border-slate-800 pb-3">
                <FolderPlus className="w-4 h-4 text-cyan-400" />
                Registrar Categoría
              </h3>

              {catError && (
                <div className="p-3 bg-rose-500/10 border border-rose-500/40 rounded-xl flex items-center gap-2.5 text-xs text-rose-300 font-semibold animate-fadeIn">
                  <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
                  <span>{catError}</span>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-[#cad5e2] mb-1">
                  NOMBRE DE CATEGORÍA
                </label>
                <input
                  id="nueva-categoria-input"
                  type="text"
                  required
                  placeholder="Ej. SMARTPHONES, TABLETS..."
                  value={nuevaCategoria}
                  onChange={(e) => {
                    setNuevaCategoria(e.target.value.toUpperCase());
                    if (catError) setCatError(null);
                  }}
                  className="w-full px-3 py-2 bg-[#0d1527] border border-slate-700/80 rounded-xl text-xs font-bold text-white uppercase focus:ring-2 focus:ring-cyan-500 outline-none"
                />
              </div>
              <button
                type="submit"
                id="submit-nueva-categoria-btn"
                className="w-full py-2 bg-cyan-600 hover:bg-cyan-500 text-slate-950 font-black text-xs rounded-xl shadow-md transition cursor-pointer flex items-center justify-center gap-2"
              >
                <Plus className="w-4 h-4" /> Registrar Categoría
              </button>
            </form>
          )}

          <div className={`bg-[#0d1527] rounded-2xl border border-[#1d293d] shadow-md overflow-hidden ${isAdmin ? 'md:col-span-2' : 'md:col-span-3'}`}>
            <div className="p-4 border-b border-[#1d293d] bg-[#0d1527] flex justify-between items-center">
              <h4 className="text-xs font-bold text-white">Listado de Categorías</h4>
              <span className="text-[11px] text-slate-400 font-mono">
                {filteredCategorias.length} categorías
              </span>
            </div>
            <div className="divide-y divide-slate-800/80">
              {filteredCategorias.length === 0 ? (
                <div className="p-8 text-center text-slate-400 text-xs">
                  No se encontraron categorías que coincidan con la búsqueda.
                </div>
              ) : (
                filteredCategorias.map((c) => (
                  <div key={c.id} className="p-4 hover:bg-[#11192e] flex items-center justify-between text-xs border-b border-[#1d293d]">
                    <span className="font-bold text-white">{c.nombre}</span>
                    {isAdmin ? (
                      <div className="flex items-center gap-1">
                        <button
                          id={`edit-cat-btn-${c.id}`}
                          onClick={() => handleOpenEditCategoria(c)}
                          className="p-1 text-cyan-400 hover:bg-cyan-500/20 rounded-lg transition cursor-pointer"
                          title="Editar Categoría"
                        >
                          <Edit className="w-4 h-4" />
                        </button>
                        <button
                          id={`delete-cat-btn-${c.id}`}
                          onClick={() => setDeleteCatTarget(c)}
                          className="p-1 text-rose-400 hover:bg-rose-500/20 rounded-lg transition cursor-pointer"
                          title="Eliminar Categoría"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ) : (
                      <span className="text-[10px] text-slate-500 font-mono">Registrado</span>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODAL EDITAR SKU */}
      {editSkuTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-xs p-4 animate-fadeIn">
          <div className="bg-[#0d1527] border border-[#1d293d] w-full max-w-xl rounded-2xl shadow-2xl p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex justify-between items-center border-b border-slate-800 pb-3">
              <h3 className="font-bold text-white text-base flex items-center gap-2">
                <Edit className="w-5 h-5 text-cyan-400" />
                Editar Código SKU
              </h3>
              <button
                type="button"
                onClick={() => setEditSkuTarget(null)}
                className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800/60 transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {editSkuError && (
              <div className="p-3 bg-rose-500/10 border border-rose-500/40 rounded-xl flex items-center gap-2.5 text-xs text-rose-300 font-semibold">
                <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
                <span>{editSkuError}</span>
              </div>
            )}

            <form onSubmit={handleSaveEditSku} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[#cad5e2] mb-1">
                    CÓDIGO DE SKU
                  </label>
                  <input
                    type="text"
                    required
                    value={editSkuCode}
                    onChange={(e) => setEditSkuCode(e.target.value.toUpperCase())}
                    className="w-full px-3 py-2 bg-[#0b122c] border border-slate-700/80 rounded-xl text-xs font-bold text-cyan-300 uppercase focus:ring-2 focus:ring-cyan-500 outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#cad5e2] mb-1">
                    STOCK MÍNIMO
                  </label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={editStockMinimo}
                    onChange={(e) => setEditStockMinimo(parseInt(e.target.value) || 1)}
                    className="w-full px-3 py-2 bg-[#0b122c] border border-slate-700/80 rounded-xl text-xs font-bold text-amber-400 focus:ring-2 focus:ring-cyan-500 outline-none"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-[#cad5e2] mb-1">
                    NOMBRE DEL PRODUCTO
                  </label>
                  <input
                    type="text"
                    required
                    value={editNombreProducto}
                    onChange={(e) => setEditNombreProducto(e.target.value)}
                    className="w-full px-3 py-2 bg-[#0b122c] border border-slate-700/80 rounded-xl text-xs font-medium text-white focus:ring-2 focus:ring-cyan-500 outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#cad5e2] mb-1">
                    CATEGORÍA
                  </label>
                  <select
                    required
                    value={editSkuCat}
                    onChange={(e) => setEditSkuCat(e.target.value)}
                    className="w-full px-3 py-2 bg-[#0b122c] border border-slate-700/80 rounded-xl text-xs font-medium text-white focus:ring-2 focus:ring-cyan-500 outline-none"
                  >
                    <option value="" className="bg-[#0d1527]">-- Seleccionar --</option>
                    {uniqueCategorias.map((c) => (
                      <option key={c.id} value={c.nombre} className="bg-[#0d1527]">
                        {c.nombre}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#cad5e2] mb-1">
                    MARCA
                  </label>
                  <select
                    required
                    value={editSkuMarca}
                    onChange={(e) => setEditSkuMarca(e.target.value)}
                    className="w-full px-3 py-2 bg-[#0b122c] border border-slate-700/80 rounded-xl text-xs font-medium text-white focus:ring-2 focus:ring-cyan-500 outline-none"
                  >
                    <option value="" className="bg-[#0d1527]">-- Seleccionar --</option>
                    {uniqueMarcas.map((m) => (
                      <option key={m.id} value={m.nombre} className="bg-[#0d1527]">
                        {m.nombre}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#cad5e2] mb-1 flex items-center gap-1">
                    <DollarSign className="w-3.5 h-3.5 text-emerald-400" /> PRECIO VENTA (S/)
                  </label>
                  <input
                    id="edit-sku-precio-venta-input"
                    type="number"
                    step="0.01"
                    min="0"
                    value={editSkuPrecioVenta}
                    onChange={(e) => setEditSkuPrecioVenta(e.target.value)}
                    placeholder="0.00"
                    className="w-full px-3 py-2 bg-[#0b122c] border border-slate-700/80 rounded-xl text-xs font-bold text-emerald-400 focus:ring-2 focus:ring-emerald-500 outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#cad5e2] mb-1 flex items-center gap-1">
                    <Tag className="w-3.5 h-3.5 text-purple-400" /> PRECIO PASE (S/)
                  </label>
                  <input
                    id="edit-sku-precio-pase-input"
                    type="number"
                    step="0.01"
                    min="0"
                    value={editSkuPrecioPase}
                    onChange={(e) => setEditSkuPrecioPase(e.target.value)}
                    placeholder="0.00"
                    className="w-full px-3 py-2 bg-[#0b122c] border border-slate-700/80 rounded-xl text-xs font-bold text-purple-400 focus:ring-2 focus:ring-purple-500 outline-none"
                  />
                </div>
              </div>

              <div className="pt-3 flex justify-end gap-2 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setEditSkuTarget(null)}
                  className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold text-xs rounded-xl transition cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  id="save-edit-sku-btn"
                  className="px-5 py-2 bg-cyan-600 hover:bg-cyan-500 text-slate-950 font-black text-xs rounded-xl shadow-md transition cursor-pointer flex items-center gap-1.5"
                >
                  <Save className="w-4 h-4" /> Guardar Cambios
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL EDITAR MARCA */}
      {editMarcaTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-xs p-4 animate-fadeIn">
          <div className="bg-[#0d1527] border border-[#1d293d] w-full max-w-md rounded-2xl shadow-2xl p-6 space-y-4">
            <div className="flex justify-between items-center border-b border-slate-800 pb-3">
              <h3 className="font-bold text-white text-base flex items-center gap-2">
                <Edit className="w-5 h-5 text-cyan-400" />
                Editar Marca
              </h3>
              <button
                type="button"
                onClick={() => setEditMarcaTarget(null)}
                className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800/60 transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {editMarcaError && (
              <div className="p-3 bg-rose-500/10 border border-rose-500/40 rounded-xl flex items-center gap-2.5 text-xs text-rose-300 font-semibold">
                <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
                <span>{editMarcaError}</span>
              </div>
            )}

            <form onSubmit={handleSaveEditMarca} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#cad5e2] mb-1">
                  NOMBRE DE LA MARCA
                </label>
                <input
                  type="text"
                  required
                  value={editMarcaNombre}
                  onChange={(e) => setEditMarcaNombre(e.target.value.toUpperCase())}
                  className="w-full px-3 py-2 bg-[#0b122c] border border-slate-700/80 rounded-xl text-xs font-bold text-white uppercase focus:ring-2 focus:ring-cyan-500 outline-none"
                />
              </div>

              <div className="pt-3 flex justify-end gap-2 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setEditMarcaTarget(null)}
                  className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold text-xs rounded-xl transition cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  id="save-edit-marca-btn"
                  className="px-5 py-2 bg-cyan-600 hover:bg-cyan-500 text-slate-950 font-black text-xs rounded-xl shadow-md transition cursor-pointer flex items-center gap-1.5"
                >
                  <Save className="w-4 h-4" /> Guardar Cambios
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL EDITAR CATEGORÍA */}
      {editCatTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-xs p-4 animate-fadeIn">
          <div className="bg-[#0d1527] border border-[#1d293d] w-full max-w-md rounded-2xl shadow-2xl p-6 space-y-4">
            <div className="flex justify-between items-center border-b border-slate-800 pb-3">
              <h3 className="font-bold text-white text-base flex items-center gap-2">
                <Edit className="w-5 h-5 text-cyan-400" />
                Editar Categoría
              </h3>
              <button
                type="button"
                onClick={() => setEditCatTarget(null)}
                className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800/60 transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {editCatError && (
              <div className="p-3 bg-rose-500/10 border border-rose-500/40 rounded-xl flex items-center gap-2.5 text-xs text-rose-300 font-semibold">
                <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
                <span>{editCatError}</span>
              </div>
            )}

            <form onSubmit={handleSaveEditCategoria} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#cad5e2] mb-1">
                  NOMBRE DE LA CATEGORÍA
                </label>
                <input
                  type="text"
                  required
                  value={editCatNombre}
                  onChange={(e) => setEditCatNombre(e.target.value.toUpperCase())}
                  className="w-full px-3 py-2 bg-[#0b122c] border border-slate-700/80 rounded-xl text-xs font-bold text-white uppercase focus:ring-2 focus:ring-cyan-500 outline-none"
                />
              </div>

              <div className="pt-3 flex justify-end gap-2 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setEditCatTarget(null)}
                  className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold text-xs rounded-xl transition cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  id="save-edit-cat-btn"
                  className="px-5 py-2 bg-cyan-600 hover:bg-cyan-500 text-slate-950 font-black text-xs rounded-xl shadow-md transition cursor-pointer flex items-center gap-1.5"
                >
                  <Save className="w-4 h-4" /> Guardar Cambios
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete SKU confirmation */}
      <ConfirmDeleteModal
        isOpen={!!deleteSkuTarget}
        title="Eliminar SKU Definitivo"
        message={`¿Desea eliminar definitivamente el SKU "${deleteSkuTarget?.sku}"?`}
        onConfirm={() => {
          if (deleteSkuTarget) {
            deleteSkuDefinitive(deleteSkuTarget.id);
            setDeleteSkuTarget(null);
          }
        }}
        onClose={() => setDeleteSkuTarget(null)}
      />

      {/* Delete Marca confirmation */}
      <ConfirmDeleteModal
        isOpen={!!deleteMarcaTarget}
        title="Eliminar Marca"
        message={`¿Desea eliminar la marca "${deleteMarcaTarget?.nombre}"?`}
        onConfirm={() => {
          if (deleteMarcaTarget) {
            deleteMarca(deleteMarcaTarget.id);
            setDeleteMarcaTarget(null);
          }
        }}
        onClose={() => setDeleteMarcaTarget(null)}
      />

      {/* Delete Categoria confirmation */}
      <ConfirmDeleteModal
        isOpen={!!deleteCatTarget}
        title="Eliminar Categoría"
        message={`¿Desea eliminar la categoría "${deleteCatTarget?.nombre}"?`}
        onConfirm={() => {
          if (deleteCatTarget) {
            deleteCategoria(deleteCatTarget.id);
            setDeleteCatTarget(null);
          }
        }}
        onClose={() => setDeleteCatTarget(null)}
      />
    </div>
  );
};
