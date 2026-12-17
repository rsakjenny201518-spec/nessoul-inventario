import React, { useState, useEffect, useMemo, useDeferredValue } from 'react';
import { useInventory } from '../context/InventoryContext';
import {
  IngresoItem,
  EmpresaFacturacion,
  TipoEmision,
  TipoControlSerieImei,
  EstadoCondicionProducto,
  EstadoListaBlanca,
  UnidadInventario,
} from '../types';
import { detectTipoControl } from '../utils/serieImeiValidation';
import { ConfirmDeleteModal } from './ConfirmDeleteModal';
import { BulkIngresosModal } from './BulkIngresosModal';
import { Pagination } from './Pagination';
import {
  Plus,
  Edit,
  Trash2,
  ArrowDownCircle,
  Search,
  FileSpreadsheet,
  FileCheck,
  RotateCcw,
  RefreshCw,
  AlertTriangle,
  AlertCircle,
  CheckCircle2,
  Smartphone,
  Tv,
  Package,
  ShieldCheck,
  ShieldAlert,
  Box,
  Building2,
} from 'lucide-react';

export const IngresosModule: React.FC = () => {
  const {
    ingresos,
    skus,
    proveedores,
    categorias,
    marcas,
    devoluciones,
    inventoryUnits,
    addIngreso,
    updateIngreso,
    deleteIngreso,
    validateIngresoRealTime,
    reconciliarEstadosSalidas,
    paginationState,
    collectionCounts,
    loadMoreIngresos,
  } = useInventory();

  // Fast map to know the physical stock/salida state of each ingreso
  const unitByIngresoMap = useMemo(() => {
    const map = new Map<string, UnidadInventario>();
    inventoryUnits.forEach((u) => {
      if (u.ingresoId) {
        map.set(u.ingresoId, u);
      }
    });
    return map;
  }, [inventoryUnits]);

  const [searchQuery, setSearchQuery] = useState('');
  const [filterTipo, setFilterTipo] = useState<'TODOS' | 'DEVOLUCIONES' | 'REGULARES'>('TODOS');
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(10);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, filterTipo, itemsPerPage]);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<IngresoItem | null>(null);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [isBulkModalOpen, setIsBulkModalOpen] = useState(false);

  // Form State
  const [fechaIngreso, setFechaIngreso] = useState<string>(
    new Date().toISOString().split('T')[0]
  );
  const [selectedSku, setSelectedSku] = useState<string>('');
  const [categoria, setCategoria] = useState<string>('');
  const [marca, setMarca] = useState<string>('');
  const [proveedor, setProveedor] = useState<string>('');
  const [emision, setEmision] = useState<TipoEmision>('FACTURADO');
  const [empresaFacturado, setEmpresaFacturado] = useState<EmpresaFacturacion>('CORPORACION M&P');
  const [producto, setProducto] = useState<string>('');
  const [cantidad, setCantidad] = useState<number>(1);
  const [precioCompra, setPrecioCompra] = useState<number>(0);
  const [serie, setSerie] = useState<string>('');
  const [imei1, setImei1] = useState<string>('');
  const [imei2, setImei2] = useState<string>('');
  const [estadoListaBlanca, setEstadoListaBlanca] = useState<EstadoListaBlanca>('REGISTRADO');
  const [observaciones, setObservaciones] = useState<string>('');
  const [overrideTipoControl, setOverrideTipoControl] = useState<TipoControlSerieImei | null>(null);
  const [formSubmitError, setFormSubmitError] = useState<string | null>(null);
  const [successFeedback, setSuccessFeedback] = useState<string | null>(null);
  const [isReconciling, setIsReconciling] = useState<boolean>(false);

  const handleReconciliarSalidas = async () => {
    setIsReconciling(true);
    try {
      const fixed = await reconciliarEstadosSalidas();
      if (fixed > 0) {
        setSuccessFeedback(`Se corrigieron y restablecieron ${fixed} unidad(es) que figuraban como salida sin despacho confirmado.`);
      } else {
        setSuccessFeedback('Todas las unidades en inventario están verificadas y sincronizadas.');
      }
      setTimeout(() => setSuccessFeedback(null), 5000);
    } catch (err: any) {
      setFormSubmitError('Error al sincronizar: ' + (err.message || ''));
    } finally {
      setIsReconciling(false);
    }
  };

  // Devolución Block States
  const [esDevolucion, setEsDevolucion] = useState<boolean>(false);
  const [selectedDevolucionId, setSelectedDevolucionId] = useState<string>('');
  const [condicionProducto, setCondicionProducto] = useState<EstadoCondicionProducto>('NUEVO');
  const [nroOrdenDevolucion, setNroOrdenDevolucion] = useState<string>('');

  // Active SKU object
  const currentSkuObj = useMemo(() => {
    const sel = (selectedSku || '').trim().toUpperCase();
    if (!sel) return undefined;
    return skus.find((s) => (s?.sku || '').trim().toUpperCase() === sel);
  }, [skus, selectedSku]);

  // Detected or configured tipo de control
  const activeTipoControl: TipoControlSerieImei = useMemo(() => {
    if (overrideTipoControl) return overrideTipoControl;
    return detectTipoControl(currentSkuObj, categoria, producto);
  }, [overrideTipoControl, currentSkuObj, categoria, producto]);

  // Helper to verify strictly if category is CELULARES
  const isStrictCelularCategory = (cat?: string) => {
    const normCat = (cat || '')
      .trim()
      .toUpperCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
    return normCat === 'CELULARES' || normCat === 'CELULAR';
  };

  // Determine strictly if the selected category is CELULARES (Lista Blanca is exclusive to CELULARES)
  const isCategoriaCelulares = useMemo(() => {
    return isStrictCelularCategory(categoria);
  }, [categoria]);

  // Real-time validation for Ingreso
  const validationResult = useMemo(() => {
    if (!selectedSku && !producto) {
      return { isValid: true, errorMessage: null, errorType: null };
    }
    return validateIngresoRealTime({
      sku: selectedSku,
      producto,
      categoria,
      serie,
      imei1,
      imei2,
      tipoControl: activeTipoControl,
      editingIngresoId: editingId || undefined,
      esDevolucion,
      devolucionId: selectedDevolucionId || undefined,
    });
  }, [
    selectedSku,
    producto,
    categoria,
    serie,
    imei1,
    imei2,
    activeTipoControl,
    editingId,
    esDevolucion,
    selectedDevolucionId,
    validateIngresoRealTime,
  ]);

  // Handle SKU change -> Auto fill details
  const handleSkuSelect = (skuCode: string) => {
    setSelectedSku(skuCode || '');
    const clean = (skuCode || '').trim().toUpperCase();
    if (!clean) return;
    const found = skus.find((s) => (s?.sku || '').trim().toUpperCase() === clean);
    if (found) {
      setProducto(found.producto || '');
      setCategoria(found.categoria || '');
      setMarca(found.marca || '');
      if (found.tipoControl) {
        setOverrideTipoControl(found.tipoControl);
      } else {
        setOverrideTipoControl(null);
      }
    }
  };

  // Handle selecting a registered devolución to auto-fill form
  const handleSelectDevolucion = (devId: string) => {
    setSelectedDevolucionId(devId);
    if (!devId) return;
    const dev = devoluciones.find((d) => d.id === devId);
    if (dev) {
      setEsDevolucion(true);
      const chosenSku = dev.skuErroneo || dev.sku;
      if (chosenSku) {
        handleSkuSelect(chosenSku);
      }
      const chosenProd = dev.productoErroneo || dev.modeloErroneo || dev.productoCorrecto;
      if (chosenProd) {
        setProducto(chosenProd);
      }
      if (dev.categoria) setCategoria(dev.categoria);
      if (dev.marca) setMarca(dev.marca);
      if (dev.proveedor) {
        setProveedor(dev.proveedor);
      } else if (dev.plataformaVenta && !proveedor) {
        setProveedor(dev.plataformaVenta);
      }
      if (dev.serie) setSerie(dev.serie);
      if (dev.imei1) setImei1(dev.imei1);
      if (dev.imei2) setImei2(dev.imei2);
      if (dev.estadoListaBlanca === 'REGISTRADO' || dev.estadoListaBlanca === 'LIBRE') {
        setEstadoListaBlanca(dev.estadoListaBlanca);
      }
      if (dev.precioCompra) setPrecioCompra(dev.precioCompra);
      if (dev.condicionProducto) setCondicionProducto(dev.condicionProducto);
      if (dev.nroOrden) setNroOrdenDevolucion(dev.nroOrden);
      setObservaciones(
        `Ingreso por Devolución - Orden ${dev.nroOrden || '-'} (${dev.plataformaVenta}) - Condición: ${dev.condicionProducto || 'NUEVO'}`
      );
    }
  };

  const resetForm = () => {
    setEditingId(null);
    setFechaIngreso(new Date().toISOString().split('T')[0]);
    setSelectedSku('');
    setCategoria('');
    setMarca('');
    setProveedor('');
    setEmision('FACTURADO');
    setEmpresaFacturado('CORPORACION M&P');
    setProducto('');
    setCantidad(1);
    setPrecioCompra(0);
    setSerie('');
    setImei1('');
    setImei2('');
    setEstadoListaBlanca('REGISTRADO');
    setObservaciones('');
    setOverrideTipoControl(null);
    setFormSubmitError(null);
    setEsDevolucion(false);
    setSelectedDevolucionId('');
    setCondicionProducto('NUEVO');
    setNroOrdenDevolucion('');
    setIsFormOpen(false);
  };

  const handleProveedorChange = (val: string) => {
    const cleanVal = (val || '').trim();
    const match = proveedores.find(
      (p) =>
        (p?.empresa || '').toLowerCase() === cleanVal.toLowerCase() ||
        `${p?.empresa || ''} (RUC: ${p?.rucDni || ''})`.toLowerCase() === cleanVal.toLowerCase() ||
        `${p?.empresa || ''} - RUC: ${p?.rucDni || ''}`.toLowerCase() === cleanVal.toLowerCase() ||
        (p?.rucDni && p.rucDni === cleanVal)
    );
    if (match) {
      setProveedor(match.empresa);
    } else {
      setProveedor(val);
    }
  };

  const handleEditClick = (item: IngresoItem) => {
    setEditingId(item.id);
    setFechaIngreso(item.fechaIngreso);
    setSelectedSku(item.sku);
    setCategoria(item.categoria);
    setMarca(item.marca);
    setProveedor(item.proveedor);
    setEmision(item.emision);
    if (item.empresaFacturado) {
      setEmpresaFacturado(item.empresaFacturado);
    }
    setProducto(item.producto);
    setCantidad(item.cantidad);
    setPrecioCompra(item.precioCompra);
    setSerie(item.serie);
    setImei1(item.imei1);
    setImei2(item.imei2);
    setEstadoListaBlanca(item.estadoListaBlanca === 'LIBRE' ? 'LIBRE' : 'REGISTRADO');
    setObservaciones(item.observaciones || '');
    setOverrideTipoControl(item.tipoControl || null);
    setEsDevolucion(!!item.esDevolucion || item.id.startsWith('ing-dev-'));
    setSelectedDevolucionId(item.devolucionId || '');
    setCondicionProducto(item.condicionProducto || 'NUEVO');
    setNroOrdenDevolucion(item.nroOrdenDevolucion || '');
    setFormSubmitError(null);
    setIsFormOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormSubmitError(null);
    if (!selectedSku || !producto || !proveedor) return;

    if (!validationResult.isValid) {
      setFormSubmitError(validationResult.errorMessage);
      return;
    }

    const payload = {
      fechaIngreso,
      sku: selectedSku,
      categoria,
      marca,
      proveedor,
      emision,
      empresaFacturado: emision === 'FACTURADO' ? empresaFacturado : '',
      producto,
      cantidad: Number(cantidad),
      precioCompra: Number(precioCompra),
      serie: (serie || '').trim(),
      imei1: (imei1 || '').trim(),
      imei2: (imei2 || '').trim(),
      tipoControl: activeTipoControl,
      estadoListaBlanca: isCategoriaCelulares ? estadoListaBlanca : undefined,
      esDevolucion,
      devolucionId: selectedDevolucionId || '',
      condicionProducto: esDevolucion ? condicionProducto : undefined,
      nroOrdenDevolucion: esDevolucion ? nroOrdenDevolucion : undefined,
      observaciones:
        observaciones ||
        (esDevolucion
          ? `Ingreso por Devolución (${condicionProducto}) - ${nroOrdenDevolucion ? `Orden #${nroOrdenDevolucion}` : ''}`
          : ''),
    };

    try {
      if (editingId) {
        await updateIngreso(editingId, payload);
        setSuccessFeedback('Registro de ingreso actualizado exitosamente.');
      } else {
        await addIngreso(payload);
        setSuccessFeedback(
          esDevolucion
            ? '✅ Ingreso por Devolución registrado exitosamente en el sistema de ingreso sin ningún problema. Stock disponible actualizado.'
            : '✅ Ingreso registrado exitosamente en el sistema.'
        );
      }
      resetForm();
      setTimeout(() => setSuccessFeedback(null), 5000);
    } catch (err: any) {
      setFormSubmitError(err.message || 'Error al procesar el ingreso.');
    }
  };

  const devolucionesCount = useMemo(() => {
    return ingresos.filter((i) => i.esDevolucion || (i.id || '').startsWith('ing-dev-')).length;
  }, [ingresos]);

  const deferredSearchQuery = useDeferredValue(searchQuery);

  const filteredIngresos = useMemo(() => {
    const q = (deferredSearchQuery || '').toLowerCase().trim();
    if (!q && filterTipo === 'TODOS') return ingresos;

    return ingresos.filter((item) => {
      const isDev = !!item.esDevolucion || (item.id || '').startsWith('ing-dev-');
      if (filterTipo === 'DEVOLUCIONES' && !isDev) return false;
      if (filterTipo === 'REGULARES' && isDev) return false;

      if (!q) return true;

      const unit = unitByIngresoMap.get(item.id);
      const isSalida = item.estadoUnidad === 'SALIDA' || unit?.estado === 'VENDIDO' || unit?.estado === 'SALIDA';

      const sku = (item.sku || '').toLowerCase();
      const prod = (item.producto || '').toLowerCase();
      const prov = (item.proveedor || '').toLowerCase();
      const ser = (item.serie || '').toLowerCase();
      const imei1 = (item.imei1 || '').toLowerCase();
      const imei2 = (item.imei2 || '').toLowerCase();
      const obs = (item.observaciones || '').toLowerCase();

      return (
        sku.includes(q) ||
        prod.includes(q) ||
        prov.includes(q) ||
        ser.includes(q) ||
        imei1.includes(q) ||
        imei2.includes(q) ||
        (isSalida && 'salida despachado vendido'.includes(q)) ||
        (!isSalida && 'en stock disponible activo'.includes(q)) ||
        obs.includes(q) ||
        (isDev && 'devolución devolucion garantia'.includes(q)) ||
        (item.estadoListaBlanca && (
          (item.estadoListaBlanca === 'REGISTRADO' && 'registrado lista blanca homologado'.includes(q)) ||
          (item.estadoListaBlanca === 'LIBRE' && 'libre no lista blanca'.includes(q))
        ))
      );
    });
  }, [ingresos, deferredSearchQuery, filterTipo, unitByIngresoMap]);

  return (
    <div className="space-y-6">
      {/* Header Bar */}
      <div className="bg-[#0d1527] p-5 rounded-2xl border border-[#1d293d] shadow-md flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <div className="flex items-center gap-2">
            <div className="p-2 bg-emerald-500/10 text-emerald-400 rounded-xl border border-emerald-500/20">
              <ArrowDownCircle className="w-5 h-5" />
            </div>
            <h2 className="text-lg font-bold text-white">Módulo de Ingresos</h2>
          </div>
          <p className="text-xs text-slate-400 mt-1">
            Registro y control de compras, proveedores e ingreso de productos por compras o devoluciones a inventario.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            id="reconcile-salidas-btn"
            type="button"
            onClick={handleReconciliarSalidas}
            disabled={isReconciling}
            className="px-3.5 py-2.5 bg-slate-800 hover:bg-slate-700 text-cyan-300 font-bold text-xs rounded-xl shadow-sm flex items-center gap-1.5 transition cursor-pointer border border-cyan-500/30"
            title="Verificar y corregir unidades que figuren como salida sin tener una salida real"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-cyan-400 ${isReconciling ? 'animate-spin' : ''}`} />
            <span>Corregir Disponibilidad</span>
          </button>

          <button
            id="open-bulk-ingreso-btn"
            type="button"
            onClick={() => setIsBulkModalOpen(true)}
            className="px-4 py-2.5 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-bold text-xs rounded-xl shadow-md flex items-center gap-2 transition cursor-pointer border border-emerald-400/30"
          >
            <FileSpreadsheet className="w-4 h-4 text-emerald-200" />
            Registro Masivo (Excel / Pistola)
          </button>

          <button
            id="toggle-ingreso-form-btn"
            type="button"
            onClick={() => {
              if (isFormOpen) {
                resetForm();
              } else {
                setIsFormOpen(true);
              }
            }}
            className="px-4 py-2.5 bg-slate-800 hover:bg-slate-700 text-white font-bold text-xs rounded-xl shadow-sm flex items-center gap-2 transition cursor-pointer border border-slate-700"
          >
            <Plus className="w-4 h-4 text-emerald-400" />
            {isFormOpen ? 'Cerrar Formulario' : 'Nuevo Ingreso Individual'}
          </button>
        </div>
      </div>

      {/* Global Success Notification Toast / Banner */}
      {successFeedback && (
        <div className="p-4 bg-emerald-500/15 border border-emerald-500/40 rounded-2xl flex items-center justify-between text-xs text-emerald-200 animate-fadeIn">
          <div className="flex items-center gap-2.5">
            <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
            <span className="font-semibold">{successFeedback}</span>
          </div>
          <button
            onClick={() => setSuccessFeedback(null)}
            className="text-emerald-400 hover:text-white font-bold text-xs cursor-pointer ml-3"
          >
            ✕
          </button>
        </div>
      )}

      {/* Form Collapsible */}
      {isFormOpen && (
        <form
          onSubmit={handleSubmit}
          className="bg-[#0d1527] p-6 rounded-2xl border border-[#1d293d] shadow-md space-y-5 animate-in fade-in zoom-in-95 duration-150 text-slate-200"
        >
          <div className="flex items-center justify-between border-b border-[#1d293d] pb-3">
            <h3 className="font-bold text-white text-sm flex items-center gap-2">
              <FileCheck className="w-4 h-4 text-emerald-400" />
              {editingId ? 'Editar Registro de Ingreso' : 'Formulario de Ingreso al Sistema'}
            </h3>
            <span className="text-xs font-semibold text-slate-400">
              Complete la información del modelo e identificación
            </span>
          </div>

          {/* Form Fields Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {/* FECHA DE INGRESO */}
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">
                FECHA DE INGRESO
              </label>
              <input
                id="ingreso-fecha-input"
                type="date"
                required
                value={fechaIngreso}
                onChange={(e) => setFechaIngreso(e.target.value)}
                className="w-full px-3 py-2 bg-[#0b1324] border border-slate-700/80 rounded-xl text-xs font-medium text-white focus:ring-2 focus:ring-emerald-500 outline-none"
              />
            </div>

            {/* SKU */}
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">
                SKU (SELECCIONAR O DIGITAR)
              </label>
              <input
                id="ingreso-sku-input"
                type="text"
                list="sku-datalist"
                required
                placeholder="Ej. R000027"
                value={selectedSku}
                onChange={(e) => handleSkuSelect(e.target.value)}
                className="w-full px-3 py-2 bg-[#0b1324] border border-slate-700/80 rounded-xl text-xs font-bold uppercase text-white placeholder-slate-500 focus:ring-2 focus:ring-emerald-500 outline-none"
              />
              <datalist id="sku-datalist">
                {skus.map((s) => (
                  <option key={s.id} value={s.sku}>
                    {s.producto} ({s.marca})
                  </option>
                ))}
              </datalist>
            </div>

            {/* CATEGORIA */}
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">
                CATEGORIA *
              </label>
              <input
                id="ingreso-categoria-input"
                type="text"
                list="categoria-datalist"
                required
                placeholder="Ej. CELULARES"
                value={categoria}
                onChange={(e) => setCategoria(e.target.value.toUpperCase())}
                className="w-full px-3 py-2 bg-[#0b1324] border border-slate-700/80 rounded-xl text-xs uppercase font-medium text-white placeholder-slate-500 focus:ring-2 focus:ring-emerald-500 outline-none"
              />
              <datalist id="categoria-datalist">
                {categorias.map((c) => (
                  <option key={c.id} value={c.nombre} />
                ))}
              </datalist>
            </div>

            {/* MARCA */}
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">MARCA</label>
              <input
                id="ingreso-marca-input"
                type="text"
                list="marca-datalist"
                required
                placeholder="Ej. OSTER"
                value={marca}
                onChange={(e) => setMarca(e.target.value.toUpperCase())}
                className="w-full px-3 py-2 bg-[#0b1324] border border-slate-700/80 rounded-xl text-xs uppercase font-medium text-white placeholder-slate-500 focus:ring-2 focus:ring-emerald-500 outline-none"
              />
              <datalist id="marca-datalist">
                {marcas.map((m) => (
                  <option key={m.id} value={m.nombre} />
                ))}
              </datalist>
            </div>

            {/* PROVEEDOR */}
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
                  <Building2 className="w-3.5 h-3.5 text-emerald-400" />
                  <span>PROVEEDOR *</span>
                </label>
                {proveedor && (
                  <span className="text-[10px] text-emerald-400 font-mono font-bold truncate max-w-[150px]" title={proveedor}>
                    {proveedor}
                  </span>
                )}
              </div>
              <input
                id="ingreso-proveedor-input"
                type="text"
                list="proveedores-datalist"
                required
                value={proveedor}
                onChange={(e) => handleProveedorChange(e.target.value)}
                placeholder="Escriba o seleccione un proveedor..."
                className="w-full px-3 py-2 bg-[#0b1324] border border-slate-700/80 rounded-xl text-xs font-medium text-white placeholder-slate-500 focus:ring-2 focus:ring-emerald-500 outline-none uppercase placeholder:normal-case transition"
                autoComplete="off"
              />
              <datalist id="proveedores-datalist">
                {proveedores.map((p) => (
                  <option key={p.id} value={p.empresa}>
                    {p.rucDni ? `RUC: ${p.rucDni}` : ''} {p.celular ? `• Cel: ${p.celular}` : ''}
                  </option>
                ))}
              </datalist>
            </div>

            {/* EMISION (FACTURADO / LIBRE) */}
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">
                EMISIÓN (TIPO)
              </label>
              <select
                id="ingreso-emision-select"
                required
                value={emision}
                onChange={(e) => setEmision(e.target.value as TipoEmision)}
                className="w-full px-3 py-2 bg-[#0b1324] border border-slate-700/80 rounded-xl text-xs font-bold text-white focus:ring-2 focus:ring-emerald-500 outline-none cursor-pointer"
              >
                <option value="FACTURADO">FACTURADO</option>
                <option value="LIBRE">LIBRE</option>
              </select>
            </div>

            {/* MARCAR COMO DEVOLUCIÓN (OPCIONAL) */}
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">
                ORIGEN / DEVOLUCIÓN
              </label>
              <label className="flex items-center gap-2 cursor-pointer bg-[#0b1324] px-3.5 py-2 rounded-xl border border-slate-700/80 hover:border-amber-500/50 transition h-[38px]">
                <input
                  id="ingreso-es-devolucion-checkbox"
                  type="checkbox"
                  checked={esDevolucion}
                  onChange={(e) => setEsDevolucion(e.target.checked)}
                  className="w-4 h-4 rounded text-amber-500 bg-slate-900 border-slate-700 focus:ring-amber-500 cursor-pointer"
                />
                <span className="text-xs font-semibold text-slate-300">¿Es Devolución?</span>
                {esDevolucion && (
                  <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/40 ml-auto">
                    Devolución
                  </span>
                )}
              </label>
            </div>

            {/* EMPRESA FACTURADA (IF FACTURADO) */}
            {emision === 'FACTURADO' && (
              <div>
                <label className="block text-xs font-semibold text-emerald-400 mb-1">
                  EMPRESA FACTURACIÓN
                </label>
                <select
                  id="ingreso-empresa-facturado-select"
                  required
                  value={empresaFacturado}
                  onChange={(e) => setEmpresaFacturado(e.target.value as EmpresaFacturacion)}
                  className="w-full px-3 py-2 bg-[#0b1324] border border-emerald-500/40 rounded-xl text-xs font-bold text-emerald-300 focus:ring-2 focus:ring-emerald-500 outline-none cursor-pointer"
                >
                  <option value="CORPORACION M&P">CORPORACION M&P</option>
                  <option value="NESSOUL">NESSOUL</option>
                  <option value="NESSA SHOP">NESSA SHOP</option>
                  <option value="KANGSAN SHOP">KANGSAN SHOP</option>
                </select>
              </div>
            )}

            {/* PRODUCTO / ITEM */}
            <div className={emision === 'FACTURADO' ? 'sm:col-span-1' : 'sm:col-span-2'}>
              <label className="block text-xs font-semibold text-slate-300 mb-1">
                PRODUCTO / ITEM
              </label>
              <input
                id="ingreso-producto-input"
                type="text"
                required
                placeholder="Nombre completo del producto"
                value={producto}
                onChange={(e) => setProducto(e.target.value)}
                className="w-full px-3 py-2 bg-[#0b1324] border border-slate-700/80 rounded-xl text-xs font-medium text-white placeholder-slate-500 focus:ring-2 focus:ring-emerald-500 outline-none"
              />
            </div>

            {/* CANTIDAD */}
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">CANTIDAD</label>
              <input
                id="ingreso-cantidad-input"
                type="number"
                min="1"
                required
                value={cantidad}
                onChange={(e) => setCantidad(parseInt(e.target.value) || 1)}
                className="w-full px-3 py-2 bg-[#0b1324] border border-slate-700/80 rounded-xl text-xs font-bold text-white focus:ring-2 focus:ring-emerald-500 outline-none"
              />
            </div>

            {/* PRECIO COMPRA */}
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">
                PRECIO COMPRA (S/)
              </label>
              <input
                id="ingreso-precio-compra-input"
                type="number"
                step="0.01"
                min="0"
                required
                value={precioCompra}
                onChange={(e) => setPrecioCompra(parseFloat(e.target.value) || 0)}
                className="w-full px-3 py-2 bg-[#0b1324] border border-slate-700/80 rounded-xl text-xs font-bold text-white focus:ring-2 focus:ring-emerald-500 outline-none"
              />
            </div>

            {/* TIPO DE CONTROL SERIE / IMEI */}
            <div className="sm:col-span-2 p-3 bg-[#0b1324] border border-slate-700/80 rounded-xl space-y-2">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  {activeTipoControl === 'IMEI_SERIE' ? (
                    <div className="p-1.5 bg-cyan-500/10 text-cyan-400 rounded-lg border border-cyan-500/30">
                      <Smartphone className="w-4 h-4" />
                    </div>
                  ) : activeTipoControl === 'SOLO_SERIE' ? (
                    <div className="p-1.5 bg-purple-500/10 text-purple-400 rounded-lg border border-purple-500/30">
                      <Tv className="w-4 h-4" />
                    </div>
                  ) : (
                    <div className="p-1.5 bg-slate-500/10 text-slate-400 rounded-lg border border-slate-500/30">
                      <Package className="w-4 h-4" />
                    </div>
                  )}
                  <div>
                    <span className="text-[11px] font-bold text-slate-200 uppercase tracking-wide">
                      Regla de Validación:{' '}
                      <span
                        className={
                          activeTipoControl === 'IMEI_SERIE'
                            ? 'text-cyan-400'
                            : activeTipoControl === 'SOLO_SERIE'
                            ? 'text-purple-400'
                            : 'text-slate-400'
                        }
                      >
                        {activeTipoControl === 'IMEI_SERIE'
                          ? 'CELULARES / TABLETS (Control por IMEI)'
                          : activeTipoControl === 'SOLO_SERIE'
                          ? 'EQUIPOS / ELECTRO (Control por Serie)'
                          : 'ACCESORIOS / ESTÁNDAR'}
                      </span>
                    </span>
                    <p className="text-[10px] text-slate-400">
                      {esDevolucion
                        ? 'En modo Devolución, el sistema autoriza el reingreso de series o IMEIs existentes sin bloqueo.'
                        : activeTipoControl === 'IMEI_SERIE'
                        ? 'El IMEI debe ser único en todo el sistema. La serie puede repetirse entre unidades del mismo modelo.'
                        : activeTipoControl === 'SOLO_SERIE'
                        ? 'La serie debe ser única en todo el sistema. No se permite repetir la misma serie.'
                        : 'No requiere serie ni IMEI para el control de inventario.'}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 self-end sm:self-auto">
                  <label className="text-[10px] text-slate-400 font-semibold">Cambiar tipo:</label>
                  <select
                    id="ingreso-tipo-control-override"
                    value={activeTipoControl}
                    onChange={(e) => setOverrideTipoControl(e.target.value as TipoControlSerieImei)}
                    className="px-2 py-1 bg-[#11192e] border border-slate-700 rounded-lg text-[11px] text-slate-200 font-bold focus:ring-1 focus:ring-emerald-500 outline-none cursor-pointer"
                  >
                    <option value="IMEI_SERIE">📱 IMEI Único + Serie</option>
                    <option value="SOLO_SERIE">📺 Solo Serie Única</option>
                    <option value="NINGUNO">📦 Estándar (Sin Serie)</option>
                  </select>
                </div>
              </div>
            </div>

            {/* BOTÓN REGISTRO LISTA BLANCA (EXCLUSIVO CATEGORÍA CELULARES) */}
            {isCategoriaCelulares && (
              <div className="sm:col-span-2 p-4 bg-gradient-to-r from-sky-950/40 via-[#0b1324] to-slate-900 border border-sky-500/40 rounded-2xl space-y-2.5">
                <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3.5">
                  <div className="flex items-start sm:items-center gap-3 min-w-0">
                    <div
                      className={`p-2.5 rounded-xl border shrink-0 ${
                        estadoListaBlanca === 'REGISTRADO'
                          ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/40 shadow-xs'
                          : 'bg-amber-500/20 text-amber-400 border-amber-500/40 shadow-xs'
                      }`}
                    >
                      <Smartphone className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-extrabold text-white uppercase tracking-wide">
                          ESTADO LISTA BLANCA (CELULARES) *
                        </span>
                        <span
                          className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full border whitespace-nowrap ${
                            estadoListaBlanca === 'REGISTRADO'
                              ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                              : 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                          }`}
                        >
                          {estadoListaBlanca === 'REGISTRADO'
                            ? 'REGISTRADO (LISTA BLANCA)'
                            : 'LIBRE (NO LISTA BLANCA)'}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-400 mt-1">
                        {estadoListaBlanca === 'REGISTRADO'
                          ? '✅ Equipo homologado y registrado en lista blanca.'
                          : '⚡ Equipo libre (que NO está en lista blanca).'}
                      </p>
                    </div>
                  </div>

                  {/* Botones de alternancia directa Registrado vs Libre */}
                  <div className="inline-flex p-1 bg-[#060b16] border border-slate-700/80 rounded-xl gap-1 shrink-0 self-start xl:self-center">
                    <button
                      type="button"
                      id="btn-ingreso-lista-blanca-registrado"
                      onClick={() => setEstadoListaBlanca('REGISTRADO')}
                      className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                        estadoListaBlanca === 'REGISTRADO'
                          ? 'bg-emerald-600 text-white shadow-md'
                          : 'text-slate-400 hover:text-white hover:bg-slate-800'
                      }`}
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      REGISTRADO
                    </button>
                    <button
                      type="button"
                      id="btn-ingreso-lista-blanca-libre"
                      onClick={() => setEstadoListaBlanca('LIBRE')}
                      className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                        estadoListaBlanca === 'LIBRE'
                          ? 'bg-amber-600 text-white shadow-md'
                          : 'text-slate-400 hover:text-white hover:bg-slate-800'
                      }`}
                    >
                      <AlertCircle className="w-3.5 h-3.5" />
                      LIBRE (NO LISTA BLANCA)
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* SERIE */}
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1 flex items-center justify-between">
                <span>SERIE</span>
                {esDevolucion && (
                  <span className="text-[10px] text-amber-400 font-bold">
                    (Reingreso Autorizado)
                  </span>
                )}
                {!esDevolucion && activeTipoControl === 'IMEI_SERIE' && (
                  <span className="text-[10px] text-cyan-400 font-normal">
                    (Repetible para mismo modelo)
                  </span>
                )}
                {!esDevolucion && activeTipoControl === 'SOLO_SERIE' && (
                  <span className="text-[10px] text-purple-400 font-normal">
                    (Obligatoria y Única)
                  </span>
                )}
              </label>
              <input
                id="ingreso-serie-input"
                type="text"
                placeholder={activeTipoControl === 'SOLO_SERIE' ? 'Serie única obligatoria' : 'Ej. MYP00727-NES'}
                value={serie}
                onChange={(e) => setSerie(e.target.value.toUpperCase())}
                className="w-full px-3 py-2 bg-[#0b1324] border border-slate-700/80 rounded-xl text-xs font-mono uppercase text-white placeholder-slate-500 focus:ring-2 focus:ring-emerald-500 outline-none"
              />
            </div>

            {/* IMEI 1 */}
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1 flex items-center justify-between">
                <span>IMEI 1</span>
                {esDevolucion ? (
                  <span className="text-[10px] text-amber-400 font-bold">(Reingreso Dev)</span>
                ) : (
                  activeTipoControl === 'IMEI_SERIE' && (
                    <span className="text-[10px] text-rose-400 font-bold">* ÚNICO GLOBAL</span>
                  )
                )}
              </label>
              <input
                id="ingreso-imei1-input"
                type="text"
                placeholder="15 dígitos único"
                value={imei1}
                onChange={(e) => setImei1(e.target.value)}
                className="w-full px-3 py-2 bg-[#0b1324] border border-slate-700/80 rounded-xl text-xs font-mono text-white placeholder-slate-500 focus:ring-2 focus:ring-emerald-500 outline-none"
              />
            </div>

            {/* IMEI 2 */}
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1 flex items-center justify-between">
                <span>IMEI 2 (Secundario)</span>
                {imei2 && !esDevolucion && (
                  <span className="text-[10px] text-rose-400 font-bold">* ÚNICO GLOBAL</span>
                )}
              </label>
              <input
                id="ingreso-imei2-input"
                type="text"
                placeholder="15 dígitos único (opcional)"
                value={imei2}
                onChange={(e) => setImei2(e.target.value)}
                className="w-full px-3 py-2 bg-[#0b1324] border border-slate-700/80 rounded-xl text-xs font-mono text-white placeholder-slate-500 focus:ring-2 focus:ring-emerald-500 outline-none"
              />
            </div>
          </div>

          {/* REAL-TIME VALIDATION BANNER */}
          {!validationResult.isValid && validationResult.errorMessage && (
            <div className="p-3.5 bg-rose-500/15 border border-rose-500/40 rounded-xl flex items-start gap-3 text-xs text-rose-200 animate-fadeIn">
              <ShieldAlert className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-extrabold text-rose-300 text-sm">
                  ERROR DE VALIDACIÓN DE INVENTARIO
                </p>
                <p className="leading-relaxed font-medium whitespace-pre-line">{validationResult.errorMessage}</p>
                {validationResult.isPreviouslySold && (
                  <p className="text-[11px] text-amber-300 font-semibold">
                    💡 Si se trata de un producto retornado, active la casilla &quot;¿Es Devolución?&quot; arriba para ingresar sin restricciones.
                  </p>
                )}
              </div>
            </div>
          )}

          {/* SUCCESS STATUS IF VALID AND HAS SERIE/IMEI */}
          {validationResult.isValid && (serie || imei1) && (
            <div className="p-2.5 bg-emerald-500/10 border border-emerald-500/30 rounded-xl flex items-center gap-2 text-xs text-emerald-300">
              <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>
                {esDevolucion ? (
                  <strong className="text-amber-300">
                    ✓ Identificación autorizada como Ingreso por Devolución sin bloqueos.
                  </strong>
                ) : activeTipoControl === 'IMEI_SERIE' ? (
                  'IMEI verificado como único en todo el inventario.'
                ) : (
                  'Serie verificada sin duplicados.'
                )}
              </span>
            </div>
          )}

          {/* SUBMIT ERROR IF OCCURRED */}
          {formSubmitError && (
            <div className="p-3 bg-red-500/20 border border-red-500/50 rounded-xl text-xs text-red-200 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
              <span>{formSubmitError}</span>
            </div>
          )}

          <div className="pt-2 flex justify-end gap-2 items-center">
            <button
              type="button"
              id="cancel-ingreso-form-btn"
              onClick={resetForm}
              className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 font-semibold text-xs rounded-xl transition cursor-pointer border border-slate-700"
            >
              Cancelar
            </button>
            <button
              type="submit"
              id="submit-ingreso-form-btn"
              disabled={!validationResult.isValid}
              title={
                !validationResult.isValid
                  ? validationResult.errorMessage || 'Corrija los errores para continuar'
                  : ''
              }
              className={`px-6 py-2.5 font-bold text-xs rounded-xl shadow-md transition cursor-pointer flex items-center gap-2 ${
                !validationResult.isValid
                  ? 'bg-slate-700 text-slate-400 cursor-not-allowed opacity-60'
                  : esDevolucion
                  ? 'bg-amber-600 hover:bg-amber-500 text-white shadow-amber-600/30'
                  : 'bg-emerald-600 hover:bg-emerald-500 text-white'
              }`}
            >
              {esDevolucion ? (
                <>
                  <RotateCcw className="w-4 h-4" />
                  {editingId ? 'Guardar Cambios de Devolución' : 'Ingresar al Sistema (Devolución)'}
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-4 h-4" />
                  {editingId ? 'Guardar Cambios' : 'Registrar Ingreso'}
                </>
              )}
            </button>
          </div>
        </form>
      )}

      {/* Ingresos Table */}
      <div className="bg-[#0d1527] rounded-2xl border border-[#1d293d] shadow-md overflow-hidden">
        <div className="p-4 border-b border-[#1d293d] bg-[#11192e] flex flex-col md:flex-row gap-3 items-center justify-between">
          <div className="flex items-center gap-3 flex-wrap">
            <p className="text-xs font-bold text-slate-300">Histórico de Ingresos Registrados</p>
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-black bg-amber-500/15 text-amber-300 border border-amber-500/40">
              <RotateCcw className="w-3.5 h-3.5 text-amber-400" />
              Devoluciones: {devolucionesCount}
            </span>
            <div className="flex items-center gap-1 bg-[#090f1e] p-0.5 rounded-xl border border-slate-700/80">
              <button
                type="button"
                onClick={() => setFilterTipo('TODOS')}
                className={`px-2.5 py-1 rounded-lg text-[10px] font-bold transition cursor-pointer ${
                  filterTipo === 'TODOS'
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                Todos ({ingresos.length})
              </button>
              <button
                type="button"
                onClick={() => setFilterTipo('DEVOLUCIONES')}
                className={`px-2.5 py-1 rounded-lg text-[10px] font-bold transition cursor-pointer flex items-center gap-1 ${
                  filterTipo === 'DEVOLUCIONES'
                    ? 'bg-amber-600 text-white shadow-xs'
                    : 'text-amber-400/80 hover:text-amber-300'
                }`}
              >
                <RotateCcw className="w-2.5 h-2.5" />
                Solo Devolución ({devolucionesCount})
              </button>
            </div>
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              id="search-ingresos-input"
              type="text"
              placeholder="Buscar por SKU, producto, serie, imei..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-3 py-1.5 bg-[#0b1324] border border-slate-700/80 rounded-xl text-xs font-medium text-white placeholder-slate-500 focus:ring-2 focus:ring-emerald-500 outline-none"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs text-slate-200">
            <thead className="bg-[#11192e] uppercase text-[11px] font-bold text-slate-300 tracking-wider border-b border-[#1d293d]">
              <tr>
                <th className="px-3.5 py-3 font-bold">Fecha</th>
                <th className="px-3.5 py-3 font-bold">SKU</th>
                <th className="px-3.5 py-3 font-bold">Categoría / Marca</th>
                <th className="px-3.5 py-3 font-bold">Proveedor / Emisión</th>
                <th className="px-3.5 py-3 font-bold text-center">Devolución</th>
                <th className="px-3.5 py-3 font-bold">Producto / Item</th>
                <th className="px-3.5 py-3 font-bold text-center">Cant.</th>
                <th className="px-3.5 py-3 font-bold text-right">P. Compra</th>
                <th className="px-3.5 py-3 font-bold">Serie / IMEIs</th>
                <th className="px-3.5 py-3 font-bold text-center">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1d293d]">
              {filteredIngresos.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-4 py-8 text-center text-slate-400 text-xs">
                    No hay ingresos registrados en el sistema.
                  </td>
                </tr>
              ) : (
                filteredIngresos
                  .slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage)
                  .map((item) => {
                    const unit = unitByIngresoMap.get(item.id);
                    const isSalida = unit ? (unit.estado === 'VENDIDO' || unit.estado === 'SALIDA') : false;

                    return (
                      <tr
                        key={item.id}
                        className={`hover:bg-[#11192e]/60 transition-colors ${
                          isSalida ? 'bg-[#0f1422]/50 opacity-90' : ''
                        }`}
                      >
                        <td className="px-3.5 py-3 whitespace-nowrap font-medium text-slate-400">
                          {item.fechaIngreso}
                        </td>
                        <td className="px-3.5 py-3 whitespace-nowrap font-mono font-bold text-emerald-300">
                          <span className="bg-emerald-500/10 text-emerald-300 px-2 py-0.5 rounded border border-emerald-500/20">
                            {item.sku}
                          </span>
                        </td>
                        <td className="px-3.5 py-3 whitespace-nowrap">
                          <div className="font-semibold text-slate-200 leading-tight">
                            {item.categoria}
                          </div>
                          <div className="text-[11px] font-medium text-slate-400 leading-tight mt-0.5">
                            {item.marca}
                          </div>
                        </td>
                        <td className="px-3.5 py-3 whitespace-nowrap">
                          <div className="font-medium text-slate-300 leading-tight">
                            {item.proveedor}
                          </div>
                          <div className="mt-1">
                            {item.esDevolucion ? (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/20 text-amber-300 border border-amber-500/40 inline-flex items-center gap-1">
                                <RotateCcw className="w-2.5 h-2.5" />
                                DEV {item.condicionProducto ? `(${item.condicionProducto})` : ''}
                              </span>
                            ) : (
                              <span
                                className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold inline-block ${
                                  item.emision === 'FACTURADO'
                                    ? 'bg-blue-500/10 text-blue-300 border border-blue-500/20'
                                    : 'bg-cyan-500/10 text-cyan-300 border border-cyan-500/30'
                                }`}
                              >
                                {item.emision}
                                {item.empresaFacturado && ` - ${item.empresaFacturado}`}
                              </span>
                            )}
                          </div>
                        </td>
                        {/* CERTIFICACIÓN DEVOLUCIÓN */}
                        <td className="px-3.5 py-3 text-center whitespace-nowrap">
                          {item.esDevolucion || item.id.startsWith('ing-dev-') ? (
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-[10px] font-black bg-amber-500/20 text-amber-300 border border-amber-500/50 shadow-xs">
                              <CheckCircle2 className="w-3.5 h-3.5 text-amber-400" />
                              <span>DEVOLUCIÓN</span>
                              {item.condicionProducto && (
                                <span className="text-[9px] text-amber-400/90 font-mono">[{item.condicionProducto}]</span>
                              )}
                            </span>
                          ) : (
                            <span className="text-[11px] text-slate-500 font-medium">Regular</span>
                          )}
                        </td>
                        <td className="px-3.5 py-3 max-w-xs truncate font-medium text-white">
                          <div className="flex items-center gap-1.5">
                            {item.esDevolucion && (
                              <span className="text-[10px] text-amber-400 font-bold">[DEVOLUCIÓN]</span>
                            )}
                            <span>{item.producto}</span>
                          </div>
                        </td>
                        <td className="px-3.5 py-3 text-center font-extrabold text-emerald-400 whitespace-nowrap">
                          +{item.cantidad}
                        </td>
                        <td className="px-3.5 py-3 text-right font-extrabold text-white whitespace-nowrap">
                          S/ {item.precioCompra.toFixed(2)}
                        </td>
                        <td className="px-3.5 py-3 font-mono text-[10px] whitespace-nowrap">
                          {item.imei1 && item.imei1 !== 'N/A' ? (
                            <div className="space-y-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-cyan-500/10 text-cyan-300 border border-cyan-500/20 rounded text-[9px] font-bold">
                                  <Smartphone className="w-2.5 h-2.5" /> IMEI: {item.imei1}
                                </span>
                                {isSalida ? (
                                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-black uppercase bg-rose-500/20 text-rose-300 border border-rose-500/40">
                                    🔴 SALIDA / YA DESPACHADO
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-black uppercase bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
                                    🟢 EN STOCK (DISPONIBLE)
                                  </span>
                                )}
                              </div>
                              {item.serie && item.serie !== 'N/A' && (
                                <div className="text-slate-400 pl-0.5">Serie: {item.serie}</div>
                              )}
                              {isStrictCelularCategory(item.categoria) &&
                                (item.estadoListaBlanca === 'REGISTRADO' ||
                                  item.estadoListaBlanca === 'LIBRE') && (
                                <div className="pt-0.5">
                                  <span
                                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-black uppercase ${
                                      item.estadoListaBlanca === 'REGISTRADO'
                                        ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                                        : 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                                    }`}
                                  >
                                    {item.estadoListaBlanca === 'REGISTRADO' ? '✓ Lista Blanca' : '⚡ Libre'}
                                  </span>
                                </div>
                              )}
                            </div>
                          ) : item.serie && item.serie !== 'N/A' ? (
                            <div className="space-y-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-purple-500/10 text-purple-300 border border-purple-500/20 rounded text-[9px] font-bold">
                                  <Tv className="w-2.5 h-2.5" /> S: {item.serie}
                                </span>
                                {isSalida ? (
                                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-black uppercase bg-rose-500/20 text-rose-300 border border-rose-500/40">
                                    🔴 SALIDA / YA DESPACHADO
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-black uppercase bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
                                    🟢 EN STOCK (DISPONIBLE)
                                  </span>
                                )}
                              </div>
                              {isStrictCelularCategory(item.categoria) &&
                                (item.estadoListaBlanca === 'REGISTRADO' ||
                                  item.estadoListaBlanca === 'LIBRE') && (
                                <div className="pt-0.5">
                                  <span
                                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-black uppercase ${
                                      item.estadoListaBlanca === 'REGISTRADO'
                                        ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                                        : 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                                    }`}
                                  >
                                    {item.estadoListaBlanca === 'REGISTRADO' ? '✓ Lista Blanca' : '⚡ Libre'}
                                  </span>
                                </div>
                              )}
                            </div>
                          ) : (
                            <div className="space-y-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-slate-500">Sin Serie / IMEI</span>
                                {isSalida ? (
                                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-black uppercase bg-rose-500/20 text-rose-300 border border-rose-500/40">
                                    🔴 SALIDA
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-black uppercase bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
                                    🟢 EN STOCK
                                  </span>
                                )}
                              </div>
                              {isStrictCelularCategory(item.categoria) &&
                                (item.estadoListaBlanca === 'REGISTRADO' ||
                                  item.estadoListaBlanca === 'LIBRE') && (
                                <div className="pt-0.5">
                                  <span
                                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-black uppercase ${
                                      item.estadoListaBlanca === 'REGISTRADO'
                                        ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                                        : 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                                    }`}
                                  >
                                    {item.estadoListaBlanca === 'REGISTRADO' ? '✓ Lista Blanca' : '⚡ Libre'}
                                  </span>
                                </div>
                              )}
                            </div>
                          )}
                        </td>

                    {/* Acciones */}
                    <td className="px-3.5 py-3 text-center whitespace-nowrap">
                      <div className="flex items-center justify-center gap-1">
                        <button
                          id={`edit-ingreso-btn-${item.id}`}
                          onClick={() => handleEditClick(item)}
                          className="p-1.5 text-amber-400 hover:bg-amber-500/10 rounded-lg transition-colors cursor-pointer"
                          title="Editar Ingreso"
                        >
                          <Edit className="w-3.5 h-3.5" />
                        </button>
                        <button
                          id={`delete-ingreso-btn-${item.id}`}
                          onClick={() => setDeleteTarget(item)}
                          className="p-1.5 text-rose-400 hover:bg-rose-500/10 rounded-lg transition-colors cursor-pointer"
                          title="Eliminar Ingreso"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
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
        {filteredIngresos.length > 0 && (
          <div className="px-4 pb-2 border-t border-[#1d293d] bg-[#11192e]/40">
            <Pagination
              currentPage={currentPage}
              totalItems={filteredIngresos.length}
              itemsPerPage={itemsPerPage}
              onPageChange={setCurrentPage}
              onItemsPerPageChange={setItemsPerPage}
              labelEntries="ingresos"
              hasMoreFromServer={paginationState.ingresos.hasMore}
              isLoadingMore={paginationState.ingresos.isLoadingMore}
              onLoadMore={loadMoreIngresos}
              serverTotalCount={collectionCounts.ingresos}
            />
          </div>
        )}
      </div>

      <ConfirmDeleteModal
        isOpen={!!deleteTarget}
        title="Eliminar Ingreso de Stock"
        message={`¿Está seguro de eliminar el registro de ingreso para "${deleteTarget?.producto}" (SKU: ${deleteTarget?.sku})? Se recalculará el stock disponible.`}
        onConfirm={() => {
          if (deleteTarget) {
            deleteIngreso(deleteTarget.id);
            setDeleteTarget(null);
          }
        }}
        onClose={() => setDeleteTarget(null)}
      />

      <BulkIngresosModal
        isOpen={isBulkModalOpen}
        onClose={() => setIsBulkModalOpen(false)}
        onSuccess={(count) => {
          setSuccessFeedback(`✅ Se registraron exitosamente ${count} producto(s) en almacén.`);
          setTimeout(() => setSuccessFeedback(null), 6000);
        }}
      />
    </div>
  );
};
