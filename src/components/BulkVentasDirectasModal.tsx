import React, { useState, useMemo, useCallback, useRef } from 'react';
import * as XLSX from 'xlsx';
import { useInventory } from '../context/InventoryContext';
import {
  EmpresaVentaDirecta,
  EstadoPagoDirecta,
  MetodoPagoVentaDirecta,
  SalidaItem,
  TipoDocumentoVentaDirecta,
  VentaDirectaDetalleItem,
  VentaDirectaItem,
} from '../types';
import { canonicalCode, cleanSerialCode, matchImei } from '../utils/serieImeiValidation';
import {
  METODOS_PAGO_VENTA_DIRECTA,
  formatMoney,
  roundCurrency,
} from '../utils/ventasDirectasPagos';
import {
  X,
  Upload,
  FileSpreadsheet,
  ClipboardPaste,
  Plus,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Download,
  Trash2,
  RefreshCw,
  Sliders,
  Check,
  ShoppingBag,
  ListPlus,
  Scan,
  PackageCheck,
  Search,
  Calendar,
} from 'lucide-react';

interface BulkVentasDirectasModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (count: number, abonosCount: number) => void;
}

type DefaultPagoMode = 'CANCELADO' | 'PARCIAL' | 'PENDIENTE';

interface ParsedVentaDirectaRow {
  id: string;
  fechaPedido: string;
  cliente: string;
  rucDni: string;
  celularCliente: string;
  producto: string;
  modelo: string;
  cantidad: number;
  precioUnitario: number;
  precioVenta: number;
  precioCompra: number;
  montoInicial: number;
  saldoPendiente: number;
  estadoPago: EstadoPagoDirecta;
  metodoPago: MetodoPagoVentaDirecta;
  nroOperacion: string;
  documento: TipoDocumentoVentaDirecta;
  nroDocumento: string;
  ventaEmpresa: EmpresaVentaDirecta;
  proveedor: string;
  categoria: string;
  serie: string;
  imei1: string;
  imei2: string;
  vendedor: string;
  observaciones: string;
  sourceTag?: string;
  isValid: boolean;
  messages: string[];
}

const VALID_EMPRESAS: EmpresaVentaDirecta[] = [
  'CORPORACION MYP S.A.C',
  'NESSOUL E.I.R.L',
  'NESSA SHOP E.I.R.L',
  'KANGSAN SHOP PERU E.I.R.L',
];

const VALID_DOCS: TipoDocumentoVentaDirecta[] = ['FACTURADO', 'BOLETA', 'PASE', 'LIBRE'];

const normalizeMetodoPago = (
  raw: string,
  fallback: MetodoPagoVentaDirecta
): MetodoPagoVentaDirecta => {
  const clean = (raw || '').trim().toUpperCase();
  if (!clean) return fallback;
  const found = METODOS_PAGO_VENTA_DIRECTA.find((m) => m === clean || clean.includes(m));
  return found || fallback;
};

const normalizeDocumento = (
  raw: string,
  fallback: TipoDocumentoVentaDirecta
): TipoDocumentoVentaDirecta => {
  const clean = (raw || '').trim().toUpperCase();
  if (!clean) return fallback;
  if (clean.includes('FACT')) return 'FACTURADO';
  if (clean.includes('BOL')) return 'BOLETA';
  if (clean.includes('PAS')) return 'PASE';
  if (clean.includes('LIB')) return 'LIBRE';
  const found = VALID_DOCS.find((d) => d === clean);
  return found || fallback;
};

const normalizeEmpresa = (
  raw: string,
  fallback: EmpresaVentaDirecta
): EmpresaVentaDirecta => {
  const clean = (raw || '').trim().toUpperCase();
  if (!clean) return fallback;
  if (clean.includes('MYP') || clean.includes('M&P') || clean.includes('CORPORACION')) {
    return 'CORPORACION MYP S.A.C';
  }
  if (clean.includes('NESSOUL')) return 'NESSOUL E.I.R.L';
  if (clean.includes('NESSA')) return 'NESSA SHOP E.I.R.L';
  if (clean.includes('KANGSAN')) return 'KANGSAN SHOP PERU E.I.R.L';
  return fallback;
};

const normalizeExcelDate = (raw: any, fallback: string): string => {
  if (raw === undefined || raw === null || raw === '') return fallback;
  if (typeof raw === 'number' && raw > 25569) {
    const dt = new Date(Math.round((raw - 25569) * 86400 * 1000));
    if (!Number.isNaN(dt.getTime())) return dt.toISOString().split('T')[0];
  }
  const str = String(raw).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;
  const dmy = str.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (dmy) {
    return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
  }
  return fallback;
};

