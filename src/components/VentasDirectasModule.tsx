import React, { useState, useEffect, useMemo, useCallback, useDeferredValue } from 'react';
import * as XLSX from 'xlsx';
import { useInventory } from '../context/InventoryContext';
import {
  VentaDirectaItem,
  AbonoVentaDirecta,
  EmpresaVentaDirecta,
  TipoDocumentoVentaDirecta,
  MetodoPagoVentaDirecta,
} from '../types';
import { canonicalCode, matchImei } from '../utils/serieImeiValidation';
import {
  METODOS_PAGO_VENTA_DIRECTA,
  VentaPaymentSummary,
  computeVentaPaymentSummary,
  formatFechaHoraAbono,
  formatMoney,
  getVentaCodigoDisplay,
  printVentaAbonosReceipt,
  roundCurrency,
} from '../utils/ventasDirectasPagos';
import { VentaDirectaAbonosModal } from './VentaDirectaAbonosModal';
import { BulkVentasDirectasModal } from './BulkVentasDirectasModal';
import { ConfirmDeleteModal } from './ConfirmDeleteModal';
import { Pagination } from './Pagination';
import {
  ShoppingBag,
  Plus,
  Edit,
  Trash2,
  Search,
  DollarSign,
  FileText,
  ShieldAlert,
  Receipt,
  CheckCircle2,
  Wallet,
  Clock,
  Users,
  AlertCircle,
  Printer,
  CreditCard,
  Phone,
  Calendar,
  FileSpreadsheet,
  Layers,
  ChevronDown,
  ChevronUp,
  TrendingUp,
  Check,
  X,
} from 'lucide-react';

