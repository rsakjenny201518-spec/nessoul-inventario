import React, { useState, useEffect, useMemo, useDeferredValue } from 'react';
import * as XLSX from 'xlsx';
import { useInventory } from '../context/InventoryContext';
import { SalidaItem, EmpresaFacturacion, TipoVentaSalida, UnidadInventario } from '../types';
import {
  detectTipoControlSalida,
  isStrictCelularCategoria,
  resolveRealCategoria,
  cleanSerialCode,
  matchImei,
  canonicalCode,
} from '../utils/serieImeiValidation';
import { ConfirmDeleteModal } from './ConfirmDeleteModal';
import { BulkSalidasModal } from './BulkSalidasModal';
import { Pagination } from './Pagination';
import {
  Plus,
  Edit,
  Trash2,
  ArrowUpCircle,
  Search,
  ShoppingBag,
  AlertTriangle,
  CheckCircle2,
  Smartphone,
  Tv,
  Package,
  ShieldCheck,
  ShieldAlert,
  Layers,
  Boxes,
  FileSpreadsheet,
  Barcode,
  Download,
  Filter,
  X,
  Calendar,
  User,
  Tag,
  RefreshCw,
} from 'lucide-react';

export const SalidasModule: React.FC = () => {
  const {
    salidas,
    skus,
    ingresos,
    inventoryUnits,
    categorias,
    marcas,
    addSalida,
    updateSalida,
    deleteSalida,
    getCalculatedStock,
    validateSalidaRealTime,
    getAvailableUnits,
    reconciliarEstadosSalidas,
    currentUser,
    paginationState,
    collectionCounts,
    loadMoreSalidas,
  } = useInventory();

  const isAdmin = currentUser?.role === 'Administrador';

  // Filter States
  const [searchQuery, setSearchQuery] = useState('');
  const [filterPlataforma, setFilterPlataforma] = useState('TODAS');
  const [filterTipoVenta, setFilterTipoVenta] = useState('TODOS');
  const [filterCategoria, setFilterCategoria] = useState('TODAS');
  const [filterFecha, setFilterFecha] = useState('');
  const [filterUsuario, setFilterUsuario] = useState('TODOS');

  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(10);
  const [exportNotice, setExportNotice] = useState<string | null>(null);

  useEffect(() => {
    setCurrentPage(1);
  }, [
    searchQuery,
    filterPlataforma,
    filterTipoVenta,
    filterCategoria,
    filterFecha,
    filterUsuario,
    itemsPerPage,
  ]);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<SalidaItem | null>(null);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [isBulkModalOpen, setIsBulkModalOpen] = useState(false);
  const [bulkSuccessNotice, setBulkSuccessNotice] = useState<string | null>(null);
  const [salidaSuccessNotice, setSalidaSuccessNotice] = useState<string | null>(null);
  const [formSubmitError, setFormSubmitError] = useState<string | null>(null);
  const [isReconciling, setIsReconciling] = useState(false);

  const handleReconcileHistorical = async () => {
    setIsReconciling(true);
    try {
      const fixedCount = await reconciliarEstadosSalidas();
      if (fixedCount > 0) {
        setSalidaSuccessNotice(
          `✅ Conciliación exitosa: Se sincronizaron coherentemente ${fixedCount} productos de inventario en todas las categorías con sus movimientos reales de ingresos, devoluciones y salidas.`
        );
      } else {
        setSalidaSuccessNotice(
          '✅ Auditoría de inventario: Todos los productos en todas las categorías están 100% verificados y coherentes con sus salidas y devoluciones.'
        );
      }
      setTimeout(() => setSalidaSuccessNotice(null), 8000);
    } catch (e: any) {
      setFormSubmitError('Error al conciliar inventario: ' + (e.message || 'Desconocido'));
    } finally {
      setIsReconciling(false);
    }
  };

  // Form State
  const [fechaSalida, setFechaSalida] = useState<string>(
    new Date().toISOString().split('T')[0]
  );
  const [selectedSku, setSelectedSku] = useState<string>('');
  const [marca, setMarca] = useState<string>('');
  const [plataformaVenta, setPlataformaVenta] = useState<string>('Saga Falabella');
  const [documentoOc, setDocumentoOc] = useState<string>('');
  const [tipoVenta, setTipoVenta] = useState<TipoVentaSalida>('FACTURADO');
  const [empresaFacturacion, setEmpresaFacturacion] = useState<EmpresaFacturacion>('CORPORACION M&P');
  const [categoria, setCategoria] = useState<string>('');
  const [producto, setProducto] = useState<string>('');
  const [precioVenta, setPrecioVenta] = useState<number>(0);
  const [precioCompra, setPrecioCompra] = useState<number>(0);
  const [imei1, setImei1] = useState<string>('');
  const [imei2, setImei2] = useState<string>('');
  const [serie, setSerie] = useState<string>('');
  const [cantidad, setCantidad] = useState<number>(1);
  const [selectedIngresoId, setSelectedIngresoId] = useState<string>('');
  const [selectedUnidadId, setSelectedUnidadId] = useState<string>('');

  // Active SKU object
  const currentSkuObj = useMemo(() => {
    return skus.find((s) => s.sku.trim().toUpperCase() === selectedSku.trim().toUpperCase());
  }, [skus, selectedSku]);

  // Real category registered in inventory for this product
  const realCategoria = useMemo(() => {
    return resolveRealCategoria(currentSkuObj, categoria, ingresos, selectedSku);
  }, [currentSkuObj, categoria, ingresos, selectedSku]);

  // Strictly check if category is CELULARES (IMEI required ONLY for CELULARES)
  const isSalidaCelular = useMemo(() => {
    return isStrictCelularCategoria(realCategoria);
  }, [realCategoria]);

  // Detected control type specifically for Salidas
  const activeTipoControl = useMemo(() => {
    return detectTipoControlSalida(currentSkuObj, realCategoria, producto, ingresos);
  }, [currentSkuObj, realCategoria, producto, ingresos]);

  // Physical units currently DISPONIBLE for the selected SKU
  const availableUnitsForSku = useMemo(() => {
    if (!selectedSku) return [];
    return getAvailableUnits(selectedSku);
  }, [selectedSku, getAvailableUnits]);

  // Mathematical stock available for selected SKU
  const currentSkuStock = useMemo(() => {
    if (!selectedSku) return 0;
    return getCalculatedStock(selectedSku);
  }, [selectedSku, getCalculatedStock]);

  // Real-time validation for Salida
  const validationResult = useMemo(() => {
    if (!selectedSku && !producto) {
      return { isValid: true, errorMessage: null, errorType: null };
    }
    return validateSalidaRealTime({
      sku: selectedSku,
      producto,
      categoria: realCategoria,
      serie,
      imei1: isSalidaCelular ? imei1 : '',
      imei2: isSalidaCelular ? imei2 : '',
      cantidad: isSalidaCelular ? 1 : Math.max(1, Number(cantidad) || 1),
      ingresoId: selectedIngresoId || undefined,
      editingSalidaId: editingId || undefined,
    });
  }, [
    selectedSku,
    producto,
    realCategoria,
    isSalidaCelular,
    serie,
    imei1,
    imei2,
    cantidad,
    selectedIngresoId,
    editingId,
    validateSalidaRealTime,
  ]);

  // Select an available unit quickly
  const handleSelectAvailableUnit = (unit: UnidadInventario) => {
    setSelectedIngresoId(unit.ingresoId || '');
    setSelectedUnidadId(unit.id || '');
    setSerie(unit.serie || '');
    const unitSkuObj = skus.find(
      (s) => (s.sku || '').trim().toUpperCase() === (unit.sku || '').trim().toUpperCase()
    );
    const unitIsCelular = isStrictCelularCategoria(
      resolveRealCategoria(unitSkuObj || currentSkuObj, unit.categoria || categoria, ingresos, unit.sku)
    );
    if (unitIsCelular) {
      setImei1(unit.imei1 || '');
      setImei2(unit.imei2 || '');
    } else {
      setImei1('');
      setImei2('');
    }
    if (unit.precioCompra > 0) {
      setPrecioCompra(unit.precioCompra);
    }
  };

  const handleSkuSelect = (skuCode: string) => {
    setSelectedSku(skuCode || '');
    setSelectedIngresoId('');
    setSelectedUnidadId('');
    const skuUpper = (skuCode || '').trim().toUpperCase();
    if (!skuUpper) return;
    const found = skus.find((s) => (s?.sku || '').trim().toUpperCase() === skuUpper);
    if (found) {
      setProducto(found.producto || '');
      setCategoria(found.categoria || '');
      setMarca(found.marca || '');
      setPrecioVenta(found.precioVenta || 0);

      const foundIsCelular = isStrictCelularCategoria(found.categoria);
      if (foundIsCelular) {
        setCantidad(1);
      } else {
        setImei1('');
        setImei2('');
        setSerie('');
      }

      // Look up available units for this SKU
      const units = getAvailableUnits(skuUpper);
      if (units.length > 0) {
        setPrecioCompra(units[0].precioCompra || 0);
        // Only auto-select specific unit with IMEI if it's CELULARES and 1 unit available
        if (foundIsCelular && units.length === 1) {
          handleSelectAvailableUnit(units[0]);
        }
      } else {
        const lastIng = ingresos.find((ing) => (ing?.sku || '').trim().toUpperCase() === skuUpper);
        if (lastIng && (lastIng.precioCompra || 0) > 0) {
          setPrecioCompra(lastIng.precioCompra);
        }
      }
    }
  };

  const handleSerieChange = (val: string) => {
    const clean = val.toUpperCase().trim();
    setSerie(val);
    if (!clean) return;

    // 1. First try to match within available units for this SKU
    const matched = availableUnitsForSku.find(
      (u) => canonicalCode(u.serie) === canonicalCode(clean)
    );
    if (matched) {
      handleSelectAvailableUnit(matched);
      return;
    }

    // 2. If not matched, search across all warehouse available units
    const globalUnit = inventoryUnits.find(
      (u) =>
        u.estado === 'DISPONIBLE' &&
        (canonicalCode(u.serie) === canonicalCode(clean) ||
          (isSalidaCelular && (matchImei(u.imei1, clean) || matchImei(u.imei2, clean))))
    );
    if (globalUnit) {
      handleSkuSelect(globalUnit.sku);
      handleSelectAvailableUnit(globalUnit);
    }
  };

  const handleImei1Change = (val: string) => {
    setImei1(val);
    const clean = val.trim();
    if (!clean) return;

    // 1. First try to match in available units for currently selected SKU
    const matched = availableUnitsForSku.find(
      (u) => matchImei(u.imei1, clean) || matchImei(u.imei2, clean)
    );
    if (matched) {
      handleSelectAvailableUnit(matched);
      return;
    }

    // 2. If not found in current SKU or no SKU selected yet, search globally across all warehouse units
    const globalUnit = inventoryUnits.find(
      (u) =>
        u.estado === 'DISPONIBLE' &&
        (matchImei(u.imei1, clean) || matchImei(u.imei2, clean))
    );
    if (globalUnit) {
      handleSkuSelect(globalUnit.sku);
      handleSelectAvailableUnit(globalUnit);
    }
  };

  const handleImei2Change = (val: string) => {
    setImei2(val);
  };

  const resetForm = () => {
    setEditingId(null);
    setSelectedIngresoId('');
    setSelectedUnidadId('');
    setFechaSalida(new Date().toISOString().split('T')[0]);
    setSelectedSku('');
    setMarca('');
    setPlataformaVenta('Saga Falabella');
    setDocumentoOc('');
    setTipoVenta('FACTURADO');
    setEmpresaFacturacion('CORPORACION M&P');
    setCategoria('');
    setProducto('');
    setPrecioVenta(0);
    setPrecioCompra(0);
    setImei1('');
    setImei2('');
    setSerie('');
    setCantidad(1);
    setFormSubmitError(null);
    setIsFormOpen(false);
  };

  const handleEditClick = (item: SalidaItem) => {
    setEditingId(item.id);
    setSelectedIngresoId(item.ingresoId || '');
    setSelectedUnidadId(item.unidadId || '');
    setFechaSalida(item.fechaSalida);
    setSelectedSku(item.sku);
    setMarca(item.marca);
    setPlataformaVenta(item.plataformaVenta);
    setDocumentoOc(item.documentoOc);
    setTipoVenta(item.tipoVenta);
    setEmpresaFacturacion(item.empresaFacturacion);
    setCategoria(item.categoria);
    setProducto(item.producto);
    setPrecioVenta(item.precioVenta);
    setPrecioCompra(item.precioCompra);
    setImei1(item.imei1 || '');
    setImei2(item.imei2 || '');
    setSerie(item.serie || '');
    setCantidad(item.cantidad || 1);
    setFormSubmitError(null);
    setIsFormOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormSubmitError(null);

    if (!selectedSku) {
      setFormSubmitError('Por favor seleccione el producto o SKU a despachar.');
      return;
    }
    if (!producto) {
      setFormSubmitError('Debe ingresar o seleccionar la descripción del producto.');
      return;
    }
    if (!documentoOc.trim()) {
      setFormSubmitError('El campo Documento / Orden de Compra (OC) es obligatorio para registrar la salida.');
      return;
    }

    if (!validationResult.isValid) {
      setFormSubmitError(validationResult.errorMessage);
      return;
    }

    const finalCantidad = isSalidaCelular ? 1 : Math.max(1, Number(cantidad) || 1);

    const existingEditingRecord = editingId ? salidas.find((s) => s.id === editingId) : undefined;

    const payload = {
      fechaSalida,
      sku: selectedSku,
      marca,
      plataformaVenta,
      documentoOc: (documentoOc || '').trim(),
      tipoVenta,
      empresaFacturacion,
      categoria: realCategoria || categoria,
      producto,
      precioVenta: Number(precioVenta),
      precioCompra: Number(precioCompra),
      imei1: isSalidaCelular ? (imei1 || '').trim() : (editingId ? (imei1 || '').trim() : ''),
      imei2: isSalidaCelular ? (imei2 || '').trim() : (editingId ? (imei2 || '').trim() : ''),
      serie: (serie || '').trim(),
      cantidad: finalCantidad,
      cliente: existingEditingRecord?.cliente || plataformaVenta || 'Consumidor Final',
      observaciones: existingEditingRecord?.observaciones,
      despachoLoteId: existingEditingRecord?.despachoLoteId,
      despachoGrupoId: existingEditingRecord?.despachoGrupoId,
      despachoGrupoNombre: existingEditingRecord?.despachoGrupoNombre,
      usuario: currentUser?.nombre || currentUser?.email || 'Administrador',
      ingresoId: selectedIngresoId || undefined,
      unidadId: selectedUnidadId || undefined,
    };

    try {
      if (editingId) {
        await updateSalida(editingId, payload);
        setSalidaSuccessNotice('Salida de inventario actualizada exitosamente.');
      } else {
        await addSalida(payload);
        const identInfo = imei1.trim() ? ` (IMEI: ${imei1.trim()})` : serie.trim() ? ` (Serie: ${serie.trim()})` : '';
        setSalidaSuccessNotice(
          `¡Salida registrada exitosamente! El equipo ${producto}${identInfo} pasó a estado VENDIDO / SALIDA y se descontó del stock disponible.`
        );
      }
      setTimeout(() => setSalidaSuccessNotice(null), 7000);
      resetForm();
    } catch (err: any) {
      setFormSubmitError(err.message || 'Error al procesar la salida en el sistema.');
    }
  };

  // Distinct options for filters
  const uniquePlataformas = useMemo(() => {
    const set = new Set<string>();
    // Default common platforms
    ['Saga Falabella', 'Ripley', 'Mercado Libre', 'VENTA DIRECTA', 'Tottus', 'Linio / Falabella'].forEach((p) =>
      set.add(p)
    );
    salidas.forEach((s) => {
      if (s.plataformaVenta && s.plataformaVenta.trim()) {
        set.add(s.plataformaVenta.trim());
      }
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [salidas]);

  const uniqueCategorias = useMemo(() => {
    const set = new Set<string>();
    categorias.forEach((c) => {
      if (c.nombre && c.nombre.trim()) set.add(c.nombre.trim());
    });
    salidas.forEach((s) => {
      if (s.categoria && s.categoria.trim()) set.add(s.categoria.trim());
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [categorias, salidas]);

  const uniqueUsuarios = useMemo(() => {
    const set = new Set<string>();
    salidas.forEach((s) => {
      if (s.usuario && s.usuario.trim()) set.add(s.usuario.trim());
      if (s.vendedor && s.vendedor.trim()) set.add(s.vendedor.trim());
    });
    if (currentUser?.nombre) set.add(currentUser.nombre);
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [salidas, currentUser]);

  const hasActiveFilters =
    Boolean(searchQuery.trim()) ||
    filterPlataforma !== 'TODAS' ||
    filterTipoVenta !== 'TODOS' ||
    filterCategoria !== 'TODAS' ||
    Boolean(filterFecha) ||
    filterUsuario !== 'TODOS';

  const clearFilters = () => {
    setSearchQuery('');
    setFilterPlataforma('TODAS');
    setFilterTipoVenta('TODOS');
    setFilterCategoria('TODAS');
    setFilterFecha('');
    setFilterUsuario('TODOS');
  };

  const deferredSearchQuery = useDeferredValue(searchQuery);

  const filteredSalidas = useMemo(() => {
    const q = deferredSearchQuery.toLowerCase().trim();
    const words = q ? q.split(/\s+/).filter(Boolean) : [];
    const targetPlat = filterPlataforma !== 'TODAS' ? filterPlataforma.trim().toLowerCase() : '';
    const targetTipo = filterTipoVenta !== 'TODOS' ? filterTipoVenta.trim().toUpperCase() : '';
    const targetCat = filterCategoria !== 'TODAS' ? filterCategoria.trim().toLowerCase() : '';
    const targetFecha = filterFecha ? filterFecha.trim() : '';
    const targetUser = filterUsuario !== 'TODOS' ? filterUsuario.trim().toLowerCase() : '';

    if (!words.length && !targetPlat && !targetTipo && !targetCat && !targetFecha && !targetUser) {
      return salidas;
    }

    return salidas.filter((item) => {
      // Multi-word flexible query search across all fields
      if (words.length > 0) {
        const combinedText = [
          item.sku,
          item.producto,
          item.marca,
          item.categoria,
          item.plataformaVenta,
          item.documentoOc,
          item.tipoVenta,
          item.empresaFacturacion,
          item.serie,
          item.imei1,
          item.imei2,
          item.cliente,
          item.observaciones,
          item.despachoLoteId,
          item.despachoGrupoNombre,
          item.usuario,
          item.vendedor,
          item.fechaSalida,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();

        for (let w = 0; w < words.length; w++) {
          if (!combinedText.includes(words[w])) return false;
        }
      }

      // Filter by Plataforma
      if (targetPlat) {
        const plat = (item.plataformaVenta || '').trim().toLowerCase();
        if (plat !== targetPlat) {
          if (targetPlat === 'venta directa') {
            const isVD =
              (item.tipoVenta || '').toUpperCase().includes('DIRECTA') ||
              (item.documentoOc || '').toUpperCase().includes('VD') ||
              (item.documentoOc || '').toUpperCase().includes('VENTA DIRECTA');
            if (!isVD) return false;
          } else {
            return false;
          }
        }
      }

      // Filter by Tipo de Venta / Comprobante
      if (targetTipo) {
        const tipo = (item.tipoVenta || '').trim().toUpperCase();
        if (targetTipo === 'VENTA DIRECTA') {
          const isVD =
            tipo.includes('DIRECTA') ||
            (item.plataformaVenta || '').toUpperCase().includes('VENTA DIRECTA');
          if (!isVD) return false;
        } else if (tipo !== targetTipo) {
          return false;
        }
      }

      // Filter by Categoría
      if (targetCat) {
        const cat = (item.categoria || '').trim().toLowerCase();
        if (cat !== targetCat) {
          return false;
        }
      }

      // Filter by Fecha (exact match on YYYY-MM-DD)
      if (targetFecha) {
        const itemDate = (item.fechaSalida || '').split('T')[0].trim();
        if (itemDate !== targetFecha) {
          return false;
        }
      }

      // Filter by Usuario / Vendedor
      if (targetUser) {
        const u1 = (item.usuario || '').trim().toLowerCase();
        const u2 = (item.vendedor || '').trim().toLowerCase();
        if (u1 !== targetUser && u2 !== targetUser) {
          return false;
        }
      }

      return true;
    });
  }, [
    salidas,
    deferredSearchQuery,
    filterPlataforma,
    filterTipoVenta,
    filterCategoria,
    filterFecha,
    filterUsuario,
  ]);

  // Handle Export to Excel (.xlsx)
  const handleExportExcel = () => {
    if (filteredSalidas.length === 0) {
      alert('No hay registros de salidas para exportar con los filtros seleccionados.');
      return;
    }

    // Format all filtered records respecting all columns requested
    const rows = filteredSalidas.map((item) => {
      // Format serial
      const serieStr =
        item.serie && item.serie !== 'N/A' && item.serie !== '-' ? item.serie : 'S/N';

      // Format IMEI
      let imeiStr = 'N/A';
      if (item.imei1 && item.imei1 !== 'N/A' && item.imei1 !== '-') {
        if (item.imei2 && item.imei2 !== 'N/A' && item.imei2 !== '-') {
          imeiStr = `${item.imei1} / ${item.imei2}`;
        } else {
          imeiStr = item.imei1;
        }
      }

      // Format cliente
      const clienteStr =
        item.cliente && item.cliente.trim()
          ? item.cliente.trim()
          : item.plataformaVenta
          ? item.plataformaVenta
          : 'Consumidor Final';

      // Format user who performed dispatch
      const usuarioStr =
        item.usuario && item.usuario.trim()
          ? item.usuario.trim()
          : item.vendedor && item.vendedor.trim()
          ? item.vendedor.trim()
          : currentUser?.nombre || 'Administrador';

      const precioVentaNum = Number(item.precioVenta) || 0;
      const precioCompraNum = Number(item.precioCompra) || 0;

      return {
        'FECHA DE SALIDA': item.fechaSalida || '',
        'PLATAFORMA DE VENTA': item.plataformaVenta || 'VENTA DIRECTA',
        'PRODUCTO Y MODELO': `${item.producto || ''}${item.sku ? ` (${item.sku})` : ''}`,
        'CATEGORÍA': item.categoria || 'GENERAL',
        'CANTIDAD': item.cantidad || 1,
        'PRECIO DE VENTA (S/)': Number(precioVentaNum.toFixed(2)),
        'PRECIO DE COSTO (S/)': Number(precioCompraNum.toFixed(2)),
        'CLIENTE': clienteStr,
        'TIPO DE COMPROBANTE': item.tipoVenta || 'LIBRE',
        'SERIE DEL PRODUCTO': serieStr,
        'IMEI': imeiStr,
        'USUARIO': usuarioStr,
      };
    });

    // Create worksheet from data
    const worksheet = XLSX.utils.json_to_sheet(rows);

    // Format currency columns with "S/ #,##0.00"
    const range = XLSX.utils.decode_range(worksheet['!ref'] || 'A1');
    for (let r = 1; r <= range.e.r; ++r) {
      // Column F is index 5 (Precio de venta), Column G is index 6 (Precio de costo)
      const cellF = worksheet[XLSX.utils.encode_cell({ r, c: 5 })];
      if (cellF && typeof cellF.v === 'number') {
        cellF.z = '"S/" #,##0.00';
      }
      const cellG = worksheet[XLSX.utils.encode_cell({ r, c: 6 })];
      if (cellG && typeof cellG.v === 'number') {
        cellG.z = '"S/" #,##0.00';
      }
    }

    // Configure clean column widths
    worksheet['!cols'] = [
      { wch: 16 }, // Fecha de salida
      { wch: 22 }, // Plataforma de venta
      { wch: 38 }, // Producto y modelo
      { wch: 20 }, // Categoría
      { wch: 10 }, // Cantidad
      { wch: 20 }, // Precio de venta (S/)
      { wch: 20 }, // Precio de costo (S/)
      { wch: 26 }, // Cliente
      { wch: 22 }, // Tipo de comprobante
      { wch: 22 }, // Serie del producto
      { wch: 34 }, // IMEI
      { wch: 24 }, // Usuario
    ];

    // Create workbook and append sheet
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Historial_Salidas');

    // Filename: REPORTE_DE_SALIDAS_FECHA.xlsx
    const today = new Date().toISOString().split('T')[0];
    const dateSuffix = filterFecha || today;
    const filename = `REPORTE_DE_SALIDAS_${dateSuffix}.xlsx`;

    // Download file
    XLSX.writeFile(workbook, filename);

    setExportNotice(
      `✅ Se exportó exitosamente el archivo "${filename}" con ${rows.length} registro(s) de salida respetando todos los filtros activos.`
    );
    setTimeout(() => setExportNotice(null), 8000);
  };

  return (
    <div className="space-y-6">
      {/* Header Bar */}
      <div className="bg-[#0d1527] p-5 rounded-2xl border border-[#1d293d] shadow-md flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4">
        <div>
          <div className="flex items-center gap-2">
            <div className="p-2 bg-rose-500/10 text-rose-400 rounded-xl border border-rose-500/20">
              <ArrowUpCircle className="w-5 h-5" />
            </div>
            <h2 className="text-lg font-bold text-white">Módulo de Salidas</h2>
          </div>
          <p className="text-xs text-slate-400 mt-1">
            Registro de despachos, ventas por plataforma y salida de stock físico.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            id="export-salidas-excel-header-btn"
            type="button"
            onClick={handleExportExcel}
            className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs rounded-xl shadow-md flex items-center gap-2 transition cursor-pointer border border-emerald-400/30 hover:shadow-emerald-900/30 active:scale-95"
            title="Exportar todas las salidas que coincidan con los filtros aplicados a Excel (.xlsx)"
          >
            <FileSpreadsheet className="w-4 h-4 text-emerald-100" />
            <span>EXPORTAR EXCEL ({filteredSalidas.length})</span>
          </button>

          <button
            id="audit-reconcile-salidas-btn"
            type="button"
            disabled={isReconciling}
            onClick={handleReconcileHistorical}
            className="px-3.5 py-2.5 bg-slate-900/90 hover:bg-slate-800 text-cyan-300 font-bold text-xs rounded-xl shadow-sm flex items-center gap-2 transition cursor-pointer border border-cyan-500/40 disabled:opacity-50"
            title="Verificar y conciliar ciclo de vida de inventario, stock y salidas en todas las categorías"
          >
            <ShieldCheck className="w-4 h-4 text-cyan-400" />
            {isReconciling ? 'Auditando...' : 'Auditar Stock'}
          </button>

          <button
            id="open-bulk-salida-btn"
            type="button"
            onClick={() => setIsBulkModalOpen(true)}
            className="px-4 py-2.5 bg-gradient-to-r from-rose-600 to-pink-600 hover:from-rose-500 hover:to-pink-500 text-white font-bold text-xs rounded-xl shadow-md flex items-center gap-2 transition cursor-pointer border border-rose-400/30"
          >
            <Boxes className="w-4 h-4 text-rose-200" />
            Salida Masiva (Despacho por Lote)
          </button>

          <button
            id="toggle-salida-form-btn"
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
            <Plus className="w-4 h-4 text-rose-400" />
            {isFormOpen ? 'Cerrar Formulario' : 'Nueva Salida Individual'}
          </button>
        </div>
      </div>

      {/* Export Success Notification Banner */}
      {exportNotice && (
        <div className="p-4 bg-emerald-500/15 border border-emerald-500/40 rounded-2xl flex items-center justify-between text-xs text-emerald-200 animate-fadeIn shadow-sm">
          <div className="flex items-center gap-2.5">
            <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
            <span className="font-semibold">{exportNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => setExportNotice(null)}
            className="p-1 hover:bg-emerald-500/20 rounded-lg text-emerald-400 transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Global Success Notification Toast / Banner */}
      {bulkSuccessNotice && (
        <div className="p-4 bg-emerald-500/15 border border-emerald-500/40 rounded-2xl flex items-center justify-between text-xs text-emerald-200 animate-fadeIn">
          <div className="flex items-center gap-2.5">
            <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
            <span className="font-semibold">{bulkSuccessNotice}</span>
          </div>
          <button
            onClick={() => setBulkSuccessNotice(null)}
            className="text-emerald-400 hover:text-white font-bold text-xs cursor-pointer ml-3"
          >
            ✕
          </button>
        </div>
      )}

      {salidaSuccessNotice && (
        <div className="p-4 bg-emerald-500/15 border border-emerald-500/40 rounded-2xl flex items-center justify-between text-xs text-emerald-200 animate-fadeIn">
          <div className="flex items-center gap-2.5">
            <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
            <span className="font-semibold">{salidaSuccessNotice}</span>
          </div>
          <button
            onClick={() => setSalidaSuccessNotice(null)}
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
          className="bg-[#0d1527] p-6 rounded-2xl border border-[#1d293d] shadow-md space-y-4 animate-in fade-in zoom-in-95 duration-150 text-slate-200"
        >
          <div className="flex items-center justify-between border-b border-[#1d293d] pb-3">
            <h3 className="font-bold text-white text-sm flex items-center gap-2">
              <ShoppingBag className="w-4 h-4 text-rose-400" />
              {editingId ? 'Editar Registro de Salida' : 'Formulario de Salida de Modelo'}
            </h3>
            <span className="text-xs font-semibold text-slate-400">
              {isSalidaCelular
                ? 'Descuenta 1 equipo celular por IMEI específico'
                : `Descuenta ${Math.max(1, Number(cantidad) || 1)} unidad(es) de stock del SKU`}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {/* FECHA DE SALIDA */}
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">
                FECHA DE SALIDA
              </label>
              <input
                id="salida-fecha-input"
                type="date"
                required
                value={fechaSalida}
                onChange={(e) => setFechaSalida(e.target.value)}
                className="w-full px-3 py-2 bg-[#0b1324] border border-slate-700/80 rounded-xl text-xs font-medium text-white focus:ring-2 focus:ring-rose-500 outline-none"
              />
            </div>

            {/* SKU */}
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">SKU</label>
              <input
                id="salida-sku-input"
                type="text"
                list="salida-sku-datalist"
                required
                placeholder="Ej. SAM-S24U-256"
                value={selectedSku}
                onChange={(e) => handleSkuSelect(e.target.value)}
                className="w-full px-3 py-2 bg-[#0b1324] border border-slate-700/80 rounded-xl text-xs font-bold uppercase text-white placeholder-slate-500 focus:ring-2 focus:ring-rose-500 outline-none"
              />
              <datalist id="salida-sku-datalist">
                {skus.map((s) => (
                  <option key={s.id} value={s.sku}>
                    {s.producto} (Stock: {getCalculatedStock(s.sku)} u.)
                  </option>
                ))}
              </datalist>
            </div>

            {/* MARCA */}
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">MARCA</label>
              <input
                id="salida-marca-input"
                type="text"
                list="salida-marca-datalist"
                required
                value={marca}
                onChange={(e) => setMarca(e.target.value.toUpperCase())}
                className="w-full px-3 py-2 bg-[#0b1324] border border-slate-700/80 rounded-xl text-xs uppercase font-medium text-white placeholder-slate-500 focus:ring-2 focus:ring-rose-500 outline-none"
              />
              <datalist id="salida-marca-datalist">
                {marcas.map((m) => (
                  <option key={m.id} value={m.nombre} />
                ))}
              </datalist>
            </div>

            {/* PLATAFORMA DE VENTA */}
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">
                PLATAFORMA DE VENTA
              </label>
              <input
                id="salida-plataforma-input"
                type="text"
                required
                placeholder="Ej. Saga Falabella / Mercado Libre"
                value={plataformaVenta}
                onChange={(e) => setPlataformaVenta(e.target.value)}
                className="w-full px-3 py-2 bg-[#0b1324] border border-slate-700/80 rounded-xl text-xs font-medium text-white placeholder-slate-500 focus:ring-2 focus:ring-rose-500 outline-none"
              />
            </div>

            {/* DOCUMENTO / N° OC */}
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">
                DOCUMENTO / N° OC
              </label>
              <input
                id="salida-doc-oc-input"
                type="text"
                required
                placeholder="Ej. OC-98231"
                value={documentoOc}
                onChange={(e) => setDocumentoOc(e.target.value)}
                className="w-full px-3 py-2 bg-[#0b1324] border border-slate-700/80 rounded-xl text-xs font-bold uppercase text-white placeholder-slate-500 focus:ring-2 focus:ring-rose-500 outline-none"
              />
            </div>

            {/* TIPO DE VENTA */}
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">
                TIPO DE VENTA
              </label>
              <select
                id="salida-tipo-venta-select"
                required
                value={tipoVenta}
                onChange={(e) => setTipoVenta(e.target.value as TipoVentaSalida)}
                className="w-full px-3 py-2 bg-[#0b1324] border border-slate-700/80 rounded-xl text-xs font-bold text-white focus:ring-2 focus:ring-rose-500 outline-none"
              >
                <option value="FACTURADO">FACTURADO</option>
                <option value="LIBRE">LIBRE</option>
                <option value="BOLETA">BOLETA</option>
                <option value="BOLETA FAKE">BOLETA FAKE</option>
              </select>
            </div>

            {/* EMPRESA DE FACTURACION */}
            <div>
              <label className="block text-xs font-semibold text-rose-400 mb-1">
                EMPRESA DE FACTURACIÓN
              </label>
              <select
                id="salida-empresa-facturacion-select"
                required
                value={empresaFacturacion}
                onChange={(e) => setEmpresaFacturacion(e.target.value as EmpresaFacturacion)}
                className="w-full px-3 py-2 bg-[#0b1324] border border-rose-500/40 rounded-xl text-xs font-bold text-rose-300 focus:ring-2 focus:ring-rose-500 outline-none"
              >
                <option value="CORPORACION M&P">CORPORACION M&P</option>
                <option value="NESSOUL">NESSOUL</option>
                <option value="NESSA SHOP">NESSA SHOP</option>
                <option value="KANGSAN SHOP">KANGSAN SHOP</option>
              </select>
            </div>

            {/* CATEGORIA */}
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">CATEGORIA</label>
              <input
                id="salida-categoria-input"
                type="text"
                list="salida-categoria-datalist"
                required
                value={categoria}
                onChange={(e) => setCategoria(e.target.value.toUpperCase())}
                className="w-full px-3 py-2 bg-[#0b1324] border border-slate-700/80 rounded-xl text-xs uppercase font-medium text-white placeholder-slate-500 focus:ring-2 focus:ring-rose-500 outline-none"
              />
              <datalist id="salida-categoria-datalist">
                {categorias.map((c) => (
                  <option key={c.id} value={c.nombre} />
                ))}
              </datalist>
            </div>

            {/* PRODUCTO */}
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-300 mb-1">PRODUCTO</label>
              <input
                id="salida-producto-input"
                type="text"
                required
                placeholder="Nombre completo del producto"
                value={producto}
                onChange={(e) => setProducto(e.target.value)}
                className="w-full px-3 py-2 bg-[#0b1324] border border-slate-700/80 rounded-xl text-xs font-medium text-white placeholder-slate-500 focus:ring-2 focus:ring-rose-500 outline-none"
              />
            </div>

            {/* PRECIO VENTA */}
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">
                PRECIO VENTA (S/)
              </label>
              <input
                id="salida-precio-venta-input"
                type="number"
                step="0.01"
                min="0"
                required
                value={precioVenta}
                onChange={(e) => setPrecioVenta(parseFloat(e.target.value) || 0)}
                className="w-full px-3 py-2 bg-[#0b1324] border border-slate-700/80 rounded-xl text-xs font-bold text-white focus:ring-2 focus:ring-rose-500 outline-none"
              />
            </div>

            {/* PRECIO COMPRA */}
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">
                PRECIO COMPRA (S/)
              </label>
              <input
                id="salida-precio-compra-input"
                type="number"
                step="0.01"
                min="0"
                required
                value={precioCompra}
                onChange={(e) => setPrecioCompra(parseFloat(e.target.value) || 0)}
                className="w-full px-3 py-2 bg-[#0b1324] border border-slate-700/80 rounded-xl text-xs font-bold text-white focus:ring-2 focus:ring-rose-500 outline-none"
              />
            </div>

            {/* PANEL DE CONTROL DE SALIDA Y SELECCIÓN DE UNIDAD DISPONIBLE EN STOCK (PARA TODAS LAS CATEGORÍAS) */}
            <div className="sm:col-span-2 p-3 bg-[#0b1324] border border-cyan-500/30 rounded-xl space-y-2.5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <div className="p-1.5 bg-cyan-500/10 text-cyan-400 rounded-lg border border-cyan-500/30">
                    {isSalidaCelular ? (
                      <Smartphone className="w-4 h-4" />
                    ) : activeTipoControl === 'SOLO_SERIE' ? (
                      <Tv className="w-4 h-4" />
                    ) : (
                      <Package className="w-4 h-4" />
                    )}
                  </div>
                  <div>
                    <span className="text-[11px] font-bold text-slate-200 uppercase tracking-wide">
                      CONTROL DE SALIDA:{' '}
                      <span className="text-cyan-400">
                        {isSalidaCelular
                          ? 'PRODUCTO CON IMEI (CELULARES)'
                          : activeTipoControl === 'SOLO_SERIE'
                          ? 'PRODUCTO CON SERIE (SIN IMEI)'
                          : 'PRODUCTO ESTÁNDAR (CONTROL DE STOCK)'}
                      </span>
                    </span>
                    <p className="text-[10px] text-slate-400">
                      {isSalidaCelular
                        ? 'Solo se puede dar salida a un IMEI previamente ingresado y que se encuentre disponible en inventario.'
                        : 'Seleccione una unidad disponible en stock por su serie (si corresponde) o indique la cantidad a despachar.'}
                    </p>
                  </div>
                </div>

                <div className="text-[11px] font-bold text-slate-300">
                  Stock disponible:{' '}
                  <span className="text-emerald-400 font-mono">
                    {selectedSku ? (isSalidaCelular ? availableUnitsForSku.length : currentSkuStock) : '-'} un.
                  </span>
                </div>
              </div>

              {/* Selector Rápido de Unidades Físicas Disponibles */}
              {selectedSku && availableUnitsForSku.length > 0 && (
                <div className="pt-2 border-t border-slate-800/80">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-2">
                    <p className="text-[10px] font-bold text-slate-400 flex items-center gap-1">
                      <Layers className="w-3.5 h-3.5 text-cyan-400" />
                      Seleccionar unidad en stock disponible ({availableUnitsForSku.length}):
                    </p>
                    <select
                      value={selectedUnidadId || ''}
                      onChange={(e) => {
                        const u = availableUnitsForSku.find((unit) => unit.id === e.target.value);
                        if (u) handleSelectAvailableUnit(u);
                      }}
                      className="px-2.5 py-1 bg-[#0b1324] border border-cyan-500/40 rounded-lg text-[11px] font-mono text-cyan-300 focus:ring-1 focus:ring-cyan-400 outline-none max-w-full sm:max-w-xs"
                    >
                      <option value="">-- Desplegar lista de unidades ({availableUnitsForSku.length}) --</option>
                      {availableUnitsForSku.map((unit, idx) => (
                        <option key={unit.id} value={unit.id}>
                          #{idx + 1}{' '}
                          {unit.serie
                            ? `Serie: ${unit.serie}`
                            : !isSalidaCelular
                            ? `Unidad #${unit.id.slice(-4)}`
                            : ''}{' '}
                          {isSalidaCelular && unit.imei1 && unit.imei1 !== 'N/A'
                            ? `| IMEI: ${unit.imei1}`
                            : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto pr-1">
                    {availableUnitsForSku.map((unit) => {
                      const isSelected =
                        (selectedUnidadId && selectedUnidadId === unit.id) ||
                        (isSalidaCelular && unit.imei1 && cleanSerialCode(unit.imei1) === cleanSerialCode(imei1)) ||
                        (unit.serie && cleanSerialCode(unit.serie) === cleanSerialCode(serie));
                      return (
                        <button
                          key={unit.id}
                          type="button"
                          onClick={() => handleSelectAvailableUnit(unit)}
                          className={`px-3 py-1.5 rounded-lg text-[10px] font-mono border transition flex items-center gap-2 cursor-pointer ${
                            isSelected
                              ? 'bg-rose-500/25 border-rose-500 text-rose-200 font-bold ring-1 ring-rose-500/50 shadow-sm'
                              : 'bg-slate-900/90 border-slate-700/80 text-slate-300 hover:border-cyan-400 hover:text-white'
                          }`}
                        >
                          <div className="flex items-center gap-2 flex-wrap">
                            {unit.serie && (
                              <span className="flex items-center gap-1 text-amber-300 font-bold">
                                <Barcode className="w-3 h-3 text-amber-400 shrink-0" />
                                <span>S: {unit.serie}</span>
                              </span>
                            )}
                            {isSalidaCelular && unit.imei1 && unit.imei1 !== 'N/A' && (
                              <span className="flex items-center gap-1 text-cyan-300">
                                <Smartphone className="w-3 h-3 text-cyan-400 shrink-0" />
                                <span>IMEI: {unit.imei1}</span>
                              </span>
                            )}
                            {!unit.serie && (!isSalidaCelular || !unit.imei1 || unit.imei1 === 'N/A') && (
                              <span className="flex items-center gap-1 text-slate-300">
                                <Package className="w-3 h-3 text-slate-400 shrink-0" />
                                <span>Unidad #{unit.id.slice(-4)}</span>
                              </span>
                            )}
                            <span className="text-slate-400 text-[9px]">
                              (P.C: S/ {unit.precioCompra.toFixed(2)})
                            </span>
                          </div>
                          <span className="ml-auto text-[8px] uppercase px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-bold border border-emerald-500/30 whitespace-nowrap">
                            DISPONIBLE
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {selectedSku && availableUnitsForSku.length === 0 && (
                <div className="p-2 bg-amber-500/10 border border-amber-500/20 rounded-lg text-[11px] text-amber-300 flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  <span>
                    Este producto no registra unidades disponibles en stock. Verifique si requiere registrar un nuevo ingreso.
                  </span>
                </div>
              )}
            </div>

            {/* CAMPOS DE IDENTIFICACIÓN DIFERENCIADOS POR CATEGORÍA */}
            {isSalidaCelular ? (
              <>
                {/* SERIE (CELULARES) */}
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    SERIE
                  </label>
                  <input
                    id="salida-serie-input"
                    type="text"
                    placeholder="Ej. RF8N20ABC01"
                    value={serie}
                    onChange={(e) => handleSerieChange(e.target.value)}
                    className={`w-full px-3 py-2 bg-[#0b1324] border rounded-xl text-xs font-mono uppercase text-white placeholder-slate-500 focus:ring-2 outline-none transition ${
                      !validationResult.isValid &&
                      (validationResult.errorType === 'NOT_FOUND_IN_INGRESOS' ||
                        validationResult.errorType === 'ALREADY_SOLD' ||
                        validationResult.errorType === 'MISSING_SERIE')
                        ? 'border-rose-500 focus:ring-rose-500 bg-rose-950/20 text-rose-200'
                        : 'border-slate-700/80 focus:ring-rose-500'
                    }`}
                  />
                </div>

                {/* IMEI 1 (SOLO CELULARES) */}
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1 flex items-center justify-between">
                    <span>IMEI 1</span>
                    <span className="text-[10px] text-rose-400 font-bold">* REQUERIDO</span>
                  </label>
                  <input
                    id="salida-imei1-input"
                    type="text"
                    placeholder="15 dígitos"
                    value={imei1}
                    onChange={(e) => handleImei1Change(e.target.value)}
                    className={`w-full px-3 py-2 bg-[#0b1324] border rounded-xl text-xs font-mono text-white placeholder-slate-500 focus:ring-2 outline-none transition ${
                      !validationResult.isValid &&
                      (validationResult.errorType === 'NOT_FOUND_IN_INGRESOS' ||
                        validationResult.errorType === 'ALREADY_SOLD')
                        ? 'border-rose-500 focus:ring-rose-500 bg-rose-950/20 text-rose-200'
                        : 'border-slate-700/80 focus:ring-rose-500'
                    }`}
                  />
                </div>

                {/* IMEI 2 (SOLO CELULARES) */}
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">IMEI 2</label>
                  <input
                    id="salida-imei2-input"
                    type="text"
                    placeholder="15 dígitos (opcional)"
                    value={imei2}
                    onChange={(e) => handleImei2Change(e.target.value)}
                    className="w-full px-3 py-2 bg-[#0b1324] border border-slate-700/80 rounded-xl text-xs font-mono text-white placeholder-slate-500 focus:ring-2 focus:ring-rose-500 outline-none"
                  />
                </div>
              </>
            ) : (
              <>
                {/* PARA TODAS LAS DEMÁS CATEGORÍAS: CANTIDAD + SERIE OPCIONAL (SIN IMEI) */}
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1 flex items-center justify-between">
                    <span>CANTIDAD</span>
                    <span className="text-[10px] text-emerald-400 font-bold">
                      Stock: {selectedSku ? currentSkuStock : '-'} u.
                    </span>
                  </label>
                  <input
                    id="salida-cantidad-input"
                    type="number"
                    min={1}
                    required
                    value={cantidad}
                    onChange={(e) => setCantidad(Math.max(1, parseInt(e.target.value) || 1))}
                    className="w-full px-3 py-2 bg-[#0b1324] border border-slate-700/80 rounded-xl text-xs font-bold text-white focus:ring-2 focus:ring-rose-500 outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1 flex items-center justify-between">
                    <span>SERIE</span>
                    <span className="text-[10px] text-slate-400 font-normal">(Opcional)</span>
                  </label>
                  <input
                    id="salida-serie-input"
                    type="text"
                    placeholder="Serie del producto (si corresponde)"
                    value={serie}
                    onChange={(e) => handleSerieChange(e.target.value)}
                    className="w-full px-3 py-2 bg-[#0b1324] border border-slate-700/80 rounded-xl text-xs font-mono uppercase text-white placeholder-slate-500 focus:ring-2 focus:ring-rose-500 outline-none"
                  />
                </div>
              </>
            )}
          </div>

          {/* REAL-TIME VALIDATION BANNER FOR SALIDA */}
          {!validationResult.isValid && validationResult.errorMessage && (
            <div className="p-3.5 bg-rose-500/15 border border-rose-500/40 rounded-xl flex items-start gap-3 text-xs text-rose-200 animate-fadeIn">
              <ShieldAlert className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-extrabold text-rose-300 text-sm">
                  {validationResult.errorType === 'NOT_FOUND_IN_INGRESOS'
                    ? '⚠️ UNIDAD NO EXISTE EN INVENTARIO'
                    : validationResult.errorType === 'ALREADY_SOLD'
                    ? '⚠️ UNIDAD NO DISPONIBLE'
                    : validationResult.errorType === 'MISMATCHED_PRODUCT'
                    ? '⚠️ PRODUCTO NO ENCONTRADO'
                    : 'ERROR EN SALIDA DE MERCADERÍA'}
                </p>
                <p className="leading-relaxed font-medium">{validationResult.errorMessage}</p>
                <p className="text-[11px] text-rose-300/80 italic font-semibold">
                  {isSalidaCelular
                    ? 'No se permite guardar la salida de un celular que no tenga un ingreso válido en stock.'
                    : 'Verifique que el producto cuente con stock disponible en almacén.'}
                </p>
              </div>
            </div>
          )}

          {/* SUCCESS STATUS IF VALID */}
          {isSalidaCelular && validationResult.isValid && (serie || imei1) && (
            <div className="p-2.5 bg-emerald-500/10 border border-emerald-500/30 rounded-xl flex items-center gap-2 text-xs text-emerald-300">
              <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>
                ✅ CELULAR DISPONIBLE: IMEI verificado en inventario. Precio compra cargado: S/{' '}
                {precioCompra.toFixed(2)}
              </span>
            </div>
          )}

          {!isSalidaCelular && selectedSku && validationResult.isValid && (
            <div className="p-2.5 bg-emerald-500/10 border border-emerald-500/30 rounded-xl flex items-center gap-2 text-xs text-emerald-300">
              <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>
                ✅ STOCK DISPONIBLE ({currentSkuStock} u. en almacén): Salida lista para registrar ({activeTipoControl === 'NINGUNO' ? 'Producto estándar' : 'Con serie opcional'}). Precio compra: S/{' '}
                {precioCompra.toFixed(2)}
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
              id="cancel-salida-form-btn"
              onClick={resetForm}
              className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 font-semibold text-xs rounded-xl transition cursor-pointer border border-slate-700"
            >
              Cancelar
            </button>
            <button
              type="submit"
              id="submit-salida-form-btn"
              disabled={!validationResult.isValid}
              title={
                !validationResult.isValid
                  ? validationResult.errorMessage || 'Corrija los errores para continuar'
                  : ''
              }
              className={`px-6 py-2 font-bold text-xs rounded-xl shadow-md transition cursor-pointer flex items-center gap-1.5 ${
                !validationResult.isValid
                  ? 'bg-slate-700 text-slate-400 cursor-not-allowed opacity-60'
                  : 'bg-rose-600 hover:bg-rose-500 text-white'
              }`}
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              {editingId ? 'Guardar Cambios' : 'Registrar Salida'}
            </button>
          </div>
        </form>
      )}

      {/* Salidas Table */}
      <div className="bg-[#0d1527] rounded-2xl border border-[#1d293d] shadow-md overflow-hidden">
        {/* Header and Multi-Filter Controls */}
        <div className="p-4 border-b border-[#1d293d] bg-[#11192e] space-y-3">
          <div className="flex flex-col sm:flex-row gap-3 items-start sm:items-center justify-between">
            <div className="flex flex-wrap items-center gap-2.5">
              <p className="text-xs font-bold text-slate-200">Histórico de Salidas / Despachos</p>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-rose-500/10 text-rose-300 border border-rose-500/20">
                {filteredSalidas.length} de {salidas.length} registros
              </span>
              {hasActiveFilters && (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-500/10 text-amber-300 border border-amber-500/20">
                  Filtros activos
                </span>
              )}
            </div>

            <div className="flex items-center gap-2 w-full sm:w-auto">
              <button
                id="export-salidas-excel-table-btn"
                type="button"
                onClick={handleExportExcel}
                className="w-full sm:w-auto px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs rounded-xl shadow-sm flex items-center justify-center gap-1.5 transition cursor-pointer border border-emerald-400/30 active:scale-95"
                title="Descargar exactamente los registros filtrados en archivo Excel (.xlsx)"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-100" />
                <span>EXPORTAR EXCEL ({filteredSalidas.length})</span>
              </button>
            </div>
          </div>

          {/* Filter Bar */}
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-2 pt-1 border-t border-slate-800/80">
            {/* 1. Search */}
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                id="search-salidas-input"
                type="text"
                placeholder="Buscar SKU, OC, serie, cliente..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-8 pr-7 py-1.5 bg-[#0b1324] border border-slate-700/80 rounded-xl text-xs font-medium text-white placeholder-slate-500 focus:ring-2 focus:ring-rose-500 outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                  title="Limpiar búsqueda"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>

            {/* 2. Plataforma */}
            <div>
              <select
                id="filter-salidas-plataforma"
                value={filterPlataforma}
                onChange={(e) => setFilterPlataforma(e.target.value)}
                className="w-full px-2.5 py-1.5 bg-[#0b1324] border border-slate-700/80 rounded-xl text-xs font-medium text-white focus:ring-2 focus:ring-rose-500 outline-none"
              >
                <option value="TODAS">Plataforma: Todas</option>
                {uniquePlataformas.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </div>

            {/* 3. Tipo Comprobante */}
            <div>
              <select
                id="filter-salidas-tipo"
                value={filterTipoVenta}
                onChange={(e) => setFilterTipoVenta(e.target.value)}
                className="w-full px-2.5 py-1.5 bg-[#0b1324] border border-slate-700/80 rounded-xl text-xs font-medium text-white focus:ring-2 focus:ring-rose-500 outline-none"
              >
                <option value="TODOS">Comprobante: Todos</option>
                <option value="FACTURADO">Factura (FACTURADO)</option>
                <option value="BOLETA">Boleta (BOLETA)</option>
                <option value="LIBRE">Libre (Sin comprobante)</option>
                <option value="VENTA DIRECTA">Venta Directa</option>
                <option value="BOLETA FAKE">Boleta Fake</option>
              </select>
            </div>

            {/* 4. Categoría */}
            <div>
              <select
                id="filter-salidas-categoria"
                value={filterCategoria}
                onChange={(e) => setFilterCategoria(e.target.value)}
                className="w-full px-2.5 py-1.5 bg-[#0b1324] border border-slate-700/80 rounded-xl text-xs font-medium text-white focus:ring-2 focus:ring-rose-500 outline-none"
              >
                <option value="TODAS">Categoría: Todas</option>
                {uniqueCategorias.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            {/* 5. Fecha */}
            <div className="relative">
              <input
                id="filter-salidas-fecha"
                type="date"
                value={filterFecha}
                onChange={(e) => setFilterFecha(e.target.value)}
                title="Filtrar por fecha específica de salida"
                className="w-full px-2.5 py-1.5 bg-[#0b1324] border border-slate-700/80 rounded-xl text-xs font-medium text-white focus:ring-2 focus:ring-rose-500 outline-none"
              />
              {filterFecha && (
                <button
                  type="button"
                  onClick={() => setFilterFecha('')}
                  title="Limpiar fecha"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>

            {/* 6. Usuario / Limpiar */}
            <div className="flex items-center gap-1.5">
              <select
                id="filter-salidas-usuario"
                value={filterUsuario}
                onChange={(e) => setFilterUsuario(e.target.value)}
                className="flex-1 px-2.5 py-1.5 bg-[#0b1324] border border-slate-700/80 rounded-xl text-xs font-medium text-white focus:ring-2 focus:ring-rose-500 outline-none"
              >
                <option value="TODOS">Usuario: Todos</option>
                {uniqueUsuarios.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </select>

              {hasActiveFilters && (
                <button
                  id="clear-salidas-filters-btn"
                  type="button"
                  onClick={clearFilters}
                  className="p-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white rounded-xl border border-slate-700 transition shrink-0"
                  title="Restablecer todos los filtros"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs text-slate-200">
            <thead className="bg-[#11192e] uppercase text-[11px] font-bold text-slate-300 tracking-wider border-b border-[#1d293d]">
              <tr>
                <th className="px-3.5 py-3 font-bold">Fecha Salida</th>
                <th className="px-3.5 py-3 font-bold">SKU</th>
                <th className="px-3.5 py-3 font-bold">Marca</th>
                <th className="px-3.5 py-3 font-bold">Plataforma</th>
                <th className="px-3.5 py-3 font-bold">Doc / N° OC</th>
                <th className="px-3.5 py-3 font-bold">Tipo / Empresa</th>
                <th className="px-3.5 py-3 font-bold">Producto</th>
                <th className="px-3.5 py-3 font-bold text-right">P. Venta</th>
                <th className="px-3.5 py-3 font-bold text-right">P. Compra</th>
                <th className="px-3.5 py-3 font-bold">Serie / IMEIs</th>
                <th className="px-3.5 py-3 font-bold text-center">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1d293d]">
              {filteredSalidas.length === 0 ? (
                <tr>
                  <td colSpan={11} className="px-4 py-8 text-center text-slate-400 text-xs">
                    No hay salidas registradas.
                  </td>
                </tr>
              ) : (
                filteredSalidas
                  .slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage)
                  .map((item) => (
                  <tr key={item.id} className="hover:bg-[#11192e]/60 transition-colors">
                    <td className="px-3.5 py-3 whitespace-nowrap font-medium text-slate-400">
                      {item.fechaSalida}
                    </td>
                    <td className="px-3.5 py-3 whitespace-nowrap font-mono font-bold text-rose-300">
                      <span className="bg-rose-500/10 text-rose-300 px-2 py-0.5 rounded border border-rose-500/20">
                        {item.sku}
                      </span>
                    </td>
                    <td className="px-3.5 py-3 whitespace-nowrap font-semibold text-slate-200">
                      {item.marca}
                    </td>
                    <td className="px-3.5 py-3 whitespace-nowrap font-medium text-slate-300">
                      {item.plataformaVenta}
                    </td>
                    <td className="px-3.5 py-3 whitespace-nowrap font-mono font-bold text-white">
                      {item.documentoOc}
                    </td>
                    <td className="px-3.5 py-3 whitespace-nowrap">
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-purple-500/10 text-purple-300 border border-purple-500/20">
                        {item.tipoVenta} - {item.empresaFacturacion}
                      </span>
                    </td>
                    <td className="px-3.5 py-3 max-w-xs font-medium text-white">
                      <div className="truncate">{item.producto}</div>
                      {(item.cliente && item.cliente !== item.plataformaVenta) && (
                        <div className="text-[10px] text-slate-400 truncate">
                          Cliente: {item.cliente}
                        </div>
                      )}
                      {item.observaciones && (
                        <div className="text-[10px] text-slate-400 truncate italic" title={item.observaciones}>
                          Obs: {item.observaciones}
                        </div>
                      )}
                    </td>
                    <td className="px-3.5 py-3 text-right font-extrabold text-white whitespace-nowrap">
                      S/ {item.precioVenta.toFixed(2)}
                    </td>
                    <td className="px-3.5 py-3 text-right font-medium text-slate-400 whitespace-nowrap">
                      S/ {item.precioCompra.toFixed(2)}
                    </td>
                    <td className="px-3.5 py-3 font-mono text-[10px] whitespace-nowrap">
                      {item.imei1 && item.imei1 !== 'N/A' ? (
                        <div className="space-y-0.5">
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-cyan-500/10 text-cyan-300 border border-cyan-500/20 rounded text-[9px] font-bold">
                            <Smartphone className="w-2.5 h-2.5" /> IMEI: {item.imei1}
                          </span>
                          {item.serie && item.serie !== 'N/A' && (
                            <div className="text-slate-400 pl-0.5">Serie: {item.serie}</div>
                          )}
                        </div>
                      ) : item.serie && item.serie !== 'N/A' ? (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-purple-500/10 text-purple-300 border border-purple-500/20 rounded text-[9px] font-bold">
                          <Tv className="w-2.5 h-2.5" /> S: {item.serie}
                        </span>
                      ) : (
                        <span className="text-slate-500">Sin Serie / IMEI</span>
                      )}
                    </td>

                    {/* Acciones */}
                    <td className="px-3.5 py-3 text-center whitespace-nowrap">
                      <div className="flex items-center justify-center gap-1">
                        <button
                          id={`edit-salida-btn-${item.id}`}
                          onClick={() => handleEditClick(item)}
                          className="p-1.5 text-amber-400 hover:bg-amber-500/10 rounded-lg transition-colors cursor-pointer"
                          title="Editar Salida"
                        >
                          <Edit className="w-3.5 h-3.5" />
                        </button>
                        {isAdmin && (
                          <button
                            id={`delete-salida-btn-${item.id}`}
                            onClick={() => setDeleteTarget(item)}
                            className="p-1.5 text-rose-400 hover:bg-rose-500/10 rounded-lg transition-colors cursor-pointer"
                            title="Eliminar Salida"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Footer */}
        {filteredSalidas.length > 0 && (
          <div className="px-4 pb-2 border-t border-[#1d293d] bg-[#11192e]/40">
            <Pagination
              currentPage={currentPage}
              totalItems={filteredSalidas.length}
              itemsPerPage={itemsPerPage}
              onPageChange={setCurrentPage}
              onItemsPerPageChange={setItemsPerPage}
              labelEntries="registros"
              hasMoreFromServer={paginationState.salidas.hasMore}
              isLoadingMore={paginationState.salidas.isLoadingMore}
              onLoadMore={loadMoreSalidas}
              serverTotalCount={collectionCounts.salidas}
            />
          </div>
        )}
      </div>

      <ConfirmDeleteModal
        isOpen={!!deleteTarget}
        title="Eliminar Registro de Salida"
        message={`¿Desea eliminar el registro de salida para "${deleteTarget?.producto}" (N° OC: ${deleteTarget?.documentoOc})?`}
        onConfirm={() => {
          if (deleteTarget) {
            deleteSalida(deleteTarget.id);
            setDeleteTarget(null);
          }
        }}
        onClose={() => setDeleteTarget(null)}
      />

      <BulkSalidasModal
        isOpen={isBulkModalOpen}
        onClose={() => setIsBulkModalOpen(false)}
        onSuccess={(count) => {
          setBulkSuccessNotice(
            `✅ Se despacharon exitosamente ${count} unidad(es) con sus datos registrados y descuentos de stock aplicados.`
          );
          setTimeout(() => setBulkSuccessNotice(null), 7000);
        }}
      />
    </div>
  );
};