export const BulkVentasDirectasModal: React.FC<BulkVentasDirectasModalProps> = ({
  isOpen,
  onClose,
  onSuccess,
}) => {
  const {
    ventasDirectas,
    clientes,
    skus,
    proveedores,
    categorias,
    inventoryUnits,
    ingresos,
    salidas,
    systemUsers,
    addBulkVentasDirectas,
    currentUser,
  } = useInventory();

  const todayISO = new Date().toISOString().split('T')[0];

  // Default to SOLD / SALIDAS tab so registering sold products in bulk is instant
  const [activeTab, setActiveTab] = useState<'VENDIDOS' | 'SCANNER' | 'MANUAL' | 'EXCEL'>('VENDIDOS');

  // Top-bar snapshot configuration (each added row captures its own frozen copy)
  const [defaultFecha, setDefaultFecha] = useState<string>(todayISO);
  const [defaultCliente, setDefaultCliente] = useState<string>('');
  const [defaultRucDni, setDefaultRucDni] = useState<string>('');
  const [defaultCelular, setDefaultCelular] = useState<string>('');
  const [defaultEmpresa, setDefaultEmpresa] = useState<EmpresaVentaDirecta>('CORPORACION MYP S.A.C');
  const [defaultDocumento, setDefaultDocumento] = useState<TipoDocumentoVentaDirecta>('FACTURADO');
  const [defaultNroDocumento, setDefaultNroDocumento] = useState<string>('');
  const [defaultPrecioVenta, setDefaultPrecioVenta] = useState<string>('');
  // Default payment mode: CANCELADO (100% Pagado) because user mostly registers already-sold items
  const [defaultPagoMode, setDefaultPagoMode] = useState<DefaultPagoMode>('CANCELADO');
  const [defaultAdelanto, setDefaultAdelanto] = useState<string>('');
  const [defaultMetodoPago, setDefaultMetodoPago] = useState<MetodoPagoVentaDirecta>('YAPE');
  const [defaultNroOperacion, setDefaultNroOperacion] = useState<string>('');
  const [defaultVendedor, setDefaultVendedor] = useState<string>(currentUser?.nombre || '');

  // Tab 1: Import from Salidas / Sold units
  const [salidasSearch, setSalidasSearch] = useState<string>('');
  const [salidasFechaDesde, setSalidasFechaDesde] = useState<string>('');
  const [salidasFechaHasta, setSalidasFechaHasta] = useState<string>('');
  const [hideAlreadyRegistered, setHideAlreadyRegistered] = useState<boolean>(true);
  const [useSalidaOriginalData, setUseSalidaOriginalData] = useState<boolean>(false);
  const [consolidateAsSingleBlock, setConsolidateAsSingleBlock] = useState<boolean>(true);
  const [selectedSalidaIds, setSelectedSalidaIds] = useState<Set<string>>(new Set());

  // Tab 2: Barcode Scanner & Paste list of Series / IMEIs
  const [scannerInput, setScannerInput] = useState<string>('');
  const [pasteSeriesInput, setPasteSeriesInput] = useState<string>('');
  const [fallbackProductoScan, setFallbackProductoScan] = useState<string>('');
  const scannerInputRef = useRef<HTMLInputElement>(null);

  // Tab 3: Manual quick-add row fields
  const [rowProducto, setRowProducto] = useState<string>('');
  const [rowModelo, setRowModelo] = useState<string>('');
  const [rowCantidad, setRowCantidad] = useState<number>(1);
  const [rowPrecioUnitario, setRowPrecioUnitario] = useState<number>(0);
  const [rowPrecioTotal, setRowPrecioTotal] = useState<number>(0);
  const [rowPrecioCompra, setRowPrecioCompra] = useState<number>(0);
  const [rowMontoInicial, setRowMontoInicial] = useState<number>(0);
  const [rowNroOperacion, setRowNroOperacion] = useState<string>('');
  const [rowNroDocumento, setRowNroDocumento] = useState<string>('');
  const [rowCategoria, setRowCategoria] = useState<string>('');
  const [rowProveedor, setRowProveedor] = useState<string>('');
  const [rowSerie, setRowSerie] = useState<string>('');
  const [rowImei1, setRowImei1] = useState<string>('');
  const [rowObservaciones, setRowObservaciones] = useState<string>('');

  // Tab 4: Excel / Paste table
  const [pasteContent, setPasteContent] = useState<string>('');

  // Staging list
  const [rows, setRows] = useState<ParsedVentaDirectaRow[]>([]);
  const [filterView, setFilterView] = useState<'ALL' | 'VALID' | 'ERROR'>('ALL');
  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  const [progressPercent, setProgressPercent] = useState<number>(0);
  const [processError, setProcessError] = useState<string | null>(null);

  // Fast lookup indexes
  const skuByCodeMap = useMemo(() => {
    const map = new Map<string, (typeof skus)[number]>();
    skus.forEach((s) => {
      if (s.sku) map.set(s.sku.trim().toUpperCase(), s);
    });
    return map;
  }, [skus]);

  const ingresoLookup = useMemo(() => {
    const byId = new Map<string, (typeof ingresos)[number]>();
    const bySerie = new Map<string, (typeof ingresos)[number]>();
    const byImei = new Map<string, (typeof ingresos)[number]>();
    ingresos.forEach((ing) => {
      if (ing.id) byId.set(ing.id, ing);
      const cs = canonicalCode(ing.serie);
      if (cs && !bySerie.has(cs)) bySerie.set(cs, ing);
      const ci1 = canonicalCode(ing.imei1);
      if (ci1 && !byImei.has(ci1)) byImei.set(ci1, ing);
      const ci2 = canonicalCode(ing.imei2);
      if (ci2 && !byImei.has(ci2)) byImei.set(ci2, ing);
    });
    return { byId, bySerie, byImei };
  }, [ingresos]);

  // Existing series/IMEIs already in Ventas Directas (including consolidated blocks)
  const existingDirectSaleCodes = useMemo(() => {
    const seriesSet = new Set<string>();
    const imeiSet = new Set<string>();
    const pushCodes = (raw: string | undefined, target: Set<string>) => {
      if (!raw) return;
      raw
        .split(/[,;\n]+/)
        .map((part) => canonicalCode(part))
        .filter(Boolean)
        .forEach((code) => target.add(code));
    };
    ventasDirectas.forEach((v) => {
      pushCodes(v.serie, seriesSet);
      pushCodes(v.imei1, imeiSet);
      pushCodes(v.imei2, imeiSet);
      if (Array.isArray(v.itemsDetalle)) {
        v.itemsDetalle.forEach((det) => {
          pushCodes(det.serie, seriesSet);
          pushCodes(det.imei1, imeiSet);
          pushCodes(det.imei2, imeiSet);
        });
      }
    });
    return { seriesSet, imeiSet };
  }, [ventasDirectas]);

  // Codes currently staged in this modal batch
  const stagedCodes = useMemo(() => {
    const seriesSet = new Set<string>();
    const imeiSet = new Set<string>();
    rows.forEach((r) => {
      const cs = canonicalCode(r.serie);
      if (cs) seriesSet.add(cs);
      const ci1 = canonicalCode(r.imei1);
      if (ci1) imeiSet.add(ci1);
      const ci2 = canonicalCode(r.imei2);
      if (ci2) imeiSet.add(ci2);
    });
    return { seriesSet, imeiSet };
  }, [rows]);

  const isCodeAlreadyInVentasDirectas = useCallback(
    (serie?: string, imei1?: string, imei2?: string) => {
      const cs = canonicalCode(serie);
      const ci1 = canonicalCode(imei1);
      const ci2 = canonicalCode(imei2);
      if (ci1 && existingDirectSaleCodes.imeiSet.has(ci1)) return true;
      if (ci2 && existingDirectSaleCodes.imeiSet.has(ci2)) return true;
      if (cs && !ci1 && existingDirectSaleCodes.seriesSet.has(cs)) return true;
      if (cs && ci1 && existingDirectSaleCodes.seriesSet.has(cs) && existingDirectSaleCodes.imeiSet.has(ci1)) {
        return true;
      }
      return false;
    },
    [existingDirectSaleCodes]
  );

  const isCodeAlreadyStaged = useCallback(
    (serie?: string, imei1?: string, imei2?: string) => {
      const cs = canonicalCode(serie);
      const ci1 = canonicalCode(imei1);
      const ci2 = canonicalCode(imei2);
      if (ci1 && stagedCodes.imeiSet.has(ci1)) return true;
      if (ci2 && stagedCodes.imeiSet.has(ci2)) return true;
      if (cs && !ci1 && stagedCodes.seriesSet.has(cs)) return true;
      return false;
    },
    [stagedCodes]
  );

  const availableModelsList = useMemo(() => {
    const set = new Set<string>();
    skus.forEach((s) => s.producto && set.add(s.producto.trim()));
    inventoryUnits.forEach((u) => u.producto && set.add(u.producto.trim()));
    return Array.from(set).sort().slice(0, 150);
  }, [skus, inventoryUnits]);

  const vendedoresSuggestions = useMemo(() => {
    const set = new Set<string>();
    if (currentUser?.nombre) set.add(currentUser.nombre.trim());
    systemUsers.forEach((u) => u.nombre && set.add(u.nombre.trim()));
    ventasDirectas.forEach((v) => v.vendedor && set.add(v.vendedor.trim()));
    return Array.from(set).filter(Boolean).sort();
  }, [currentUser, systemUsers, ventasDirectas]);

  // Compute initial payment based on defaultPagoMode unless explicitly overridden
  const resolveInitialPayment = useCallback(
    (precioVenta: number, explicitInicial?: number): number => {
      if (explicitInicial !== undefined && !Number.isNaN(explicitInicial)) {
        return roundCurrency(explicitInicial);
      }
      if (defaultPagoMode === 'CANCELADO') {
        return roundCurrency(precioVenta);
      }
      if (defaultPagoMode === 'PARCIAL') {
        const parsed = parseFloat(defaultAdelanto) || 0;
        return roundCurrency(Math.max(0, Math.min(precioVenta, parsed)));
      }
      return 0;
    },
    [defaultPagoMode, defaultAdelanto]
  );

  // Filtered salidas available to import as direct sales
  const filteredSalidasForImport = useMemo(() => {
    const q = salidasSearch.trim().toLowerCase();
    return salidas
      .filter((s) => {
        if (isCodeAlreadyStaged(s.serie, s.imei1, s.imei2)) return false;
        if (hideAlreadyRegistered && isCodeAlreadyInVentasDirectas(s.serie, s.imei1, s.imei2)) {
          return false;
        }
        if (salidasFechaDesde && (s.fechaSalida || '') < salidasFechaDesde) return false;
        if (salidasFechaHasta && (s.fechaSalida || '') > salidasFechaHasta) return false;
        if (!q) return true;
        return (
          (s.sku || '').toLowerCase().includes(q) ||
          (s.producto || '').toLowerCase().includes(q) ||
          (s.serie || '').toLowerCase().includes(q) ||
          (s.imei1 || '').toLowerCase().includes(q) ||
          (s.documentoOc || '').toLowerCase().includes(q) ||
          (s.cliente || '').toLowerCase().includes(q) ||
          (s.plataformaVenta || '').toLowerCase().includes(q) ||
          (s.marca || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => (b.fechaSalida || '').localeCompare(a.fechaSalida || ''));
  }, [
    salidas,
    salidasSearch,
    salidasFechaDesde,
    salidasFechaHasta,
    hideAlreadyRegistered,
    isCodeAlreadyInVentasDirectas,
    isCodeAlreadyStaged,
  ]);

  const handleDefaultClienteChange = (val: string) => {
    setDefaultCliente(val);
    const clean = val.trim().toLowerCase();
    if (!clean) return;
    const match = clientes.find((c) => (c.nombre || '').trim().toLowerCase() === clean);
    if (match) {
      if (match.rucDni) setDefaultRucDni(match.rucDni);
      if (match.celular) setDefaultCelular(match.celular);
    }
  };

  // Resolve any code (Serie or IMEI) across salidas -> inventoryUnits -> ingresos
  const resolveEntityByCode = useCallback(
    (code: string) => {
      const clean = canonicalCode(code);
      if (!clean || clean.length < 3) return null;

      // 1. Check Salidas first (items already marked as sold/dispatched)
      const matchedSalida = salidas.find(
        (s) =>
          (canonicalCode(s.serie) && canonicalCode(s.serie) === clean) ||
          matchImei(s.imei1, code) ||
          matchImei(s.imei2, code)
      );
      if (matchedSalida) {
        const linkedIngreso =
          (matchedSalida.ingresoId && ingresoLookup.byId.get(matchedSalida.ingresoId)) ||
          (canonicalCode(matchedSalida.imei1) &&
            ingresoLookup.byImei.get(canonicalCode(matchedSalida.imei1))) ||
          (canonicalCode(matchedSalida.serie) &&
            ingresoLookup.bySerie.get(canonicalCode(matchedSalida.serie)));
        return {
          origin: 'SALIDA' as const,
          fecha: matchedSalida.fechaSalida || defaultFecha,
          producto: matchedSalida.categoria || matchedSalida.producto,
          modelo: matchedSalida.producto,
          categoria: matchedSalida.categoria || linkedIngreso?.categoria || 'GENERAL',
          proveedor: linkedIngreso?.proveedor || '',
          serie: matchedSalida.serie || '',
          imei1: matchedSalida.imei1 || '',
          imei2: matchedSalida.imei2 || '',
          precioCompra: Number(matchedSalida.precioCompra || linkedIngreso?.precioCompra || 0),
          precioVenta: Number(matchedSalida.precioVenta || 0),
          documento: matchedSalida.tipoVenta || '',
          nroDocumento: matchedSalida.documentoOc || '',
          empresa: matchedSalida.empresaFacturacion || '',
          cliente: matchedSalida.cliente || '',
          vendedor: matchedSalida.vendedor || matchedSalida.usuario || '',
          observaciones: matchedSalida.observaciones || '',
          sku: matchedSalida.sku || '',
        };
      }

      // 2. Check inventoryUnits
      const matchedUnit = inventoryUnits.find(
        (u) =>
          (canonicalCode(u.serie) && canonicalCode(u.serie) === clean) ||
          matchImei(u.imei1, code) ||
          matchImei(u.imei2, code)
      );
      if (matchedUnit) {
        const skuObj = skuByCodeMap.get((matchedUnit.sku || '').trim().toUpperCase());
        return {
          origin: 'INVENTARIO' as const,
          fecha: matchedUnit.fechaSalida || defaultFecha,
          producto: matchedUnit.categoria || matchedUnit.producto,
          modelo: matchedUnit.producto,
          categoria: matchedUnit.categoria || skuObj?.categoria || 'GENERAL',
          proveedor: matchedUnit.proveedor || '',
          serie: matchedUnit.serie || '',
          imei1: matchedUnit.imei1 || '',
          imei2: matchedUnit.imei2 || '',
          precioCompra: Number(matchedUnit.precioCompra || 0),
          precioVenta: Number(skuObj?.precioVenta || 0),
          documento: '',
          nroDocumento: matchedUnit.documentoOc || '',
          empresa: '',
          cliente: '',
          vendedor: '',
          observaciones: '',
          sku: matchedUnit.sku || '',
        };
      }

      // 3. Check Ingresos
      const matchedIngreso =
        ingresoLookup.byImei.get(clean) ||
        ingresoLookup.bySerie.get(clean) ||
        ingresos.find(
          (i) =>
            (canonicalCode(i.serie) && canonicalCode(i.serie) === clean) ||
            matchImei(i.imei1, code) ||
            matchImei(i.imei2, code)
        );
      if (matchedIngreso) {
        const skuObj = skuByCodeMap.get((matchedIngreso.sku || '').trim().toUpperCase());
        return {
          origin: 'INGRESO' as const,
          fecha: defaultFecha,
          producto: matchedIngreso.categoria || matchedIngreso.producto,
          modelo: matchedIngreso.producto,
          categoria: matchedIngreso.categoria || skuObj?.categoria || 'GENERAL',
          proveedor: matchedIngreso.proveedor || '',
          serie: matchedIngreso.serie || '',
          imei1: matchedIngreso.imei1 || '',
          imei2: matchedIngreso.imei2 || '',
          precioCompra: Number(matchedIngreso.precioCompra || 0),
          precioVenta: Number(skuObj?.precioVenta || 0),
          documento: matchedIngreso.emision || '',
          nroDocumento: '',
          empresa: matchedIngreso.empresaFacturado || '',
          cliente: '',
          vendedor: '',
          observaciones: '',
          sku: matchedIngreso.sku || '',
        };
      }

      return null;
    },
    [salidas, inventoryUnits, ingresos, ingresoLookup, skuByCodeMap, defaultFecha]
  );

  // Build validated staging rows from raw objects
  const processAndValidateBatch = useCallback(
    (rawRows: Record<string, any>[], options?: { fallbackClientVarios?: boolean }) => {
      const baseTs = Date.now();
      const topPriceOverride = parseFloat(defaultPrecioVenta);
      const hasTopPrice = !Number.isNaN(topPriceOverride) && topPriceOverride > 0;

      const validated: ParsedVentaDirectaRow[] = rawRows.map((raw, idx) => {
        const messages: string[] = [];

        const fechaPedido = normalizeExcelDate(
          raw.FECHA || raw.fecha || raw.Fecha || raw.FECHA_VENTA || raw.fecha_venta || raw.FECHA_PEDIDO,
          defaultFecha
        );

        const rawCliente = String(
          raw.CLIENTE || raw.cliente || raw.Cliente || raw.NOMBRE_CLIENTE || ''
        ).trim();
        const cliente =
          rawCliente ||
          defaultCliente.trim() ||
          (options?.fallbackClientVarios ? 'CLIENTE VARIOS' : '');

        const rucDni = String(
          raw.DNI_RUC || raw.dni_ruc || raw.DNI || raw.dni || raw.RUC || raw.ruc || raw.RUC_DNI || defaultRucDni
        ).trim();

        const celularCliente = String(
          raw.CELULAR || raw.celular || raw.Celular || raw.TELEFONO || raw.telefono || defaultCelular
        ).trim();

        const modeloRaw = String(raw.MODELO || raw.modelo || raw.Modelo || '').trim();
        const productoRaw = String(raw.PRODUCTO || raw.producto || raw.Producto || '').trim();
        const modelo = modeloRaw || productoRaw;
        const producto = productoRaw || modeloRaw;

        const cantidad = Math.max(
          1,
          Math.floor(Number(raw.CANTIDAD || raw.cantidad || raw.Cantidad || 1) || 1)
        );

        const unitRaw =
          Number(raw.PRECIO_UNITARIO || raw.precio_unitario || raw.P_UNITARIO || raw.PRECIO_UNIT || 0) || 0;

        const totalRaw =
          Number(
            raw.PRECIO_TOTAL ||
              raw.precio_total ||
              raw.TOTAL ||
              raw.total ||
              raw.PRECIO_VENTA ||
              raw.precio_venta ||
              raw.PRECIO ||
              0
          ) || 0;

        const precioVenta =
          totalRaw > 0
            ? roundCurrency(totalRaw)
            : unitRaw > 0
            ? roundCurrency(unitRaw * cantidad)
            : hasTopPrice
            ? roundCurrency(topPriceOverride * cantidad)
            : 0;

        const precioUnitario =
          unitRaw > 0
            ? roundCurrency(unitRaw)
            : precioVenta > 0
            ? roundCurrency(precioVenta / cantidad)
            : 0;

        const precioCompra = Math.max(
          0,
          roundCurrency(
            Number(raw.PRECIO_COMPRA || raw.precio_compra || raw.COSTO || raw.costo || 0) || 0
          )
        );

        const rawInicialCandidate =
          raw.MONTO_INICIAL ??
          raw.monto_inicial ??
          raw.ADELANTO ??
          raw.adelanto ??
          raw.PAGO_INICIAL ??
          raw.ABONO_INICIAL ??
          raw.MONTO_RECIBIDO;

        const hasExplicitInicial =
          rawInicialCandidate !== undefined &&
          rawInicialCandidate !== null &&
          String(rawInicialCandidate).trim() !== '';

        const montoInicial = resolveInitialPayment(
          precioVenta,
          hasExplicitInicial ? Number(rawInicialCandidate) : undefined
        );

        const metodoPago = normalizeMetodoPago(
          String(raw.METODO_PAGO || raw.metodo_pago || raw.METODO || raw.metodo || ''),
          defaultMetodoPago
        );

        const nroOperacion = String(
          raw.NRO_OPERACION ||
            raw.nro_operacion ||
            raw.OPERACION ||
            raw.COMPROBANTE ||
            defaultNroOperacion ||
            ''
        ).trim();

        const documento = normalizeDocumento(
          String(raw.DOCUMENTO || raw.documento || raw.TIPO_DOC || ''),
          defaultDocumento
        );

        const nroDocumento =
          String(raw.NRO_DOCUMENTO || raw.nro_documento || raw.NRO_DOC || defaultNroDocumento || '').trim() ||
          'SIN DOCUMENTO';

        const ventaEmpresa = normalizeEmpresa(
          String(raw.EMPRESA || raw.empresa || raw.VENTA_EMPRESA || ''),
          defaultEmpresa
        );

        const proveedor = String(raw.PROVEEDOR || raw.proveedor || '').trim();
        const categoria = String(raw.CATEGORIA || raw.categoria || 'GENERAL').trim().toUpperCase();
        const serie = String(raw.SERIE || raw.serie || '').trim().toUpperCase();
        const imei1 = String(raw.IMEI1 || raw.imei1 || raw.IMEI || '').trim();
        const imei2 = String(raw.IMEI2 || raw.imei2 || '').trim();
        const vendedor = String(raw.VENDEDOR || raw.vendedor || defaultVendedor).trim();
        const observaciones = String(raw.OBSERVACIONES || raw.observaciones || raw.NOTAS || '').trim();
        const sourceTag = raw._SOURCE_TAG ? String(raw._SOURCE_TAG) : undefined;

        // Validations
        if (!cliente) {
          messages.push('Falta cliente.');
        }
        if (!modelo) {
          messages.push('Falta producto o modelo.');
        }
        if (precioVenta <= 0) {
          messages.push('Falta precio de venta (> S/ 0.00).');
        }
        if (montoInicial < 0) {
          messages.push('El monto pagado no puede ser negativo.');
        } else if (precioVenta > 0 && montoInicial > precioVenta + 0.009) {
          messages.push(
            `El monto pagado (${formatMoney(montoInicial)}) supera el total (${formatMoney(precioVenta)}).`
          );
        }

        const safeInicial = Math.max(0, Math.min(precioVenta, montoInicial));
        const saldoPendiente = Math.max(0, roundCurrency(precioVenta - safeInicial));
        const estadoPago: EstadoPagoDirecta =
          precioVenta > 0 && saldoPendiente <= 0.009
            ? 'CANCELADO'
            : safeInicial > 0.009
            ? 'PAGO PARCIAL'
            : 'PENDIENTE';

        return {
          id: `bvd-${baseTs}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
          fechaPedido,
          cliente,
          rucDni,
          celularCliente,
          producto,
          modelo,
          cantidad,
          precioUnitario,
          precioVenta,
          precioCompra,
          montoInicial: safeInicial,
          saldoPendiente,
          estadoPago,
          metodoPago,
          nroOperacion,
          documento,
          nroDocumento,
          ventaEmpresa,
          proveedor,
          categoria,
          serie,
          imei1,
          imei2,
          vendedor,
          observaciones,
          sourceTag,
          isValid: messages.length === 0,
          messages,
        };
      });

      setRows((prev) => [...prev, ...validated]);
    },
    [
      defaultFecha,
      defaultCliente,
      defaultRucDni,
      defaultCelular,
      defaultEmpresa,
      defaultDocumento,
      defaultNroDocumento,
      defaultPrecioVenta,
      defaultMetodoPago,
      defaultNroOperacion,
      defaultVendedor,
      resolveInitialPayment,
    ]
  );

  // TAB 1: Add selected Salidas (sold items) into the batch
  const handleAddSelectedSalidas = () => {
    setProcessError(null);
    const chosen = filteredSalidasForImport.filter((s) => selectedSalidaIds.has(s.id));
    if (chosen.length === 0) return;

    const topPriceOverride = parseFloat(defaultPrecioVenta);
    const hasTopPrice = !Number.isNaN(topPriceOverride) && topPriceOverride > 0;

    const rawRows = chosen.map((s: SalidaItem) => {
      const linkedIngreso =
        (s.ingresoId && ingresoLookup.byId.get(s.ingresoId)) ||
        (canonicalCode(s.imei1) && ingresoLookup.byImei.get(canonicalCode(s.imei1))) ||
        (canonicalCode(s.serie) && ingresoLookup.bySerie.get(canonicalCode(s.serie)));

      const skuObj = skuByCodeMap.get((s.sku || '').trim().toUpperCase());
      const resolvedPrice = hasTopPrice
        ? topPriceOverride
        : Number(s.precioVenta || skuObj?.precioVenta || 0);

      const resolvedCliente =
        defaultCliente.trim() ||
        (useSalidaOriginalData ? (s.cliente || '').trim() : '') ||
        (useSalidaOriginalData && s.plataformaVenta ? s.plataformaVenta.trim() : '') ||
        'CLIENTE VARIOS';

      return {
        FECHA: useSalidaOriginalData && s.fechaSalida ? s.fechaSalida : defaultFecha,
        CLIENTE: resolvedCliente,
        DNI_RUC: defaultRucDni.trim(),
        CELULAR: defaultCelular.trim(),
        PRODUCTO: s.categoria || skuObj?.categoria || s.producto,
        MODELO: s.producto || skuObj?.producto || '',
        CANTIDAD: Math.max(1, Number(s.cantidad) || 1),
        PRECIO_TOTAL: resolvedPrice,
        PRECIO_COMPRA: Number(s.precioCompra || linkedIngreso?.precioCompra || 0),
        DOCUMENTO: useSalidaOriginalData && s.tipoVenta ? s.tipoVenta : defaultDocumento,
        NRO_DOCUMENTO:
          defaultNroDocumento.trim() ||
          (useSalidaOriginalData && s.documentoOc ? s.documentoOc : '') ||
          'SIN DOCUMENTO',
        EMPRESA: useSalidaOriginalData && s.empresaFacturacion ? s.empresaFacturacion : defaultEmpresa,
        PROVEEDOR: linkedIngreso?.proveedor || '',
        CATEGORIA: (s.categoria || linkedIngreso?.categoria || 'GENERAL').toUpperCase(),
        SERIE: s.serie || '',
        IMEI1: s.imei1 || '',
        IMEI2: s.imei2 || '',
        VENDEDOR: defaultVendedor.trim() || s.vendedor || s.usuario || currentUser?.nombre || '',
        OBSERVACIONES: s.observaciones || (s.plataformaVenta ? `Salida: ${s.plataformaVenta}` : ''),
        _SOURCE_TAG: 'SALIDA',
      };
    });

    processAndValidateBatch(rawRows, { fallbackClientVarios: true });
    setSelectedSalidaIds(new Set());
  };

  const toggleSalidaSelection = (id: string) => {
    setSelectedSalidaIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectQuickSalidas = (count: number | 'ALL') => {
    const subset =
      count === 'ALL'
        ? filteredSalidasForImport.slice(0, 100)
        : filteredSalidasForImport.slice(0, count);
    setSelectedSalidaIds(new Set(subset.map((s) => s.id)));
  };

  // TAB 2: Add scanned / pasted Series or IMEIs
  const addCodesListToBatch = (rawCodes: string[]) => {
    setProcessError(null);
    const cleanedCodes = rawCodes
      .map((c) => cleanSerialCode(c))
      .filter((c) => c.length >= 3);

    if (cleanedCodes.length === 0) return;

    const topPriceOverride = parseFloat(defaultPrecioVenta);
    const hasTopPrice = !Number.isNaN(topPriceOverride) && topPriceOverride > 0;
    const seenNow = new Set<string>();
    const rawRows: Record<string, any>[] = [];
    let skippedDup = 0;

    cleanedCodes.forEach((code) => {
      const canon = canonicalCode(code);
      if (seenNow.has(canon) || isCodeAlreadyStaged(code, code, code)) {
        skippedDup += 1;
        return;
      }
      seenNow.add(canon);

      const found = resolveEntityByCode(code);
      if (found) {
        const resolvedPrice = hasTopPrice ? topPriceOverride : found.precioVenta;
        rawRows.push({
          FECHA: defaultFecha,
          CLIENTE: defaultCliente.trim() || found.cliente || 'CLIENTE VARIOS',
          DNI_RUC: defaultRucDni.trim(),
          CELULAR: defaultCelular.trim(),
          PRODUCTO: found.producto,
          MODELO: found.modelo,
          CANTIDAD: 1,
          PRECIO_TOTAL: resolvedPrice,
          PRECIO_COMPRA: found.precioCompra,
          DOCUMENTO: defaultDocumento || found.documento,
          NRO_DOCUMENTO: defaultNroDocumento.trim() || found.nroDocumento || 'SIN DOCUMENTO',
          EMPRESA: defaultEmpresa || found.empresa,
          PROVEEDOR: found.proveedor,
          CATEGORIA: found.categoria,
          SERIE: found.serie || code,
          IMEI1: found.imei1,
          IMEI2: found.imei2,
          VENDEDOR: defaultVendedor.trim() || found.vendedor || currentUser?.nombre || '',
          OBSERVACIONES: found.observaciones,
          _SOURCE_TAG: found.origin,
        });
      } else {
        // Code not found in inventory/salidas — still allow adding if user provided fallback model/product
        const isLikelyImei = /^\d{14,16}$/.test(code);
        rawRows.push({
          FECHA: defaultFecha,
          CLIENTE: defaultCliente.trim() || 'CLIENTE VARIOS',
          DNI_RUC: defaultRucDni.trim(),
          CELULAR: defaultCelular.trim(),
          PRODUCTO: fallbackProductoScan.trim(),
          MODELO: fallbackProductoScan.trim(),
          CANTIDAD: 1,
          PRECIO_TOTAL: hasTopPrice ? topPriceOverride : 0,
          PRECIO_COMPRA: 0,
          DOCUMENTO: defaultDocumento,
          NRO_DOCUMENTO: defaultNroDocumento.trim() || 'SIN DOCUMENTO',
          EMPRESA: defaultEmpresa,
          CATEGORIA: 'GENERAL',
          SERIE: isLikelyImei ? '' : code,
          IMEI1: isLikelyImei ? code : '',
          VENDEDOR: defaultVendedor.trim() || currentUser?.nombre || '',
          OBSERVACIONES: '',
          _SOURCE_TAG: 'ESCANEO',
        });
      }
    });

    if (rawRows.length > 0) {
      processAndValidateBatch(rawRows, { fallbackClientVarios: true });
    }
    if (skippedDup > 0) {
      setProcessError(
        `Se omitieron ${skippedDup} código(s) repetidos que ya estaban en el lote.`
      );
    }
  };

  const handleScannerKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (!scannerInput.trim()) return;
      addCodesListToBatch([scannerInput]);
      setScannerInput('');
      setTimeout(() => scannerInputRef.current?.focus(), 20);
    }
  };

  const handleAddPastedSeriesList = () => {
    if (!pasteSeriesInput.trim()) return;
    const codes = pasteSeriesInput
      .split(/[\n,;\t]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    addCodesListToBatch(codes);
    setPasteSeriesInput('');
  };

  // TAB 3: Manual quick-add helpers
  const handleManualSerieChange = (val: string) => {
    const upper = val.toUpperCase();
    setRowSerie(upper);
    const matched = resolveEntityByCode(upper);
    if (matched) {
      if (matched.modelo) setRowModelo(matched.modelo);
      if (matched.categoria) {
        setRowCategoria(matched.categoria.toUpperCase());
        if (!rowProducto) setRowProducto(matched.categoria);
      }
      if (matched.proveedor) setRowProveedor(matched.proveedor);
      if (matched.imei1 && !rowImei1) setRowImei1(matched.imei1);
      if (matched.precioCompra && rowPrecioCompra === 0) {
        setRowPrecioCompra(Number(matched.precioCompra));
      }
      if (matched.precioVenta && rowPrecioTotal === 0) {
        const total = roundCurrency(matched.precioVenta * Math.max(1, rowCantidad));
        setRowPrecioUnitario(roundCurrency(matched.precioVenta));
        setRowPrecioTotal(total);
        setRowMontoInicial(resolveInitialPayment(total));
      }
    }
  };

  const handleManualModeloChange = (val: string) => {
    setRowModelo(val);
    const matchedSku = skus.find(
      (s) => s.producto.trim().toLowerCase() === val.trim().toLowerCase()
    );
    if (matchedSku) {
      if (!rowCategoria) setRowCategoria(matchedSku.categoria.toUpperCase());
      if (!rowProducto) setRowProducto(matchedSku.categoria || matchedSku.producto);
      if (matchedSku.precioVenta && rowPrecioUnitario === 0 && rowPrecioTotal === 0) {
        const unit = roundCurrency(matchedSku.precioVenta);
        const total = roundCurrency(unit * Math.max(1, rowCantidad));
        setRowPrecioUnitario(unit);
        setRowPrecioTotal(total);
        setRowMontoInicial(resolveInitialPayment(total));
      }
    }
  };

  const handleManualCantidadChange = (val: number) => {
    const qty = Math.max(1, Math.floor(val) || 1);
    setRowCantidad(qty);
    if (rowPrecioUnitario > 0) {
      const nextTotal = roundCurrency(qty * rowPrecioUnitario);
      setRowPrecioTotal(nextTotal);
      setRowMontoInicial(
        defaultPagoMode === 'CANCELADO'
          ? nextTotal
          : Math.min(rowMontoInicial, nextTotal)
      );
    } else if (rowPrecioTotal > 0) {
      setRowPrecioUnitario(roundCurrency(rowPrecioTotal / qty));
    }
  };

  const handleManualPrecioUnitChange = (val: number) => {
    const unit = Math.max(0, roundCurrency(val));
    setRowPrecioUnitario(unit);
    const nextTotal = roundCurrency(unit * Math.max(1, rowCantidad));
    setRowPrecioTotal(nextTotal);
    setRowMontoInicial(resolveInitialPayment(nextTotal));
  };

  const handleManualPrecioTotalChange = (val: number) => {
    const total = Math.max(0, roundCurrency(val));
    setRowPrecioTotal(total);
    setRowPrecioUnitario(roundCurrency(total / Math.max(1, rowCantidad)));
    setRowMontoInicial(resolveInitialPayment(total));
  };

  const handleAddManualRow = (e: React.FormEvent) => {
    e.preventDefault();
    setProcessError(null);

    if (!rowProducto.trim() && !rowModelo.trim()) {
      setProcessError('Ingresa el Producto o Modelo vendido.');
      return;
    }
    if (rowPrecioTotal <= 0) {
      setProcessError('Ingresa un Precio Unitario o Total de Venta mayor a S/ 0.00.');
      return;
    }
    if (rowMontoInicial > rowPrecioTotal + 0.009) {
      setProcessError('El monto recibido inicialmente no puede superar el total de la venta.');
      return;
    }

    processAndValidateBatch(
      [
        {
          FECHA: defaultFecha,
          CLIENTE: defaultCliente.trim() || 'CLIENTE VARIOS',
          DNI_RUC: defaultRucDni.trim(),
          CELULAR: defaultCelular.trim(),
          PRODUCTO: rowProducto.trim() || rowModelo.trim(),
          MODELO: rowModelo.trim() || rowProducto.trim(),
          CANTIDAD: rowCantidad,
          PRECIO_UNITARIO: rowPrecioUnitario,
          PRECIO_TOTAL: rowPrecioTotal,
          PRECIO_COMPRA: rowPrecioCompra,
          MONTO_INICIAL: rowMontoInicial,
          METODO_PAGO: defaultMetodoPago,
          NRO_OPERACION: rowNroOperacion.trim(),
          DOCUMENTO: defaultDocumento,
          NRO_DOCUMENTO: rowNroDocumento.trim() || defaultNroDocumento.trim() || 'SIN DOCUMENTO',
          EMPRESA: defaultEmpresa,
          PROVEEDOR: rowProveedor.trim(),
          CATEGORIA: rowCategoria.trim().toUpperCase() || 'GENERAL',
          SERIE: rowSerie.trim().toUpperCase(),
          IMEI1: rowImei1.trim(),
          VENDEDOR: defaultVendedor.trim() || currentUser?.nombre || '',
          OBSERVACIONES: rowObservaciones.trim(),
          _SOURCE_TAG: 'MANUAL',
        },
      ],
      { fallbackClientVarios: true }
    );

    setRowProducto('');
    setRowModelo('');
    setRowCantidad(1);
    setRowPrecioUnitario(0);
    setRowPrecioTotal(0);
    setRowPrecioCompra(0);
    setRowMontoInicial(0);
    setRowNroOperacion('');
    setRowSerie('');
    setRowImei1('');
    setRowObservaciones('');
  };

  // TAB 4: Excel / CSV Upload & Paste
  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setProcessError(null);

    const reader = new FileReader();
    reader.onload = (evt) => {
      try {
        const bstr = evt.target?.result;
        const wb = XLSX.read(bstr, { type: 'binary' });
        const wsname = wb.SheetNames[0];
        const ws = wb.Sheets[wsname];
        const data = XLSX.utils.sheet_to_json<Record<string, any>>(ws);

        if (data && data.length > 0) {
          processAndValidateBatch(data, { fallbackClientVarios: true });
        } else {
          setProcessError('El archivo seleccionado no contiene filas válidas.');
        }
      } catch (err: any) {
        setProcessError(`Error al leer archivo: ${err.message || 'Formato no soportado'}`);
      }
    };
    reader.readAsBinaryString(file);
    e.target.value = '';
  };

  const handleParsePaste = () => {
    if (!pasteContent.trim()) return;
    setProcessError(null);

    const lines = pasteContent
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) return;

    const firstLine = lines[0];
    const delim = firstLine.includes('\t') ? '\t' : firstLine.includes(';') ? ';' : ',';
    const potentialHeaders = firstLine
      .split(delim)
      .map((h) => h.trim().toUpperCase().replace(/\s+/g, '_'));

    const hasHeader = potentialHeaders.some((h) =>
      [
        'CLIENTE',
        'MODELO',
        'PRODUCTO',
        'PRECIO_TOTAL',
        'PRECIO_VENTA',
        'TOTAL',
        'MONTO_INICIAL',
        'ADELANTO',
        'SERIE',
      ].includes(h)
    );

    const dataLines = hasHeader ? lines.slice(1) : lines;
    const headerCols = hasHeader
      ? potentialHeaders
      : [
          'CLIENTE',
          'DNI_RUC',
          'CELULAR',
          'PRODUCTO',
          'MODELO',
          'CANTIDAD',
          'PRECIO_UNITARIO',
          'MONTO_INICIAL',
          'METODO_PAGO',
          'NRO_OPERACION',
        ];

    const rawRows = dataLines.map((line) => {
      const parts = line.split(delim).map((p) => p.trim());
      const obj: Record<string, any> = {};
      headerCols.forEach((col, i) => {
        obj[col] = parts[i] !== undefined ? parts[i] : '';
      });
      return obj;
    });

    processAndValidateBatch(rawRows, { fallbackClientVarios: true });
    setPasteContent('');
  };

  const handleDownloadTemplate = () => {
    const templateData = [
      {
        FECHA: todayISO,
        CLIENTE: 'MARIA LOPEZ DIAZ',
        DNI_RUC: '71234567',
        CELULAR: '912345678',
        PRODUCTO: 'TELEVISOR SAMSUNG',
        MODELO: 'SAMSUNG 55 4K UHD',
        CANTIDAD: 1,
        PRECIO_UNITARIO: 1850,
        PRECIO_TOTAL: 1850,
        MONTO_INICIAL: 1850,
        METODO_PAGO: 'TRANSFERENCIA',
        NRO_OPERACION: 'BCP-992104',
        DOCUMENTO: 'FACTURADO',
        NRO_DOCUMENTO: 'F001-000842',
        EMPRESA: 'CORPORACION MYP S.A.C',
        PRECIO_COMPRA: 1480,
        CATEGORIA: 'TELEVISORES',
        SERIE: 'SN-TV-00192',
        IMEI1: '',
        VENDEDOR: defaultVendedor || 'VENDEDOR',
        OBSERVACIONES: 'Venta cancelada al 100%',
      },
      {
        FECHA: todayISO,
        CLIENTE: 'JUAN PEREZ GOMEZ',
        DNI_RUC: '45891234',
        CELULAR: '987654321',
        PRODUCTO: 'LAPTOP HP',
        MODELO: 'HP PAVILION 15 I5 16GB',
        CANTIDAD: 1,
        PRECIO_UNITARIO: 1500,
        PRECIO_TOTAL: 1500,
        MONTO_INICIAL: 50,
        METODO_PAGO: 'YAPE',
        NRO_OPERACION: 'OP-849201',
        DOCUMENTO: 'BOLETA',
        NRO_DOCUMENTO: 'B001-000125',
        EMPRESA: 'NESSOUL E.I.R.L',
        PRECIO_COMPRA: 1200,
        CATEGORIA: 'LAPTOPS',
        SERIE: '5CD2048KL1',
        IMEI1: '',
        VENDEDOR: defaultVendedor || 'VENDEDOR',
        OBSERVACIONES: 'Adelanto inicial para reserva',
      },
    ];

    const ws = XLSX.utils.json_to_sheet(templateData);
    ws['!cols'] = Object.keys(templateData[0]).map(() => ({ wch: 18 }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Plantilla_Ventas_Directas');
    XLSX.writeFile(wb, 'Plantilla_Registro_Masivo_Ventas_Directas_Nessoul.xlsx');
  };

  const validRows = useMemo(() => rows.filter((r) => r.isValid), [rows]);
  const errorCount = rows.length - validRows.length;

  const displayedRows = useMemo(() => {
    if (filterView === 'VALID') return validRows;
    if (filterView === 'ERROR') return rows.filter((r) => !r.isValid);
    return rows;
  }, [rows, validRows, filterView]);

  const batchTotals = useMemo(() => {
    let totalUnits = 0;
    let totalVenta = 0;
    let totalCompra = 0;
    let totalInicialRows = 0;
    let totalSaldoRows = 0;

    for (const r of validRows) {
      totalUnits += Math.max(1, r.cantidad || 1);
      totalVenta += r.precioVenta;
      totalCompra += r.precioCompra;
      totalInicialRows += r.montoInicial;
      totalSaldoRows += r.saldoPendiente;
    }

    const roundedTotalVenta = roundCurrency(totalVenta);
    const roundedTotalCompra = roundCurrency(totalCompra);

    // When saving as 1 consolidated block, compute the block's initial payment cleanly
    let blockInicial = roundCurrency(totalInicialRows);
    if (consolidateAsSingleBlock) {
      if (defaultPagoMode === 'CANCELADO') {
        blockInicial = roundedTotalVenta;
      } else if (defaultPagoMode === 'PENDIENTE') {
        blockInicial = 0;
      } else if (defaultPagoMode === 'PARCIAL') {
        const parsedAdelanto = parseFloat(defaultAdelanto);
        if (!Number.isNaN(parsedAdelanto) && parsedAdelanto > 0) {
          blockInicial = roundCurrency(Math.min(roundedTotalVenta, parsedAdelanto));
        } else {
          blockInicial = roundCurrency(Math.min(roundedTotalVenta, totalInicialRows));
        }
      }
    }

    const totalInicial = consolidateAsSingleBlock ? blockInicial : roundCurrency(totalInicialRows);
    const totalSaldo = consolidateAsSingleBlock
      ? Math.max(0, roundCurrency(roundedTotalVenta - blockInicial))
      : roundCurrency(totalSaldoRows);

    return {
      totalUnits,
      totalVenta: roundedTotalVenta,
      totalCompra: roundedTotalCompra,
      totalInicial,
      totalSaldo,
    };
  }, [validRows, consolidateAsSingleBlock, defaultPagoMode, defaultAdelanto]);

  const handleCommitBulk = async () => {
    if (isProcessing || validRows.length === 0) return;
    setIsProcessing(true);
    setProgressPercent(25);
    setProcessError(null);

    try {
      let payload: Array<{
        venta: Omit<VentaDirectaItem, 'id' | 'createdAt'>;
        initialPayment?: {
          montoInicial?: number;
          metodoPago?: MetodoPagoVentaDirecta;
          nroOperacion?: string;
          observaciones?: string;
          fechaHora?: string;
        };
      }> = [];

      if (consolidateAsSingleBlock) {
        const first = validRows[0];
        const totalUnits = batchTotals.totalUnits;
        const totalVenta = batchTotals.totalVenta;
        const totalCompra = batchTotals.totalCompra;
        const blockInicial = batchTotals.totalInicial;
        const blockSaldo = batchTotals.totalSaldo;

        const blockEstadoPago: EstadoPagoDirecta =
          totalVenta > 0 && blockSaldo <= 0.009
            ? 'CANCELADO'
            : blockInicial > 0.009
            ? 'PAGO PARCIAL'
            : 'PENDIENTE';

        // Group model counts for a clean summary label (e.g. "PARLANTE RNC5" or "PARLANTE RNC5 (x3), TV 55 (x2)")
        const modelCounts = new Map<string, number>();
        const categorySet = new Set<string>();
        const providerSet = new Set<string>();
        const seriesList: string[] = [];
        const imei1List: string[] = [];
        const imei2List: string[] = [];

        const itemsDetalle: VentaDirectaDetalleItem[] = validRows.map((r) => {
          const qty = Math.max(1, r.cantidad || 1);
          const modName = (r.modelo || r.producto || 'PRODUCTO').trim();
          modelCounts.set(modName, (modelCounts.get(modName) || 0) + qty);
          if (r.categoria && r.categoria !== 'GENERAL') categorySet.add(r.categoria.trim().toUpperCase());
          if (r.proveedor) providerSet.add(r.proveedor.trim());
          if (r.serie) seriesList.push(r.serie.trim());
          if (r.imei1) imei1List.push(r.imei1.trim());
          if (r.imei2) imei2List.push(r.imei2.trim());

          return {
            producto: r.producto || modName,
            modelo: modName,
            categoria: r.categoria || 'GENERAL',
            proveedor: r.proveedor || '',
            serie: r.serie || '',
            imei1: r.imei1 || '',
            imei2: r.imei2 || '',
            cantidad: qty,
            precioUnitario: roundCurrency(r.precioUnitario || r.precioVenta / qty),
            subtotal: roundCurrency(r.precioVenta),
            precioCompra: roundCurrency(r.precioCompra),
          };
        });

        const modelEntries = Array.from(modelCounts.entries());
        const consolidatedModelo =
          modelEntries.length === 1
            ? modelEntries[0][0]
            : modelEntries.map(([name, qty]) => `${name} (x${qty})`).join(', ');

        const distinctCategories = Array.from(categorySet);
        const consolidatedCategoria =
          distinctCategories.length === 1
            ? distinctCategories[0]
            : distinctCategories.length > 1
            ? 'VARIOS'
            : first.categoria || 'GENERAL';

        const consolidatedProducto =
          modelEntries.length === 1
            ? first.producto || modelEntries[0][0]
            : `BLOQUE DE ${modelEntries.length} MODELOS`;

        const distinctProviders = Array.from(providerSet);
        const consolidatedProveedor = distinctProviders.join(', ');

        const unitPrices = validRows.map((r) => roundCurrency(r.precioUnitario));
        const allSameUnitPrice = unitPrices.every((p) => Math.abs(p - unitPrices[0]) < 0.01);
        const consolidatedPrecioUnitario = allSameUnitPrice
          ? unitPrices[0]
          : roundCurrency(totalVenta / Math.max(1, totalUnits));

        const uniqueSeries = Array.from(new Set(seriesList));
        const uniqueImei1 = Array.from(new Set(imei1List));
        const uniqueImei2 = Array.from(new Set(imei2List));

        const notesList = Array.from(
          new Set(validRows.map((r) => r.observaciones).filter(Boolean))
        );

        const blockOperacion =
          defaultNroOperacion.trim() ||
          validRows.find((r) => r.nroOperacion)?.nroOperacion ||
          '';

        payload = [
          {
            venta: {
              fechaPedido: defaultFecha || first.fechaPedido,
              proveedor: consolidatedProveedor,
              categoria: consolidatedCategoria,
              producto: consolidatedProducto,
              modelo: consolidatedModelo,
              cantidad: totalUnits,
              precioUnitario: consolidatedPrecioUnitario,
              itemsDetalle,
              serie: uniqueSeries.join(', '),
              imei1: uniqueImei1.join(', '),
              imei2: uniqueImei2.join(', '),
              documento: defaultDocumento || first.documento,
              nroDocumento:
                defaultNroDocumento.trim() ||
                first.nroDocumento ||
                'SIN DOCUMENTO',
              estadoPago: blockEstadoPago,
              ventaEmpresa: defaultEmpresa || first.ventaEmpresa,
              precioVenta: totalVenta,
              precioCompra: totalCompra,
              metodoPago: defaultMetodoPago || first.metodoPago,
              montoInicial: blockInicial,
              vendedor: defaultVendedor.trim() || first.vendedor || currentUser?.nombre || '',
              cliente: defaultCliente.trim() || first.cliente || 'CLIENTE VARIOS',
              rucDni: defaultRucDni.trim() || first.rucDni || '',
              celularCliente: defaultCelular.trim() || first.celularCliente || '',
              observaciones:
                notesList.length > 0
                  ? notesList.slice(0, 3).join(' | ')
                  : `Bloque masivo de ${totalUnits} equipo(s)`,
            } as Omit<VentaDirectaItem, 'id' | 'createdAt'>,
            initialPayment: {
              montoInicial: blockInicial,
              metodoPago: defaultMetodoPago || first.metodoPago,
              nroOperacion: blockOperacion,
              observaciones:
                blockSaldo <= 0.009
                  ? `Pago total bloque de ${totalUnits} equipo(s)`
                  : `Adelanto inicial bloque de ${totalUnits} equipo(s)`,
            },
          },
        ];
      } else {
        payload = validRows.map((r) => ({
          venta: {
            fechaPedido: r.fechaPedido,
            proveedor: r.proveedor,
            categoria: r.categoria,
            producto: r.producto,
            modelo: r.modelo,
            cantidad: r.cantidad,
            precioUnitario: r.precioUnitario,
            serie: r.serie,
            imei1: r.imei1,
            imei2: r.imei2,
            documento: r.documento,
            nroDocumento: r.nroDocumento,
            estadoPago: r.estadoPago,
            ventaEmpresa: r.ventaEmpresa,
            precioVenta: r.precioVenta,
            precioCompra: r.precioCompra,
            metodoPago: r.metodoPago,
            montoInicial: r.montoInicial,
            vendedor: r.vendedor,
            cliente: r.cliente,
            rucDni: r.rucDni,
            celularCliente: r.celularCliente,
            observaciones: r.observaciones,
          } as Omit<VentaDirectaItem, 'id' | 'createdAt'>,
          initialPayment: {
            montoInicial: r.montoInicial,
            metodoPago: r.metodoPago,
            nroOperacion: r.nroOperacion,
            observaciones:
              r.saldoPendiente <= 0.009
                ? 'Pago total (venta registrada en masivo)'
                : 'Adelanto inicial (registro masivo)',
          },
        }));
      }

      setProgressPercent(65);
      const result = await addBulkVentasDirectas(payload);
      setProgressPercent(100);

      if (result.errors.length > 0) {
        setProcessError(`Completado con observaciones: ${result.errors.join(' | ')}`);
      } else {
        setRows([]);
        setSelectedSalidaIds(new Set());
        setDefaultNroOperacion('');
        onSuccess(result.successCount, result.abonosCount);
        onClose();
      }
    } catch (err: any) {
      setProcessError(err?.message || 'Error inesperado al guardar el lote de ventas.');
    } finally {
      setIsProcessing(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/75 backdrop-blur-sm animate-in fade-in duration-150"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isProcessing) onClose();
      }}
    >
      <div className="bg-[#0b1324] border border-[#1d293d] rounded-2xl w-full max-w-6xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 bg-[#0d1527] border-b border-[#1d293d] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-emerald-500/10 text-emerald-400 rounded-xl border border-emerald-500/20">
              <ShoppingBag className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-bold text-white flex items-center gap-2 flex-wrap">
                Registro Masivo de Ventas Directas
                <span className="text-[10px] bg-emerald-500/20 text-emerald-300 px-2 py-0.5 rounded-full font-semibold border border-emerald-500/30">
                  Registro Rápido de Vendidos
                </span>
              </h2>
              <p className="text-xs text-slate-400">
                Selecciona productos vendidos desde Salidas, escanea/pega series e IMEIs, ingresa manualmente o sube Excel.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isProcessing}
            className="p-2 text-slate-400 hover:text-white hover:bg-slate-800 rounded-xl transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Middle */}
        <div className="flex-1 overflow-y-auto min-h-0 flex flex-col">
          {/* Top Snapshot Defaults Bar */}
          <div className="px-6 py-3.5 bg-[#090f1d] border-b border-[#1d293d]/80 text-xs shrink-0 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-slate-300 font-bold">
                <Sliders className="w-4 h-4 text-emerald-400" />
                <span>Datos para las ventas que agregues ahora (cada fila conserva su propia copia):</span>
              </div>

              {/* Quick Default Payment Mode */}
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-[10px] font-bold text-slate-400 uppercase">Condición de Pago:</span>
                <button
                  type="button"
                  onClick={() => setDefaultPagoMode('CANCELADO')}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                    defaultPagoMode === 'CANCELADO'
                      ? 'bg-emerald-600 text-white shadow-sm'
                      : 'bg-slate-800/80 text-slate-300 hover:bg-slate-700'
                  }`}
                >
                  100% Pagado
                </button>
                <button
                  type="button"
                  onClick={() => setDefaultPagoMode('PARCIAL')}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                    defaultPagoMode === 'PARCIAL'
                      ? 'bg-amber-600 text-white shadow-sm'
                      : 'bg-slate-800/80 text-slate-300 hover:bg-slate-700'
                  }`}
                >
                  Adelanto Parcial
                </button>
                <button
                  type="button"
                  onClick={() => setDefaultPagoMode('PENDIENTE')}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                    defaultPagoMode === 'PENDIENTE'
                      ? 'bg-rose-600 text-white shadow-sm'
                      : 'bg-slate-800/80 text-slate-300 hover:bg-slate-700'
                  }`}
                >
                  Pendiente (S/ 0)
                </button>
                {defaultPagoMode === 'PARCIAL' && (
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    placeholder="Adelanto S/"
                    value={defaultAdelanto}
                    onChange={(e) => setDefaultAdelanto(e.target.value)}
                    className="w-24 bg-[#0b1324] border border-amber-500/50 rounded-lg px-2 py-1 text-white text-xs font-mono font-bold outline-none"
                  />
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
              {/* Row 1: Fecha, Cliente (2 cols), DNI/RUC, Celular, Vendedor */}
              <div>
                <label className="block text-[10px] font-bold text-slate-400 mb-1 uppercase">
                  Fecha Venta
                </label>
                <input
                  type="date"
                  value={defaultFecha}
                  onChange={(e) => setDefaultFecha(e.target.value)}
                  className="w-full bg-[#0b1324] border border-slate-700 rounded-lg px-2 py-1.5 text-white text-xs outline-none focus:border-emerald-500"
                />
              </div>

              <div className="col-span-2">
                <label className="block text-[10px] font-bold text-slate-400 mb-1 uppercase">
                  Cliente (Opcional)
                </label>
                <input
                  type="text"
                  list="bulk-vd-clientes-list"
                  placeholder="Nombre o dejar vacío (usa salida / varios)"
                  value={defaultCliente}
                  onChange={(e) => handleDefaultClienteChange(e.target.value)}
                  className="w-full bg-[#0b1324] border border-slate-700 rounded-lg px-2.5 py-1.5 text-white text-xs outline-none focus:border-emerald-500"
                />
                <datalist id="bulk-vd-clientes-list">
                  {clientes.map((c) => (
                    <option key={c.id} value={c.nombre}>
                      {c.rucDni ? `DNI/RUC: ${c.rucDni}` : ''} {c.celular ? `• Cel: ${c.celular}` : ''}
                    </option>
                  ))}
                </datalist>
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-400 mb-1 uppercase">
                  DNI / RUC
                </label>
                <input
                  type="text"
                  placeholder="DNI / RUC"
                  value={defaultRucDni}
                  onChange={(e) => setDefaultRucDni(e.target.value)}
                  className="w-full bg-[#0b1324] border border-slate-700 rounded-lg px-2 py-1.5 text-white text-xs font-mono outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-400 mb-1 uppercase">
                  Celular
                </label>
                <input
                  type="tel"
                  placeholder="987654321"
                  value={defaultCelular}
                  onChange={(e) => setDefaultCelular(e.target.value)}
                  className="w-full bg-[#0b1324] border border-slate-700 rounded-lg px-2 py-1.5 text-white text-xs font-mono outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-400 mb-1 uppercase">
                  Vendedor
                </label>
                <input
                  type="text"
                  list="bulk-vd-vendedores-list"
                  placeholder="Nombre vendedor"
                  value={defaultVendedor}
                  onChange={(e) => setDefaultVendedor(e.target.value)}
                  className="w-full bg-[#0b1324] border border-slate-700 rounded-lg px-2 py-1.5 text-white text-xs outline-none focus:border-emerald-500"
                />
                <datalist id="bulk-vd-vendedores-list">
                  {vendedoresSuggestions.map((v, idx) => (
                    <option key={`vend-${idx}`} value={v} />
                  ))}
                </datalist>
              </div>

              {/* Row 2: Empresa (2 cols), Documento, Método Pago, N° Operación, Precio Venta S/ */}
              <div className="col-span-2">
                <label className="block text-[10px] font-bold text-slate-400 mb-1 uppercase">
                  Empresa
                </label>
                <select
                  value={defaultEmpresa}
                  onChange={(e) => setDefaultEmpresa(e.target.value as EmpresaVentaDirecta)}
                  className="w-full bg-[#0b1324] border border-slate-700 rounded-lg px-2.5 py-1.5 text-white text-xs outline-none focus:border-emerald-500"
                >
                  {VALID_EMPRESAS.map((emp) => (
                    <option key={emp} value={emp}>
                      {emp}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-400 mb-1 uppercase">
                  Documento
                </label>
                <select
                  value={defaultDocumento}
                  onChange={(e) => setDefaultDocumento(e.target.value as TipoDocumentoVentaDirecta)}
                  className="w-full bg-[#0b1324] border border-slate-700 rounded-lg px-2 py-1.5 text-white text-xs outline-none focus:border-emerald-500"
                >
                  {VALID_DOCS.map((docType) => (
                    <option key={docType} value={docType}>
                      {docType}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-400 mb-1 uppercase">
                  Método Pago
                </label>
                <select
                  value={defaultMetodoPago}
                  onChange={(e) => setDefaultMetodoPago(e.target.value as MetodoPagoVentaDirecta)}
                  className="w-full bg-[#0b1324] border border-slate-700 rounded-lg px-2 py-1.5 text-white text-xs outline-none focus:border-emerald-500"
                >
                  {METODOS_PAGO_VENTA_DIRECTA.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-bold text-sky-400 mb-1 uppercase">
                  N° Operación
                </label>
                <input
                  type="text"
                  placeholder="Ej. OP-849201"
                  value={defaultNroOperacion}
                  onChange={(e) => setDefaultNroOperacion(e.target.value)}
                  className="w-full bg-[#0b1324] border border-slate-700 rounded-lg px-2 py-1.5 text-white text-xs font-mono outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold text-emerald-400 mb-1 uppercase">
                  Precio Venta S/
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  placeholder="Auto / Override"
                  value={defaultPrecioVenta}
                  onChange={(e) => setDefaultPrecioVenta(e.target.value)}
                  className="w-full bg-[#0b1324] border border-emerald-500/40 rounded-lg px-2 py-1.5 text-white text-xs font-mono font-bold outline-none focus:border-emerald-500"
                />
              </div>
            </div>
          </div>

          {/* 4 Mode Tabs */}
          <div className="flex overflow-x-auto border-b border-[#1d293d] bg-[#0d1527] px-6 gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setActiveTab('VENDIDOS')}
              className={`py-3 px-4 text-xs font-bold flex items-center gap-2 border-b-2 transition cursor-pointer whitespace-nowrap ${
                activeTab === 'VENDIDOS'
                  ? 'border-emerald-500 text-emerald-400 bg-emerald-500/5'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              <PackageCheck className="w-4 h-4" />
              Seleccionar Productos Vendidos ({filteredSalidasForImport.length})
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveTab('SCANNER');
                setTimeout(() => scannerInputRef.current?.focus(), 40);
              }}
              className={`py-3 px-4 text-xs font-bold flex items-center gap-2 border-b-2 transition cursor-pointer whitespace-nowrap ${
                activeTab === 'SCANNER'
                  ? 'border-emerald-500 text-emerald-400 bg-emerald-500/5'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              <Scan className="w-4 h-4" />
              Pistola / Pegar Series e IMEIs
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('MANUAL')}
              className={`py-3 px-4 text-xs font-bold flex items-center gap-2 border-b-2 transition cursor-pointer whitespace-nowrap ${
                activeTab === 'MANUAL'
                  ? 'border-emerald-500 text-emerald-400 bg-emerald-500/5'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              <ListPlus className="w-4 h-4" />
              Carga Rápida Manual
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('EXCEL')}
              className={`py-3 px-4 text-xs font-bold flex items-center gap-2 border-b-2 transition cursor-pointer whitespace-nowrap ${
                activeTab === 'EXCEL'
                  ? 'border-emerald-500 text-emerald-400 bg-emerald-500/5'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              <FileSpreadsheet className="w-4 h-4" />
              Excel / Pegar Tabla
            </button>
          </div>

          {/* Tab Body */}
          <div className="p-5 bg-[#090f1d] border-b border-[#1d293d] shrink-0">
            {/* TAB 1: IMPORT FROM SALIDAS (SOLD PRODUCTS) */}
            {activeTab === 'VENDIDOS' && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-2.5 justify-between">
                  <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[260px]">
                    <div className="relative flex-1 min-w-[200px] max-w-sm">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        placeholder="Buscar por serie, IMEI, SKU, modelo, OC o cliente..."
                        value={salidasSearch}
                        onChange={(e) => setSalidasSearch(e.target.value)}
                        className="w-full pl-8 pr-3 py-1.5 bg-[#0b1324] border border-slate-700 rounded-lg text-xs text-white placeholder-slate-500 outline-none focus:border-emerald-500"
                      />
                    </div>

                    <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                      <Calendar className="w-3.5 h-3.5 text-sky-400" />
                      <input
                        type="date"
                        value={salidasFechaDesde}
                        onChange={(e) => setSalidasFechaDesde(e.target.value)}
                        className="bg-[#0b1324] border border-slate-700 rounded-lg px-2 py-1 text-white text-xs outline-none"
                        title="Fecha de salida desde"
                      />
                      <span>a</span>
                      <input
                        type="date"
                        value={salidasFechaHasta}
                        onChange={(e) => setSalidasFechaHasta(e.target.value)}
                        className="bg-[#0b1324] border border-slate-700 rounded-lg px-2 py-1 text-white text-xs outline-none"
                        title="Fecha de salida hasta"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          setSalidasFechaDesde(todayISO);
                          setSalidasFechaHasta(todayISO);
                        }}
                        className="px-2 py-1 bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 font-bold rounded-lg text-[10px] cursor-pointer"
                      >
                        Hoy
                      </button>
                      {(salidasFechaDesde || salidasFechaHasta) && (
                        <button
                          type="button"
                          onClick={() => {
                            setSalidasFechaDesde('');
                            setSalidasFechaHasta('');
                          }}
                          className="px-2 py-1 text-slate-400 hover:text-white text-[10px] cursor-pointer"
                        >
                          Limpiar
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-3 text-[11px]">
                    <label className="flex items-center gap-1.5 text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={hideAlreadyRegistered}
                        onChange={(e) => setHideAlreadyRegistered(e.target.checked)}
                        className="rounded text-emerald-500 focus:ring-0"
                      />
                      <span>Ocultar ya registrados</span>
                    </label>
                    <label className="flex items-center gap-1.5 text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={useSalidaOriginalData}
                        onChange={(e) => setUseSalidaOriginalData(e.target.checked)}
                        className="rounded text-emerald-500 focus:ring-0"
                      />
                      <span>Mantener fecha/doc/empresa de la salida</span>
                    </label>
                  </div>
                </div>

                {/* Selection Toolbar */}
                <div className="flex flex-wrap items-center justify-between gap-2 bg-[#0d1527] border border-[#1d293d] rounded-xl px-3 py-2">
                  <div className="flex items-center gap-2 flex-wrap text-xs">
                    <span className="text-slate-300 font-semibold">
                      Seleccionados: <strong className="text-emerald-400">{selectedSalidaIds.size}</strong>
                    </span>
                    <span className="text-slate-600">|</span>
                    <span className="text-[11px] text-slate-400">Atajos:</span>
                    <button
                      type="button"
                      onClick={() => selectQuickSalidas(5)}
                      className="px-2 py-0.5 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-semibold cursor-pointer"
                    >
                      Primeros 5
                    </button>
                    <button
                      type="button"
                      onClick={() => selectQuickSalidas(10)}
                      className="px-2 py-0.5 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-semibold cursor-pointer"
                    >
                      Primeros 10
                    </button>
                    <button
                      type="button"
                      onClick={() => selectQuickSalidas('ALL')}
                      className="px-2 py-0.5 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-semibold cursor-pointer"
                    >
                      Todos ({Math.min(100, filteredSalidasForImport.length)})
                    </button>
                    {selectedSalidaIds.size > 0 && (
                      <button
                        type="button"
                        onClick={() => setSelectedSalidaIds(new Set())}
                        className="px-2 py-0.5 rounded-md text-slate-400 hover:text-rose-400 text-[11px] cursor-pointer"
                      >
                        Quitar selección
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={selectedSalidaIds.size === 0}
                    onClick={handleAddSelectedSalidas}
                    className="px-4 py-1.5 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white font-bold text-xs rounded-xl shadow flex items-center gap-1.5 transition cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    Añadir {selectedSalidaIds.size > 0 ? `${selectedSalidaIds.size} ` : ''}al Lote
                  </button>
                </div>

                {/* Sold Products Grid */}
                <div className="max-h-[195px] overflow-y-auto grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 pr-1">
                  {filteredSalidasForImport.length === 0 ? (
                    <div className="col-span-full py-6 text-center text-xs text-slate-500 border border-dashed border-slate-800 rounded-xl">
                      No hay salidas pendientes de registrar con los filtros actuales. Puedes desmarcar "Ocultar ya registrados" o usar las pestañas de Pistola / Manual / Excel.
                    </div>
                  ) : (
                    filteredSalidasForImport.slice(0, 90).map((s) => {
                      const isChecked = selectedSalidaIds.has(s.id);
                      const alreadyInVd = isCodeAlreadyInVentasDirectas(s.serie, s.imei1, s.imei2);
                      return (
                        <label
                          key={s.id}
                          className={`flex items-start gap-2.5 p-2.5 rounded-xl border text-xs cursor-pointer transition ${
                            isChecked
                              ? 'bg-emerald-500/10 border-emerald-500/60'
                              : 'bg-[#0b1324] border-slate-800 hover:border-slate-600'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => toggleSalidaSelection(s.id)}
                            className="mt-0.5 rounded text-emerald-500 focus:ring-0"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-1">
                              <span className="font-bold text-white truncate">{s.producto}</span>
                              <span className="font-mono font-bold text-emerald-400 shrink-0">
                                {formatMoney(Number(s.precioVenta) || 0)}
                              </span>
                            </div>
                            <div className="text-[10px] text-slate-400 font-mono truncate mt-0.5">
                              {s.fechaSalida} • {s.serie ? `S: ${s.serie}` : s.imei1 ? `IMEI: ${s.imei1}` : s.sku}
                            </div>
                            <div className="flex items-center justify-between gap-1 text-[10px] text-slate-400 mt-0.5">
                              <span className="truncate">
                                {s.cliente || s.plataformaVenta || s.documentoOc || '-'}
                              </span>
                              {alreadyInVd && (
                                <span className="text-[9px] px-1.5 py-0.2 rounded bg-amber-500/15 text-amber-300 shrink-0">
                                  Ya en VD
                                </span>
                              )}
                            </div>
                          </div>
                        </label>
                      );
                    })
                  )}
                </div>
              </div>
            )}

            {/* TAB 2: BARCODE SCANNER & PASTE LIST OF SERIES/IMEIS */}
            {activeTab === 'SCANNER' && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="bg-[#0d1527] border border-[#1d293d] rounded-xl p-4 space-y-3">
                  <div>
                    <label className="block text-[10px] font-bold text-emerald-400 uppercase mb-1">
                      Escaneo Continuo con Pistola (Serie o IMEI + Enter)
                    </label>
                    <input
                      ref={scannerInputRef}
                      type="text"
                      placeholder="Escanea código de barras y presiona Enter..."
                      value={scannerInput}
                      onChange={(e) => setScannerInput(e.target.value)}
                      onKeyDown={handleScannerKeyDown}
                      className="w-full px-3 py-2.5 bg-[#0b1324] border border-emerald-500/40 rounded-xl text-xs font-mono text-white placeholder-slate-500 outline-none focus:border-emerald-500"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">
                      Producto / Modelo respaldo (solo si el código no existe en sistema)
                    </label>
                    <input
                      type="text"
                      list="bvd-models-list-scan"
                      placeholder="Opcional: se usa solo para códigos no encontrados"
                      value={fallbackProductoScan}
                      onChange={(e) => setFallbackProductoScan(e.target.value)}
                      className="w-full px-3 py-2 bg-[#0b1324] border border-slate-700 rounded-xl text-xs text-white placeholder-slate-500 outline-none focus:border-emerald-500"
                    />
                    <datalist id="bvd-models-list-scan">
                      {availableModelsList.map((m, idx) => (
                        <option key={`sc-${idx}`} value={m} />
                      ))}
                    </datalist>
                  </div>
                  <p className="text-[11px] text-slate-400">
                    Cada código escaneado busca automáticamente en <strong>Salidas, Inventario e Ingresos</strong> para autocompletar producto, modelo, proveedor, IMEI y precio.
                  </p>
                </div>

                <div className="bg-[#0d1527] border border-[#1d293d] rounded-xl p-4 space-y-2.5">
                  <label className="block text-[10px] font-bold text-sky-400 uppercase">
                    Pegar Lista de Series o IMEIs Vendidos (uno por línea)
                  </label>
                  <textarea
                    rows={4}
                    value={pasteSeriesInput}
                    onChange={(e) => setPasteSeriesInput(e.target.value)}
                    placeholder={'5100SWP01759\n5080SKD00963\n356789102345678'}
                    className="w-full p-2.5 bg-[#0b1324] border border-slate-700 rounded-xl text-xs font-mono text-white placeholder-slate-500 outline-none focus:border-emerald-500"
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setPasteSeriesInput('')}
                      className="px-3 py-1.5 text-xs text-slate-400 hover:text-white cursor-pointer"
                    >
                      Limpiar
                    </button>
                    <button
                      type="button"
                      disabled={!pasteSeriesInput.trim()}
                      onClick={handleAddPastedSeriesList}
                      className="px-4 py-1.5 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white font-bold text-xs rounded-xl shadow flex items-center gap-1.5 transition cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                      Buscar y Añadir al Lote
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* TAB 3: MANUAL QUICK ENTRY */}
            {activeTab === 'MANUAL' && (
              <form onSubmit={handleAddManualRow} className="space-y-3">
                <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-400 mb-1 uppercase">
                      Producto *
                    </label>
                    <input
                      type="text"
                      list="bvd-cat-list"
                      placeholder="Ej. Laptop HP"
                      value={rowProducto}
                      onChange={(e) => setRowProducto(e.target.value)}
                      className="w-full px-2.5 py-1.5 bg-[#0b1324] border border-slate-700 rounded-lg text-xs text-white outline-none focus:border-emerald-500"
                    />
                    <datalist id="bvd-cat-list">
                      {categorias.map((c) => (
                        <option key={c.id} value={c.nombre} />
                      ))}
                    </datalist>
                  </div>

                  <div className="col-span-2">
                    <label className="block text-[10px] font-bold text-slate-400 mb-1 uppercase">
                      Modelo *
                    </label>
                    <input
                      type="text"
                      list="bvd-models-list"
                      placeholder="Nombre o modelo exacto"
                      value={rowModelo}
                      onChange={(e) => handleManualModeloChange(e.target.value)}
                      className="w-full px-2.5 py-1.5 bg-[#0b1324] border border-slate-700 rounded-lg text-xs text-white outline-none focus:border-emerald-500"
                    />
                    <datalist id="bvd-models-list">
                      {availableModelsList.map((m, idx) => (
                        <option key={`bm-${idx}`} value={m} />
                      ))}
                    </datalist>
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold text-slate-400 mb-1 uppercase">
                      Cantidad
                    </label>
                    <input
                      type="number"
                      min="1"
                      step="1"
                      value={rowCantidad}
                      onChange={(e) => handleManualCantidadChange(parseInt(e.target.value, 10) || 1)}
                      className="w-full px-2.5 py-1.5 bg-[#0b1324] border border-slate-700 rounded-lg text-xs font-mono font-bold text-white outline-none focus:border-emerald-500"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold text-slate-400 mb-1 uppercase">
                      P. Unitario (S/)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      placeholder="0.00"
                      value={rowPrecioUnitario || ''}
                      onChange={(e) => handleManualPrecioUnitChange(parseFloat(e.target.value) || 0)}
                      className="w-full px-2.5 py-1.5 bg-[#0b1324] border border-slate-700 rounded-lg text-xs font-mono font-bold text-white outline-none focus:border-emerald-500"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold text-emerald-400 mb-1 uppercase">
                      Total Venta (S/) *
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0.01"
                      placeholder="0.00"
                      value={rowPrecioTotal || ''}
                      onChange={(e) => handleManualPrecioTotalChange(parseFloat(e.target.value) || 0)}
                      className="w-full px-2.5 py-1.5 bg-[#0b1324] border border-emerald-500/40 rounded-lg text-xs font-mono font-extrabold text-white outline-none focus:border-emerald-500"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3 items-end">
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-[10px] font-bold text-sky-400 uppercase">
                        Pagado (S/)
                      </label>
                      <div className="flex gap-1">
                        <button
                          type="button"
                          onClick={() => setRowMontoInicial(0)}
                          className="text-[9px] px-1.5 py-0.2 bg-slate-800 text-slate-300 rounded cursor-pointer"
                        >
                          S/0
                        </button>
                        <button
                          type="button"
                          onClick={() => setRowMontoInicial(rowPrecioTotal)}
                          className="text-[9px] px-1.5 py-0.2 bg-emerald-500/20 text-emerald-400 rounded cursor-pointer font-bold"
                        >
                          100%
                        </button>
                      </div>
                    </div>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      max={rowPrecioTotal || undefined}
                      placeholder="0.00"
                      value={rowMontoInicial || ''}
                      onChange={(e) => setRowMontoInicial(Math.max(0, parseFloat(e.target.value) || 0))}
                      className="w-full px-2.5 py-1.5 bg-[#0b1324] border border-sky-500/40 rounded-lg text-xs font-mono font-bold text-white outline-none focus:border-emerald-500"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold text-slate-400 mb-1 uppercase">
                      N° Operación
                    </label>
                    <input
                      type="text"
                      placeholder="Opcional"
                      value={rowNroOperacion}
                      onChange={(e) => setRowNroOperacion(e.target.value)}
                      className="w-full px-2.5 py-1.5 bg-[#0b1324] border border-slate-700 rounded-lg text-xs font-mono text-white outline-none focus:border-emerald-500"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold text-slate-400 mb-1 uppercase">
                      N° Documento
                    </label>
                    <input
                      type="text"
                      placeholder="Ej. F001-00123"
                      value={rowNroDocumento}
                      onChange={(e) => setRowNroDocumento(e.target.value)}
                      className="w-full px-2.5 py-1.5 bg-[#0b1324] border border-slate-700 rounded-lg text-xs font-mono uppercase text-white outline-none focus:border-emerald-500"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold text-slate-400 mb-1 uppercase">
                      Serie / IMEI (Opc.)
                    </label>
                    <input
                      type="text"
                      placeholder="Serie o IMEI"
                      value={rowSerie}
                      onChange={(e) => handleManualSerieChange(e.target.value)}
                      className="w-full px-2.5 py-1.5 bg-[#0b1324] border border-slate-700 rounded-lg text-xs font-mono uppercase text-white outline-none focus:border-emerald-500"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold text-slate-400 mb-1 uppercase">
                      Observación
                    </label>
                    <input
                      type="text"
                      placeholder="Opcional"
                      value={rowObservaciones}
                      onChange={(e) => setRowObservaciones(e.target.value)}
                      className="w-full px-2.5 py-1.5 bg-[#0b1324] border border-slate-700 rounded-lg text-xs text-white outline-none focus:border-emerald-500"
                    />
                  </div>

                  <div>
                    <button
                      type="submit"
                      className="w-full py-2 px-3 bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs rounded-xl shadow flex items-center justify-center gap-1.5 transition cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                      Añadir al Lote
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-slate-400">
                  <div className="flex items-center gap-3 flex-wrap">
                    <label className="flex items-center gap-1.5">
                      <span>Vendedor:</span>
                      <input
                        type="text"
                        value={defaultVendedor}
                        onChange={(e) => setDefaultVendedor(e.target.value)}
                        placeholder="Vendedor"
                        className="bg-[#0b1324] border border-slate-700 rounded-lg px-2 py-0.5 text-white text-[11px] w-32 outline-none"
                      />
                    </label>
                    <label className="flex items-center gap-1.5">
                      <span>Proveedor:</span>
                      <input
                        type="text"
                        list="bvd-prov-list"
                        value={rowProveedor}
                        onChange={(e) => setRowProveedor(e.target.value)}
                        placeholder="Opcional"
                        className="bg-[#0b1324] border border-slate-700 rounded-lg px-2 py-0.5 text-white text-[11px] w-36 outline-none"
                      />
                      <datalist id="bvd-prov-list">
                        {proveedores.map((p) => (
                          <option key={p.id} value={p.empresa} />
                        ))}
                      </datalist>
                    </label>
                    <label className="flex items-center gap-1.5">
                      <span>N° Doc Lote:</span>
                      <input
                        type="text"
                        value={defaultNroDocumento}
                        onChange={(e) => setDefaultNroDocumento(e.target.value)}
                        placeholder="Opcional"
                        className="bg-[#0b1324] border border-slate-700 rounded-lg px-2 py-0.5 text-white text-[11px] font-mono w-28 outline-none uppercase"
                      />
                    </label>
                  </div>
                  {rowPrecioTotal > 0 && (
                    <span className="font-mono">
                      Saldo de esta fila:{' '}
                      <strong
                        className={
                          rowPrecioTotal - rowMontoInicial > 0 ? 'text-rose-400' : 'text-emerald-400'
                        }
                      >
                        {formatMoney(Math.max(0, roundCurrency(rowPrecioTotal - rowMontoInicial)))}
                      </strong>
                    </span>
                  )}
                </div>
              </form>
            )}

            {/* TAB 4: EXCEL UPLOAD & PASTE TABLE */}
            {activeTab === 'EXCEL' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
                <div className="lg:col-span-5 border-2 border-dashed border-slate-700 hover:border-emerald-500/60 rounded-2xl p-5 flex flex-col justify-between bg-[#0d1527]/60 transition text-center">
                  <div>
                    <Upload className="w-7 h-7 mx-auto text-emerald-400 mb-2" />
                    <p className="text-xs font-bold text-white mb-1">
                      Subir archivo Excel (.xlsx, .xls) o CSV
                    </p>
                    <p className="text-[11px] text-slate-400 mb-3">
                      Si no incluyes columna MONTO_INICIAL, se aplica la condición de pago seleccionada arriba ({defaultPagoMode === 'CANCELADO' ? '100% Pagado' : defaultPagoMode === 'PARCIAL' ? 'Adelanto Parcial' : 'Pendiente S/0'}).
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <label className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs rounded-xl shadow cursor-pointer transition">
                      <Upload className="w-3.5 h-3.5" />
                      Examinar Archivo...
                      <input
                        type="file"
                        accept=".xlsx,.xls,.csv"
                        onChange={handleFileUpload}
                        className="hidden"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={handleDownloadTemplate}
                      className="inline-flex items-center gap-1.5 px-3 py-2 bg-[#131f37] hover:bg-[#1a2b4c] text-emerald-300 font-bold text-xs rounded-xl border border-emerald-500/30 transition cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Plantilla (.xlsx)
                    </button>
                  </div>
                </div>

                <div className="lg:col-span-7 bg-[#0d1527] border border-[#1d293d] rounded-2xl p-4 space-y-2.5 flex flex-col justify-between">
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs text-white font-bold flex items-center gap-1.5">
                        <ClipboardPaste className="w-3.5 h-3.5 text-sky-400" />
                        Pegar filas desde Excel / Google Sheets
                      </span>
                      <span className="text-[10px] text-slate-400">
                        Con o sin encabezados (CLIENTE, PRODUCTO, MODELO, CANTIDAD, TOTAL...)
                      </span>
                    </div>
                    <textarea
                      rows={4}
                      value={pasteContent}
                      onChange={(e) => setPasteContent(e.target.value)}
                      placeholder={'CLIENTE\tPRODUCTO\tMODELO\tCANTIDAD\tPRECIO_TOTAL\tSERIE\nMARIA LOPEZ\tTELEVISOR\tSAMSUNG 55 4K\t1\t1850\tSN-TV-001'}
                      className="w-full p-2.5 bg-[#0b1324] border border-slate-700 rounded-xl text-xs font-mono text-white placeholder-slate-500 outline-none focus:border-emerald-500"
                    />
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setPasteContent('')}
                      className="px-3 py-1.5 text-xs text-slate-400 hover:text-white cursor-pointer"
                    >
                      Limpiar
                    </button>
                    <button
                      type="button"
                      onClick={handleParsePaste}
                      disabled={!pasteContent.trim()}
                      className="px-4 py-1.5 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white font-bold text-xs rounded-xl shadow flex items-center gap-1.5 transition cursor-pointer"
                    >
                      <ClipboardPaste className="w-3.5 h-3.5" />
                      Procesar Filas Pegadas
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Error Banner */}
          {processError && (
            <div className="px-6 py-2.5 bg-rose-500/15 border-b border-rose-500/30 text-rose-400 text-xs flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2 font-semibold">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{processError}</span>
              </div>
              <button
                type="button"
                onClick={() => setProcessError(null)}
                className="font-bold cursor-pointer"
              >
                ✕
              </button>
            </div>
          )}

          {/* Staging Summary Bar */}
          <div className="px-6 py-3 bg-[#0d1527] border-b border-[#1d293d] flex flex-wrap items-center justify-between gap-3 sticky top-0 z-10 shrink-0">
            <div className="flex items-center gap-3 flex-wrap">
              <span className="text-xs font-bold text-white flex items-center gap-2">
                <FileSpreadsheet className="w-4 h-4 text-emerald-400" />
                Ventas por Registrar ({rows.length})
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setFilterView('ALL')}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition cursor-pointer ${
                    filterView === 'ALL' ? 'bg-slate-700 text-white' : 'text-slate-400 hover:bg-slate-800'
                  }`}
                >
                  Todos ({rows.length})
                </button>
                <button
                  type="button"
                  onClick={() => setFilterView('VALID')}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition cursor-pointer flex items-center gap-1 ${
                    filterView === 'VALID'
                      ? 'bg-emerald-600/30 text-emerald-300 border border-emerald-500/40'
                      : 'text-emerald-400 hover:bg-emerald-950/40'
                  }`}
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Listas ({validRows.length})
                </button>
                {errorCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setFilterView('ERROR')}
                    className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition cursor-pointer flex items-center gap-1 ${
                      filterView === 'ERROR'
                        ? 'bg-rose-600/30 text-rose-300 border border-rose-500/40'
                        : 'text-rose-400 hover:bg-rose-950/40'
                    }`}
                  >
                    <XCircle className="w-3.5 h-3.5" />
                    Con Errores ({errorCount})
                  </button>
                )}
              </div>
            </div>

            <div className="flex items-center gap-3 flex-wrap">
              {/* Toggle: 1 Consolidated Block vs Individual Rows */}
              <div className="flex items-center gap-1 bg-[#0b1324] border border-[#1d293d] rounded-xl p-1 text-[11px]">
                <button
                  type="button"
                  onClick={() => setConsolidateAsSingleBlock(true)}
                  className={`px-2.5 py-1 rounded-lg font-bold transition cursor-pointer ${
                    consolidateAsSingleBlock
                      ? 'bg-emerald-600 text-white shadow-sm'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  1 Bloque ({batchTotals.totalUnits} uds)
                </button>
                <button
                  type="button"
                  onClick={() => setConsolidateAsSingleBlock(false)}
                  className={`px-2.5 py-1 rounded-lg font-bold transition cursor-pointer ${
                    !consolidateAsSingleBlock
                      ? 'bg-sky-600 text-white shadow-sm'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Filas Individuales
                </button>
              </div>

              {rows.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setRows([]);
                    setProcessError(null);
                  }}
                  className="text-xs text-slate-400 hover:text-rose-400 flex items-center gap-1 cursor-pointer transition"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Limpiar Lote
                </button>
              )}
            </div>
          </div>

          {/* Read-Only Clean Staging Table */}
          <div className="min-h-[200px] max-h-[340px] flex-1 overflow-y-auto overflow-x-auto bg-[#080d1a]">
            {displayedRows.length === 0 ? (
              <div className="py-12 text-center text-slate-500 text-xs">
                <ShoppingBag className="w-9 h-9 mx-auto text-slate-600 mb-2 opacity-50" />
                No hay ventas agregadas al lote todavía.
                <br />
                Selecciona productos vendidos arriba, escanea series/IMEIs, añade manualmente o sube Excel.
              </div>
            ) : (
              <table className="w-full min-w-[840px] text-left text-xs text-slate-300">
                <thead className="bg-[#0b1324] text-[10px] uppercase tracking-wider text-slate-400 font-bold sticky top-0 border-b border-[#1d293d] z-10">
                  <tr>
                    <th className="py-2.5 px-3">Estado</th>
                    <th className="py-2.5 px-3">Fecha</th>
                    <th className="py-2.5 px-3">Cliente / DNI</th>
                    <th className="py-2.5 px-3">Producto / Serie</th>
                    <th className="py-2.5 px-3">Empresa / Doc</th>
                    <th className="py-2.5 px-3 text-right">Total Venta</th>
                    <th className="py-2.5 px-3 text-right">Pagado</th>
                    <th className="py-2.5 px-3 text-right">Saldo</th>
                    <th className="py-2.5 px-3">Condición / Alerta</th>
                    <th className="py-2.5 px-3 text-center">Quitar</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60 font-medium">
                  {displayedRows.map((r) => (
                    <tr
                      key={r.id}
                      className={`hover:bg-slate-800/40 transition ${!r.isValid ? 'bg-rose-950/20' : ''}`}
                    >
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        {r.isValid ? (
                          <span className="inline-flex items-center gap-1 text-[10px] bg-emerald-500/20 text-emerald-400 px-2 py-0.5 rounded-full border border-emerald-500/30 font-bold">
                            <Check className="w-3 h-3" /> Listo
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[10px] bg-rose-500/20 text-rose-400 px-2 py-0.5 rounded-full border border-rose-500/30 font-bold">
                            <X className="w-3 h-3" /> Error
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap font-mono text-[11px]">
                        {r.fechaPedido}
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-bold text-white max-w-[155px] truncate">{r.cliente || '-'}</div>
                        <div className="text-[10px] font-mono text-slate-400">
                          {r.rucDni || '-'} {r.celularCliente ? `• ${r.celularCliente}` : ''}
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-bold text-white max-w-[200px] truncate">
                          {r.modelo || r.producto || '-'}
                        </div>
                        <div className="text-[10px] text-slate-400 font-mono">
                          Cant: {r.cantidad}
                          {r.serie ? ` • S: ${r.serie}` : ''}
                          {r.imei1 ? ` • IMEI: ${r.imei1}` : ''}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap text-[11px]">
                        <div className="font-semibold text-slate-200 max-w-[130px] truncate">
                          {r.ventaEmpresa}
                        </div>
                        <div className="text-[10px] text-slate-400">
                          {r.documento} {r.nroDocumento !== 'SIN DOCUMENTO' ? `• ${r.nroDocumento}` : ''}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-bold text-white whitespace-nowrap">
                        {formatMoney(r.precioVenta)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-bold text-emerald-400 whitespace-nowrap">
                        <div>{formatMoney(r.montoInicial)}</div>
                        <div className="text-[10px] text-slate-400">{r.metodoPago}</div>
                      </td>
                      <td
                        className={`py-2.5 px-3 text-right font-mono font-extrabold whitespace-nowrap ${
                          r.saldoPendiente > 0 ? 'text-rose-400' : 'text-emerald-400'
                        }`}
                      >
                        {formatMoney(r.saldoPendiente)}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        {r.messages.length > 0 ? (
                          <span className="text-[11px] text-rose-400 font-semibold">
                            {r.messages.join(' • ')}
                          </span>
                        ) : (
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                              r.estadoPago === 'CANCELADO'
                                ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                                : r.estadoPago === 'PAGO PARCIAL'
                                ? 'bg-amber-500/15 text-amber-400 border border-amber-500/30'
                                : 'bg-rose-500/15 text-rose-400 border border-rose-500/30'
                            }`}
                          >
                            {r.estadoPago}
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-center">
                        <button
                          type="button"
                          onClick={() => setRows((prev) => prev.filter((item) => item.id !== r.id))}
                          className="text-slate-500 hover:text-rose-400 transition cursor-pointer p-1"
                          title="Quitar fila"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-4 bg-[#0d1527] border-t border-[#1d293d] flex flex-col lg:flex-row items-center justify-between gap-4 shrink-0">
          <div className="text-xs text-slate-400 flex flex-wrap items-center gap-3">
            <span>
              Equipos: <strong className="text-white">{batchTotals.totalUnits}</strong>
              {consolidateAsSingleBlock && validRows.length > 0 && (
                <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 font-bold">
                  → 1 Bloque
                </span>
              )}
            </span>
            <span>•</span>
            <span>
              Total Venta:{' '}
              <strong className="text-white font-mono">{formatMoney(batchTotals.totalVenta)}</strong>
            </span>
            <span>•</span>
            <span className="text-emerald-400">
              Cobrado:{' '}
              <strong className="font-mono">{formatMoney(batchTotals.totalInicial)}</strong>
            </span>
            <span>•</span>
            <span className="text-rose-400">
              Saldo Pendiente:{' '}
              <strong className="font-mono">{formatMoney(batchTotals.totalSaldo)}</strong>
            </span>
          </div>

          <div className="flex items-center gap-3 w-full lg:w-auto justify-end">
            <button
              type="button"
              onClick={onClose}
              disabled={isProcessing}
              className="px-4 py-2 text-xs font-bold text-slate-400 hover:text-white bg-slate-800 hover:bg-slate-700 rounded-xl transition cursor-pointer"
            >
              Cancelar
            </button>

            <button
              type="button"
              onClick={handleCommitBulk}
              disabled={isProcessing || validRows.length === 0}
              className="px-6 py-2.5 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white font-bold text-xs rounded-xl shadow-lg flex items-center gap-2 transition cursor-pointer"
            >
              {isProcessing ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  {consolidateAsSingleBlock
                    ? `Registrando bloque (${batchTotals.totalUnits} uds)...`
                    : `Registrando ${validRows.length} ventas...`}
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-4 h-4" />
                  {consolidateAsSingleBlock
                    ? `Registrar 1 Bloque (${batchTotals.totalUnits} ${batchTotals.totalUnits === 1 ? 'equipo' : 'equipos'})`
                    : `Registrar ${validRows.length} Ventas Individuales`}
                </>
              )}
            </button>
          </div>
        </div>

        {isProcessing && (
          <div className="w-full bg-slate-800 h-1.5 overflow-hidden">
            <div
              className="bg-emerald-500 h-full transition-all duration-300"
              style={{ width: `${progressPercent}%` }}
            />
          </div>
        )}
      </div>
    </div>
  );
};