export const VentasDirectasModule: React.FC = () => {
  const {
    ventasDirectas,
    ventasDirectasAbonos,
    proveedores,
    categorias,
    clientes,
    inventoryUnits,
    ingresos,
    skus,
    addVentaDirecta,
    updateVentaDirecta,
    deleteVentaDirecta,
    currentUser,
    paginationState,
    collectionCounts,
    loadMoreVentasDirectas,
  } = useInventory();

  const isAdmin = currentUser?.role === 'Administrador';

  // Search & filters
  const [searchQuery, setSearchQuery] = useState('');
  const deferredSearch = useDeferredValue(searchQuery);
  const [filterEmpresa, setFilterEmpresa] = useState('TODAS');
  const [filterDocumento, setFilterDocumento] = useState('TODOS');
  const [filterEstadoPago, setFilterEstadoPago] = useState('TODOS');
  const [filterDespacho, setFilterDespacho] = useState<'TODOS' | 'DESPACHADO' | 'PENDIENTE_DESPACHO'>('TODOS');
  const [filterFechaDesde, setFilterFechaDesde] = useState('');
  const [filterFechaHasta, setFilterFechaHasta] = useState('');
  const [togglingDispatchIds, setTogglingDispatchIds] = useState<Set<string>>(new Set());

  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(10);

  useEffect(() => {
    setCurrentPage(1);
  }, [
    deferredSearch,
    filterEmpresa,
    filterDocumento,
    filterEstadoPago,
    filterDespacho,
    filterFechaDesde,
    filterFechaHasta,
    itemsPerPage,
  ]);

  // Modal & Form states
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<VentaDirectaItem | null>(null);
  const [abonosModalVentaId, setAbonosModalVentaId] = useState<string | null>(null);
  const [isBulkModalOpen, setIsBulkModalOpen] = useState(false);
  const [expandedBlockIds, setExpandedBlockIds] = useState<Set<string>>(new Set());
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [isSavingForm, setIsSavingForm] = useState(false);
  const [bannerSuccess, setBannerSuccess] = useState<{
    message: string;
    ventaId?: string;
  } | null>(null);

  // Form Fields
  const [fechaPedido, setFechaPedido] = useState(
    new Date().toISOString().split('T')[0]
  );
  const [cliente, setCliente] = useState('');
  const [rucDni, setRucDni] = useState('');
  const [celularCliente, setCelularCliente] = useState('');
  const [vendedor, setVendedor] = useState(currentUser?.nombre || '');

  const [producto, setProducto] = useState('');
  const [modelo, setModelo] = useState('');
  const [cantidad, setCantidad] = useState<number>(1);
  const [precioUnitario, setPrecioUnitario] = useState<number>(0);
  const [precioVenta, setPrecioVenta] = useState<number>(0);
  const [precioCompra, setPrecioCompra] = useState<number>(0);

  const [metodoPago, setMetodoPago] = useState<MetodoPagoVentaDirecta>('YAPE');
  const [montoInicial, setMontoInicial] = useState<number>(0);
  const [nroOperacionInicial, setNroOperacionInicial] = useState('');

  const [proveedor, setProveedor] = useState('');
  const [categoria, setCategoria] = useState('');
  const [serie, setSerie] = useState('');
  const [imei1, setImei1] = useState('');
  const [imei2, setImei2] = useState('');
  const [documento, setDocumento] = useState<TipoDocumentoVentaDirecta>('FACTURADO');
  const [nroDocumento, setNroDocumento] = useState('');
  const [ventaEmpresa, setVentaEmpresa] = useState<EmpresaVentaDirecta>('CORPORACION MYP S.A.C');
  const [observaciones, setObservaciones] = useState('');

  // Index abonos by ventaId in O(A)
  const abonosByVentaId = useMemo(() => {
    const map = new Map<string, AbonoVentaDirecta[]>();
    for (const abono of ventasDirectasAbonos) {
      if (!abono.ventaId) continue;
      let list = map.get(abono.ventaId);
      if (!list) {
        list = [];
        map.set(abono.ventaId, list);
      }
      list.push(abono);
    }
    return map;
  }, [ventasDirectasAbonos]);

  // Compute payment summaries for all direct sales once in O(V + A)
  const summaryByVentaId = useMemo(() => {
    const map = new Map<string, VentaPaymentSummary>();
    for (const venta of ventasDirectas) {
      map.set(
        venta.id,
        computeVentaPaymentSummary(venta, abonosByVentaId.get(venta.id) || [])
      );
    }
    return map;
  }, [ventasDirectas, abonosByVentaId]);

  // Fast purchase-cost lookup by Serie / IMEI (fallback for sales saved without precioCompra)
  const unitCostLookup = useMemo(() => {
    const bySerie = new Map<string, number>();
    const byImei = new Map<string, number>();
    const register = (serie?: string, imei1?: string, imei2?: string, cost?: number) => {
      const c = Number(cost) || 0;
      if (c <= 0) return;
      const cs = canonicalCode(serie);
      if (cs && !bySerie.has(cs)) bySerie.set(cs, c);
      const ci1 = canonicalCode(imei1);
      if (ci1 && !byImei.has(ci1)) byImei.set(ci1, c);
      const ci2 = canonicalCode(imei2);
      if (ci2 && !byImei.has(ci2)) byImei.set(ci2, c);
    };
    ingresos.forEach((i) => register(i.serie, i.imei1, i.imei2, i.precioCompra));
    inventoryUnits.forEach((u) => register(u.serie, u.imei1, u.imei2, u.precioCompra));
    return { bySerie, byImei };
  }, [ingresos, inventoryUnits]);

  // Compute profit & margin per direct sale in O(V)
  const marginByVentaId = useMemo(() => {
    const map = new Map<
      string,
      { costo: number; ganancia: number; margenPct: number; hasCost: boolean }
    >();
    const lookupCodeCost = (serie?: string, imei1?: string, imei2?: string): number => {
      const ci1 = canonicalCode(imei1);
      if (ci1 && unitCostLookup.byImei.has(ci1)) return unitCostLookup.byImei.get(ci1)!;
      const ci2 = canonicalCode(imei2);
      if (ci2 && unitCostLookup.byImei.has(ci2)) return unitCostLookup.byImei.get(ci2)!;
      const cs = canonicalCode(serie);
      if (cs && unitCostLookup.bySerie.has(cs)) return unitCostLookup.bySerie.get(cs)!;
      return 0;
    };

    for (const venta of ventasDirectas) {
      const totalVenta = Math.max(0, roundCurrency(Number(venta.precioVenta) || 0));
      let costo = Math.max(0, roundCurrency(Number(venta.precioCompra) || 0));

      if (costo <= 0 && Array.isArray(venta.itemsDetalle) && venta.itemsDetalle.length > 0) {
        let sumDetCost = 0;
        for (const det of venta.itemsDetalle) {
          const detCost =
            Number(det.precioCompra) > 0
              ? Number(det.precioCompra)
              : lookupCodeCost(det.serie, det.imei1, det.imei2) * Math.max(1, det.cantidad || 1);
          sumDetCost += detCost;
        }
        costo = roundCurrency(sumDetCost);
      }

      if (costo <= 0) {
        const fallback = lookupCodeCost(venta.serie, venta.imei1, venta.imei2);
        if (fallback > 0) {
          costo = roundCurrency(fallback * Math.max(1, Number(venta.cantidad) || 1));
        }
      }

      const hasCost = costo > 0;
      const ganancia = hasCost ? roundCurrency(totalVenta - costo) : 0;
      const margenPct =
        hasCost && totalVenta > 0 ? roundCurrency((ganancia / totalVenta) * 100) : 0;

      map.set(venta.id, { costo, ganancia, margenPct, hasCost });
    }
    return map;
  }, [ventasDirectas, unitCostLookup]);

  // Sort sales newest first without mutating context state
  const sortedVentasDirectas = useMemo(() => {
    return [...ventasDirectas].sort((a, b) => {
      const dA = a.fechaPedido || '';
      const dB = b.fechaPedido || '';
      if (dB !== dA) return dB.localeCompare(dA);
      return (b.createdAt || '').localeCompare(a.createdAt || '');
    });
  }, [ventasDirectas]);

  // Editing summary (read-only reference when editing an existing sale)
  const editingSummary = useMemo(() => {
    if (!editingId) return null;
    const existing = ventasDirectas.find((v) => v.id === editingId);
    if (!existing) return null;
    return computeVentaPaymentSummary(
      { ...existing, precioVenta, cantidad, precioUnitario },
      abonosByVentaId.get(editingId) || []
    );
  }, [editingId, ventasDirectas, abonosByVentaId, precioVenta, cantidad, precioUnitario]);

  // Helper to find physical inventory unit by Serie or IMEI
  const findUnitBySerieOrImei = useCallback(
    (query: string) => {
      if (!query || !query.trim()) return null;
      const clean = canonicalCode(query);
      if (!clean || clean.length < 3) return null;

      const inUnits = inventoryUnits.find((u) => {
        const s = canonicalCode(u.serie);
        return (
          (s && s === clean) ||
          matchImei(u.imei1, query) ||
          matchImei(u.imei2, query)
        );
      });
      if (inUnits) {
        return {
          serie: inUnits.serie || '',
          imei1: inUnits.imei1 || '',
          imei2: inUnits.imei2 || '',
          producto: inUnits.producto || '',
          categoria: inUnits.categoria || '',
          proveedor: inUnits.proveedor || '',
          precioCompra: inUnits.precioCompra || 0,
        };
      }

      const inIng = ingresos.find((ing) => {
        const s = canonicalCode(ing.serie);
        return (
          (s && s === clean) ||
          matchImei(ing.imei1, query) ||
          matchImei(ing.imei2, query)
        );
      });
      if (inIng) {
        return {
          serie: inIng.serie || '',
          imei1: inIng.imei1 || '',
          imei2: inIng.imei2 || '',
          producto: inIng.producto || '',
          categoria: inIng.categoria || '',
          proveedor: inIng.proveedor || '',
          precioCompra: inIng.precioCompra || 0,
        };
      }

      return null;
    },
    [inventoryUnits, ingresos]
  );

  const applyMatchedUnit = useCallback(
    (
      matched: {
        serie?: string;
        imei1?: string;
        imei2?: string;
        producto: string;
        categoria: string;
        proveedor: string;
        precioCompra?: number;
      },
      source: 'serie' | 'imei1' | 'imei2'
    ) => {
      if (matched.producto) {
        setModelo(matched.producto);
        if (!producto) setProducto(matched.categoria || matched.producto);
      }
      if (matched.categoria) setCategoria(matched.categoria.toUpperCase());
      if (matched.proveedor) setProveedor(matched.proveedor);

      if (matched.serie && (source !== 'serie' || !serie)) {
        setSerie(matched.serie.toUpperCase());
      }
      if (matched.imei1 && (source !== 'imei1' || !imei1)) {
        setImei1(matched.imei1);
      }
      if (matched.imei2 && (source !== 'imei2' || !imei2)) {
        setImei2(matched.imei2);
      }

      if (matched.precioCompra && matched.precioCompra > 0 && (!precioCompra || precioCompra === 0)) {
        setPrecioCompra(Number(matched.precioCompra));
      }
    },
    [producto, serie, imei1, imei2, precioCompra]
  );

  const handleSerieChange = (val: string) => {
    const upper = val.toUpperCase();
    setSerie(upper);
    const matched = findUnitBySerieOrImei(upper);
    if (matched) applyMatchedUnit(matched, 'serie');
  };

  const handleImei1Change = (val: string) => {
    setImei1(val);
    const matched = findUnitBySerieOrImei(val);
    if (matched) applyMatchedUnit(matched, 'imei1');
  };

  const handleImei2Change = (val: string) => {
    setImei2(val);
    const matched = findUnitBySerieOrImei(val);
    if (matched) applyMatchedUnit(matched, 'imei2');
  };

  const handleModeloChange = (val: string) => {
    setModelo(val);
    const matchedSku = skus.find(
      (s) =>
        s.producto.trim().toLowerCase() === val.trim().toLowerCase() ||
        (s.producto.trim().length > 3 &&
          val.trim().toLowerCase().includes(s.producto.trim().toLowerCase()))
    );
    if (matchedSku) {
      if (!categoria) setCategoria(matchedSku.categoria.toUpperCase());
      if (!producto) setProducto(matchedSku.categoria || matchedSku.producto);
      if (matchedSku.precioVenta && (!precioUnitario || precioUnitario === 0) && (!precioVenta || precioVenta === 0)) {
        const unitP = roundCurrency(matchedSku.precioVenta);
        setPrecioUnitario(unitP);
        setPrecioVenta(roundCurrency(unitP * Math.max(1, cantidad)));
      }
    }
  };

  const handleClienteChange = (val: string) => {
    setCliente(val);
    const clean = val.trim().toLowerCase();
    if (!clean) return;
    const match = clientes.find(
      (c) => (c.nombre || '').trim().toLowerCase() === clean
    );
    if (match) {
      if (match.rucDni) setRucDni(match.rucDni);
      if (match.celular) setCelularCliente(match.celular);
    }
  };

  // Quantity / Unit Price / Total Price synchronized handlers
  const handleCantidadChange = (val: number) => {
    const safeQty = Math.max(1, Math.floor(val) || 1);
    setCantidad(safeQty);
    if (precioUnitario > 0) {
      const nextTotal = roundCurrency(safeQty * precioUnitario);
      setPrecioVenta(nextTotal);
      if (montoInicial > nextTotal) setMontoInicial(nextTotal);
    } else if (precioVenta > 0) {
      setPrecioUnitario(roundCurrency(precioVenta / safeQty));
    }
  };

  const handlePrecioUnitarioChange = (val: number) => {
    const safeUnit = Math.max(0, roundCurrency(val));
    setPrecioUnitario(safeUnit);
    const nextTotal = roundCurrency(safeUnit * Math.max(1, cantidad));
    setPrecioVenta(nextTotal);
    if (montoInicial > nextTotal) setMontoInicial(nextTotal);
  };

  const handlePrecioVentaTotalChange = (val: number) => {
    const safeTotal = Math.max(0, roundCurrency(val));
    setPrecioVenta(safeTotal);
    setPrecioUnitario(roundCurrency(safeTotal / Math.max(1, cantidad)));
    if (montoInicial > safeTotal) setMontoInicial(safeTotal);
  };

  // Memoized datalists
  const availableSeriesList = useMemo(() => {
    const map = new Map<string, { serie: string; producto: string; proveedor?: string }>();
    inventoryUnits.forEach((u) => {
      if (u.serie && u.serie.trim()) {
        map.set(u.serie.trim().toUpperCase(), {
          serie: u.serie.trim().toUpperCase(),
          producto: u.producto,
          proveedor: u.proveedor,
        });
      }
    });
    ingresos.forEach((i) => {
      if (i.serie && i.serie.trim() && !map.has(i.serie.trim().toUpperCase())) {
        map.set(i.serie.trim().toUpperCase(), {
          serie: i.serie.trim().toUpperCase(),
          producto: i.producto,
          proveedor: i.proveedor,
        });
      }
    });
    return Array.from(map.values()).slice(0, 200);
  }, [inventoryUnits, ingresos]);

  const availableImeisList = useMemo(() => {
    const map = new Map<string, { imei: string; producto: string; serie?: string }>();
    inventoryUnits.forEach((u) => {
      if (u.imei1 && u.imei1.trim()) {
        map.set(u.imei1.trim(), { imei: u.imei1.trim(), producto: u.producto, serie: u.serie });
      }
      if (u.imei2 && u.imei2.trim()) {
        map.set(u.imei2.trim(), { imei: u.imei2.trim(), producto: u.producto, serie: u.serie });
      }
    });
    ingresos.forEach((i) => {
      if (i.imei1 && i.imei1.trim() && !map.has(i.imei1.trim())) {
        map.set(i.imei1.trim(), { imei: i.imei1.trim(), producto: i.producto, serie: i.serie });
      }
      if (i.imei2 && i.imei2.trim() && !map.has(i.imei2.trim())) {
        map.set(i.imei2.trim(), { imei: i.imei2.trim(), producto: i.producto, serie: i.serie });
      }
    });
    return Array.from(map.values()).slice(0, 200);
  }, [inventoryUnits, ingresos]);

  const availableModelsList = useMemo(() => {
    const set = new Set<string>();
    skus.forEach((s) => s.producto && set.add(s.producto.trim()));
    inventoryUnits.forEach((u) => u.producto && set.add(u.producto.trim()));
    ingresos.forEach((i) => i.producto && set.add(i.producto.trim()));
    return Array.from(set).sort().slice(0, 150);
  }, [skus, inventoryUnits, ingresos]);

  const resetForm = () => {
    setEditingId(null);
    setFechaPedido(new Date().toISOString().split('T')[0]);
    setCliente('');
    setRucDni('');
    setCelularCliente('');
    setVendedor(currentUser?.nombre || '');
    setProducto('');
    setModelo('');
    setCantidad(1);
    setPrecioUnitario(0);
    setPrecioVenta(0);
    setPrecioCompra(0);
    setMetodoPago('YAPE');
    setMontoInicial(0);
    setNroOperacionInicial('');
    setProveedor('');
    setCategoria('');
    setSerie('');
    setImei1('');
    setImei2('');
    setDocumento('FACTURADO');
    setNroDocumento('');
    setVentaEmpresa('CORPORACION MYP S.A.C');
    setObservaciones('');
    setIsFormOpen(false);
  };

  const handleEditClick = (item: VentaDirectaItem) => {
    const sum = summaryByVentaId.get(item.id);
    setEditingId(item.id);
    setFechaPedido(item.fechaPedido);
    setCliente(item.cliente);
    setRucDni(item.rucDni || '');
    setCelularCliente(item.celularCliente || '');
    setVendedor(item.vendedor || '');
    setProducto(item.producto || '');
    setModelo(item.modelo);
    setCantidad(sum?.cantidad || item.cantidad || 1);
    setPrecioUnitario(sum?.precioUnitario || item.precioUnitario || item.precioVenta || 0);
    setPrecioVenta(item.precioVenta || 0);
    setPrecioCompra(item.precioCompra || 0);
    setMetodoPago(item.metodoPago || 'YAPE');
    setMontoInicial(sum?.totalAbonado || item.montoInicial || 0);
    setNroOperacionInicial('');
    setProveedor(item.proveedor || '');
    setCategoria(item.categoria || '');
    setSerie(item.serie || '');
    setImei1(item.imei1 || '');
    setImei2(item.imei2 || '');
    setDocumento(item.documento);
    setNroDocumento(item.nroDocumento || '');
    setVentaEmpresa(item.ventaEmpresa);
    setObservaciones(item.observaciones || '');
    setIsFormOpen(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Live preview for new sale form
  const formTotalVenta = Math.max(0, roundCurrency(precioVenta));
  const formMontoInicial = Math.max(0, Math.min(formTotalVenta, roundCurrency(montoInicial)));
  const formSaldoPendiente = Math.max(0, roundCurrency(formTotalVenta - formMontoInicial));
  const formEstadoPreview =
    formTotalVenta > 0 && formSaldoPendiente <= 0.009
      ? 'CANCELADO'
      : formMontoInicial > 0.009
      ? 'PAGO PARCIAL'
      : 'PENDIENTE';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSavingForm) return;
    if (!cliente.trim() || !modelo.trim() || formTotalVenta <= 0) return;

    setIsSavingForm(true);
    try {
      const finalModelo = modelo.trim();
      const finalProducto = finalModelo;
      const finalCategoria = categoria.trim().toUpperCase() || 'GENERAL';
      const finalNroDoc = nroDocumento.trim() || 'SIN DOCUMENTO';

      if (editingId) {
        await updateVentaDirecta(editingId, {
          fechaPedido,
          proveedor: proveedor.trim(),
          categoria: finalCategoria,
          producto: finalProducto,
          modelo: finalModelo,
          cantidad: Math.max(1, cantidad),
          precioUnitario: roundCurrency(precioUnitario || formTotalVenta / Math.max(1, cantidad)),
          serie: serie.trim().toUpperCase(),
          imei1: imei1.trim(),
          imei2: imei2.trim(),
          documento,
          nroDocumento: finalNroDoc,
          ventaEmpresa,
          precioVenta: formTotalVenta,
          precioCompra: roundCurrency(precioCompra),
          metodoPago,
          vendedor: vendedor.trim(),
          cliente: cliente.trim(),
          rucDni: rucDni.trim(),
          celularCliente: celularCliente.trim(),
          observaciones: observaciones.trim(),
        });
        setBannerSuccess({
          message: `Venta directa de ${cliente.trim()} actualizada correctamente sin alterar su historial de abonos.`,
          ventaId: editingId,
        });
      } else {
        const res = await addVentaDirecta(
          {
            fechaPedido,
            proveedor: proveedor.trim(),
            categoria: finalCategoria,
            producto: finalProducto,
            modelo: finalModelo,
            cantidad: Math.max(1, cantidad),
            precioUnitario: roundCurrency(precioUnitario || formTotalVenta / Math.max(1, cantidad)),
            serie: serie.trim().toUpperCase(),
            imei1: imei1.trim(),
            imei2: imei2.trim(),
            documento,
            nroDocumento: finalNroDoc,
            estadoPago: formEstadoPreview,
            ventaEmpresa,
            precioVenta: formTotalVenta,
            precioCompra: roundCurrency(precioCompra),
            metodoPago,
            montoInicial: formMontoInicial,
            vendedor: vendedor.trim() || currentUser?.nombre || '',
            cliente: cliente.trim(),
            rucDni: rucDni.trim(),
            celularCliente: celularCliente.trim(),
            observaciones: observaciones.trim(),
          },
          {
            montoInicial: formMontoInicial,
            metodoPago,
            nroOperacion: nroOperacionInicial.trim(),
            observaciones:
              formSaldoPendiente <= 0.009
                ? 'Pago total al registrar venta'
                : 'Adelanto inicial',
          }
        );

        setBannerSuccess({
          message: `Venta registrada para ${cliente.trim()} por ${formatMoney(formTotalVenta)} • Recibido: ${formatMoney(
            formMontoInicial
          )} • Saldo pendiente: ${formatMoney(formSaldoPendiente)} [${formEstadoPreview}].`,
          ventaId: res.venta?.id,
        });
      }

      resetForm();
    } finally {
      setIsSavingForm(false);
    }
  };

  // Dashboard KPI Calculations (Section 5)
  const dashboardStats = useMemo(() => {
    let montoTotalVenta = 0;
    let totalDineroRecibido = 0;
    let totalPendienteCobro = 0;
    let canceladasCount = 0;
    let pagoParcialCount = 0;
    let pendientesCount = 0;
    let despachadasCount = 0;
    let pendientesDespachoCount = 0;
    const clientesDeudores = new Set<string>();

    for (const venta of ventasDirectas) {
      const s = summaryByVentaId.get(venta.id);
      if (!s) continue;
      montoTotalVenta += s.totalVenta;
      totalDineroRecibido += s.totalAbonado;
      totalPendienteCobro += s.saldoPendiente;

      if (venta.despachado) {
        despachadasCount += 1;
      } else {
        pendientesDespachoCount += 1;
      }

      if (s.estadoCalculado === 'CANCELADO') {
        canceladasCount += 1;
      } else if (s.estadoCalculado === 'PAGO PARCIAL') {
        pagoParcialCount += 1;
      } else {
        pendientesCount += 1;
      }

      if (s.saldoPendiente > 0.009) {
        const docKey = (venta.rucDni || '').replace(/[^0-9A-Za-z]/g, '').toUpperCase();
        const nameKey = (venta.cliente || '').trim().toUpperCase();
        const key = docKey && docKey.length >= 6 ? `DOC:${docKey}` : `NAME:${nameKey || venta.id}`;
        clientesDeudores.add(key);
      }
    }

    const porcentajeCobradoGlobal =
      montoTotalVenta > 0
        ? Math.min(100, roundCurrency((totalDineroRecibido / montoTotalVenta) * 100))
        : 0;

    return {
      totalVentasCount: ventasDirectas.length,
      montoTotalVenta: roundCurrency(montoTotalVenta),
      totalDineroRecibido: roundCurrency(totalDineroRecibido),
      totalPendienteCobro: roundCurrency(totalPendienteCobro),
      clientesConDeudaCount: clientesDeudores.size,
      canceladasCount,
      pagoParcialCount,
      pendientesCount,
      despachadasCount,
      pendientesDespachoCount,
      conDeudaCount: pagoParcialCount + pendientesCount,
      porcentajeCobradoGlobal,
    };
  }, [ventasDirectas, summaryByVentaId]);

  const handleToggleDespachado = useCallback(
    async (venta: VentaDirectaItem) => {
      if (togglingDispatchIds.has(venta.id)) return;
      const nextDespachado = !venta.despachado;
      setTogglingDispatchIds((prev) => {
        const next = new Set(prev);
        next.add(venta.id);
        return next;
      });
      try {
        await updateVentaDirecta(
          venta.id,
          nextDespachado
            ? {
                despachado: true,
                fechaDespacho: new Date().toISOString(),
                despachadoPor: currentUser?.nombre || currentUser?.username || 'Usuario',
              }
            : {
                despachado: false,
                fechaDespacho: '',
                despachadoPor: '',
              }
        );
      } finally {
        setTogglingDispatchIds((prev) => {
          const next = new Set(prev);
          next.delete(venta.id);
          return next;
        });
      }
    },
    [togglingDispatchIds, updateVentaDirecta, currentUser]
  );

  const filteredVentas = useMemo(() => {
    const q = (deferredSearch || '').toLowerCase().trim();
    const desde = filterFechaDesde.trim();
    const hasta = filterFechaHasta.trim();
    const hasFilters =
      q.length > 0 ||
      filterEmpresa !== 'TODAS' ||
      filterDocumento !== 'TODOS' ||
      filterEstadoPago !== 'TODOS' ||
      filterDespacho !== 'TODOS' ||
      desde.length > 0 ||
      hasta.length > 0;
    if (!hasFilters) return sortedVentasDirectas;

    return sortedVentasDirectas.filter((item) => {
      const summary = summaryByVentaId.get(item.id);
      if (q) {
        const codigo = getVentaCodigoDisplay(item).toLowerCase();
        const prod = (item.producto || '').toLowerCase();
        const mod = (item.modelo || '').toLowerCase();
        const cli = (item.cliente || '').toLowerCase();
        const cel = (item.celularCliente || '').toLowerCase();
        const nro = (item.nroDocumento || '').toLowerCase();
        const ven = (item.vendedor || '').toLowerCase();
        const ruc = (item.rucDni || '').toLowerCase();
        const ser = (item.serie || '').toLowerCase();
        const i1 = (item.imei1 || '').toLowerCase();
        const i2 = (item.imei2 || '').toLowerCase();

        const detailMatch = Array.isArray(item.itemsDetalle)
          ? item.itemsDetalle.some(
              (det) =>
                (det.modelo || '').toLowerCase().includes(q) ||
                (det.producto || '').toLowerCase().includes(q) ||
                (det.serie || '').toLowerCase().includes(q) ||
                (det.imei1 || '').toLowerCase().includes(q) ||
                (det.imei2 || '').toLowerCase().includes(q)
            )
          : false;

        const match =
          codigo.includes(q) ||
          prod.includes(q) ||
          mod.includes(q) ||
          cli.includes(q) ||
          cel.includes(q) ||
          nro.includes(q) ||
          ven.includes(q) ||
          ruc.includes(q) ||
          ser.includes(q) ||
          i1.includes(q) ||
          i2.includes(q) ||
          detailMatch;
        if (!match) return false;
      }

      if (desde || hasta) {
        const fechaItem = (item.fechaPedido || '').trim().slice(0, 10);
        if (!fechaItem) return false;
        if (desde && fechaItem < desde) return false;
        if (hasta && fechaItem > hasta) return false;
      }

      if (filterEmpresa !== 'TODAS') {
        const emp = (item.ventaEmpresa || '').toUpperCase();
        const target = filterEmpresa.toUpperCase();
        if (emp !== target && !emp.includes(target.split(' ')[0])) {
          return false;
        }
      }

      if (filterDocumento !== 'TODOS' && item.documento !== filterDocumento) {
        return false;
      }

      if (filterEstadoPago !== 'TODOS' && summary) {
        if (filterEstadoPago === 'CON_DEUDA') {
          if (summary.saldoPendiente <= 0.009) return false;
        } else if (summary.estadoCalculado !== filterEstadoPago) {
          return false;
        }
      }

      if (filterDespacho === 'DESPACHADO' && !item.despachado) {
        return false;
      }
      if (filterDespacho === 'PENDIENTE_DESPACHO' && item.despachado) {
        return false;
      }

      return true;
    });
  }, [
    sortedVentasDirectas,
    summaryByVentaId,
    deferredSearch,
    filterEmpresa,
    filterDocumento,
    filterEstadoPago,
    filterDespacho,
    filterFechaDesde,
    filterFechaHasta,
  ]);

  const filteredMarginStats = useMemo(() => {
    let ventaConCosto = 0;
    let totalCosto = 0;
    let totalGanancia = 0;
    let countConCosto = 0;
    for (const v of filteredVentas) {
      const m = marginByVentaId.get(v.id);
      const s = summaryByVentaId.get(v.id);
      if (m?.hasCost && s) {
        ventaConCosto += s.totalVenta;
        totalCosto += m.costo;
        totalGanancia += m.ganancia;
        countConCosto += 1;
      }
    }
    const margenPromedioPct =
      ventaConCosto > 0 ? roundCurrency((totalGanancia / ventaConCosto) * 100) : 0;
    return {
      totalCosto: roundCurrency(totalCosto),
      totalGanancia: roundCurrency(totalGanancia),
      margenPromedioPct,
      countConCosto,
    };
  }, [filteredVentas, marginByVentaId, summaryByVentaId]);

  const handleExportExcel = () => {
    let sumTotal = 0;
    let sumCosto = 0;
    let sumGanancia = 0;
    let sumVentaConCosto = 0;
    let sumAbonado = 0;
    let sumSaldo = 0;

    const excelRows = filteredVentas.map((v) => {
      const s = summaryByVentaId.get(v.id)!;
      const m = marginByVentaId.get(v.id);
      sumTotal += s.totalVenta;
      sumAbonado += s.totalAbonado;
      sumSaldo += s.saldoPendiente;
      if (m?.hasCost) {
        sumCosto += m.costo;
        sumGanancia += m.ganancia;
        sumVentaConCosto += s.totalVenta;
      }

      return {
        'Código Venta': getVentaCodigoDisplay(v),
        'Fecha Venta': v.fechaPedido || '',
        'Cliente': v.cliente || '',
        'DNI / RUC': v.rucDni || '',
        'Celular': v.celularCliente || '',
        'Producto': v.producto || v.modelo || '',
        'Modelo': v.modelo || '',
        'Cantidad': s.cantidad,
        'Precio Unitario (S/)': roundCurrency(s.precioUnitario),
        'Total Venta (S/)': roundCurrency(s.totalVenta),
        'Costo Compra (S/)': m?.hasCost ? roundCurrency(m.costo) : 0,
        'Ganancia (S/)': m?.hasCost ? roundCurrency(m.ganancia) : 0,
        'Margen (%)': m?.hasCost ? `${m.margenPct.toFixed(1)}%` : 'Sin costo',
        'Total Abonado (S/)': roundCurrency(s.totalAbonado),
        'Saldo Pendiente (S/)': roundCurrency(s.saldoPendiente),
        '% Pagado': `${s.porcentajePagado.toFixed(1)}%`,
        'Estado Pago': s.estadoCalculado,
        'Despachado': v.despachado ? 'SÍ' : 'NO',
        'Fecha Despacho': v.despachado && v.fechaDespacho ? formatFechaHoraAbono(v.fechaDespacho) : '',
        'Despachado Por': v.despachado ? v.despachadoPor || '' : '',
        'N° Abonos': s.abonosOrdenados.length,
        'Último Abono': formatFechaHoraAbono(s.fechaUltimoAbono),
        'Documento': v.documento || '',
        'N° Documento': v.nroDocumento || '',
        'Venta Empresa': v.ventaEmpresa || '',
        'Vendedor': v.vendedor || '',
        'Serie': v.serie || '',
        'IMEI 1': v.imei1 || '',
        'Observaciones': v.observaciones || '',
      };
    });

    excelRows.push({
      'Código Venta': 'TOTALES',
      'Fecha Venta': '',
      'Cliente': `${filteredVentas.length} ventas`,
      'DNI / RUC': '',
      'Celular': '',
      'Producto': '',
      'Modelo': '',
      'Cantidad': filteredVentas.reduce((acc, v) => acc + (summaryByVentaId.get(v.id)?.cantidad || 1), 0),
      'Precio Unitario (S/)': 0,
      'Total Venta (S/)': roundCurrency(sumTotal),
      'Costo Compra (S/)': roundCurrency(sumCosto),
      'Ganancia (S/)': roundCurrency(sumGanancia),
      'Margen (%)':
        sumVentaConCosto > 0
          ? `${roundCurrency((sumGanancia / sumVentaConCosto) * 100).toFixed(1)}%`
          : 'Sin costo',
      'Total Abonado (S/)': roundCurrency(sumAbonado),
      'Saldo Pendiente (S/)': roundCurrency(sumSaldo),
      '% Pagado': sumTotal > 0 ? `${Math.min(100, roundCurrency((sumAbonado / sumTotal) * 100)).toFixed(1)}%` : '0.0%',
      'Estado Pago': '',
      'Despachado': `${filteredVentas.filter((v) => v.despachado).length} despachadas`,
      'Fecha Despacho': '',
      'Despachado Por': '',
      'N° Abonos': 0,
      'Último Abono': '',
      'Documento': '',
      'N° Documento': '',
      'Venta Empresa': '',
      'Vendedor': '',
      'Serie': '',
      'IMEI 1': '',
      'Observaciones': '',
    });

    const ws = XLSX.utils.json_to_sheet(excelRows);
    ws['!cols'] = [
      { wch: 16 },
      { wch: 13 },
      { wch: 26 },
      { wch: 14 },
      { wch: 14 },
      { wch: 22 },
      { wch: 26 },
      { wch: 10 },
      { wch: 16 },
      { wch: 16 },
      { wch: 16 },
      { wch: 16 },
      { wch: 12 },
      { wch: 16 },
      { wch: 16 },
      { wch: 11 },
      { wch: 15 },
      { wch: 14 },
      { wch: 20 },
      { wch: 18 },
      { wch: 10 },
      { wch: 22 },
      { wch: 14 },
      { wch: 18 },
      { wch: 24 },
      { wch: 16 },
      { wch: 20 },
      { wch: 18 },
      { wch: 28 },
    ];

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Ventas_Directas');
    const dateSuffix =
      filterFechaDesde && filterFechaHasta
        ? `${filterFechaDesde}_al_${filterFechaHasta}`
        : filterFechaDesde || filterFechaHasta || new Date().toISOString().split('T')[0];
    XLSX.writeFile(wb, `Ventas_Directas_${dateSuffix}.xlsx`);
  };

  return (
    <div className="space-y-6">
      {/* Header Bar */}
      <div className="bg-[#0d1527] p-5 rounded-2xl border border-[#1d293d] shadow-md flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <div className="flex items-center gap-2">
            <div className="p-2 bg-sky-500/10 text-sky-400 rounded-xl border border-sky-500/20">
              <ShoppingBag className="w-5 h-5" />
            </div>
            <h2 className="text-lg font-bold text-white">Registro de Ventas Directas</h2>
          </div>
          <p className="text-xs text-slate-400 mt-1">
            Control integral de ventas directas, adelantos iniciales, historial de abonos y cuentas por cobrar.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            id="open-bulk-vd-modal-btn"
            type="button"
            onClick={() => setIsBulkModalOpen(true)}
            className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs rounded-xl shadow-md flex items-center gap-2 transition cursor-pointer"
          >
            <Layers className="w-4 h-4" />
            Registro Masivo
          </button>

          <button
            id="toggle-venta-directa-form-btn"
            type="button"
            onClick={() => {
              if (isFormOpen) {
                resetForm();
              } else {
                setVendedor(currentUser?.nombre || '');
                setIsFormOpen(true);
              }
            }}
            className="px-4 py-2.5 bg-sky-600/90 hover:bg-sky-500 text-white font-bold text-xs rounded-xl shadow-sm flex items-center gap-2 transition cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            {isFormOpen ? 'Cerrar Formulario' : 'Venta Individual'}
          </button>
        </div>
      </div>

      {/* Success Toast / Banner */}
      {bannerSuccess && (
        <div className="p-3.5 bg-emerald-500/10 border border-emerald-500/30 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2.5 text-emerald-400 font-semibold">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{bannerSuccess.message}</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {bannerSuccess.ventaId && (
              <button
                type="button"
                onClick={() => setAbonosModalVentaId(bannerSuccess.ventaId!)}
                className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-[11px] rounded-xl cursor-pointer transition flex items-center gap-1"
              >
                <Wallet className="w-3.5 h-3.5" />
                Ver Historial / Abonos
              </button>
            )}
            <button
              type="button"
              onClick={() => setBannerSuccess(null)}
              className="px-2 py-1 text-slate-400 hover:text-white font-bold cursor-pointer"
            >
              ✕
            </button>
          </div>
        </div>
      )}

      {/* Dashboard de Ventas Pendientes y Cobranzas (6 KPI Cards - Section 5) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {/* KPI 1: Total de ventas directas */}
        <div className="bg-[#0b1324] border border-[#1b2842] rounded-2xl p-4 flex items-center justify-between shadow-sm">
          <div>
            <p className="text-[10px] sm:text-[11px] font-extrabold text-slate-400 uppercase tracking-wider">
              TOTAL VENTAS DIRECTAS
            </p>
            <div className="flex items-baseline gap-2 mt-1">
              <span className="text-2xl font-extrabold text-white font-mono">
                {dashboardStats.totalVentasCount}
              </span>
              <span className="text-xs font-bold text-sky-400 font-mono">
                ({formatMoney(dashboardStats.montoTotalVenta)})
              </span>
            </div>
          </div>
          <div className="w-10 h-10 rounded-2xl bg-cyan-500/10 border border-cyan-500/20 text-cyan-400 flex items-center justify-center shrink-0">
            <Receipt className="w-5 h-5" />
          </div>
        </div>

        {/* KPI 2: Total dinero recibido */}
        <div className="bg-[#0b1324] border border-[#1b2842] rounded-2xl p-4 flex items-center justify-between shadow-sm">
          <div>
            <p className="text-[10px] sm:text-[11px] font-extrabold text-slate-400 uppercase tracking-wider">
              TOTAL DINERO RECIBIDO
            </p>
            <p className="text-2xl font-extrabold text-emerald-400 mt-1 font-mono">
              {formatMoney(dashboardStats.totalDineroRecibido)}
            </p>
            <p className="text-[11px] text-slate-400 mt-0.5">
              {dashboardStats.porcentajeCobradoGlobal.toFixed(1)}% cobrado del total
            </p>
          </div>
          <div className="w-10 h-10 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 flex items-center justify-center shrink-0">
            <DollarSign className="w-5 h-5" />
          </div>
        </div>

        {/* KPI 3: Total pendiente de cobro */}
        <button
          type="button"
          onClick={() =>
            setFilterEstadoPago(filterEstadoPago === 'CON_DEUDA' ? 'TODOS' : 'CON_DEUDA')
          }
          className="text-left bg-[#0b1324] border border-rose-500/30 hover:border-rose-500/50 rounded-2xl p-4 flex items-center justify-between shadow-sm transition cursor-pointer"
        >
          <div>
            <p className="text-[10px] sm:text-[11px] font-extrabold text-slate-400 uppercase tracking-wider">
              TOTAL PENDIENTE DE COBRO
            </p>
            <p className="text-2xl font-extrabold text-rose-400 mt-1 font-mono">
              {formatMoney(dashboardStats.totalPendienteCobro)}
            </p>
            <p className="text-[11px] text-slate-400 mt-0.5">
              {dashboardStats.conDeudaCount} venta(s) por cobrar
            </p>
          </div>
          <div className="w-10 h-10 rounded-2xl bg-rose-500/10 border border-rose-500/20 text-rose-400 flex items-center justify-center shrink-0">
            <AlertCircle className="w-5 h-5" />
          </div>
        </button>

        {/* KPI 4: Cantidad de clientes con deuda */}
        <button
          type="button"
          onClick={() =>
            setFilterEstadoPago(filterEstadoPago === 'CON_DEUDA' ? 'TODOS' : 'CON_DEUDA')
          }
          className="text-left bg-[#0b1324] border border-[#1b2842] hover:border-amber-500/40 rounded-2xl p-4 flex items-center justify-between shadow-sm transition cursor-pointer"
        >
          <div>
            <p className="text-[10px] sm:text-[11px] font-extrabold text-slate-400 uppercase tracking-wider">
              CLIENTES CON DEUDA
            </p>
            <div className="flex items-baseline gap-2 mt-1">
              <span className="text-2xl font-extrabold text-amber-400 font-mono">
                {dashboardStats.clientesConDeudaCount}
              </span>
              <span className="text-xs font-semibold text-slate-400">
                {dashboardStats.clientesConDeudaCount === 1 ? 'cliente activo' : 'clientes activos'}
              </span>
            </div>
          </div>
          <div className="w-10 h-10 rounded-2xl bg-amber-500/10 border border-amber-500/20 text-amber-400 flex items-center justify-center shrink-0">
            <Users className="w-5 h-5" />
          </div>
        </button>

        {/* KPI 5: Ventas canceladas */}
        <button
          type="button"
          onClick={() =>
            setFilterEstadoPago(filterEstadoPago === 'CANCELADO' ? 'TODOS' : 'CANCELADO')
          }
          className="text-left bg-[#0b1324] border border-[#1b2842] hover:border-emerald-500/40 rounded-2xl p-4 flex items-center justify-between shadow-sm transition cursor-pointer"
        >
          <div>
            <p className="text-[10px] sm:text-[11px] font-extrabold text-slate-400 uppercase tracking-wider">
              VENTAS CANCELADAS
            </p>
            <div className="flex items-baseline gap-2 mt-1">
              <span className="text-2xl font-extrabold text-emerald-400 font-mono">
                {dashboardStats.canceladasCount}
              </span>
              <span className="text-xs font-semibold text-slate-400">pagadas al 100%</span>
            </div>
          </div>
          <div className="w-10 h-10 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 flex items-center justify-center shrink-0">
            <CheckCircle2 className="w-5 h-5" />
          </div>
        </button>

        {/* KPI 6: Ventas con pagos parciales */}
        <button
          type="button"
          onClick={() =>
            setFilterEstadoPago(filterEstadoPago === 'PAGO PARCIAL' ? 'TODOS' : 'PAGO PARCIAL')
          }
          className="text-left bg-[#0b1324] border border-[#1b2842] hover:border-amber-500/40 rounded-2xl p-4 flex items-center justify-between shadow-sm transition cursor-pointer"
        >
          <div>
            <p className="text-[10px] sm:text-[11px] font-extrabold text-slate-400 uppercase tracking-wider">
              VENTAS CON PAGOS PARCIALES
            </p>
            <div className="flex items-baseline gap-2 mt-1">
              <span className="text-2xl font-extrabold text-amber-400 font-mono">
                {dashboardStats.pagoParcialCount}
              </span>
              <span className="text-xs font-semibold text-slate-400">
                • {dashboardStats.pendientesCount} sin pagos
              </span>
            </div>
          </div>
          <div className="w-10 h-10 rounded-2xl bg-sky-500/10 border border-sky-500/20 text-sky-400 flex items-center justify-center shrink-0">
            <Clock className="w-5 h-5" />
          </div>
        </button>
      </div>

      {/* Form Collapsible */}
      {isFormOpen && (
        <form
          onSubmit={handleSubmit}
          className="bg-[#0d1527] p-6 rounded-2xl border border-[#1d293d] shadow-md space-y-5 animate-in fade-in zoom-in-95 duration-150 text-slate-200"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[#1d293d] pb-3">
            <h3 className="font-bold text-white text-sm flex items-center gap-2">
              <FileText className="w-4 h-4 text-sky-400" />
              {editingId ? 'Editar Venta Directa' : 'Nueva Venta Directa (Con Control de Adelantos y Abonos)'}
            </h3>
            <span className="text-[10px] font-extrabold px-2.5 py-1 rounded-md bg-amber-500/10 border border-amber-500/30 text-amber-300 uppercase tracking-wide flex items-center gap-1 self-start sm:self-auto">
              <ShieldAlert className="w-3.5 h-3.5 text-amber-400" />
              Registro Informativo (NO Descuenta Stock)
            </span>
          </div>

          {/* Section 1: Datos del Cliente y Fecha */}
          <div className="space-y-3">
            <p className="text-[11px] font-extrabold uppercase tracking-wider text-sky-400">
              1. Datos del Cliente y Venta
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  FECHA DE VENTA *
                </label>
                <input
                  id="vd-fecha-input"
                  type="date"
                  required
                  value={fechaPedido}
                  onChange={(e) => setFechaPedido(e.target.value)}
                  className="w-full px-3 py-2 bg-[#0b1324] border border-slate-700/80 rounded-xl text-xs font-medium text-white focus:ring-2 focus:ring-sky-500 outline-none"
                />
              </div>

              <div className="lg:col-span-2">
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  NOMBRE DEL CLIENTE *
                </label>
                <input
                  id="vd-cliente-input"
                  type="text"
                  list="vd-clientes-datalist"
                  required
                  placeholder="Nombre completo o Razón Social"
                  value={cliente}
                  onChange={(e) => handleClienteChange(e.target.value)}
                  className="w-full px-3 py-2 bg-[#0b1324] border border-slate-700/80 rounded-xl text-xs font-medium text-white placeholder-slate-500 focus:ring-2 focus:ring-sky-500 outline-none"
                />
                <datalist id="vd-clientes-datalist">
                  {clientes.map((c) => (
                    <option key={c.id} value={c.nombre}>
                      {c.rucDni ? `DNI/RUC: ${c.rucDni}` : ''} {c.celular ? `• Cel: ${c.celular}` : ''}
                    </option>
                  ))}
                </datalist>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  DNI O RUC
                </label>
                <input
                  id="vd-ruc-dni-input"
                  type="text"
                  placeholder="DNI 8 dgt / RUC 11 dgt"
                  value={rucDni}
                  onChange={(e) => setRucDni(e.target.value)}
                  className="w-full px-3 py-2 bg-[#0b1324] border border-slate-700/80 rounded-xl text-xs font-mono text-white placeholder-slate-500 focus:ring-2 focus:ring-sky-500 outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  NÚMERO DE CELULAR
                </label>
                <input
                  id="vd-celular-input"
                  type="tel"
                  placeholder="Ej. 987654321"
                  value={celularCliente}
                  onChange={(e) => setCelularCliente(e.target.value)}
                  className="w-full px-3 py-2 bg-[#0b1324] border border-slate-700/80 rounded-xl text-xs font-mono text-white placeholder-slate-500 focus:ring-2 focus:ring-sky-500 outline-none"
                />
              </div>
            </div>
          </div>

          {/* Section 2: Modelo, Categoría, Cantidad y Precios */}
          <div className="space-y-3 pt-2 border-t border-[#1d293d]/80">
            <p className="text-[11px] font-extrabold uppercase tracking-wider text-sky-400">
              2. Modelo y Monto de Venta
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3.5">
              <div className="lg:col-span-3">
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  MODELO DEL PRODUCTO *
                </label>
                <input
                  id="vd-modelo-input"
                  type="text"
                  list="vd-modelo-datalist"
                  required
                  placeholder="Ej. HP Pavilion 15 / S24 Ultra 256GB"
                  value={modelo}
                  onChange={(e) => handleModeloChange(e.target.value)}
                  className="w-full px-3 py-2 bg-[#0b1324] border border-slate-700/80 rounded-xl text-xs font-medium text-white placeholder-slate-500 focus:ring-2 focus:ring-sky-500 outline-none"
                />
                <datalist id="vd-modelo-datalist">
                  {availableModelsList.map((m, idx) => (
                    <option key={`mod-${idx}`} value={m} />
                  ))}
                </datalist>
              </div>

              <div className="lg:col-span-2">
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  CATEGORÍA
                </label>
                <input
                  id="vd-categoria-input"
                  type="text"
                  list="vd-cat-datalist"
                  placeholder="Ej. LAPTOPS"
                  value={categoria}
                  onChange={(e) => setCategoria(e.target.value.toUpperCase())}
                  className="w-full px-3 py-2 bg-[#0b1324] border border-slate-700/80 rounded-xl text-xs uppercase font-medium text-white placeholder-slate-500 focus:ring-2 focus:ring-sky-500 outline-none"
                />
                <datalist id="vd-cat-datalist">
                  {categorias.map((c) => (
                    <option key={c.id} value={c.nombre} />
                  ))}
                </datalist>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  CANTIDAD *
                </label>
                <input
                  id="vd-cantidad-input"
                  type="number"
                  min="1"
                  step="1"
                  required
                  value={cantidad}
                  onChange={(e) => handleCantidadChange(parseInt(e.target.value, 10) || 1)}
                  className="w-full px-3 py-2 bg-[#0b1324] border border-slate-700/80 rounded-xl text-xs font-bold font-mono text-white focus:ring-2 focus:ring-sky-500 outline-none"
                />
              </div>

              <div className="lg:col-span-2">
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  PRECIO UNIT. (S/) *
                </label>
                <input
                  id="vd-precio-unitario-input"
                  type="number"
                  step="0.01"
                  min="0"
                  required
                  value={precioUnitario || ''}
                  placeholder="0.00"
                  onChange={(e) => handlePrecioUnitarioChange(parseFloat(e.target.value) || 0)}
                  className="w-full px-3 py-2 bg-[#0b1324] border border-slate-700/80 rounded-xl text-xs font-bold font-mono text-white focus:ring-2 focus:ring-sky-500 outline-none"
                />
              </div>

              <div className="lg:col-span-2">
                <label className="block text-xs font-semibold text-emerald-400 mb-1">
                  PRECIO TOTAL DE LA VENTA (S/) *
                </label>
                <input
                  id="vd-precio-venta-input"
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  value={precioVenta || ''}
                  placeholder="0.00"
                  onChange={(e) => handlePrecioVentaTotalChange(parseFloat(e.target.value) || 0)}
                  className="w-full px-3 py-2 bg-[#0b1324] border border-emerald-500/40 rounded-xl text-xs font-extrabold font-mono text-white focus:ring-2 focus:ring-emerald-500 outline-none"
                />
              </div>

              <div className="lg:col-span-2">
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label className="block text-xs font-semibold text-slate-300">
                    PRECIO COMPRA (S/)
                  </label>
                  {formTotalVenta > 0 && precioCompra > 0 && (
                    <span
                      className={`text-[10px] font-mono font-extrabold ${
                        formTotalVenta - precioCompra >= 0 ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      Gan: {formTotalVenta - precioCompra >= 0 ? '+' : ''}
                      {formatMoney(roundCurrency(formTotalVenta - precioCompra))} (
                      {roundCurrency(((formTotalVenta - precioCompra) / formTotalVenta) * 100).toFixed(1)}
                      %)
                    </span>
                  )}
                </div>
                <input
                  id="vd-precio-compra-input"
                  type="number"
                  step="0.01"
                  min="0"
                  value={precioCompra || ''}
                  placeholder="0.00"
                  onChange={(e) => setPrecioCompra(parseFloat(e.target.value) || 0)}
                  className="w-full px-3 py-2 bg-[#0b1324] border border-slate-700/80 rounded-xl text-xs font-bold font-mono text-white focus:ring-2 focus:ring-sky-500 outline-none"
                />
              </div>
            </div>
          </div>

          {/* Section 3: Pago Inicial y Cálculo de Saldo */}
          <div className="space-y-3 pt-2 border-t border-[#1d293d]/80">
            <p className="text-[11px] font-extrabold uppercase tracking-wider text-sky-400">
              3. Pago Inicial / Adelanto y Saldo Pendiente
            </p>

            {editingId && editingSummary ? (
              <div className="bg-[#0b1324] border border-sky-500/30 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="grid grid-cols-3 gap-4 text-xs">
                  <div>
                    <p className="text-[10px] text-slate-400 uppercase font-bold">Total Venta</p>
                    <p className="font-mono font-extrabold text-white text-sm">
                      {formatMoney(editingSummary.totalVenta)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] text-slate-400 uppercase font-bold">Total Abonado</p>
                    <p className="font-mono font-extrabold text-emerald-400 text-sm">
                      {formatMoney(editingSummary.totalAbonado)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] text-slate-400 uppercase font-bold">Saldo Pendiente</p>
                    <p className="font-mono font-extrabold text-rose-400 text-sm">
                      {formatMoney(editingSummary.saldoPendiente)}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-[11px] text-slate-400">
                    Los pagos anteriores se conservan intactos.
                  </span>
                  <button
                    type="button"
                    onClick={() => setAbonosModalVentaId(editingId)}
                    className="px-3 py-1.5 bg-sky-600 hover:bg-sky-500 text-white font-bold text-xs rounded-xl cursor-pointer transition flex items-center gap-1.5 shrink-0"
                  >
                    <Wallet className="w-3.5 h-3.5" />
                    Abrir Historial de Abonos
                  </button>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
                <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">
                      MÉTODO DE PAGO *
                    </label>
                    <select
                      id="vd-metodo-pago-select"
                      required
                      value={metodoPago}
                      onChange={(e) => setMetodoPago(e.target.value as MetodoPagoVentaDirecta)}
                      className="w-full px-3 py-2 bg-[#0b1324] border border-slate-700/80 rounded-xl text-xs font-bold text-white focus:ring-2 focus:ring-sky-500 outline-none cursor-pointer"
                    >
                      {METODOS_PAGO_VENTA_DIRECTA.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-xs font-semibold text-slate-300">
                        MONTO RECIBIDO INICIAL (S/)
                      </label>
                    </div>
                    <input
                      id="vd-monto-inicial-input"
                      type="number"
                      step="0.01"
                      min="0"
                      max={formTotalVenta || undefined}
                      placeholder="0.00 (Ej. 20 o 50)"
                      value={montoInicial || ''}
                      onChange={(e) => {
                        const raw = parseFloat(e.target.value) || 0;
                        setMontoInicial(Math.max(0, raw));
                      }}
                      className="w-full px-3 py-2 bg-[#0b1324] border border-sky-500/40 rounded-xl text-xs font-extrabold font-mono text-white focus:ring-2 focus:ring-sky-500 outline-none"
                    />
                    <div className="flex items-center gap-1.5 mt-1.5">
                      <button
                        type="button"
                        onClick={() => setMontoInicial(0)}
                        className="px-2 py-0.5 text-[10px] font-bold rounded-md bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer transition"
                      >
                        S/ 0 (Pendiente)
                      </button>
                      <button
                        type="button"
                        onClick={() => setMontoInicial(formTotalVenta)}
                        className="px-2 py-0.5 text-[10px] font-bold rounded-md bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-400 border border-emerald-500/30 cursor-pointer transition"
                      >
                        100% Cancelado
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">
                      N° OPERACIÓN (OPCIONAL)
                    </label>
                    <input
                      id="vd-nro-op-inicial-input"
                      type="text"
                      placeholder="Ej. YAPE-849201"
                      value={nroOperacionInicial}
                      onChange={(e) => setNroOperacionInicial(e.target.value)}
                      className="w-full px-3 py-2 bg-[#0b1324] border border-slate-700/80 rounded-xl text-xs font-mono text-white placeholder-slate-500 focus:ring-2 focus:ring-sky-500 outline-none"
                    />
                  </div>
                </div>

                {/* Live Balance Summary Box */}
                <div className="lg:col-span-5 bg-[#0b1324] border border-[#1b2842] rounded-2xl p-3.5 flex flex-col justify-between">
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                      Resumen Automático de Deuda
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                        formEstadoPreview === 'CANCELADO'
                          ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                          : formEstadoPreview === 'PAGO PARCIAL'
                          ? 'bg-amber-500/15 text-amber-400 border border-amber-500/30'
                          : 'bg-rose-500/15 text-rose-400 border border-rose-500/30'
                      }`}
                    >
                      {formEstadoPreview}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-xs">
                    <div>
                      <p className="text-[10px] text-slate-400">Total Venta</p>
                      <p className="font-mono font-bold text-white">{formatMoney(formTotalVenta)}</p>
                    </div>
                    <div>
                      <p className="text-[10px] text-slate-400">Adelanto Inicial</p>
                      <p className="font-mono font-bold text-emerald-400">
                        {formatMoney(formMontoInicial)}
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px] text-slate-400">Saldo Pendiente</p>
                      <p
                        className={`font-mono font-extrabold ${
                          formSaldoPendiente > 0 ? 'text-rose-400' : 'text-emerald-400'
                        }`}
                      >
                        {formatMoney(formSaldoPendiente)}
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Section 4: Facturación, Series e IMEIs (Campos comerciales existentes) */}
          <div className="space-y-3 pt-2 border-t border-[#1d293d]/80">
            <p className="text-[11px] font-extrabold uppercase tracking-wider text-slate-400">
              4. Facturación, Serie / IMEI y Observaciones
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
              <div>
                <label className="block text-xs font-semibold text-sky-400 mb-1">
                  VENTA DE EMPRESA
                </label>
                <select
                  id="vd-empresa-select"
                  required
                  value={ventaEmpresa}
                  onChange={(e) => setVentaEmpresa(e.target.value as EmpresaVentaDirecta)}
                  className="w-full px-3 py-2 bg-[#0b1324] border border-sky-500/40 rounded-xl text-xs font-bold text-sky-300 focus:ring-2 focus:ring-sky-500 outline-none cursor-pointer"
                >
                  <option value="CORPORACION MYP S.A.C">CORPORACION MYP S.A.C</option>
                  <option value="NESSOUL E.I.R.L">NESSOUL E.I.R.L</option>
                  <option value="NESSA SHOP E.I.R.L">NESSA SHOP E.I.R.L</option>
                  <option value="KANGSAN SHOP PERU E.I.R.L">KANGSAN SHOP PERU E.I.R.L</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">DOCUMENTO</label>
                <select
                  id="vd-documento-select"
                  required
                  value={documento}
                  onChange={(e) => setDocumento(e.target.value as TipoDocumentoVentaDirecta)}
                  className="w-full px-3 py-2 bg-[#0b1324] border border-slate-700/80 rounded-xl text-xs font-bold text-white focus:ring-2 focus:ring-sky-500 outline-none cursor-pointer"
                >
                  <option value="FACTURADO">FACTURADO</option>
                  <option value="BOLETA">BOLETA</option>
                  <option value="PASE">PASE</option>
                  <option value="LIBRE">LIBRE</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  N° DOCUMENTO (OPCIONAL)
                </label>
                <input
                  id="vd-nro-doc-input"
                  type="text"
                  placeholder="Ej. F001-0004921"
                  value={nroDocumento}
                  onChange={(e) => setNroDocumento(e.target.value)}
                  className="w-full px-3 py-2 bg-[#0b1324] border border-slate-700/80 rounded-xl text-xs font-bold uppercase text-white placeholder-slate-500 focus:ring-2 focus:ring-sky-500 outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">VENDEDOR</label>
                <input
                  id="vd-vendedor-input"
                  type="text"
                  placeholder="Nombre del vendedor"
                  value={vendedor}
                  onChange={(e) => setVendedor(e.target.value)}
                  className="w-full px-3 py-2 bg-[#0b1324] border border-slate-700/80 rounded-xl text-xs font-medium text-white placeholder-slate-500 focus:ring-2 focus:ring-sky-500 outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">SERIE</label>
                <input
                  id="vd-serie-input"
                  type="text"
                  list="vd-serie-datalist"
                  placeholder="Serie del equipo (opcional)"
                  value={serie}
                  onChange={(e) => handleSerieChange(e.target.value)}
                  className="w-full px-3 py-2 bg-[#0b1324] border border-slate-700/80 rounded-xl text-xs font-mono uppercase text-white placeholder-slate-500 focus:ring-2 focus:ring-sky-500 outline-none"
                />
                <datalist id="vd-serie-datalist">
                  {availableSeriesList.map((item, idx) => (
                    <option key={`ser-${idx}`} value={item.serie}>
                      {item.producto} — Prov: {item.proveedor || 'N/A'}
                    </option>
                  ))}
                </datalist>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">IMEI 1</label>
                <input
                  id="vd-imei1-input"
                  type="text"
                  list="vd-imei1-datalist"
                  placeholder="IMEI 1 (opcional)"
                  value={imei1}
                  onChange={(e) => handleImei1Change(e.target.value)}
                  className="w-full px-3 py-2 bg-[#0b1324] border border-slate-700/80 rounded-xl text-xs font-mono text-white placeholder-slate-500 focus:ring-2 focus:ring-sky-500 outline-none"
                />
                <datalist id="vd-imei1-datalist">
                  {availableImeisList.map((item, idx) => (
                    <option key={`i1-${idx}`} value={item.imei}>
                      {item.producto} {item.serie ? `(Serie: ${item.serie})` : ''}
                    </option>
                  ))}
                </datalist>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">IMEI 2</label>
                <input
                  id="vd-imei2-input"
                  type="text"
                  list="vd-imei2-datalist"
                  placeholder="IMEI 2 (opcional)"
                  value={imei2}
                  onChange={(e) => handleImei2Change(e.target.value)}
                  className="w-full px-3 py-2 bg-[#0b1324] border border-slate-700/80 rounded-xl text-xs font-mono text-white placeholder-slate-500 focus:ring-2 focus:ring-sky-500 outline-none"
                />
                <datalist id="vd-imei2-datalist">
                  {availableImeisList.map((item, idx) => (
                    <option key={`i2-${idx}`} value={item.imei}>
                      {item.producto}
                    </option>
                  ))}
                </datalist>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  OBSERVACIONES
                </label>
                <input
                  id="vd-observaciones-input"
                  type="text"
                  placeholder="Acuerdo, fecha estimada de saldo..."
                  value={observaciones}
                  onChange={(e) => setObservaciones(e.target.value)}
                  className="w-full px-3 py-2 bg-[#0b1324] border border-slate-700/80 rounded-xl text-xs font-medium text-white placeholder-slate-500 focus:ring-2 focus:ring-sky-500 outline-none"
                />
              </div>
            </div>
          </div>

          <div className="pt-2 flex justify-end gap-2 border-t border-[#1d293d]">
            <button
              type="button"
              id="cancel-vd-form-btn"
              onClick={resetForm}
              className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 font-semibold text-xs rounded-xl transition cursor-pointer border border-slate-700"
            >
              Cancelar
            </button>
            <button
              type="submit"
              id="submit-vd-form-btn"
              disabled={isSavingForm}
              className="px-6 py-2 bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white font-bold text-xs rounded-xl shadow-md transition cursor-pointer flex items-center gap-1.5"
            >
              <CheckCircle2 className="w-4 h-4" />
              {isSavingForm
                ? 'Guardando...'
                : editingId
                ? 'Guardar Cambios'
                : 'Registrar Venta Directa'}
            </button>
          </div>
        </form>
      )}

      {/* Filter Bar + Quick Status Chips */}
      <div className="bg-[#0b1324] border border-[#1b2842] rounded-2xl p-4 shadow-sm space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {/* Search input */}
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              id="search-ventas-bar-input"
              type="text"
              placeholder="Buscar cliente, DNI/RUC, N° venta, producto, celular..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-3 py-2 bg-[#070d19] border border-slate-700/80 rounded-xl text-xs font-medium text-white placeholder-slate-500 focus:ring-2 focus:ring-sky-500 outline-none"
            />
          </div>

          {/* Select Estado Pago */}
          <select
            id="filter-estado-pago-select"
            value={filterEstadoPago}
            onChange={(e) => setFilterEstadoPago(e.target.value)}
            className="w-full bg-[#070d19] border border-amber-500/50 rounded-xl px-3 py-2 text-xs font-bold text-amber-300 focus:ring-2 focus:ring-sky-500 outline-none cursor-pointer"
          >
            <option value="TODOS">Todos los Estados de Pago</option>
            <option value="CON_DEUDA">Con Deuda (Pendientes + Pago Parcial)</option>
            <option value="PAGO PARCIAL">PAGO PARCIAL</option>
            <option value="PENDIENTE">PENDIENTE (Sin pagos)</option>
            <option value="CANCELADO">CANCELADO (Pagado 100%)</option>
          </select>

          {/* Select Empresa */}
          <select
            id="filter-empresa-select"
            value={filterEmpresa}
            onChange={(e) => setFilterEmpresa(e.target.value)}
            className="w-full bg-[#070d19] border border-slate-700/80 rounded-xl px-3 py-2 text-xs font-bold text-slate-200 focus:ring-2 focus:ring-sky-500 outline-none cursor-pointer"
          >
            <option value="TODAS">Todas las Empresas</option>
            <option value="CORPORACION MYP S.A.C">CORPORACION MYP S.A.C</option>
            <option value="NESSOUL E.I.R.L">NESSOUL E.I.R.L</option>
            <option value="NESSA SHOP E.I.R.L">NESSA SHOP E.I.R.L</option>
            <option value="KANGSAN SHOP PERU E.I.R.L">KANGSAN SHOP PERU E.I.R.L</option>
          </select>

          {/* Select Documento */}
          <select
            id="filter-documento-select"
            value={filterDocumento}
            onChange={(e) => setFilterDocumento(e.target.value)}
            className="w-full bg-[#070d19] border border-slate-700/80 rounded-xl px-3 py-2 text-xs font-bold text-slate-200 focus:ring-2 focus:ring-sky-500 outline-none cursor-pointer"
          >
            <option value="TODOS">Todos los Documentos</option>
            <option value="FACTURADO">FACTURADO</option>
            <option value="BOLETA">BOLETA</option>
            <option value="PASE">PASE</option>
            <option value="LIBRE">LIBRE</option>
          </select>
        </div>

        {/* Date Filter Row */}
        <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-[#1b2842]/80 text-xs">
          <span className="text-slate-400 font-semibold flex items-center gap-1.5">
            <Calendar className="w-3.5 h-3.5 text-sky-400" />
            Fecha de venta:
          </span>
          <label className="flex items-center gap-1.5">
            <span className="text-slate-400 text-[11px]">Desde:</span>
            <input
              id="filter-vd-fecha-desde"
              type="date"
              value={filterFechaDesde}
              onChange={(e) => setFilterFechaDesde(e.target.value)}
              className="px-2.5 py-1.5 bg-[#070d19] border border-slate-700/80 rounded-xl text-xs font-medium text-white focus:ring-2 focus:ring-sky-500 outline-none"
            />
          </label>
          <label className="flex items-center gap-1.5">
            <span className="text-slate-400 text-[11px]">Hasta:</span>
            <input
              id="filter-vd-fecha-hasta"
              type="date"
              value={filterFechaHasta}
              onChange={(e) => setFilterFechaHasta(e.target.value)}
              className="px-2.5 py-1.5 bg-[#070d19] border border-slate-700/80 rounded-xl text-xs font-medium text-white focus:ring-2 focus:ring-sky-500 outline-none"
            />
          </label>
          <button
            type="button"
            onClick={() => {
              const today = new Date().toISOString().split('T')[0];
              setFilterFechaDesde(today);
              setFilterFechaHasta(today);
            }}
            className="px-2.5 py-1.5 bg-sky-500/10 hover:bg-sky-500/20 text-sky-400 border border-sky-500/30 rounded-xl text-[11px] font-bold transition cursor-pointer"
          >
            Hoy
          </button>
          {(filterFechaDesde || filterFechaHasta) && (
            <button
              type="button"
              onClick={() => {
                setFilterFechaDesde('');
                setFilterFechaHasta('');
              }}
              className="px-2.5 py-1.5 bg-slate-800/60 hover:bg-slate-700 text-slate-300 border border-slate-700 rounded-xl text-[11px] font-bold transition flex items-center gap-1 cursor-pointer"
            >
              <X className="w-3 h-3" />
              Limpiar fecha
            </button>
          )}
        </div>

        {/* Sub-bar Desglose por Estado + Export Excel */}
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 pt-2 border-t border-[#1b2842]/80">
          <div className="flex items-center flex-wrap gap-2 text-xs">
            <span className="text-slate-400 font-semibold mr-1">Filtrar rápido:</span>
            <button
              type="button"
              onClick={() => setFilterEstadoPago('TODOS')}
              className={`font-bold px-3 py-1 rounded-xl border transition cursor-pointer ${
                filterEstadoPago === 'TODOS'
                  ? 'bg-sky-600 text-white border-sky-500'
                  : 'bg-slate-800/40 text-slate-300 border-slate-700 hover:border-sky-500/40'
              }`}
            >
              Todas: {dashboardStats.totalVentasCount}
            </button>
            <button
              type="button"
              onClick={() => setFilterEstadoPago('CON_DEUDA')}
              className={`font-bold px-3 py-1 rounded-xl border transition cursor-pointer ${
                filterEstadoPago === 'CON_DEUDA'
                  ? 'bg-rose-600 text-white border-rose-500'
                  : 'bg-rose-500/10 text-rose-400 border-rose-500/30 hover:bg-rose-500/20'
              }`}
            >
              Con Deuda: {dashboardStats.conDeudaCount}
            </button>
            <button
              type="button"
              onClick={() => setFilterEstadoPago('PAGO PARCIAL')}
              className={`font-bold px-3 py-1 rounded-xl border transition cursor-pointer ${
                filterEstadoPago === 'PAGO PARCIAL'
                  ? 'bg-amber-600 text-white border-amber-500'
                  : 'bg-amber-500/10 text-amber-400 border-amber-500/30 hover:bg-amber-500/20'
              }`}
            >
              Pago Parcial: {dashboardStats.pagoParcialCount}
            </button>
            <button
              type="button"
              onClick={() => setFilterEstadoPago('PENDIENTE')}
              className={`font-bold px-3 py-1 rounded-xl border transition cursor-pointer ${
                filterEstadoPago === 'PENDIENTE'
                  ? 'bg-rose-600 text-white border-rose-500'
                  : 'bg-rose-500/10 text-rose-400 border-rose-500/30 hover:bg-rose-500/20'
              }`}
            >
              Pendientes: {dashboardStats.pendientesCount}
            </button>
            <button
              type="button"
              onClick={() => setFilterEstadoPago('CANCELADO')}
              className={`font-bold px-3 py-1 rounded-xl border transition cursor-pointer ${
                filterEstadoPago === 'CANCELADO'
                  ? 'bg-emerald-600 text-white border-emerald-500'
                  : 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30 hover:bg-emerald-500/20'
              }`}
            >
              Canceladas: {dashboardStats.canceladasCount}
            </button>
            <span className="h-4 w-px bg-slate-700/80 mx-1 hidden sm:inline-block" />
            <button
              type="button"
              onClick={() =>
                setFilterDespacho((prev) => (prev === 'DESPACHADO' ? 'TODOS' : 'DESPACHADO'))
              }
              className={`font-bold px-3 py-1 rounded-xl border transition cursor-pointer inline-flex items-center gap-1 ${
                filterDespacho === 'DESPACHADO'
                  ? 'bg-emerald-600 text-white border-emerald-500'
                  : 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30 hover:bg-emerald-500/20'
              }`}
            >
              <Check className="w-3 h-3" />
              Despachadas: {dashboardStats.despachadasCount}
            </button>
            <button
              type="button"
              onClick={() =>
                setFilterDespacho((prev) =>
                  prev === 'PENDIENTE_DESPACHO' ? 'TODOS' : 'PENDIENTE_DESPACHO'
                )
              }
              className={`font-bold px-3 py-1 rounded-xl border transition cursor-pointer ${
                filterDespacho === 'PENDIENTE_DESPACHO'
                  ? 'bg-slate-600 text-white border-slate-500'
                  : 'bg-slate-800/40 text-slate-300 border-slate-700 hover:border-sky-500/40'
              }`}
            >
              Por Despachar: {dashboardStats.pendientesDespachoCount}
            </button>
          </div>

          <button
            id="export-vd-excel-btn"
            type="button"
            onClick={handleExportExcel}
            className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs rounded-xl shadow-sm transition flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            <FileSpreadsheet className="w-4 h-4" />
            Exportar a Excel
          </button>
        </div>
      </div>

      {/* Ventas Directas Table */}
      <div className="bg-[#0d1527] rounded-2xl border border-[#1d293d] shadow-md overflow-hidden">
        <div className="p-4 border-b border-[#1d293d] bg-[#11192e] flex flex-col sm:flex-row gap-3 items-start sm:items-center justify-between">
          <div>
            <p className="text-xs font-bold text-slate-300">
              Histórico de Ventas Directas ({filteredVentas.length} resultados)
            </p>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Haz clic en <strong className="text-sky-400">Abonos / Historial</strong> en cualquier venta para registrar pagos posteriores o imprimir comprobante.
            </p>
          </div>
          {filteredMarginStats.countConCosto > 0 && (
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs shrink-0">
              <TrendingUp className="w-4 h-4 text-emerald-400 shrink-0" />
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-slate-400 font-semibold">Ganancia filtrada:</span>
                <span
                  className={`font-mono font-extrabold ${
                    filteredMarginStats.totalGanancia >= 0 ? 'text-emerald-400' : 'text-rose-400'
                  }`}
                >
                  {filteredMarginStats.totalGanancia >= 0 ? '+' : ''}
                  {formatMoney(filteredMarginStats.totalGanancia)}
                </span>
                <span className="px-1.5 py-0.5 rounded-md bg-emerald-500/20 text-emerald-300 font-mono text-[10px] font-extrabold">
                  {filteredMarginStats.margenPromedioPct.toFixed(1)}% margen
                </span>
              </div>
            </div>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs text-slate-200">
            <thead className="bg-[#11192e] uppercase text-[10px] font-bold text-slate-300 tracking-wider border-b border-[#1d293d]">
              <tr>
                <th className="px-3 py-3 font-bold">Fecha / N° Venta</th>
                <th className="px-3 py-3 font-bold">Cliente / Contacto</th>
                <th className="px-3 py-3 font-bold">Producto / Modelo</th>
                <th className="px-3 py-3 font-bold text-right">Total Venta</th>
                <th className="px-3 py-3 font-bold text-right">Margen / Ganancia</th>
                <th className="px-3 py-3 font-bold text-right">Total Abonado</th>
                <th className="px-3 py-3 font-bold text-right">Saldo Pendiente</th>
                <th className="px-3 py-3 font-bold text-center">Estado Pago</th>
                <th className="px-3 py-3 font-bold text-center">Despacho</th>
                <th className="px-3 py-3 font-bold">Empresa / Vend.</th>
                <th className="px-3 py-3 font-bold text-center">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1d293d]">
              {filteredVentas.length === 0 ? (
                <tr>
                  <td colSpan={11} className="px-4 py-10 text-center text-slate-400 text-xs">
                    No se encontraron ventas directas con los filtros aplicados.
                  </td>
                </tr>
              ) : (
                filteredVentas
                  .slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage)
                  .map((item) => {
                    const summary = summaryByVentaId.get(item.id)!;
                    const margin = marginByVentaId.get(item.id) || {
                      costo: 0,
                      ganancia: 0,
                      margenPct: 0,
                      hasCost: false,
                    };
                    const codigo = getVentaCodigoDisplay(item);
                    const hasDebt = summary.saldoPendiente > 0.009;
                    const blockItems = Array.isArray(item.itemsDetalle) ? item.itemsDetalle : [];
                    const isBlock = blockItems.length > 1;
                    const isExpanded = isBlock && expandedBlockIds.has(item.id);
                    const toggleBlockExpand = () => {
                      setExpandedBlockIds((prev) => {
                        const next = new Set(prev);
                        if (next.has(item.id)) next.delete(item.id);
                        else next.add(item.id);
                        return next;
                      });
                    };

                    return (
                      <React.Fragment key={item.id}>
                      <tr className="hover:bg-[#11192e]/60 transition-colors">
                        {/* Fecha / N° Venta */}
                        <td className="px-3 py-3 whitespace-nowrap">
                          <div className="font-semibold text-white">{item.fechaPedido}</div>
                          <div className="font-mono text-[11px] text-sky-400 font-bold">
                            {codigo}
                          </div>
                          <div className="text-[10px] text-slate-400">
                            {item.documento}
                            {item.nroDocumento && item.nroDocumento !== codigo && item.nroDocumento !== 'SIN DOCUMENTO'
                              ? ` • ${item.nroDocumento}`
                              : ''}
                          </div>
                        </td>

                        {/* Cliente / Contacto */}
                        <td className="px-3 py-3">
                          <div className="font-bold text-white max-w-[190px] truncate" title={item.cliente}>
                            {item.cliente}
                          </div>
                          <div className="font-mono text-[11px] text-slate-400">
                            {item.rucDni && item.rucDni !== '-' ? `Doc: ${item.rucDni}` : 'Sin DNI/RUC'}
                          </div>
                          {item.celularCliente && (
                            <div className="flex items-center gap-1 text-[10px] text-emerald-400 font-mono mt-0.5">
                              <Phone className="w-2.5 h-2.5" />
                              {item.celularCliente}
                            </div>
                          )}
                        </td>

                        {/* Producto / Modelo */}
                        <td className="px-3 py-3">
                          <div className="font-bold text-white max-w-[230px] truncate" title={item.modelo}>
                            {isBlock
                              ? item.modelo
                              : item.producto && item.producto !== item.modelo
                              ? `${item.producto} — ${item.modelo}`
                              : item.modelo}
                          </div>
                          <div className="flex items-center flex-wrap gap-1.5 mt-0.5 text-[10px] text-slate-400">
                            {isBlock ? (
                              <button
                                type="button"
                                onClick={toggleBlockExpand}
                                className="inline-flex items-center gap-1 px-2 py-0.5 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-400 border border-emerald-500/30 rounded-md font-bold transition cursor-pointer"
                              >
                                <Layers className="w-3 h-3" />
                                Bloque: {summary.cantidad} equipos
                                {isExpanded ? (
                                  <ChevronUp className="w-3 h-3" />
                                ) : (
                                  <ChevronDown className="w-3 h-3" />
                                )}
                              </button>
                            ) : (
                              <>
                                {summary.cantidad > 1 && (
                                  <span className="px-1.5 py-0.2 bg-sky-500/15 text-sky-400 rounded font-bold">
                                    x{summary.cantidad} uds
                                  </span>
                                )}
                                <span className="font-mono">
                                  {item.serie ? `S: ${item.serie}` : item.categoria || '-'}
                                  {item.imei1 ? ` | I1: ${item.imei1}` : ''}
                                </span>
                              </>
                            )}
                          </div>
                        </td>

                        {/* Total Venta */}
                        <td className="px-3 py-3 text-right whitespace-nowrap">
                          <div className="font-mono font-extrabold text-white">
                            {formatMoney(summary.totalVenta)}
                          </div>
                          {summary.cantidad > 1 && (
                            <div className="text-[10px] text-slate-400 font-mono">
                              {formatMoney(summary.precioUnitario)} c/u
                            </div>
                          )}
                        </td>

                        {/* Margen / Ganancia */}
                        <td className="px-3 py-3 text-right whitespace-nowrap">
                          {margin.hasCost ? (
                            <>
                              <div
                                className={`font-mono font-extrabold ${
                                  margin.ganancia >= 0 ? 'text-emerald-400' : 'text-rose-400'
                                }`}
                              >
                                {margin.ganancia >= 0 ? '+' : ''}
                                {formatMoney(margin.ganancia)}
                              </div>
                              <div className="flex items-center justify-end gap-1 mt-0.5">
                                <span
                                  className={`px-1.5 py-0.2 rounded text-[10px] font-mono font-bold ${
                                    margin.ganancia >= 0
                                      ? 'bg-emerald-500/15 text-emerald-400'
                                      : 'bg-rose-500/15 text-rose-400'
                                  }`}
                                >
                                  {margin.margenPct.toFixed(1)}%
                                </span>
                              </div>
                              <div className="text-[10px] text-slate-400 font-mono mt-0.5">
                                Costo: {formatMoney(margin.costo)}
                              </div>
                            </>
                          ) : (
                            <span className="text-[11px] text-slate-400 italic">Sin costo</span>
                          )}
                        </td>

                        {/* Total Abonado + Avance */}
                        <td className="px-3 py-3 text-right whitespace-nowrap">
                          <div className="font-mono font-bold text-emerald-400">
                            {formatMoney(summary.totalAbonado)}
                          </div>
                          <div className="flex items-center justify-end gap-1.5 mt-1">
                            <div className="w-16 h-1.5 bg-slate-800 rounded-full overflow-hidden">
                              <div
                                className={`h-full rounded-full ${
                                  summary.estadoCalculado === 'CANCELADO'
                                    ? 'bg-emerald-500'
                                    : summary.estadoCalculado === 'PAGO PARCIAL'
                                    ? 'bg-amber-400'
                                    : 'bg-rose-400'
                                }`}
                                style={{ width: `${summary.porcentajePagado}%` }}
                              />
                            </div>
                            <span className="text-[10px] font-mono text-slate-400">
                              {summary.porcentajePagado.toFixed(0)}%
                            </span>
                          </div>
                          {summary.abonosOrdenados.length > 0 && (
                            <div className="text-[10px] text-slate-400 mt-0.5">
                              {summary.abonosOrdenados.length} abono(s)
                            </div>
                          )}
                        </td>

                        {/* Saldo Pendiente */}
                        <td className="px-3 py-3 text-right whitespace-nowrap">
                          <div
                            className={`font-mono font-extrabold ${
                              hasDebt ? 'text-rose-400' : 'text-emerald-400'
                            }`}
                          >
                            {formatMoney(summary.saldoPendiente)}
                          </div>
                          {summary.fechaUltimoAbono && (
                            <div className="text-[10px] text-slate-400 mt-0.5">
                              Últ: {formatFechaHoraAbono(summary.fechaUltimoAbono).split(',')[0]}
                            </div>
                          )}
                        </td>

                        {/* Estado Pago */}
                        <td className="px-3 py-3 text-center whitespace-nowrap">
                          <span
                            className={`inline-block px-2.5 py-0.5 rounded-full text-[10px] font-extrabold ${
                              summary.estadoCalculado === 'CANCELADO'
                                ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                                : summary.estadoCalculado === 'PAGO PARCIAL'
                                ? 'bg-amber-500/15 text-amber-400 border border-amber-500/30'
                                : 'bg-rose-500/15 text-rose-400 border border-rose-500/30'
                            }`}
                          >
                            {summary.estadoCalculado}
                          </span>
                        </td>

                        {/* Despacho (Check interactivo) */}
                        <td className="px-3 py-3 text-center whitespace-nowrap">
                          <button
                            id={`toggle-despacho-vd-${item.id}`}
                            type="button"
                            role="checkbox"
                            aria-checked={Boolean(item.despachado)}
                            disabled={togglingDispatchIds.has(item.id)}
                            onClick={() => handleToggleDespachado(item)}
                            title={
                              item.despachado
                                ? `Despachado${
                                    item.fechaDespacho
                                      ? ` el ${formatFechaHoraAbono(item.fechaDespacho)}`
                                      : ''
                                  }${item.despachadoPor ? ` por ${item.despachadoPor}` : ''}. Haz clic para desmarcar.`
                                : 'Haz clic para marcar esta venta como despachada'
                            }
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl border text-[11px] font-bold transition-all cursor-pointer disabled:opacity-50 ${
                              item.despachado
                                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-400 hover:bg-emerald-500/25'
                                : 'bg-slate-800/40 border-slate-700 text-slate-400 hover:border-emerald-500/40 hover:text-emerald-400'
                            }`}
                          >
                            <span
                              className={`w-4 h-4 rounded-md flex items-center justify-center border transition-colors ${
                                item.despachado
                                  ? 'bg-emerald-600 border-emerald-500 text-white'
                                  : 'bg-[#070d19] border-slate-500'
                              }`}
                            >
                              {item.despachado && <Check className="w-3 h-3 stroke-[3]" />}
                            </span>
                            <span>{item.despachado ? 'Despachado' : 'Pendiente'}</span>
                          </button>
                          {item.despachado && item.fechaDespacho && (
                            <div className="text-[10px] text-slate-400 mt-0.5 max-w-[130px] mx-auto truncate">
                              {formatFechaHoraAbono(item.fechaDespacho).split(',')[0]}
                              {item.despachadoPor ? ` • ${item.despachadoPor}` : ''}
                            </div>
                          )}
                        </td>

                        {/* Empresa / Vendedor */}
                        <td className="px-3 py-3 whitespace-nowrap text-[11px]">
                          <div className="font-semibold text-slate-200 max-w-[140px] truncate">
                            {item.ventaEmpresa}
                          </div>
                          <div className="text-slate-400 text-[10px]">
                            Vend: {item.vendedor || '-'}
                          </div>
                        </td>

                        {/* Acciones */}
                        <td className="px-3 py-3 text-center whitespace-nowrap">
                          <div className="flex items-center justify-center gap-1">
                            <button
                              id={`abonos-vd-btn-${item.id}`}
                              type="button"
                              onClick={() => setAbonosModalVentaId(item.id)}
                              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-colors cursor-pointer flex items-center gap-1 ${
                                hasDebt
                                  ? 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-sm'
                                  : 'bg-sky-500/15 hover:bg-sky-500/25 text-sky-400 border border-sky-500/30'
                              }`}
                              title="Abrir Historial de Abonos y registrar pagos"
                            >
                              <CreditCard className="w-3.5 h-3.5" />
                              {hasDebt ? 'Abonar' : 'Historial'}
                            </button>

                            <button
                              type="button"
                              onClick={() => printVentaAbonosReceipt(item, summary)}
                              className="p-1.5 text-sky-400 hover:bg-sky-500/10 rounded-lg transition-colors cursor-pointer"
                              title="Imprimir comprobante de abonos"
                            >
                              <Printer className="w-3.5 h-3.5" />
                            </button>

                            <button
                              id={`edit-vd-btn-${item.id}`}
                              type="button"
                              onClick={() => handleEditClick(item)}
                              className="p-1.5 text-amber-400 hover:bg-amber-500/10 rounded-lg transition-colors cursor-pointer"
                              title="Editar datos de la venta"
                            >
                              <Edit className="w-3.5 h-3.5" />
                            </button>

                            {isAdmin && (
                              <button
                                id={`delete-vd-btn-${item.id}`}
                                type="button"
                                onClick={() => setDeleteTarget(item)}
                                className="p-1.5 text-rose-400 hover:bg-rose-500/10 rounded-lg transition-colors cursor-pointer"
                                title="Eliminar Venta Directa"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                      {isExpanded && (
                        <tr className="bg-[#0b1324]">
                          <td colSpan={11} className="px-4 py-3 border-t border-[#1d293d]/60">
                            <div className="text-[11px] font-bold text-emerald-400 mb-2 flex items-center gap-1.5">
                              <Layers className="w-3.5 h-3.5" />
                              Detalle del Bloque ({blockItems.length} registros • {summary.cantidad} equipos):
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                              {blockItems.map((det, idx) => {
                                const detCost = Math.max(0, roundCurrency(Number(det.precioCompra) || 0));
                                const detSub = Math.max(0, roundCurrency(Number(det.subtotal) || 0));
                                const detGain = detCost > 0 ? roundCurrency(detSub - detCost) : 0;
                                const detPct =
                                  detCost > 0 && detSub > 0
                                    ? roundCurrency((detGain / detSub) * 100)
                                    : 0;
                                return (
                                  <div
                                    key={`${item.id}-det-${idx}`}
                                    className="px-3 py-2 rounded-xl bg-[#0d1527] border border-[#1d293d] flex items-center justify-between gap-2 text-[11px]"
                                  >
                                    <div className="min-w-0">
                                      <div className="font-bold text-white truncate">
                                        {idx + 1}. {det.modelo || det.producto}
                                        {det.cantidad > 1 ? ` (x${det.cantidad})` : ''}
                                      </div>
                                      <div className="font-mono text-[10px] text-slate-400 truncate">
                                        {det.serie ? `S: ${det.serie}` : ''}
                                        {det.imei1 ? `${det.serie ? ' • ' : ''}IMEI: ${det.imei1}` : ''}
                                        {!det.serie && !det.imei1 ? det.categoria || 'Sin serie' : ''}
                                      </div>
                                    </div>
                                    <div className="text-right shrink-0">
                                      <div className="font-mono font-bold text-white">
                                        {formatMoney(detSub)}
                                      </div>
                                      {detCost > 0 && (
                                        <div
                                          className={`font-mono text-[10px] font-bold ${
                                            detGain >= 0 ? 'text-emerald-400' : 'text-rose-400'
                                          }`}
                                        >
                                          {detGain >= 0 ? '+' : ''}
                                          {formatMoney(detGain)} ({detPct.toFixed(1)}%)
                                        </div>
                                      )}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </td>
                        </tr>
                      )}
                      </React.Fragment>
                    );
                  })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Footer */}
        {filteredVentas.length > 0 && (
          <div className="px-4 pb-2 border-t border-[#1d293d] bg-[#11192e]/40">
            <Pagination
              currentPage={currentPage}
              totalItems={filteredVentas.length}
              itemsPerPage={itemsPerPage}
              onPageChange={setCurrentPage}
              onItemsPerPageChange={setItemsPerPage}
              labelEntries="registros"
              hasMoreFromServer={paginationState.ventasDirectas.hasMore}
              isLoadingMore={paginationState.ventasDirectas.isLoadingMore}
              onLoadMore={loadMoreVentasDirectas}
              serverTotalCount={collectionCounts.ventasDirectas}
            />
          </div>
        )}
      </div>

      {/* Modal de Historial de Abonos y Registro de Pagos */}
      <VentaDirectaAbonosModal
        ventaId={abonosModalVentaId}
        onClose={() => setAbonosModalVentaId(null)}
      />

      {/* Modal de Registro Masivo de Ventas Directas */}
      <BulkVentasDirectasModal
        isOpen={isBulkModalOpen}
        onClose={() => setIsBulkModalOpen(false)}
        onSuccess={(count, abonosCount) => {
          setBannerSuccess({
            message:
              count === 1
                ? abonosCount > 0
                  ? 'Se registró el bloque de venta directa y su pago inicial en el historial de abonos.'
                  : 'Se registró el bloque de venta directa correctamente.'
                : abonosCount > 0
                ? `Se registraron ${count} ventas directas en masivo (${abonosCount} pagos iniciales registrados en historial de abonos).`
                : `Se registraron ${count} ventas directas en masivo correctamente.`,
          });
        }}
      />

      <ConfirmDeleteModal
        isOpen={!!deleteTarget}
        title="Eliminar Venta Directa"
        message={`¿Desea eliminar la venta directa del cliente "${deleteTarget?.cliente}" (Doc: ${deleteTarget?.nroDocumento})?`}
        onConfirm={() => {
          if (deleteTarget) {
            deleteVentaDirecta(deleteTarget.id);
            setDeleteTarget(null);
          }
        }}
        onClose={() => setDeleteTarget(null)}
      />
    </div>
  );
};
