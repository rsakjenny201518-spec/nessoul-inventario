import React, { useState, useEffect, useMemo } from 'react';
import { useInventory } from '../context/InventoryContext';
import {
  DevolucionItem,
  PlataformaDevolucion,
  EstadoApelacion,
  EstadoCondicionProducto,
  EmpresaFacturacion,
  EstadoListaBlanca,
} from '../types';
import { isCategoriaCelular } from '../utils/serieImeiValidation';
import { ConfirmDeleteModal } from './ConfirmDeleteModal';
import { Pagination } from './Pagination';
import {
  RotateCcw,
  Plus,
  Edit,
  Trash2,
  CheckCircle2,
  XCircle,
  Clock,
  Search,
  AlertCircle,
  Box,
  FileText,
  X,
  Check,
  Building2,
  Smartphone,
  DollarSign,
  Shield,
  ShieldAlert,
  ArrowDownCircle,
  Sparkles,
} from 'lucide-react';

export const DevolucionesModule: React.FC = () => {
  const {
    devoluciones,
    skus,
    proveedores,
    categorias,
    marcas,
    ingresos,
    addDevolucion,
    updateDevolucion,
    updateDevolucionEstado,
    updateDevolucionCondicion,
    deleteDevolucion,
    ingresarDevolucionAStock,
    paginationState,
    collectionCounts,
    loadMoreDevoluciones,
  } = useInventory();

  const [actionFeedback, setActionFeedback] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [filterPlataforma, setFilterPlataforma] = useState('TODAS');
  const [filterDictamen, setFilterDictamen] = useState('TODOS');
  const [filterEstadoApelacion, setFilterEstadoApelacion] = useState('TODOS');
  const [filterCondicion, setFilterCondicion] = useState('TODAS');
  const [filterEstadoPago, setFilterEstadoPago] = useState('TODOS');
  const [filterListaBlanca, setFilterListaBlanca] = useState('TODOS');

  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(10);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, filterPlataforma, filterDictamen, filterEstadoApelacion, filterCondicion, filterEstadoPago, filterListaBlanca, itemsPerPage]);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DevolucionItem | null>(null);
  const [isFormOpen, setIsFormOpen] = useState(false);

  // Form state
  const [skuErroneo, setSkuErroneo] = useState('');
  const [productoErroneo, setProductoErroneo] = useState('');
  const [modeloErroneo, setModeloErroneo] = useState('');
  const [skuCorrecto, setSkuCorrecto] = useState('');
  const [selectedSku, setSelectedSku] = useState('');
  const [productoCorrecto, setProductoCorrecto] = useState('');
  const [searchSkuErroneo, setSearchSkuErroneo] = useState('');
  const [searchSkuCorrecto, setSearchSkuCorrecto] = useState('');
  const [isManualSkuErroneo, setIsManualSkuErroneo] = useState(false);
  const [categoria, setCategoria] = useState('');
  const [marca, setMarca] = useState('');
  const [proveedor, setProveedor] = useState('');
  const [plataformaVenta, setPlataformaVenta] =
    useState<PlataformaDevolucion>('SAGA NESSOUL');
  const [nroOrden, setNroOrden] = useState('');
  const [serie, setSerie] = useState('');
  const [imei1, setImei1] = useState('');
  const [imei2, setImei2] = useState('');
  const [estadoListaBlanca, setEstadoListaBlanca] = useState<EstadoListaBlanca>('REGISTRADO');
  const [forceIsCelular, setForceIsCelular] = useState(false);
  const [fechaDespacho, setFechaDespacho] = useState(
    new Date().toISOString().split('T')[0]
  );
  const [fechaIngreso, setFechaIngreso] = useState(
    new Date().toISOString().split('T')[0]
  );
  const [nroCasoApelacion, setNroCasoApelacion] = useState('');
  const [estadoApelacion, setEstadoApelacion] = useState<EstadoApelacion>('PENDIENTE');
  const [condicionProducto, setCondicionProducto] =
    useState<EstadoCondicionProducto>('NUEVO');
  const [observaciones, setObservaciones] = useState('');

  // Additional fields for complete registration modal
  const [precioCompra, setPrecioCompra] = useState<number | string>(0);
  const [montoPagado, setMontoPagado] = useState<number | string>(0);
  const [tipoDocumento, setTipoDocumento] = useState('FACTURA');
  const [nroDocumentoCompra, setNroDocumentoCompra] = useState('');
  const [empresaFacturacion, setEmpresaFacturacion] = useState<EmpresaFacturacion>('CORPORACION M&P');
  const [estadoPago, setEstadoPago] = useState('Pendiente');
  const [dictamen, setDictamen] = useState<'ACEPTADO' | 'RECHAZADO' | 'PENDIENTE'>('ACEPTADO');
  const [sumarStock, setSumarStock] = useState(true);

  // Automatically detect if item belongs to cellular/smartphone category
  const isCelular = useMemo(() => {
    return (
      forceIsCelular ||
      isCategoriaCelular(categoria, productoCorrecto || productoErroneo || modeloErroneo) ||
      !!imei1.trim() ||
      !!imei2.trim()
    );
  }, [forceIsCelular, categoria, productoCorrecto, productoErroneo, modeloErroneo, imei1, imei2]);

  // Filtered SKUs for selecting erroneous and sold SKU
  const filteredSkusErroneo = useMemo(() => {
    if (!searchSkuErroneo.trim()) return skus;
    const term = searchSkuErroneo.toLowerCase().trim();
    return skus.filter(
      (s) =>
        s.sku.toLowerCase().includes(term) ||
        s.producto.toLowerCase().includes(term)
    );
  }, [skus, searchSkuErroneo]);

  const filteredSkusCorrecto = useMemo(() => {
    if (!searchSkuCorrecto.trim()) return skus;
    const term = searchSkuCorrecto.toLowerCase().trim();
    return skus.filter(
      (s) =>
        s.sku.toLowerCase().includes(term) ||
        s.producto.toLowerCase().includes(term)
    );
  }, [skus, searchSkuCorrecto]);

  // Helper to normalize strings for robust comparison
  const normalizeForMatch = (val: string) =>
    (val || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]/g, ' ')
      .trim();

  // Helper to match a catalog SKU from either SKU code or Model/Product text
  const findCatalogItem = (text: string) => {
    if (!text || !text.trim()) return null;
    const clean = text.trim().toLowerCase();
    const cleanNorm = normalizeForMatch(text);

    // 1. Direct match with SKU (exact or normalized)
    const matchSku = skus.find(
      (s) =>
        s.sku.trim().toLowerCase() === clean ||
        normalizeForMatch(s.sku) === cleanNorm
    );
    if (matchSku) return matchSku;

    // 2. Direct match with Producto/Modelo (exact or normalized)
    const matchProd = skus.find(
      (s) =>
        s.producto.trim().toLowerCase() === clean ||
        normalizeForMatch(s.producto) === cleanNorm
    );
    if (matchProd) return matchProd;

    // 3. Substring match: if user typed a recognizable part (min 3 chars)
    if (cleanNorm.length >= 3) {
      const matchSubstring = skus.find((s) => {
        const prodNorm = normalizeForMatch(s.producto);
        const skuNorm = normalizeForMatch(s.sku);
        return (
          prodNorm.includes(cleanNorm) ||
          cleanNorm.includes(prodNorm) ||
          cleanNorm.includes(skuNorm) ||
          skuNorm.includes(cleanNorm)
        );
      });
      if (matchSubstring) return matchSubstring;

      // 4. Word-by-word match: all words typed exist in product name
      const words = cleanNorm.split(/\s+/).filter((w) => w.length >= 2);
      if (words.length > 0) {
        const matchWords = skus.find((s) => {
          const prodNorm = normalizeForMatch(s.producto);
          return words.every((word) => prodNorm.includes(word));
        });
        if (matchWords) return matchWords;
      }
    }

    return null;
  };

  // When MODELO ERRÓNEO is typed or selected, automatically add ONLY THE SKU
  const handleModeloErroneoChange = (val: string) => {
    setProductoErroneo(val);
    setModeloErroneo(val);
    const found = findCatalogItem(val);
    if (found) {
      setSkuErroneo(found.sku); // Adiciona solo el SKU
    }
  };

  // When SKU ERRÓNEO is selected or typed
  const handleSkuErroneoSelect = (skuOrModel: string) => {
    const found = findCatalogItem(skuOrModel);
    if (found) {
      setSkuErroneo(found.sku); // Adiciona solo el SKU
      setProductoErroneo(found.producto);
      setModeloErroneo(found.producto);
    } else {
      setSkuErroneo(skuOrModel.trim().toUpperCase());
    }
  };

  // When MODELO CORRECTO VENDIDO is typed or selected, automatically add ONLY THE SKU
  const handleModeloCorrectoChange = (val: string) => {
    setProductoCorrecto(val);
    const found = findCatalogItem(val);
    if (found) {
      setSkuCorrecto(found.sku); // Adiciona solo el SKU
      setSelectedSku(found.sku); // Adiciona solo el SKU
      if (!categoria) setCategoria(found.categoria);
      if (!marca) setMarca(found.marca);
      if (proveedores.length > 0 && !proveedor) {
        setProveedor(proveedores[0].empresa);
      }
    }
  };

  // When SKU CORRECTO VENDIDO is selected or typed
  const handleSkuCorrectoSelect = (skuOrModel: string) => {
    const found = findCatalogItem(skuOrModel);
    if (found) {
      setSkuCorrecto(found.sku); // Adiciona solo el SKU
      setSelectedSku(found.sku); // Adiciona solo el SKU
      setProductoCorrecto(found.producto);
      if (!categoria) setCategoria(found.categoria);
      if (!marca) setMarca(found.marca);
      if (proveedores.length > 0 && !proveedor) {
        setProveedor(proveedores[0].empresa);
      }
    } else {
      setSkuCorrecto(skuOrModel.trim().toUpperCase());
      setSelectedSku(skuOrModel.trim().toUpperCase());
    }
  };

  const handleSkuSelect = (skuCode: string) => {
    handleSkuCorrectoSelect(skuCode);
  };

  const resetForm = () => {
    setEditingId(null);
    setSkuErroneo('');
    setProductoErroneo('');
    setModeloErroneo('');
    setSkuCorrecto('');
    setSelectedSku('');
    setProductoCorrecto('');
    setSearchSkuErroneo('');
    setSearchSkuCorrecto('');
    setIsManualSkuErroneo(false);
    setCategoria('');
    setMarca('');
    setProveedor('');
    setPlataformaVenta('SAGA NESSOUL');
    setNroOrden('');
    setSerie('');
    setImei1('');
    setImei2('');
    setEstadoListaBlanca('REGISTRADO');
    setForceIsCelular(false);
    setFechaDespacho(new Date().toISOString().split('T')[0]);
    setFechaIngreso(new Date().toISOString().split('T')[0]);
    setNroCasoApelacion('');
    setEstadoApelacion('PENDIENTE');
    setCondicionProducto('NUEVO');
    setObservaciones('');
    setPrecioCompra(0);
    setMontoPagado(0);
    setTipoDocumento('FACTURA');
    setNroDocumentoCompra('');
    setEmpresaFacturacion('CORPORACION M&P');
    setEstadoPago('Pendiente');
    setDictamen('ACEPTADO');
    setSumarStock(true);
    setIsFormOpen(false);
  };

  const handleEditClick = (item: DevolucionItem) => {
    setEditingId(item.id);
    setSkuErroneo(item.skuErroneo || '');
    setProductoErroneo(item.productoErroneo || item.modeloErroneo || '');
    setModeloErroneo(item.modeloErroneo || item.productoErroneo || '');
    setSkuCorrecto(item.skuCorrecto || item.sku || '');
    setSelectedSku(item.skuCorrecto || item.sku || '');
    setProductoCorrecto(item.productoCorrecto || '');
    setCategoria(item.categoria);
    setMarca(item.marca);
    setProveedor(item.proveedor);
    setPlataformaVenta(item.plataformaVenta);
    setNroOrden(item.nroOrden);
    setSerie(item.serie);
    setImei1(item.imei1);
    setImei2(item.imei2);
    setEstadoListaBlanca(item.estadoListaBlanca || 'REGISTRADO');
    setForceIsCelular(item.estadoListaBlanca !== undefined);
    setFechaDespacho(item.fechaDespacho);
    setFechaIngreso(item.fechaIngreso);
    setNroCasoApelacion(item.nroCasoApelacion);
    setEstadoApelacion(item.estadoApelacion);
    setCondicionProducto(item.condicionProducto || 'NUEVO');
    setObservaciones(item.observaciones);
    setPrecioCompra(item.precioCompra || 0);
    setMontoPagado(item.montoPagado || 0);
    setTipoDocumento(item.tipoDocumentoCompra || item.tipoDocumento || 'FACTURA');
    setNroDocumentoCompra(item.nroDocumentoCompra || '');
    setEmpresaFacturacion((item.empresaFacturacion as EmpresaFacturacion) || 'CORPORACION M&P');
    setEstadoPago(item.estadoPago || 'Pendiente');
    setDictamen(item.dictamen || (item.estadoApelacion as any) || 'ACEPTADO');
    setSumarStock(item.sumarStock !== undefined ? item.sumarStock : true);
    setIsFormOpen(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const finalSkuErroneo = skuErroneo.trim();
    const finalProdErroneo = (productoErroneo || modeloErroneo).trim();
    const finalSkuCorrecto = (skuCorrecto || selectedSku).trim();
    const finalProdCorrecto = productoCorrecto.trim();

    if (!finalSkuErroneo && !finalProdErroneo) {
      return;
    }
    if (!finalSkuCorrecto || !finalProdCorrecto) {
      return;
    }

    const payload = {
      skuErroneo: finalSkuErroneo,
      productoErroneo: finalProdErroneo,
      modeloErroneo: finalProdErroneo,
      skuCorrecto: finalSkuCorrecto,
      sku: finalSkuCorrecto,
      productoCorrecto: finalProdCorrecto,
      categoria,
      marca,
      proveedor,
      plataformaVenta,
      nroOrden,
      serie,
      imei1,
      imei2,
      estadoListaBlanca: isCelular ? estadoListaBlanca : undefined,
      fechaDespacho,
      fechaIngreso,
      nroCasoApelacion,
      estadoApelacion,
      condicionProducto,
      observaciones,
      precioCompra: Number(precioCompra) || 0,
      montoPagado: Number(montoPagado) || 0,
      tipoDocumento,
      tipoDocumentoCompra: tipoDocumento,
      nroDocumentoCompra: (nroDocumentoCompra || '').trim(),
      empresaFacturacion,
      estadoPago,
      dictamen,
      sumarStock,
    };

    if (editingId) {
      updateDevolucion(editingId, payload);
    } else {
      addDevolucion(payload);
    }

    resetForm();
  };

  const handleIngresarAStock = async (devId: string) => {
    const res = await ingresarDevolucionAStock(devId);
    if (res.success) {
      setActionFeedback(`✅ ${res.message}`);
      setTimeout(() => setActionFeedback(null), 5000);
    } else {
      setActionFeedback(`❌ Error: ${res.message}`);
      setTimeout(() => setActionFeedback(null), 5000);
    }
  };

  // KPI Calculations for Devoluciones (Memoized)
  const {
    totalDevoluciones,
    aceptadosCount,
    rechazadosCount,
    montoPagadoTotal,
    costoCompraTotal,
    casosApelacionCount,
  } = useMemo(() => {
    let aceptados = 0;
    let rechazados = 0;
    let montoPagado = 0;
    let costoCompra = 0;
    let casosApelacion = 0;

    devoluciones.forEach((d) => {
      const status = d.dictamen || d.estadoApelacion;
      if (status === 'ACEPTADO') aceptados++;
      if (status === 'RECHAZADO') rechazados++;
      montoPagado += d.montoPagado || 0;
      costoCompra += d.precioCompra || 0;
      if (d.estadoApelacion === 'PENDIENTE' || !d.estadoApelacion) casosApelacion++;
    });

    return {
      totalDevoluciones: devoluciones.length,
      aceptadosCount: aceptados,
      rechazadosCount: rechazados,
      montoPagadoTotal: montoPagado,
      costoCompraTotal: costoCompra,
      casosApelacionCount: casosApelacion,
    };
  }, [devoluciones]);

  const filteredDevoluciones = useMemo(() => {
    return devoluciones
      .filter((item) => {
        const q = searchQuery.toLowerCase().trim();
        if (q) {
          const matchSearch =
            (item.sku || '').toLowerCase().includes(q) ||
            (item.skuCorrecto || '').toLowerCase().includes(q) ||
            (item.skuErroneo || '').toLowerCase().includes(q) ||
            (item.modeloErroneo || '').toLowerCase().includes(q) ||
            (item.productoErroneo || '').toLowerCase().includes(q) ||
            (item.productoCorrecto || '').toLowerCase().includes(q) ||
            (item.nroOrden || '').toLowerCase().includes(q) ||
            (item.nroCasoApelacion || '').toLowerCase().includes(q) ||
            (item.serie || '').toLowerCase().includes(q) ||
            (item.imei1 || '').toLowerCase().includes(q) ||
            (item.imei2 || '').toLowerCase().includes(q) ||
            (item.estadoListaBlanca && (
              (item.estadoListaBlanca === 'REGISTRADO' && 'registrado lista blanca homologado'.includes(q)) ||
              (item.estadoListaBlanca === 'LIBRE' && 'libre no lista blanca'.includes(q))
            ));
          if (!matchSearch) return false;
        }
        if (filterPlataforma !== 'TODAS' && item.plataformaVenta !== filterPlataforma) {
          return false;
        }
        if (
          filterDictamen !== 'TODOS' &&
          (item.dictamen || item.estadoApelacion || 'PENDIENTE') !== filterDictamen
        ) {
          return false;
        }
        if (
          filterEstadoApelacion !== 'TODOS' &&
          (item.estadoApelacion || 'PENDIENTE') !== filterEstadoApelacion
        ) {
          return false;
        }
        if (
          filterCondicion !== 'TODAS' &&
          (item.condicionProducto || 'NUEVO') !== filterCondicion
        ) {
          return false;
        }
        if (
          filterEstadoPago !== 'TODOS' &&
          (item.estadoPago || 'Pendiente') !== filterEstadoPago
        ) {
          return false;
        }
        if (filterListaBlanca !== 'TODOS') {
          if (filterListaBlanca === 'REGISTRADO' && item.estadoListaBlanca !== 'REGISTRADO') return false;
          if (filterListaBlanca === 'LIBRE' && item.estadoListaBlanca !== 'LIBRE') return false;
          if (filterListaBlanca === 'SIN_REGISTRO' && item.estadoListaBlanca) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const dateA = a.fechaIngreso || a.fechaDespacho || '';
        const dateB = b.fechaIngreso || b.fechaDespacho || '';
        if (dateA !== dateB) return dateB.localeCompare(dateA);
        const createdA = a.createdAt || '';
        const createdB = b.createdAt || '';
        if (createdA !== createdB) return createdB.localeCompare(createdA);
        return (b.id || '').localeCompare(a.id || '');
      });
  }, [
    devoluciones,
    searchQuery,
    filterPlataforma,
    filterDictamen,
    filterEstadoApelacion,
    filterCondicion,
    filterEstadoPago,
    filterListaBlanca,
  ]);

  return (
    <div className="space-y-6">
      {/* Header Bar */}
      <div className="bg-[#0d1527] p-5 rounded-2xl border border-[#1d293d] shadow-md flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <div className="flex items-center gap-2">
            <div className="p-2 bg-amber-500/10 text-amber-400 rounded-xl border border-amber-500/20">
              <RotateCcw className="w-5 h-5" />
            </div>
            <h2 className="text-lg font-bold text-white">Módulo de Devoluciones y Apelaciones</h2>
          </div>
          <p className="text-xs text-slate-400 mt-1">
            Gestión de garantías, apelaciones por plataforma y reingreso de condición de producto a inventario.
          </p>
        </div>

        <button
          id="toggle-devolucion-form-btn"
          onClick={() => {
            if (isFormOpen) {
              resetForm();
            } else {
              setIsFormOpen(true);
            }
          }}
          className="px-4 py-2.5 bg-amber-600 hover:bg-amber-500 text-white font-bold text-xs rounded-xl shadow-sm flex items-center gap-2 transition cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          Registrar Nueva Devolución
        </button>
      </div>

      {/* Global Feedback Banner */}
      {actionFeedback && (
        <div className="p-4 bg-emerald-500/15 border border-emerald-500/40 rounded-2xl flex items-center justify-between text-xs text-emerald-200 animate-fadeIn">
          <div className="flex items-center gap-2.5">
            <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
            <span className="font-semibold">{actionFeedback}</span>
          </div>
          <button
            onClick={() => setActionFeedback(null)}
            className="text-emerald-400 hover:text-white font-bold text-xs cursor-pointer ml-3"
          >
            ✕
          </button>
        </div>
      )}

      {/* KPI Cards Row (Image 1 style) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Card 1: TOTAL DEVOLUCIONES */}
        <div className="bg-[#0b1324] border border-[#1b2842] rounded-2xl p-4 flex items-center justify-between shadow-sm">
          <div>
            <p className="text-[10px] sm:text-[11px] font-extrabold text-slate-400 uppercase tracking-wider">
              TOTAL DEVOLUCIONES
            </p>
            <p className="text-2xl font-extrabold text-rose-500 mt-1">{totalDevoluciones}</p>
            <p className="text-[11px] text-slate-500 mt-1">En historial general</p>
          </div>
          <div className="w-10 h-10 rounded-2xl bg-rose-500/10 border border-rose-500/20 text-rose-400 flex items-center justify-center shrink-0">
            <RotateCcw className="w-5 h-5" />
          </div>
        </div>

        {/* Card 2: PRODUCTOS ACEPTADOS VS. RECHAZADOS */}
        <div className="bg-[#0b1324] border border-[#1b2842] rounded-2xl p-4 flex items-center justify-between shadow-sm">
          <div>
            <p className="text-[10px] sm:text-[11px] font-extrabold text-slate-400 uppercase tracking-wider">
              PRODUCTOS ACEPTADOS VS. RECHAZADOS
            </p>
            <div className="text-xl font-extrabold mt-1 flex items-center gap-1.5">
              <span className="text-emerald-400">{aceptadosCount} Acept.</span>
              <span className="text-slate-500">/</span>
              <span className="text-rose-400">{rechazadosCount} Rech.</span>
            </div>
            <p className="text-[11px] text-slate-500 mt-1">Dictamen de recepción almacén</p>
          </div>
          <div className="w-10 h-10 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 flex items-center justify-center shrink-0">
            <CheckCircle2 className="w-5 h-5" />
          </div>
        </div>

        {/* Card 3: MONTO PAGADO TOTAL */}
        <div className="bg-[#0b1324] border border-[#1b2842] rounded-2xl p-4 flex items-center justify-between shadow-sm">
          <div>
            <p className="text-[10px] sm:text-[11px] font-extrabold text-slate-400 uppercase tracking-wider">
              MONTO PAGADO TOTAL
            </p>
            <p className="text-2xl font-extrabold text-emerald-400 mt-1">
              S/ {montoPagadoTotal.toFixed(2)}
            </p>
            <p className="text-[11px] text-slate-500 mt-1">
              Costo compra: S/ {costoCompraTotal.toFixed(2)}
            </p>
          </div>
          <div className="w-10 h-10 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 flex items-center justify-center shrink-0">
            <DollarSign className="w-5 h-5" />
          </div>
        </div>

        {/* Card 4: CASOS EN APELACIÓN */}
        <div className="bg-[#0b1324] border border-[#1b2842] rounded-2xl p-4 flex items-center justify-between shadow-sm">
          <div>
            <p className="text-[10px] sm:text-[11px] font-extrabold text-slate-400 uppercase tracking-wider">
              CASOS EN APELACIÓN
            </p>
            <p className="text-2xl font-extrabold text-amber-400 mt-1">{casosApelacionCount}</p>
            <p className="text-[11px] text-slate-500 mt-1">Pendientes o En Proceso</p>
          </div>
          <div className="w-10 h-10 rounded-2xl bg-amber-500/10 border border-amber-500/20 text-amber-400 flex items-center justify-center shrink-0">
            <ShieldAlert className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Filter Bar (Image 1 style) */}
      <div className="bg-[#0b1324] border border-[#1b2842] rounded-2xl p-3.5 shadow-sm">
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-7 gap-3">
          {/* Search Bar */}
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              id="search-devoluciones-bar-input"
              type="text"
              placeholder="Buscar por SKU, Producto, Modelo Errón..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-3 py-2 bg-[#070d19] border border-slate-700/80 rounded-xl text-xs font-medium text-white placeholder-slate-500 focus:ring-2 focus:ring-emerald-500 outline-none"
            />
          </div>

          {/* Select Plataforma */}
          <select
            id="filter-plataforma-select"
            value={filterPlataforma}
            onChange={(e) => setFilterPlataforma(e.target.value)}
            className="w-full bg-[#070d19] border border-slate-700/80 rounded-xl px-3 py-2 text-xs font-bold text-slate-200 focus:ring-2 focus:ring-emerald-500 outline-none cursor-pointer"
          >
            <option value="TODAS">Todas las Plataformas</option>
            <option value="SAGA NESSOUL">SAGA NESSOUL</option>
            <option value="SAGA CORPORACION MYP">SAGA CORPORACION MYP</option>
            <option value="SAGA NESSA SHOP">SAGA NESSA SHOP</option>
            <option value="SAGA KANGASAN SHOP">SAGA KANGASAN SHOP</option>
            <option value="RIPLEY NESSOUL">RIPLEY NESSOUL</option>
            <option value="RIPLEY CORPORACION MYP">RIPLEY CORPORACION MYP</option>
            <option value="RIPLEY NESSA SHOP">RIPLEY NESSA SHOP</option>
            <option value="RIPLEY KANGSAN SHOP">RIPLEY KANGSAN SHOP</option>
            <option value="MERCADO LIBRE NESSOUL">MERCADO LIBRE NESSOUL</option>
            <option value="MERCADO LIBRE CORPORACION MYP">MERCADO LIBRE CORPORACION MYP</option>
            <option value="MERCADO LIBRE NESSA SHOP">MERCADO LIBRE NESSA SHOP</option>
            <option value="MERCADO LIBRE KANGSAN SHOP">MERCADO LIBRE KANGSAN SHOP</option>
          </select>

          {/* Select Dictamen */}
          <select
            id="filter-dictamen-select"
            value={filterDictamen}
            onChange={(e) => setFilterDictamen(e.target.value)}
            className="w-full bg-[#070d19] border border-emerald-500/50 rounded-xl px-3 py-2 text-xs font-bold text-emerald-400 focus:ring-2 focus:ring-emerald-500 outline-none cursor-pointer"
          >
            <option value="TODOS">Todos los Dictámenes</option>
            <option value="ACEPTADO">ACEPTADO</option>
            <option value="RECHAZADO">RECHAZADO</option>
            <option value="PENDIENTE">PENDIENTE</option>
          </select>

          {/* Select Estado Apelacion */}
          <select
            id="filter-apelacion-select"
            value={filterEstadoApelacion}
            onChange={(e) => setFilterEstadoApelacion(e.target.value)}
            className="w-full bg-[#070d19] border border-slate-700/80 rounded-xl px-3 py-2 text-xs font-bold text-slate-200 focus:ring-2 focus:ring-emerald-500 outline-none cursor-pointer"
          >
            <option value="TODOS">Todos los Estados Apelación</option>
            <option value="PENDIENTE">PENDIENTE</option>
            <option value="ACEPTADO">ACEPTADO</option>
            <option value="RECHAZADO">RECHAZADO</option>
          </select>

          {/* Select Condicion */}
          <select
            id="filter-condicion-select"
            value={filterCondicion}
            onChange={(e) => setFilterCondicion(e.target.value)}
            className="w-full bg-[#070d19] border border-slate-700/80 rounded-xl px-3 py-2 text-xs font-bold text-slate-200 focus:ring-2 focus:ring-emerald-500 outline-none cursor-pointer"
          >
            <option value="TODAS">Todas las Condiciones</option>
            <option value="NUEVO">NUEVO</option>
            <option value="OPEN BOX">OPEN BOX</option>
            <option value="GARANTIA">GARANTÍA</option>
            <option value="DAÑADO">DAÑADO</option>
          </select>

          {/* Select Estado Pago */}
          <select
            id="filter-pago-select"
            value={filterEstadoPago}
            onChange={(e) => setFilterEstadoPago(e.target.value)}
            className="w-full bg-[#070d19] border border-slate-700/80 rounded-xl px-3 py-2 text-xs font-bold text-slate-200 focus:ring-2 focus:ring-emerald-500 outline-none cursor-pointer"
          >
            <option value="TODOS">Todos los Estados Pago</option>
            <option value="Pendiente">Pendiente</option>
            <option value="Pagado">Pagado</option>
            <option value="Parcial">Parcial</option>
            <option value="Cancelado">Cancelado</option>
          </select>

          {/* Select Lista Blanca */}
          <select
            id="filter-lista-blanca-select"
            value={filterListaBlanca}
            onChange={(e) => setFilterListaBlanca(e.target.value)}
            className="w-full bg-[#070d19] border border-sky-500/50 rounded-xl px-3 py-2 text-xs font-bold text-sky-300 focus:ring-2 focus:ring-sky-500 outline-none cursor-pointer"
          >
            <option value="TODOS">Lista Blanca: Todos</option>
            <option value="REGISTRADO">✓ Registrado (Lista Blanca)</option>
            <option value="LIBRE">⚡ Libre (No Lista Blanca)</option>
            <option value="SIN_REGISTRO">Sin Registro</option>
          </select>
        </div>
      </div>

      {/* Registration Modal Dialog */}
      {isFormOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-3 sm:p-4 animate-in fade-in duration-150">
          <form
            onSubmit={handleSubmit}
            className="bg-[#0b1222] border border-[#1b2842] rounded-3xl shadow-2xl w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden text-slate-200 animate-in zoom-in-95 duration-150"
          >
            {/* Modal Header */}
            <div className="flex items-center justify-between p-4 sm:p-5 border-b border-[#1b2842] bg-[#0d1424]">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-rose-500 flex items-center justify-center shrink-0">
                  <RotateCcw className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-extrabold text-white tracking-tight">
                    {editingId ? 'Editar Devolución / Apelación' : 'Registrar Nueva Devolución / Apelación'}
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Complete los datos de la devolución, producto y caso de apelación
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={resetForm}
                className="p-2 text-slate-400 hover:text-white bg-slate-800/60 hover:bg-slate-800 rounded-xl transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-4 sm:p-6 space-y-5 overflow-y-auto max-h-[80vh] text-slate-200 custom-scrollbar">
              {/* SECTION 1: PRODUCTO ERRÓNEO DE INGRESO Y PRODUCTO CORRECTO VENDIDO */}
              <div className="bg-[#09101f] border border-[#1b2842] rounded-2xl p-4 sm:p-5 space-y-4">
                <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 border-b border-[#1b2842] pb-3">
                  <div className="flex items-center gap-2 text-amber-400 font-extrabold text-xs sm:text-sm tracking-wider uppercase">
                    <Box className="w-4 h-4 text-amber-400" />
                    <span>1. MODELO / SKU ERRÓNEO DE INGRESO Y PRODUCTO CORRECTO VENDIDO</span>
                  </div>
                  <span className="text-[10px] font-extrabold px-2.5 py-1 rounded-md bg-amber-500/10 border border-amber-500/30 text-amber-400 uppercase tracking-wide">
                    CAMPOS REQUERIDOS
                  </span>
                </div>

                {/* Card 1: PRODUCTO ERRÓNEO DE INGRESO (LLEGÓ AL ALMACÉN) */}
                <div className="bg-amber-950/20 border border-amber-500/40 rounded-xl p-4 space-y-3 relative">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <label className="text-xs font-extrabold text-amber-400 flex items-center gap-1.5 uppercase">
                      <AlertCircle className="w-4 h-4 text-amber-400 shrink-0" />
                      PRODUCTO ERRÓNEO DE INGRESO (RECIBIDO FÍSICAMENTE EN ALMACÉN) *
                    </label>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setIsManualSkuErroneo(!isManualSkuErroneo)}
                        className="text-[10px] font-bold text-amber-300 hover:text-white bg-amber-500/20 px-2 py-0.5 rounded border border-amber-500/40 transition cursor-pointer"
                      >
                        {isManualSkuErroneo ? '📋 Seleccionar SKU de Catálogo' : '✏️ Escribir SKU Manual'}
                      </button>
                      <span className="bg-amber-500/20 border border-amber-500/40 text-amber-300 text-[10px] font-bold px-2 py-0.5 rounded uppercase">
                        FÍSICO EN ALMACÉN
                      </span>
                    </div>
                  </div>
                  <p className="text-[11px] text-amber-400/90 font-medium">
                    Al poner o seleccionar el modelo, se adicionará automáticamente <strong className="text-amber-200">solo el SKU</strong> correspondiente.
                  </p>

                  <div className="grid grid-cols-1 lg:grid-cols-5 gap-3 pt-1">
                    {/* SKU Erroneo Selector */}
                    <div className="lg:col-span-2 space-y-1">
                      <label className="text-[11px] font-bold text-amber-300 uppercase flex items-center justify-between">
                        <span>SKU ERRÓNEO DE INGRESO *</span>
                        <span className="text-[10px] text-amber-400/80 font-bold">Solo SKU</span>
                      </label>
                      {isManualSkuErroneo ? (
                        <div className="space-y-1">
                          <input
                            id="dev-sku-erroneo-manual-input"
                            type="text"
                            required
                            placeholder="Ej. SKU-AUR-X100 (Solo código SKU)"
                            value={skuErroneo}
                            onChange={(e) => handleSkuErroneoSelect(e.target.value)}
                            className="w-full bg-[#050a14] border border-amber-500/60 rounded-xl px-3 py-2 text-xs font-mono font-bold text-amber-200 placeholder-amber-700/60 focus:ring-2 focus:ring-amber-500 outline-none uppercase"
                          />
                        </div>
                      ) : (
                        <div className="space-y-1.5">
                          <input
                            type="text"
                            placeholder="🔍 Buscar por SKU o modelo erróneo..."
                            value={searchSkuErroneo}
                            onChange={(e) => setSearchSkuErroneo(e.target.value)}
                            className="w-full bg-[#070d19] border border-amber-500/30 rounded-lg px-2.5 py-1 text-[11px] text-amber-200 placeholder-slate-500 outline-none focus:border-amber-400"
                          />
                          <select
                            id="dev-sku-erroneo-modal-select"
                            required
                            value={skuErroneo}
                            onChange={(e) => handleSkuErroneoSelect(e.target.value)}
                            className="w-full bg-[#050a14] border border-amber-500/60 rounded-xl px-3 py-2 text-xs font-mono font-bold text-amber-200 focus:ring-2 focus:ring-amber-500 outline-none cursor-pointer"
                          >
                            <option value="">-- Seleccionar SKU / Modelo Erróneo --</option>
                            {filteredSkusErroneo.map((s) => (
                              <option key={s.id} value={s.sku}>
                                {s.sku} — {s.producto}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}
                      {skuErroneo && (
                        <div className="flex items-center gap-1.5 pt-0.5">
                          <span className="text-[10px] text-slate-400">SKU adicionado:</span>
                          <span className="text-[11px] font-mono font-bold px-2 py-0.5 bg-amber-500/20 text-amber-300 border border-amber-500/40 rounded">
                            {skuErroneo}
                          </span>
                        </div>
                      )}
                    </div>

                    {/* Producto Erroneo Input */}
                    <div className="lg:col-span-3 space-y-1">
                      <label className="text-[11px] font-bold text-amber-300 uppercase flex items-center justify-between">
                        <span>MODELO / PRODUCTO ERRÓNEO DE INGRESO *</span>
                        <span className="text-[10px] text-slate-400">Escriba o elija modelo</span>
                      </label>
                      <input
                        id="dev-producto-erroneo-modal-input"
                        type="text"
                        list="dev-modelo-erroneo-datalist"
                        required
                        placeholder="Ej. Audífonos Bluetooth X100 (Al poner el modelo se adiciona solo el SKU)"
                        value={productoErroneo}
                        onChange={(e) => handleModeloErroneoChange(e.target.value)}
                        className="w-full bg-[#050a14] border border-amber-500/50 rounded-xl px-3.5 py-2 text-xs font-semibold text-amber-200 placeholder-amber-700/60 focus:ring-2 focus:ring-amber-500 outline-none"
                      />
                      <datalist id="dev-modelo-erroneo-datalist">
                        {skus.map((s) => (
                          <option key={`datalist-err-${s.id}`} value={s.producto}>
                            SKU: {s.sku}
                          </option>
                        ))}
                      </datalist>
                      <p className="text-[10px] text-amber-400/80">
                        ⚡ Al poner o seleccionar el modelo de catálogo, se adiciona automáticamente <strong className="text-amber-200">solo el SKU</strong> ({skuErroneo || 'pendiente'}).
                      </p>
                    </div>
                  </div>
                </div>

                {/* Card 2: PRODUCTO CORRECTO QUE FUE VENDIDO (ORDEN ORIGINAL) */}
                <div className="bg-cyan-950/20 border border-cyan-500/40 rounded-xl p-4 space-y-3 relative">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <label className="text-xs font-extrabold text-cyan-300 flex items-center gap-1.5 uppercase">
                      <Box className="w-4 h-4 text-cyan-400 shrink-0" />
                      PRODUCTO CORRECTO QUE FUE VENDIDO (ORDEN ORIGINAL) *
                    </label>
                    <span className="bg-cyan-500/20 border border-cyan-500/40 text-cyan-300 text-[10px] font-bold px-2 py-0.5 rounded uppercase">
                      ORDEN ORIGINAL
                    </span>
                  </div>
                  <p className="text-[11px] text-cyan-300/80 font-medium">
                    Al poner o seleccionar el modelo vendido, se adicionará automáticamente <strong className="text-cyan-200">solo el SKU</strong> que fue vendido.
                  </p>

                  <div className="grid grid-cols-1 lg:grid-cols-5 gap-3 pt-1">
                    {/* SKU Correcto Selector */}
                    <div className="lg:col-span-2 space-y-1">
                      <label className="text-[11px] font-bold text-cyan-300 uppercase flex items-center justify-between">
                        <span>SKU DEL PRODUCTO CORRECTO VENDIDO *</span>
                        <span className="text-[10px] text-cyan-400/80 font-bold">Solo SKU</span>
                      </label>
                      <div className="space-y-1.5">
                        <input
                          type="text"
                          placeholder="🔍 Buscar por SKU o modelo vendido..."
                          value={searchSkuCorrecto}
                          onChange={(e) => setSearchSkuCorrecto(e.target.value)}
                          className="w-full bg-[#070d19] border border-cyan-500/30 rounded-lg px-2.5 py-1 text-[11px] text-cyan-200 placeholder-slate-500 outline-none focus:border-cyan-400"
                        />
                        <select
                          id="dev-sku-correcto-modal-select"
                          required
                          value={skuCorrecto || selectedSku}
                          onChange={(e) => handleSkuCorrectoSelect(e.target.value)}
                          className="w-full bg-[#070d19] border border-cyan-500/60 rounded-xl px-3 py-2 text-xs font-mono font-bold text-cyan-300 focus:ring-2 focus:ring-cyan-500 outline-none cursor-pointer"
                        >
                          <option value="">-- Seleccionar SKU / Modelo Vendido --</option>
                          {filteredSkusCorrecto.map((s) => (
                            <option key={s.id} value={s.sku}>
                              {s.sku} — {s.producto}
                            </option>
                          ))}
                        </select>
                      </div>
                      {(skuCorrecto || selectedSku) && (
                        <div className="flex items-center gap-1.5 pt-0.5">
                          <span className="text-[10px] text-slate-400">SKU adicionado:</span>
                          <span className="text-[11px] font-mono font-bold px-2 py-0.5 bg-cyan-500/20 text-cyan-300 border border-cyan-500/40 rounded">
                            {skuCorrecto || selectedSku}
                          </span>
                        </div>
                      )}
                    </div>

                    {/* Producto Correcto Input */}
                    <div className="lg:col-span-3 space-y-1">
                      <label className="text-[11px] font-bold text-cyan-300 uppercase flex items-center justify-between">
                        <span>MODELO / PRODUCTO CORRECTO (ORDEN VENDIDA) *</span>
                        <span className="text-[10px] text-slate-400">Escriba o elija modelo</span>
                      </label>
                      <input
                        id="dev-producto-correcto-modal-input"
                        type="text"
                        list="dev-modelo-correcto-datalist"
                        required
                        placeholder="Ej. Smartphone Galaxy S24 (Al poner el modelo se adiciona solo el SKU)"
                        value={productoCorrecto}
                        onChange={(e) => handleModeloCorrectoChange(e.target.value)}
                        className="w-full bg-[#070d19] border border-slate-700/80 rounded-xl px-3.5 py-2 text-xs font-medium text-white placeholder-slate-500 focus:ring-2 focus:ring-cyan-500 outline-none"
                      />
                      <datalist id="dev-modelo-correcto-datalist">
                        {skus.map((s) => (
                          <option key={`datalist-cor-${s.id}`} value={s.producto}>
                            SKU: {s.sku}
                          </option>
                        ))}
                      </datalist>
                      <p className="text-[10px] text-slate-400">
                        ⚡ Al poner o seleccionar el modelo original vendido, se adiciona automáticamente <strong className="text-cyan-300">solo el SKU</strong> ({skuCorrecto || selectedSku || 'pendiente'}).
                      </p>
                    </div>
                  </div>
                </div>

                {/* Grid layout for Categoria, Marca, Proveedor */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5 pt-1">
                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-bold text-slate-300 uppercase">CATEGORÍA</label>
                      <button
                        type="button"
                        onClick={() => setForceIsCelular(!forceIsCelular)}
                        className={`text-[9px] font-black px-1.5 py-0.5 rounded transition cursor-pointer flex items-center gap-1 ${
                          isCelular
                            ? 'text-sky-300 bg-sky-500/20 border border-sky-500/40'
                            : 'text-slate-400 hover:text-slate-200 bg-slate-800'
                        }`}
                        title="Alternar modo Celular / Smartphone"
                      >
                        <Smartphone className="w-2.5 h-2.5" />
                        {isCelular ? 'Celular' : '¿Es Celular?'}
                      </button>
                    </div>
                    <select
                      id="dev-categoria-modal-select"
                      value={categoria}
                      onChange={(e) => setCategoria(e.target.value)}
                      className="w-full bg-[#070d19] border border-slate-700/80 rounded-xl px-3 py-2 text-xs font-medium text-white focus:ring-2 focus:ring-amber-500 outline-none cursor-pointer"
                    >
                      <option value="">-- Seleccionar --</option>
                      {categorias.map((c) => (
                        <option key={c.id} value={c.nombre}>
                          {c.nombre}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-300 uppercase">MARCA</label>
                    <select
                      id="dev-marca-modal-select"
                      value={marca}
                      onChange={(e) => setMarca(e.target.value)}
                      className="w-full bg-[#070d19] border border-slate-700/80 rounded-xl px-3 py-2 text-xs font-medium text-white focus:ring-2 focus:ring-amber-500 outline-none cursor-pointer"
                    >
                      <option value="">-- Seleccionar Marca --</option>
                      {marcas.map((m) => (
                        <option key={m.id} value={m.nombre}>
                          {m.nombre}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="lg:col-span-3 space-y-1">
                    <label className="text-xs font-bold text-slate-300 uppercase flex items-center gap-1.5">
                      <Building2 className="w-3.5 h-3.5 text-slate-400" />
                      PROVEEDOR
                    </label>
                    <select
                      id="dev-proveedor-modal-select"
                      value={proveedor}
                      onChange={(e) => setProveedor(e.target.value)}
                      className="w-full bg-[#070d19] border border-slate-700/80 rounded-xl px-3 py-2 text-xs font-medium text-white focus:ring-2 focus:ring-amber-500 outline-none cursor-pointer"
                    >
                      <option value="">-- Seleccionar Proveedor --</option>
                      {proveedores.map((p) => (
                        <option key={p.id} value={p.empresa}>
                          {p.empresa}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              {/* SECTION 2: 2. ORDEN, PLATAFORMA, SERIE, IMEI Y FECHAS */}
              <div className="bg-[#09101f] border border-[#1b2842] rounded-2xl p-4 sm:p-5 space-y-4">
                <div className="flex items-center gap-2 text-emerald-400 font-extrabold text-xs sm:text-sm tracking-wider uppercase border-b border-[#1b2842] pb-3">
                  <FileText className="w-4 h-4 text-emerald-400" />
                  <span>2. ORDEN, PLATAFORMA, SERIE, IMEI Y FECHAS</span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-300 uppercase">PLATAFORMA DE VENTA *</label>
                    <select
                      id="dev-plataforma-modal-select"
                      required
                      value={plataformaVenta}
                      onChange={(e) => setPlataformaVenta(e.target.value as PlataformaDevolucion)}
                      className="w-full bg-[#070d19] border border-slate-700/80 rounded-xl px-3 py-2 text-xs font-bold text-white focus:ring-2 focus:ring-emerald-500 outline-none cursor-pointer"
                    >
                      <option value="SAGA NESSOUL">SAGA NESSOUL</option>
                      <option value="SAGA CORPORACION MYP">SAGA CORPORACION MYP</option>
                      <option value="SAGA NESSA SHOP">SAGA NESSA SHOP</option>
                      <option value="SAGA KANGASAN SHOP">SAGA KANGASAN SHOP</option>
                      <option value="MERCADO LIBRE NESSOUL">MERCADO LIBRE NESSOUL</option>
                      <option value="MERCADO LIBRE CORPORACION MYP">MERCADO LIBRE CORPORACION MYP</option>
                      <option value="MERCADO LIBRE NESSA SHOP">MERCADO LIBRE NESSA SHOP</option>
                      <option value="MERCADO LIBRE KANGSAN SHOP">MERCADO LIBRE KANGSAN SHOP</option>
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-300 uppercase">N° ORDEN (N° OC)</label>
                    <input
                      id="dev-orden-modal-input"
                      type="text"
                      placeholder="Ej. #0C-98412"
                      value={nroOrden}
                      onChange={(e) => setNroOrden(e.target.value)}
                      className="w-full bg-[#070d19] border border-slate-700/80 rounded-xl px-3 py-2 text-xs font-medium text-white placeholder-slate-500 focus:ring-2 focus:ring-emerald-500 outline-none"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-300 uppercase flex items-center gap-1.5">
                      <Smartphone className="w-3.5 h-3.5 text-cyan-400" />
                      N° SERIE
                    </label>
                    <input
                      id="dev-serie-modal-input"
                      type="text"
                      placeholder="S/N del equipo"
                      value={serie}
                      onChange={(e) => setSerie(e.target.value)}
                      className="w-full bg-[#070d19] border border-slate-700/80 rounded-xl px-3 py-2 text-xs font-mono text-cyan-300 placeholder-slate-600 focus:ring-2 focus:ring-emerald-500 outline-none"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-300 uppercase flex items-center gap-1.5">
                      <Smartphone className="w-3.5 h-3.5 text-cyan-400" />
                      N° IMEI 1
                    </label>
                    <input
                      id="dev-imei-modal-input"
                      type="text"
                      placeholder="IMEI principal del equipo"
                      value={imei1}
                      onChange={(e) => setImei1(e.target.value)}
                      className="w-full bg-[#070d19] border border-slate-700/80 rounded-xl px-3 py-2 text-xs font-mono text-cyan-300 placeholder-slate-600 focus:ring-2 focus:ring-emerald-500 outline-none"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-300 uppercase flex items-center gap-1.5">
                      <Smartphone className="w-3.5 h-3.5 text-cyan-400" />
                      N° IMEI 2 (OPCIONAL)
                    </label>
                    <input
                      id="dev-imei2-modal-input"
                      type="text"
                      placeholder="Segundo IMEI (si aplica)"
                      value={imei2}
                      onChange={(e) => setImei2(e.target.value)}
                      className="w-full bg-[#070d19] border border-slate-700/80 rounded-xl px-3 py-2 text-xs font-mono text-cyan-300 placeholder-slate-600 focus:ring-2 focus:ring-emerald-500 outline-none"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-300 uppercase">FECHA DE DESPACHO</label>
                    <input
                      id="dev-despacho-modal-input"
                      type="date"
                      value={fechaDespacho}
                      onChange={(e) => setFechaDespacho(e.target.value)}
                      className="w-full bg-[#070d19] border border-slate-700/80 rounded-xl px-3 py-2 text-xs font-medium text-white focus:ring-2 focus:ring-emerald-500 outline-none"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-300 uppercase">FECHA DE INGRESO *</label>
                    <input
                      id="dev-ingreso-modal-input"
                      type="date"
                      required
                      value={fechaIngreso}
                      onChange={(e) => setFechaIngreso(e.target.value)}
                      className="w-full bg-[#070d19] border border-slate-700/80 rounded-xl px-3 py-2 text-xs font-bold text-emerald-400 focus:ring-2 focus:ring-emerald-500 outline-none"
                    />
                  </div>

                  {/* BOTÓN REGISTRO LISTA BLANCA (CATEGORÍA CELULARES / EQUIPOS MÓVILES) */}
                  {isCelular && (
                    <div className="sm:col-span-2 lg:col-span-3 p-4 bg-gradient-to-r from-sky-950/50 via-[#0b1324] to-slate-900 border border-sky-500/50 rounded-2xl space-y-3 shadow-md">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <div
                            className={`p-2.5 rounded-xl border ${
                              estadoListaBlanca === 'REGISTRADO'
                                ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/40 shadow-xs'
                                : 'bg-amber-500/20 text-amber-400 border-amber-500/40 shadow-xs'
                            }`}
                          >
                            <Smartphone className="w-5 h-5" />
                          </div>
                          <div>
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-xs font-black text-white uppercase tracking-wider">
                                ESTADO LISTA BLANCA (CATEGORÍA CELULAR) *
                              </span>
                              <span
                                className={`text-[10px] font-black px-2.5 py-0.5 rounded-full border ${
                                  estadoListaBlanca === 'REGISTRADO'
                                    ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/50'
                                    : 'bg-amber-500/20 text-amber-300 border-amber-500/50'
                                }`}
                              >
                                {estadoListaBlanca === 'REGISTRADO'
                                  ? '✓ REGISTRADO (LISTA BLANCA)'
                                  : '⚡ LIBRE (NO LISTA BLANCA)'}
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-400 mt-0.5">
                              {estadoListaBlanca === 'REGISTRADO'
                                ? '✅ Equipo homologado y registrado en lista blanca.'
                                : '⚡ Equipo libre (que NO está en lista blanca).'}
                            </p>
                          </div>
                        </div>

                        {/* Botones de alternancia directa Registrado vs Libre */}
                        <div className="inline-flex p-1 bg-[#060b16] border border-slate-700/80 rounded-xl gap-1 shrink-0">
                          <button
                            type="button"
                            id="btn-dev-lista-blanca-registrado"
                            onClick={() => setEstadoListaBlanca('REGISTRADO')}
                            className={`px-3.5 py-2 rounded-lg text-xs font-black transition flex items-center gap-1.5 cursor-pointer ${
                              estadoListaBlanca === 'REGISTRADO'
                                ? 'bg-emerald-600 text-white shadow-md'
                                : 'text-slate-400 hover:text-white hover:bg-slate-800'
                            }`}
                          >
                            <CheckCircle2 className="w-4 h-4" />
                            REGISTRADO
                          </button>
                          <button
                            type="button"
                            id="btn-dev-lista-blanca-libre"
                            onClick={() => setEstadoListaBlanca('LIBRE')}
                            className={`px-3.5 py-2 rounded-lg text-xs font-black transition flex items-center gap-1.5 cursor-pointer ${
                              estadoListaBlanca === 'LIBRE'
                                ? 'bg-amber-600 text-white shadow-md'
                                : 'text-slate-400 hover:text-white hover:bg-slate-800'
                            }`}
                          >
                            <AlertCircle className="w-4 h-4" />
                            LIBRE (NO LISTA BLANCA)
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* SECTION 3: 3. PRECIOS, PAGOS Y DOCUMENTACIÓN */}
              <div className="bg-[#09101f] border border-[#1b2842] rounded-2xl p-4 sm:p-5 space-y-4">
                <div className="flex items-center gap-2 text-amber-400 font-extrabold text-xs sm:text-sm tracking-wider uppercase border-b border-[#1b2842] pb-3">
                  <DollarSign className="w-4 h-4 text-amber-400" />
                  <span>3. PRECIOS, PAGOS Y DOCUMENTACIÓN</span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3.5">
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-300 uppercase">PRECIO COMPRA (S/)</label>
                    <input
                      id="dev-precio-modal-input"
                      type="number"
                      step="0.01"
                      placeholder="0.00"
                      value={precioCompra}
                      onChange={(e) => setPrecioCompra(e.target.value)}
                      className="w-full bg-[#070d19] border border-slate-700/80 rounded-xl px-3 py-2 text-xs font-bold text-emerald-400 focus:ring-2 focus:ring-amber-500 outline-none"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-300 uppercase">MONTO PAGADO (S/)</label>
                    <input
                      id="dev-monto-modal-input"
                      type="number"
                      step="0.01"
                      placeholder="0.00"
                      value={montoPagado}
                      onChange={(e) => setMontoPagado(e.target.value)}
                      className="w-full bg-[#070d19] border border-slate-700/80 rounded-xl px-3 py-2 text-xs font-bold text-emerald-400 focus:ring-2 focus:ring-amber-500 outline-none"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-bold text-amber-300 uppercase flex items-center gap-1">
                      <FileText className="w-3.5 h-3.5 text-amber-400" />
                      TIPO DOC. COMPRA *
                    </label>
                    <select
                      id="dev-doc-modal-select"
                      value={tipoDocumento}
                      onChange={(e) => setTipoDocumento(e.target.value)}
                      className="w-full bg-[#070d19] border border-amber-500/40 rounded-xl px-3 py-2 text-xs font-bold text-white focus:ring-2 focus:ring-amber-500 outline-none cursor-pointer"
                    >
                      <option value="FACTURA">FACTURA</option>
                      <option value="BOLETA">BOLETA DE VENTA</option>
                      <option value="TICKET">TICKET DE COMPRA</option>
                      <option value="GUIA DE REMISION">GUÍA DE REMISIÓN</option>
                      <option value="NOTA DE VENTA">NOTA DE VENTA</option>
                      <option value="NOTA DE CRÉDITO">NOTA DE CRÉDITO</option>
                      <option value="SIN DOCUMENTO">SIN DOCUMENTO</option>
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-300 uppercase">
                      N° DOC. COMPRA
                    </label>
                    <input
                      id="dev-nro-doc-compra-input"
                      type="text"
                      placeholder="Ej. F001-002341"
                      value={nroDocumentoCompra}
                      onChange={(e) => setNroDocumentoCompra(e.target.value)}
                      className="w-full bg-[#070d19] border border-slate-700/80 rounded-xl px-3 py-2 text-xs font-mono font-bold text-cyan-300 placeholder-slate-500 focus:ring-2 focus:ring-amber-500 outline-none"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-bold text-purple-300 uppercase flex items-center gap-1">
                      <Building2 className="w-3.5 h-3.5 text-purple-400" />
                      EMPRESA FACTURACIÓN
                    </label>
                    <select
                      id="dev-empresa-facturacion-modal-select"
                      value={empresaFacturacion}
                      onChange={(e) => setEmpresaFacturacion(e.target.value as EmpresaFacturacion)}
                      className="w-full bg-[#070d19] border border-purple-500/40 rounded-xl px-3 py-2 text-xs font-bold text-purple-200 focus:ring-2 focus:ring-purple-500 outline-none cursor-pointer"
                    >
                      <option value="CORPORACION M&P">CORPORACION M&P</option>
                      <option value="NESSOUL">NESSOUL</option>
                      <option value="NESSA SHOP">NESSA SHOP</option>
                      <option value="KANGSAN SHOP">KANGSAN SHOP</option>
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-300 uppercase">ESTADO DE PAGO</label>
                    <select
                      id="dev-pagos-modal-select"
                      value={estadoPago}
                      onChange={(e) => setEstadoPago(e.target.value)}
                      className="w-full bg-[#070d19] border border-slate-700/80 rounded-xl px-3 py-2 text-xs font-bold text-white focus:ring-2 focus:ring-amber-500 outline-none cursor-pointer"
                    >
                      <option value="Pendiente">Pendiente</option>
                      <option value="Pagado">Pagado</option>
                      <option value="Parcial">Parcial</option>
                      <option value="Cancelado">Cancelado</option>
                    </select>
                  </div>
                </div>
              </div>

              {/* SECTION 4: 4. APELACIÓN, ACEPTACIÓN Y ESTADO DEL PRODUCTO */}
              <div className="bg-[#09101f] border border-[#1b2842] rounded-2xl p-4 sm:p-5 space-y-4">
                <div className="flex items-center gap-2 text-fuchsia-400 font-extrabold text-xs sm:text-sm tracking-wider uppercase border-b border-[#1b2842] pb-3">
                  <Shield className="w-4 h-4 text-fuchsia-400" />
                  <span>4. APELACIÓN, ACEPTACIÓN Y ESTADO DEL PRODUCTO</span>
                </div>

                {/* DICTAMEN / RECEPCIÓN DE PRODUCTO Card */}
                <div className="bg-[#070d19] border border-slate-700/80 rounded-2xl p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-xs font-extrabold text-white uppercase tracking-wide">
                      <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                      <span>DICTAMEN / RECEPCIÓN DE PRODUCTO:</span>
                    </div>
                    <div className="text-[11px] font-bold tracking-wider">
                      <span className="text-slate-400">ACTUAL: </span>
                      <span className="text-cyan-400 font-mono uppercase">{dictamen}</span>
                    </div>
                  </div>

                  {/* 3 Interactive Dictamen Buttons */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <button
                      id="dev-modal-dictamen-aceptado"
                      type="button"
                      onClick={() => {
                        setDictamen('ACEPTADO');
                        setEstadoApelacion('ACEPTADO');
                      }}
                      className={`px-4 py-2.5 rounded-xl font-extrabold text-xs flex items-center justify-center gap-2 transition-all cursor-pointer border ${
                        dictamen === 'ACEPTADO'
                          ? 'bg-emerald-600 text-white border-emerald-500 shadow-md shadow-emerald-600/20'
                          : 'bg-[#09101f] text-emerald-400 border-emerald-500/30 hover:bg-emerald-500/10'
                      }`}
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      PRODUCTO ACEPTADO
                    </button>

                    <button
                      id="dev-modal-dictamen-rechazado"
                      type="button"
                      onClick={() => {
                        setDictamen('RECHAZADO');
                        setEstadoApelacion('RECHAZADO');
                      }}
                      className={`px-4 py-2.5 rounded-xl font-extrabold text-xs flex items-center justify-center gap-2 transition-all cursor-pointer border ${
                        dictamen === 'RECHAZADO'
                          ? 'bg-rose-600 text-white border-rose-500 shadow-md shadow-rose-600/20'
                          : 'bg-[#09101f] text-rose-400 border-rose-500/30 hover:bg-rose-500/10'
                      }`}
                    >
                      <XCircle className="w-4 h-4" />
                      PRODUCTO RECHAZADO
                    </button>

                    <button
                      id="dev-modal-dictamen-pendiente"
                      type="button"
                      onClick={() => {
                        setDictamen('PENDIENTE');
                        setEstadoApelacion('PENDIENTE');
                      }}
                      className={`px-4 py-2.5 rounded-xl font-extrabold text-xs flex items-center justify-center gap-2 transition-all cursor-pointer border ${
                        dictamen === 'PENDIENTE'
                          ? 'bg-slate-700 text-white border-slate-600 shadow-md'
                          : 'bg-[#09101f] text-slate-400 border-slate-700 hover:bg-slate-800'
                      }`}
                    >
                      <Clock className="w-4 h-4" />
                      PENDIENTE
                    </button>
                  </div>
                </div>

                {/* N° CASO APELACION & ESTADO APELACION */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-300 uppercase">N° CASO APELACION</label>
                    <input
                      id="dev-modal-caso-input"
                      type="text"
                      placeholder="Ej. CAS-2026-0041"
                      value={nroCasoApelacion}
                      onChange={(e) => setNroCasoApelacion(e.target.value)}
                      className="w-full bg-[#070d19] border border-slate-700/80 rounded-xl px-3 py-2 text-xs font-mono font-bold text-white placeholder-slate-600 focus:ring-2 focus:ring-fuchsia-500 outline-none"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-300 uppercase">ESTADO DE APELACION</label>
                    <select
                      id="dev-modal-estado-apelacion-select"
                      value={estadoApelacion}
                      onChange={(e) => {
                        const val = e.target.value as EstadoApelacion;
                        setEstadoApelacion(val);
                        setDictamen(val);
                      }}
                      className="w-full bg-[#070d19] border border-slate-700/80 rounded-xl px-3 py-2 text-xs font-bold text-white focus:ring-2 focus:ring-fuchsia-500 outline-none cursor-pointer"
                    >
                      <option value="PENDIENTE">Pendiente</option>
                      <option value="ACEPTADO">Aceptado</option>
                      <option value="RECHAZADO">Rechazado</option>
                    </select>
                  </div>
                </div>

                {/* BOTONES PARA INGRESAR COMO (SELECCIONE CONDICIÓN DEL PRODUCTO): */}
                <div className="space-y-2 pt-2">
                  <label className="text-xs font-extrabold text-amber-300 uppercase tracking-wide block">
                    BOTONES PARA INGRESAR COMO (SELECCIONE CONDICIÓN DEL PRODUCTO):
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <button
                      id="dev-modal-condicion-nuevo"
                      type="button"
                      onClick={() => setCondicionProducto('NUEVO')}
                      className={`px-3 py-2 rounded-xl font-extrabold text-xs flex items-center justify-center gap-1.5 transition-all cursor-pointer border ${
                        condicionProducto === 'NUEVO'
                          ? 'bg-emerald-600 text-white border-emerald-500 shadow-md'
                          : 'bg-[#070d19] text-emerald-400 border-emerald-500/30 hover:bg-emerald-500/10'
                      }`}
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      NUEVO
                    </button>

                    <button
                      id="dev-modal-condicion-openbox"
                      type="button"
                      onClick={() => setCondicionProducto('OPEN BOX')}
                      className={`px-3 py-2 rounded-xl font-extrabold text-xs flex items-center justify-center gap-1.5 transition-all cursor-pointer border ${
                        condicionProducto === 'OPEN BOX'
                          ? 'bg-cyan-600 text-white border-cyan-400 shadow-md shadow-cyan-500/20'
                          : 'bg-[#070d19] text-cyan-400 border-cyan-500/30 hover:bg-cyan-500/10'
                      }`}
                    >
                      <Box className="w-3.5 h-3.5" />
                      OPEN BOX
                    </button>

                    <button
                      id="dev-modal-condicion-garantia"
                      type="button"
                      onClick={() => setCondicionProducto('GARANTIA')}
                      className={`px-3 py-2 rounded-xl font-extrabold text-xs flex items-center justify-center gap-1.5 transition-all cursor-pointer border ${
                        condicionProducto === 'GARANTIA'
                          ? 'bg-amber-600 text-white border-amber-400 shadow-md'
                          : 'bg-[#070d19] text-amber-400 border-amber-500/30 hover:bg-amber-500/10'
                      }`}
                    >
                      <Clock className="w-3.5 h-3.5" />
                      GARANTÍA
                    </button>

                    <button
                      id="dev-modal-condicion-danado"
                      type="button"
                      onClick={() => setCondicionProducto('DAÑADO')}
                      className={`px-3 py-2 rounded-xl font-extrabold text-xs flex items-center justify-center gap-1.5 transition-all cursor-pointer border ${
                        condicionProducto === 'DAÑADO'
                          ? 'bg-rose-700 text-white border-rose-500 shadow-md'
                          : 'bg-[#070d19] text-rose-400 border-rose-500/30 hover:bg-rose-500/10'
                      }`}
                    >
                      <AlertCircle className="w-3.5 h-3.5" />
                      DAÑADO
                    </button>
                  </div>
                </div>

                {/* Toggle Switch Card */}
                <div className="bg-[#070d19] border border-cyan-500/30 rounded-xl p-3.5 flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-xl bg-cyan-500/10 border border-cyan-500/20 text-cyan-400 flex items-center justify-center shrink-0">
                      <Box className="w-5 h-5" />
                    </div>
                    <div>
                      <h4 className="text-xs font-extrabold text-cyan-300">
                        Sumar al Stock Disponible del Inventario (+1 unid)
                      </h4>
                      <p className="text-[11px] text-slate-400 mt-0.5">
                        Genera un movimiento de ingreso detallando el estado seleccionado ({condicionProducto})
                      </p>
                    </div>
                  </div>
                  <button
                    id="dev-modal-toggle-sumar-stock"
                    type="button"
                    onClick={() => setSumarStock(!sumarStock)}
                    className={`w-12 h-6 rounded-full p-1 transition-colors duration-200 ease-in-out shrink-0 cursor-pointer ${
                      sumarStock ? 'bg-cyan-500' : 'bg-slate-700'
                    }`}
                  >
                    <div
                      className={`w-4 h-4 rounded-full bg-white shadow-md transform transition-transform duration-200 ease-in-out ${
                        sumarStock ? 'translate-x-6' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>
              </div>

              {/* SECTION 5: OBSERVACIÓN / DETALLES DE APELACIÓN */}
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-300 uppercase block">
                  OBSERVACIÓN / DETALLES DE APELACIÓN
                </label>
                <textarea
                  id="dev-modal-observaciones-textarea"
                  rows={3}
                  placeholder="Describa el motivo de devolución, fallas, empaque o notas de apelación..."
                  value={observaciones}
                  onChange={(e) => setObservaciones(e.target.value)}
                  className="w-full bg-[#070d19] border border-[#1b2842] rounded-xl p-3 text-xs text-white placeholder-slate-500 outline-none focus:border-cyan-500 focus:ring-1 focus:ring-cyan-500"
                />
              </div>
            </div>

            {/* Modal Footer */}
            <div className="p-4 border-t border-[#1b2842] bg-[#0d1424] flex items-center justify-end gap-3">
              <button
                type="button"
                id="cancel-dev-modal-btn"
                onClick={resetForm}
                className="px-5 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold text-xs rounded-xl transition cursor-pointer border border-slate-700"
              >
                Cancelar
              </button>
              <button
                type="submit"
                id="submit-dev-modal-btn"
                className="px-6 py-2.5 bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-extrabold text-xs rounded-xl shadow-lg shadow-cyan-500/20 transition cursor-pointer flex items-center gap-2"
              >
                <Check className="w-4 h-4" />
                {editingId ? 'Guardar Cambios' : 'Guardar Devolución'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Devoluciones Table */}
      <div className="bg-[#0d1527] rounded-2xl border border-[#1d293d] shadow-md overflow-hidden">
        <div className="p-4 border-b border-[#1d293d] bg-[#11192e] flex flex-col sm:flex-row gap-3 items-center justify-between">
          <div>
            <p className="text-xs font-bold text-slate-300">Registro de Devoluciones y Apelaciones</p>
            <p className="text-[11px] text-slate-400">
              Listado histórico de apelaciones, condición de producto y estado de recepción.
            </p>
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              id="search-devoluciones-input"
              type="text"
              placeholder="Buscar por SKU, N° caso, orden..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-3 py-1.5 bg-[#0b1324] border border-slate-700/80 rounded-xl text-xs font-medium text-white placeholder-slate-500 focus:ring-2 focus:ring-amber-500 outline-none"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs text-slate-200">
            <thead className="bg-[#11192e] uppercase text-[10px] sm:text-[11px] font-extrabold text-slate-300 tracking-wider border-b border-[#1d293d]">
              <tr>
                <th className="px-3 py-3 font-bold">FECHAS (INGRESO / DESPACHO)</th>
                <th className="px-3 py-3 font-bold">ORDEN / CASO APELACIÓN</th>
                <th className="px-3 py-3 font-bold">PLATAFORMA</th>
                <th className="px-3 py-3 font-bold">SKUS (VENDIDO / ERRÓNEO)</th>
                <th className="px-3 py-3 font-bold">PRODUCTO CORRECTO VS. ERRÓNEO</th>
                <th className="px-3 py-3 font-bold">N° SERIE / N° IMEI</th>
                <th className="px-3 py-3 font-bold">DOC. COMPRA / FACTURACIÓN</th>
                <th className="px-3 py-3 font-bold text-center">DICTAMEN PRODUCTO</th>
                <th className="px-3 py-3 font-bold text-right">PRECIOS (COSTO / MONTO)</th>
                <th className="px-3 py-3 font-bold text-center">APELACIÓN</th>
                <th className="px-3 py-3 font-bold text-center">ESTADO PAGO</th>
                <th className="px-3 py-3 font-bold text-center">CONDICIÓN</th>
                <th className="px-3 py-3 font-bold text-center">ACCIONES</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1d293d]">
              {filteredDevoluciones.length === 0 ? (
                <tr>
                  <td colSpan={13} className="px-4 py-16 text-center">
                    <div className="flex flex-col items-center justify-center space-y-2">
                      <RotateCcw className="w-8 h-8 text-slate-500 stroke-[1.5]" />
                      <p className="text-xs font-semibold text-slate-300">
                        No se encontraron devoluciones registradas.
                      </p>
                      <p className="text-[11px] text-slate-500">
                        Haga clic en &quot;+ Registrar Devolución&quot; para agregar un nuevo caso.
                      </p>
                    </div>
                  </td>
                </tr>
              ) : (
                filteredDevoluciones
                  .slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage)
                  .map((item) => (
                  <tr key={item.id} className="hover:bg-[#11192e]/60 transition-colors">
                    {/* FECHAS */}
                    <td className="px-3 py-3 whitespace-nowrap text-[11px]">
                      <div>
                        <span className="text-slate-400">Ingr:</span>{' '}
                        <span className="font-semibold text-white">{item.fechaIngreso}</span>
                      </div>
                      <div>
                        <span className="text-slate-400">Desp:</span>{' '}
                        <span className="font-medium text-slate-300">{item.fechaDespacho}</span>
                      </div>
                    </td>

                    {/* ORDEN / CASO APELACIÓN */}
                    <td className="px-3 py-3 whitespace-nowrap text-[11px]">
                      <div className="font-mono text-slate-300 font-bold">Ord: {item.nroOrden}</div>
                      <div className="font-mono text-[10px] text-amber-300">Caso: {item.nroCasoApelacion || 'S/N'}</div>
                    </td>

                    {/* PLATAFORMA */}
                    <td className="px-3 py-3 whitespace-nowrap text-[11px] font-bold text-white">
                      {item.plataformaVenta}
                    </td>

                    {/* SKUS (VENDIDO / ERRÓNEO) */}
                    <td className="px-3 py-3 text-[11px] whitespace-nowrap">
                      <div className="flex items-center gap-1">
                        <span className="text-[10px] text-slate-400">Vendido:</span>
                        <span className="font-mono font-bold bg-cyan-500/10 text-cyan-300 px-1.5 py-0.5 rounded border border-cyan-500/20 text-[10px]">
                          {item.skuCorrecto || item.sku || 'S/SKU'}
                        </span>
                      </div>
                      <div className="flex items-center gap-1 mt-1">
                        <span className="text-[10px] text-rose-400">Erróneo:</span>
                        <span className="font-mono font-bold bg-rose-500/10 text-rose-300 px-1.5 py-0.5 rounded border border-rose-500/20 text-[10px]">
                          {item.skuErroneo || 'S/SKU'}
                        </span>
                      </div>
                      <div className="text-[10px] text-slate-500 mt-0.5">{item.categoria || '-'}</div>
                    </td>

                    {/* PRODUCTO CORRECTO VS. ERRÓNEO */}
                    <td className="px-3 py-3 max-w-xs text-[11px]">
                      <div className="flex items-center gap-1.5 text-slate-200 truncate">
                        <span className="text-[9px] px-1 py-0.5 rounded bg-cyan-500/20 text-cyan-300 font-bold uppercase shrink-0">
                          Correcto
                        </span>
                        <span className="font-medium text-slate-200 truncate" title={item.productoCorrecto}>
                          {item.productoCorrecto || '-'}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 text-rose-300 text-[10px] truncate mt-1">
                        <span className="text-[9px] px-1 py-0.5 rounded bg-rose-500/20 text-rose-300 font-bold uppercase shrink-0">
                          Erróneo
                        </span>
                        <span className="text-rose-300 truncate" title={item.productoErroneo || item.modeloErroneo}>
                          {item.productoErroneo || item.modeloErroneo || '-'}
                        </span>
                      </div>
                    </td>

                    {/* N° SERIE / N° IMEI */}
                    <td className="px-3 py-3 text-[10px] font-mono whitespace-nowrap">
                      <div><span className="text-slate-500">SN:</span> {item.serie || 'S/N'}</div>
                      <div><span className="text-slate-500">IMEI:</span> {item.imei1 || item.imei2 || 'S/I'}</div>
                      {item.estadoListaBlanca && (
                        <div className="mt-1">
                          <span
                            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-extrabold border ${
                              item.estadoListaBlanca === 'REGISTRADO'
                                ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                                : 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                            }`}
                          >
                            <Smartphone className="w-2.5 h-2.5" />
                            {item.estadoListaBlanca === 'REGISTRADO' ? '✓ Lista Blanca' : '⚡ Libre (No Lista Blanca)'}
                          </span>
                        </div>
                      )}
                    </td>

                    {/* DOC. COMPRA / FACTURACIÓN */}
                    <td className="px-3 py-3 whitespace-nowrap text-[11px]">
                      <div className="font-extrabold text-amber-300 flex items-center gap-1">
                        <FileText className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                        <span>{item.tipoDocumentoCompra || item.tipoDocumento || 'FACTURA'}</span>
                      </div>
                      {item.nroDocumentoCompra ? (
                        <div className="text-[10px] font-mono text-cyan-300 font-bold mt-0.5">
                          N° {item.nroDocumentoCompra}
                        </div>
                      ) : (
                        <div className="text-[10px] text-slate-500 italic">S/N doc</div>
                      )}
                      {item.empresaFacturacion && (
                        <div className="mt-1">
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-bold bg-purple-500/15 text-purple-300 border border-purple-500/30">
                            <Building2 className="w-2.5 h-2.5 text-purple-400 shrink-0" />
                            {item.empresaFacturacion}
                          </span>
                        </div>
                      )}
                    </td>

                    {/* DICTAMEN PRODUCTO */}
                    <td className="px-3 py-3 text-center whitespace-nowrap">
                      <span
                        className={`inline-flex items-center gap-1 font-bold px-2 py-0.5 rounded text-[10px] uppercase border ${
                          (item.dictamen || item.estadoApelacion) === 'ACEPTADO'
                            ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
                            : (item.dictamen || item.estadoApelacion) === 'RECHAZADO'
                            ? 'bg-rose-500/10 text-rose-300 border-rose-500/30'
                            : 'bg-amber-500/10 text-amber-300 border-amber-500/30'
                        }`}
                      >
                        {item.dictamen || item.estadoApelacion || 'PENDIENTE'}
                      </span>
                    </td>

                    {/* PRECIOS (COSTO / MONTO) */}
                    <td className="px-3 py-3 text-right whitespace-nowrap text-[11px] font-mono">
                      <div className="text-slate-300 font-bold">S/ {(item.precioCompra || 0).toFixed(2)}</div>
                      <div className="text-emerald-400 text-[10px]">S/ {(item.montoPagado || 0).toFixed(2)}</div>
                    </td>

                    {/* APELACIÓN */}
                    <td className="px-3 py-3 text-center whitespace-nowrap">
                      <span
                        className={`inline-flex items-center gap-1 font-extrabold px-2 py-0.5 rounded-lg text-[10px] uppercase border ${
                          item.estadoApelacion === 'ACEPTADO'
                            ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                            : item.estadoApelacion === 'RECHAZADO'
                            ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                            : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                        }`}
                      >
                        {item.estadoApelacion === 'ACEPTADO' && <CheckCircle2 className="w-3 h-3 text-emerald-400" />}
                        {item.estadoApelacion === 'RECHAZADO' && <XCircle className="w-3 h-3 text-rose-400" />}
                        {item.estadoApelacion === 'PENDIENTE' && <Clock className="w-3 h-3 text-amber-400" />}
                        {item.estadoApelacion}
                      </span>
                    </td>

                    {/* ESTADO PAGO */}
                    <td className="px-3 py-3 text-center whitespace-nowrap">
                      <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-slate-800 text-slate-300 border border-slate-700">
                        {item.estadoPago || 'PENDIENTE'}
                      </span>
                    </td>

                    {/* CONDICIÓN */}
                    <td className="px-3 py-3 text-center whitespace-nowrap">
                      <span
                        className={`inline-flex items-center gap-1 font-extrabold px-2 py-0.5 rounded-lg text-[10px] uppercase border ${
                          item.condicionProducto === 'NUEVO'
                            ? 'bg-blue-500/15 text-blue-300 border-blue-500/30'
                            : item.condicionProducto === 'OPEN BOX'
                            ? 'bg-purple-500/15 text-purple-300 border-purple-500/30'
                            : item.condicionProducto === 'GARANTIA'
                            ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                            : 'bg-slate-700/50 text-slate-300 border-slate-600/50'
                        }`}
                      >
                        {item.condicionProducto || 'NUEVO'}
                      </span>
                    </td>

                    {/* ACCIONES */}
                    <td className="px-3 py-3 text-center whitespace-nowrap">
                      <div className="flex items-center justify-center gap-1.5">
                        {/* Check if already re-entered into stock / ingresos */}
                        {ingresos.some((i) => i.id === `ing-${item.id}` || i.devolucionId === item.id) ? (
                          <span
                            className="inline-flex items-center gap-1 bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-[10px] font-bold px-2 py-1 rounded-lg"
                            title="Unidad reingresada en el Sistema de Ingresos (+1 en stock)"
                          >
                            <CheckCircle2 className="w-3 h-3 text-emerald-400" /> Reingresado
                          </span>
                        ) : (
                          item.condicionProducto !== 'DAÑADO' && (
                            <button
                              id={`reingresar-dev-btn-${item.id}`}
                              onClick={() => handleIngresarAStock(item.id)}
                              className="px-2 py-1 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg transition-colors cursor-pointer text-[10px] font-extrabold flex items-center gap-1 shadow-xs"
                              title="Ingresar directamente al Sistema de Ingreso y Sumar al Stock"
                            >
                              <ArrowDownCircle className="w-3 h-3" /> Reingresar
                            </button>
                          )
                        )}
                        <button
                          id={`edit-dev-btn-${item.id}`}
                          onClick={() => handleEditClick(item)}
                          className="p-1.5 text-amber-400 hover:bg-amber-500/10 rounded-lg transition-colors cursor-pointer"
                          title="Editar Devolución"
                        >
                          <Edit className="w-3.5 h-3.5" />
                        </button>
                        <button
                          id={`delete-dev-btn-${item.id}`}
                          onClick={() => setDeleteTarget(item)}
                          className="p-1.5 text-rose-400 hover:bg-rose-500/10 rounded-lg transition-colors cursor-pointer"
                          title="Eliminar Devolución"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Footer */}
        {filteredDevoluciones.length > 0 && (
          <div className="px-4 pb-2 border-t border-[#1d293d] bg-[#11192e]/40">
            <Pagination
              currentPage={currentPage}
              totalItems={filteredDevoluciones.length}
              itemsPerPage={itemsPerPage}
              onPageChange={setCurrentPage}
              onItemsPerPageChange={setItemsPerPage}
              labelEntries="registros"
              hasMoreFromServer={paginationState.devoluciones.hasMore}
              isLoadingMore={paginationState.devoluciones.isLoadingMore}
              onLoadMore={loadMoreDevoluciones}
              serverTotalCount={collectionCounts.devoluciones}
            />
          </div>
        )}
      </div>

      <ConfirmDeleteModal
        isOpen={!!deleteTarget}
        title="Eliminar Registro de Devolución"
        message={`¿Desea eliminar la devolución del caso "${deleteTarget?.nroCasoApelacion}" (Orden: ${deleteTarget?.nroOrden})?`}
        onConfirm={() => {
          if (deleteTarget) {
            deleteDevolucion(deleteTarget.id);
            setDeleteTarget(null);
          }
        }}
        onClose={() => setDeleteTarget(null)}
      />
    </div>
  );
};

