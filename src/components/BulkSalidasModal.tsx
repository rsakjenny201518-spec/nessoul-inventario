import React, { useState, useMemo, useRef } from 'react';
import * as XLSX from 'xlsx';
import { useInventory } from '../context/InventoryContext';
import {
  SalidaItem,
  EmpresaFacturacion,
  TipoVentaSalida,
  UnidadInventario,
  SKUItem,
  DespachoMasivoRecord,
  DespachoGrupoResumen,
} from '../types';
import {
  cleanSerialCode,
  extractIndividualImeis,
  matchImei,
  isStrictCelularCategoria,
  resolveRealCategoria,
} from '../utils/serieImeiValidation';
import {
  Upload,
  FileSpreadsheet,
  Scan,
  ClipboardPaste,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Download,
  Trash2,
  RefreshCw,
  Plus,
  ArrowUpCircle,
  Boxes,
  FileText,
  X,
  SlidersHorizontal,
  Smartphone,
  UserCheck,
} from 'lucide-react';

interface BulkSalidasModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (count: number, groupCount?: number) => void;
}

interface StagedSalidaItem {
  id: string;
  unitId: string;
  ingresoId: string;
  sku: string;
  producto: string;
  categoria: string;
  marca: string;
  serie: string;
  imei1: string;
  imei2: string;
  precioCompra: number;
  // Independent commercial snapshot captured per row at the moment of adding
  fechaSalida: string;
  documentoOc: string;
  plataformaVenta: string;
  tipoVenta: TipoVentaSalida;
  empresaFacturacion: EmpresaFacturacion;
  precioVenta: number;
  cliente: string;
  observaciones: string;
  isValid: boolean;
  errorMessage?: string;
}

const VALID_TIPOS_VENTA: TipoVentaSalida[] = ['FACTURADO', 'BOLETA', 'LIBRE', 'BOLETA FAKE'];
const VALID_EMPRESAS: EmpresaFacturacion[] = [
  'CORPORACION M&P',
  'NESSOUL',
  'NESSA SHOP',
  'KANGSAN SHOP',
];

const PLATAFORMAS_SUGERIDAS = [
  'Saga Falabella',
  'Mercado Libre',
  'Falabella',
  'Ripley',
  'Oechsle',
  'PlazaVea',
  'Linio',
  'Venta Directa',
  'Seller Nessoul',
  'Tienda Física',
];

function normalizeTipoVenta(raw: string | undefined, fallback: TipoVentaSalida): TipoVentaSalida {
  const up = (raw || '').trim().toUpperCase();
  if (!up) return fallback;
  if (up === 'BOLETA') return 'BOLETA';
  if (up === 'LIBRE') return 'LIBRE';
  if (up === 'BOLETA FAKE') return 'BOLETA FAKE';
  if (up === 'FACTURADO' || up === 'FACTURA') return 'FACTURADO';
  return fallback;
}

function normalizeEmpresa(raw: string | undefined, fallback: EmpresaFacturacion): EmpresaFacturacion {
  const up = (raw || '').trim().toUpperCase();
  if (!up) return fallback;
  if (up.includes('NESSOUL')) return 'NESSOUL';
  if (up.includes('NESSA')) return 'NESSA SHOP';
  if (up.includes('KANGSAN')) return 'KANGSAN SHOP';
  if (up.includes('M&P') || up.includes('CORPORACION')) return 'CORPORACION M&P';
  return fallback;
}

export const BulkSalidasModal: React.FC<BulkSalidasModalProps> = ({
  isOpen,
  onClose,
  onSuccess,
}) => {
  const {
    skus,
    ingresos,
    salidas,
    clientes,
    inventoryUnits,
    getAvailableUnits,
    getCalculatedStock,
    addBulkSalidas,
    currentUser,
  } = useInventory();

  const todayISO = new Date().toISOString().split('T')[0];

  // Top bar form: values used as a SNAPSHOT for newly added rows (never mutates previously added rows)
  const [fechaSalida, setFechaSalida] = useState<string>(todayISO);
  const [documentoOc, setDocumentoOc] = useState<string>('');
  const [plataformaVenta, setPlataformaVenta] = useState<string>('Saga Falabella');
  const [tipoVenta, setTipoVenta] = useState<TipoVentaSalida>('FACTURADO');
  const [empresaFacturacion, setEmpresaFacturacion] = useState<EmpresaFacturacion>('CORPORACION M&P');
  const [precioVentaDefecto, setPrecioVentaDefecto] = useState<string>('');
  const [clienteInput, setClienteInput] = useState<string>('');
  const [observacionesInput, setObservacionesInput] = useState<string>('');
  const [showExtraFields, setShowExtraFields] = useState<boolean>(false);

  // 3 tabs matching the familiar compact workflow
  const [activeTab, setActiveTab] = useState<'SCANNER' | 'CATALOG' | 'FILE'>('CATALOG');

  // Catalog picker state
  const [catalogSku, setCatalogSku] = useState<string>('');
  const [selectedUnitsCatalog, setSelectedUnitsCatalog] = useState<Set<string>>(new Set());

  // Scanner / paste state
  const [scannerInput, setScannerInput] = useState<string>('');
  const [pasteListInput, setPasteListInput] = useState<string>('');
  const scannerInputRef = useRef<HTMLInputElement>(null);

  // Staged rows — each row owns its complete independent commercial snapshot
  const [stagedItems, setStagedItems] = useState<StagedSalidaItem[]>([]);
  const [filterView, setFilterView] = useState<'ALL' | 'VALID' | 'ERROR'>('ALL');

  // Processing state
  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  const [progressPercent, setProgressPercent] = useState<number>(0);
  const [processError, setProcessError] = useState<string | null>(null);

  // Available physical inventory units
  const availableUnits = useMemo(
    () => inventoryUnits.filter((u) => u.estado === 'DISPONIBLE'),
    [inventoryUnits]
  );

  const skuMap = useMemo(() => {
    const map = new Map<string, SKUItem>();
    skus.forEach((s) => {
      if (s.sku) map.set(s.sku.trim().toUpperCase(), s);
    });
    return map;
  }, [skus]);

  // Track units already staged so a physical unit cannot be added twice
  const stagedRegistry = useMemo(() => {
    const ingresoIds = new Set<string>();
    const unitIds = new Set<string>();
    const imeis = new Set<string>();
    const series = new Set<string>();

    stagedItems.forEach((item) => {
      if (!item.isValid) return;
      if (item.ingresoId) ingresoIds.add(item.ingresoId);
      if (item.unitId) unitIds.add(item.unitId);
      extractIndividualImeis(item.imei1).forEach((i) => imeis.add(i));
      extractIndividualImeis(item.imei2).forEach((i) => imeis.add(i));
      const cs = cleanSerialCode(item.serie);
      if (cs) series.add(cs);
    });

    return { ingresoIds, unitIds, imeis, series };
  }, [stagedItems]);

  const isUnitAlreadyStaged = (
    u: UnidadInventario,
    extraIds?: Set<string>,
    extraImeis?: Set<string>,
    extraSeries?: Set<string>
  ) => {
    if (u.ingresoId && (stagedRegistry.ingresoIds.has(u.ingresoId) || extraIds?.has(u.ingresoId))) {
      return true;
    }
    if (u.id && (stagedRegistry.unitIds.has(u.id) || extraIds?.has(u.id))) {
      return true;
    }
    const uImeis = [...extractIndividualImeis(u.imei1), ...extractIndividualImeis(u.imei2)];
    if (uImeis.some((i) => stagedRegistry.imeis.has(i) || extraImeis?.has(i))) {
      return true;
    }
    const cs = cleanSerialCode(u.serie);
    if (cs && u.tipoControl === 'SOLO_SERIE' && (stagedRegistry.series.has(cs) || extraSeries?.has(cs))) {
      return true;
    }
    return false;
  };

  // SKUs with remaining available units for datalist
  const catalogSkuSuggestions = useMemo(() => {
    const counts = new Map<string, { sku: string; producto: string; count: number }>();
    availableUnits.forEach((u) => {
      if (isUnitAlreadyStaged(u)) return;
      const key = u.sku.trim().toUpperCase();
      const existing = counts.get(key);
      if (existing) {
        existing.count += 1;
      } else {
        counts.set(key, { sku: key, producto: u.producto, count: 1 });
      }
    });
    return Array.from(counts.values()).sort((a, b) => a.sku.localeCompare(b.sku));
  }, [availableUnits, stagedRegistry]);

  // Remaining available units for the typed catalog SKU (excluding already staged units)
  const availableUnitsForCatalogSku = useMemo(() => {
    if (!catalogSku.trim()) return [];
    return getAvailableUnits(catalogSku).filter((u) => !isUnitAlreadyStaged(u));
  }, [catalogSku, getAvailableUnits, stagedRegistry]);

  // Current top-bar snapshot helper
  const getCurrentFormSnapshot = () => {
    const parsedPrice = parseFloat(precioVentaDefecto);
    return {
      fechaSalida: fechaSalida || todayISO,
      documentoOc: documentoOc.trim().toUpperCase(),
      plataformaVenta: plataformaVenta.trim() || 'Venta Directa',
      tipoVenta,
      empresaFacturacion,
      precioVentaOverride: !isNaN(parsedPrice) && parsedPrice > 0 ? parsedPrice : undefined,
      cliente: clienteInput.trim(),
      observaciones: observacionesInput.trim(),
    };
  };

  // Convert an inventory unit into a StagedSalidaItem with frozen independent commercial fields
  const buildStagedItemFromUnit = (
    unit: UnidadInventario,
    idxSeed: number,
    overrides?: {
      fechaSalida?: string;
      documentoOc?: string;
      plataformaVenta?: string;
      tipoVenta?: TipoVentaSalida;
      empresaFacturacion?: EmpresaFacturacion;
      precioVenta?: number;
      cliente?: string;
      observaciones?: string;
    }
  ): StagedSalidaItem => {
    const snap = getCurrentFormSnapshot();
    const skuObj = skuMap.get(unit.sku.trim().toUpperCase());
    const realCat = resolveRealCategoria(skuObj, unit.categoria, ingresos, unit.sku);
    const isCelular = isStrictCelularCategoria(realCat);

    const resolvedSalePrice =
      overrides?.precioVenta !== undefined && overrides.precioVenta > 0
        ? overrides.precioVenta
        : snap.precioVentaOverride !== undefined
        ? snap.precioVentaOverride
        : skuObj?.precioVenta || unit.precioCompra || 0;

    return {
      id: `stg-${Date.now()}-${idxSeed}-${Math.floor(Math.random() * 10000)}`,
      unitId: unit.id,
      ingresoId: unit.ingresoId || '',
      sku: unit.sku,
      producto: unit.producto,
      categoria: realCat || unit.categoria || 'GENERAL',
      marca: unit.marca || skuObj?.marca || '-',
      serie: unit.serie || '',
      imei1: isCelular ? unit.imei1 || '' : '',
      imei2: isCelular ? unit.imei2 || '' : '',
      precioCompra: Number(unit.precioCompra) || 0,
      fechaSalida: overrides?.fechaSalida || snap.fechaSalida,
      documentoOc:
        overrides?.documentoOc !== undefined ? overrides.documentoOc : snap.documentoOc,
      plataformaVenta: overrides?.plataformaVenta || snap.plataformaVenta,
      tipoVenta: overrides?.tipoVenta || snap.tipoVenta,
      empresaFacturacion: overrides?.empresaFacturacion || snap.empresaFacturacion,
      precioVenta: resolvedSalePrice,
      cliente: overrides?.cliente !== undefined ? overrides.cliente : snap.cliente,
      observaciones:
        overrides?.observaciones !== undefined ? overrides.observaciones : snap.observaciones,
      isValid: isCelular ? Boolean(cleanSerialCode(unit.imei1)) : true,
      errorMessage:
        isCelular && !cleanSerialCode(unit.imei1)
          ? 'Celular sin IMEI registrado en inventario'
          : undefined,
    };
  };

  // Resolve a scanned/pasted/Excel code to an available physical unit
  const resolveCodeToAvailableUnit = (
    rawCode: string,
    providedSku?: string,
    extraUsedIds?: Set<string>,
    extraUsedImeis?: Set<string>,
    extraUsedSeries?: Set<string>
  ) => {
    const clean = cleanSerialCode(rawCode);
    if (!clean) return { unit: null, error: 'Código vacío' };

    // 1. Match by IMEI
    let candidate = availableUnits.find((u) => {
      if (isUnitAlreadyStaged(u, extraUsedIds, extraUsedImeis, extraUsedSeries)) return false;
      return matchImei(u.imei1, clean) || matchImei(u.imei2, clean);
    });

    // 2. Match by Serie
    if (!candidate) {
      candidate = availableUnits.find((u) => {
        if (isUnitAlreadyStaged(u, extraUsedIds, extraUsedImeis, extraUsedSeries)) return false;
        const uS = cleanSerialCode(u.serie);
        if (!uS || uS !== clean) return false;
        if (providedSku && u.sku.trim().toUpperCase() !== providedSku.trim().toUpperCase()) {
          return false;
        }
        return true;
      });
    }

    if (candidate) {
      return { unit: candidate, error: null };
    }

    // 3. Already staged in current list
    if (
      stagedRegistry.imeis.has(clean) ||
      stagedRegistry.series.has(clean) ||
      extraUsedImeis?.has(clean) ||
      extraUsedSeries?.has(clean)
    ) {
      return {
        unit: null,
        error: `El código ${clean} ya está agregado en la lista de despacho`,
      };
    }

    // 4. Already sold historically
    const sold = salidas.find((sal) => {
      if (matchImei(sal.imei1, clean) || matchImei(sal.imei2, clean)) return true;
      if (cleanSerialCode(sal.serie) === clean) return true;
      return false;
    });

    if (sold) {
      return {
        unit: null,
        error: `Ya despachado el ${sold.fechaSalida || ''} (Doc: ${sold.documentoOc || 'N/A'})`,
      };
    }

    // 5. Fallback generic unit by SKU (non-celulares only)
    if (providedSku) {
      const skuUpper = providedSku.trim().toUpperCase();
      const matchedSkuObj = skuMap.get(skuUpper);
      const realCat = resolveRealCategoria(matchedSkuObj, '', ingresos, skuUpper);
      if (!isStrictCelularCategoria(realCat)) {
        const genericUnit = availableUnits.find(
          (u) =>
            u.sku.trim().toUpperCase() === skuUpper &&
            (!u.serie || !u.serie.trim()) &&
            (!u.imei1 || !u.imei1.trim()) &&
            !isUnitAlreadyStaged(u, extraUsedIds, extraUsedImeis, extraUsedSeries)
        );
        if (genericUnit) {
          return { unit: genericUnit, error: null };
        }
      }
    }

    return {
      unit: null,
      error: 'Código no encontrado en stock disponible de almacén',
    };
  };

  // --- TAB: CATALOG PICKER ---
  const handleToggleCatalogUnit = (unitId: string) => {
    setSelectedUnitsCatalog((prev) => {
      const next = new Set(prev);
      if (next.has(unitId)) next.delete(unitId);
      else next.add(unitId);
      return next;
    });
  };

  const handleSelectFirstNUnits = (n: number) => {
    const count = Math.max(0, Math.min(n, availableUnitsForCatalogSku.length));
    setSelectedUnitsCatalog(new Set(availableUnitsForCatalogSku.slice(0, count).map((u) => u.id)));
  };

  const handleAddSelectedFromCatalog = () => {
    if (selectedUnitsCatalog.size === 0) return;

    const unitsToAdd = availableUnitsForCatalogSku.filter((u) =>
      selectedUnitsCatalog.has(u.id)
    );
    if (unitsToAdd.length === 0) return;

    // Each added row freezes the exact current top-bar metadata
    const newRows = unitsToAdd.map((u, idx) => buildStagedItemFromUnit(u, idx));
    setStagedItems((prev) => [...prev, ...newRows]);
    setSelectedUnitsCatalog(new Set());
    setProcessError(null);
  };

  // --- TAB: SCANNER / PASTE ---
  const handleScanSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const val = scannerInput.trim();
    if (!val) return;
    const clean = cleanSerialCode(val);
    const snap = getCurrentFormSnapshot();

    const { unit, error } = resolveCodeToAvailableUnit(clean);
    if (unit) {
      setStagedItems((prev) => [...prev, buildStagedItemFromUnit(unit, 0)]);
      setProcessError(null);
    } else {
      setStagedItems((prev) => [
        ...prev,
        {
          id: `stg-err-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          unitId: '',
          ingresoId: '',
          sku: 'NO ENCONTRADO',
          producto: `Código: ${clean}`,
          categoria: '-',
          marca: '-',
          serie: clean,
          imei1: '',
          imei2: '',
          precioCompra: 0,
          fechaSalida: snap.fechaSalida,
          documentoOc: snap.documentoOc,
          plataformaVenta: snap.plataformaVenta,
          tipoVenta: snap.tipoVenta,
          empresaFacturacion: snap.empresaFacturacion,
          precioVenta: snap.precioVentaOverride || 0,
          cliente: snap.cliente,
          observaciones: snap.observaciones,
          isValid: false,
          errorMessage: error || 'No disponible en stock',
        },
      ]);
      setProcessError(error || `Código ${clean} no disponible en stock.`);
    }

    setScannerInput('');
    scannerInputRef.current?.focus();
  };

  const handleParsePasteList = () => {
    if (!pasteListInput.trim()) return;
    const lines = pasteListInput
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) return;

    const snap = getCurrentFormSnapshot();
    const extraIds = new Set<string>();
    const extraImeis = new Set<string>();
    const extraSeries = new Set<string>();
    const newRows: StagedSalidaItem[] = [];

    lines.forEach((line, idx) => {
      const parts = line.split(/[\t,;]/).map((p) => p.trim());
      const rawCode = parts.length > 1 ? parts[1] : parts[0];
      const providedSku = parts.length > 1 ? parts[0] : undefined;
      const clean = cleanSerialCode(rawCode);

      const { unit, error } = resolveCodeToAvailableUnit(
        clean,
        providedSku,
        extraIds,
        extraImeis,
        extraSeries
      );

      if (unit) {
        if (unit.ingresoId) extraIds.add(unit.ingresoId);
        if (unit.id) extraIds.add(unit.id);
        extractIndividualImeis(unit.imei1).forEach((i) => extraImeis.add(i));
        extractIndividualImeis(unit.imei2).forEach((i) => extraImeis.add(i));
        const cs = cleanSerialCode(unit.serie);
        if (cs) extraSeries.add(cs);

        newRows.push(buildStagedItemFromUnit(unit, idx));
      } else {
        newRows.push({
          id: `stg-err-${Date.now()}-${idx}`,
          unitId: '',
          ingresoId: '',
          sku: providedSku || 'NO ENCONTRADO',
          producto: `Código: ${clean}`,
          categoria: '-',
          marca: '-',
          serie: clean,
          imei1: '',
          imei2: '',
          precioCompra: 0,
          fechaSalida: snap.fechaSalida,
          documentoOc: snap.documentoOc,
          plataformaVenta: snap.plataformaVenta,
          tipoVenta: snap.tipoVenta,
          empresaFacturacion: snap.empresaFacturacion,
          precioVenta: snap.precioVentaOverride || 0,
          cliente: snap.cliente,
          observaciones: snap.observaciones,
          isValid: false,
          errorMessage: error || 'No disponible en stock',
        });
      }
    });

    setStagedItems((prev) => [...prev, ...newRows]);
    setPasteListInput('');
    setProcessError(null);
  };

  // --- TAB: EXCEL UPLOAD ---
  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (evt) => {
      try {
        const bstr = evt.target?.result;
        const wb = XLSX.read(bstr, { type: 'binary' });
        const wsname = wb.SheetNames[0];
        const ws = wb.Sheets[wsname];
        const data = XLSX.utils.sheet_to_json<Record<string, any>>(ws);

        if (!data || data.length === 0) {
          setProcessError('El archivo Excel no contiene filas válidas.');
          return;
        }

        const snap = getCurrentFormSnapshot();
        const extraIds = new Set<string>();
        const extraImeis = new Set<string>();
        const extraSeries = new Set<string>();
        const newRows: StagedSalidaItem[] = [];

        data.forEach((row, idx) => {
          const rawCode = String(
            row.SERIE ||
              row.serie ||
              row.Serie ||
              row.IMEI ||
              row.imei ||
              row.IMEI1 ||
              row.imei1 ||
              row.CODIGO ||
              row.codigo ||
              ''
          ).trim();

          const providedSku = String(row.SKU || row.sku || '').trim().toUpperCase();
          const rowFecha = String(row.FECHA_SALIDA || row.fecha_salida || row.FECHA || '').trim() || snap.fechaSalida;
          const rowDoc = String(
            row.DOCUMENTO_OC || row.documento_oc || row.DOCUMENTO || row.documento || ''
          )
            .trim()
            .toUpperCase() || snap.documentoOc;
          const rowPlat =
            String(row.PLATAFORMA || row.plataforma || row.PLATAFORMA_VENTA || '').trim() ||
            snap.plataformaVenta;
          const rowTipo = normalizeTipoVenta(
            String(row.TIPO_VENTA || row.tipo_venta || row.COMPROBANTE || ''),
            snap.tipoVenta
          );
          const rowEmpresa = normalizeEmpresa(
            String(row.EMPRESA_FACTURACION || row.empresa_facturacion || row.EMPRESA || ''),
            snap.empresaFacturacion
          );
          const rowCliente = String(row.CLIENTE || row.cliente || '').trim() || snap.cliente;
          const rowObs = String(row.OBSERVACIONES || row.observaciones || '').trim() || snap.observaciones;
          const rowPrecio = Number(row.PRECIO_VENTA || row.precio_venta || row.PRECIO || 0);
          const rowCantidad = Math.max(1, Number(row.CANTIDAD || row.cantidad || 1));

          const rowOverrides = {
            fechaSalida: rowFecha,
            documentoOc: rowDoc,
            plataformaVenta: rowPlat,
            tipoVenta: rowTipo,
            empresaFacturacion: rowEmpresa,
            precioVenta: rowPrecio > 0 ? rowPrecio : undefined,
            cliente: rowCliente,
            observaciones: rowObs,
          };

          const clean = cleanSerialCode(rawCode);

          if (!clean) {
            const matchedSkuObj = providedSku ? skuMap.get(providedSku) : undefined;
            const realCat = resolveRealCategoria(matchedSkuObj, '', ingresos, providedSku);
            const isCelularRow = isStrictCelularCategoria(realCat);

            if (providedSku && !isCelularRow) {
              for (let q = 0; q < rowCantidad; q++) {
                const genericUnit = availableUnits.find(
                  (u) =>
                    u.sku.trim().toUpperCase() === providedSku &&
                    !isUnitAlreadyStaged(u, extraIds, extraImeis, extraSeries)
                );
                if (genericUnit) {
                  if (genericUnit.ingresoId) extraIds.add(genericUnit.ingresoId);
                  if (genericUnit.id) extraIds.add(genericUnit.id);
                  const cs = cleanSerialCode(genericUnit.serie);
                  if (cs) extraSeries.add(cs);

                  newRows.push(buildStagedItemFromUnit(genericUnit, idx * 100 + q, rowOverrides));
                } else {
                  newRows.push({
                    id: `stg-err-${Date.now()}-${idx}-${q}`,
                    unitId: '',
                    ingresoId: '',
                    sku: providedSku,
                    producto: matchedSkuObj?.producto || providedSku,
                    categoria: realCat || 'GENERAL',
                    marca: matchedSkuObj?.marca || '-',
                    serie: '',
                    imei1: '',
                    imei2: '',
                    precioCompra: 0,
                    fechaSalida: rowFecha,
                    documentoOc: rowDoc,
                    plataformaVenta: rowPlat,
                    tipoVenta: rowTipo,
                    empresaFacturacion: rowEmpresa,
                    precioVenta: rowPrecio,
                    cliente: rowCliente,
                    observaciones: rowObs,
                    isValid: false,
                    errorMessage: 'Stock insuficiente en almacén',
                  });
                }
              }
              return;
            }

            newRows.push({
              id: `stg-err-${Date.now()}-${idx}`,
              unitId: '',
              ingresoId: '',
              sku: providedSku || 'DESCONOCIDO',
              producto: isCelularRow ? 'Celular sin IMEI especificado' : 'Fila sin SKU ni código',
              categoria: realCat || '-',
              marca: '-',
              serie: '',
              imei1: '',
              imei2: '',
              precioCompra: 0,
              fechaSalida: rowFecha,
              documentoOc: rowDoc,
              plataformaVenta: rowPlat,
              tipoVenta: rowTipo,
              empresaFacturacion: rowEmpresa,
              precioVenta: rowPrecio,
              cliente: rowCliente,
              observaciones: rowObs,
              isValid: false,
              errorMessage: isCelularRow
                ? 'Categoría CELULARES requiere IMEI obligatorio'
                : 'Fila sin Serie o SKU válido',
            });
            return;
          }

          const { unit, error } = resolveCodeToAvailableUnit(
            clean,
            providedSku || undefined,
            extraIds,
            extraImeis,
            extraSeries
          );

          if (unit) {
            if (unit.ingresoId) extraIds.add(unit.ingresoId);
            if (unit.id) extraIds.add(unit.id);
            extractIndividualImeis(unit.imei1).forEach((i) => extraImeis.add(i));
            extractIndividualImeis(unit.imei2).forEach((i) => extraImeis.add(i));
            const cs = cleanSerialCode(unit.serie);
            if (cs) extraSeries.add(cs);

            newRows.push(buildStagedItemFromUnit(unit, idx, rowOverrides));
          } else {
            newRows.push({
              id: `stg-err-${Date.now()}-${idx}`,
              unitId: '',
              ingresoId: '',
              sku: providedSku || 'NO ENCONTRADO',
              producto: `Código: ${clean}`,
              categoria: '-',
              marca: '-',
              serie: clean,
              imei1: '',
              imei2: '',
              precioCompra: 0,
              fechaSalida: rowFecha,
              documentoOc: rowDoc,
              plataformaVenta: rowPlat,
              tipoVenta: rowTipo,
              empresaFacturacion: rowEmpresa,
              precioVenta: rowPrecio,
              cliente: rowCliente,
              observaciones: rowObs,
              isValid: false,
              errorMessage: error || 'No disponible en stock',
            });
          }
        });

        setStagedItems((prev) => [...prev, ...newRows]);
        setProcessError(null);
      } catch (err: any) {
        console.error('Error reading excel file:', err);
        setProcessError(`Error al leer archivo Excel: ${err.message || 'Formato no válido'}`);
      }
    };
    reader.readAsBinaryString(file);
    e.target.value = '';
  };

  const handleDownloadTemplate = () => {
    const templateData = [
      {
        FECHA_SALIDA: todayISO,
        DOCUMENTO_OC: 'FAC-00125',
        PLATAFORMA: 'Mercado Libre',
        TIPO_VENTA: 'FACTURADO',
        EMPRESA_FACTURACION: 'CORPORACION M&P',
        SKU: 'R000007',
        SERIE: 'R655ZG1AXH6H0716-D',
        IMEI: '',
        CANTIDAD: 1,
        PRECIO_VENTA: 2000,
        CLIENTE: '',
        OBSERVACIONES: '',
      },
      {
        FECHA_SALIDA: todayISO,
        DOCUMENTO_OC: '59841085196510',
        PLATAFORMA: 'Saga Falabella',
        TIPO_VENTA: 'BOLETA',
        EMPRESA_FACTURACION: 'NESSOUL',
        SKU: 'R000005',
        SERIE: '5100SWP01759',
        IMEI: '',
        CANTIDAD: 1,
        PRECIO_VENTA: 1500,
        CLIENTE: '',
        OBSERVACIONES: '',
      },
    ];

    const ws = XLSX.utils.json_to_sheet(templateData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Plantilla_Despacho');
    XLSX.writeFile(wb, 'Plantilla_Salida_Masiva.xlsx');
  };

  const handleRemoveStagedRow = (rowId: string) => {
    setStagedItems((prev) => prev.filter((item) => item.id !== rowId));
  };

  const handleClearAll = () => {
    setStagedItems([]);
    setProcessError(null);
  };

  // --- COUNTS & FINANCIAL TOTALS ---
  const stats = useMemo(() => {
    const validItems = stagedItems.filter((i) => i.isValid);
    const errorItems = stagedItems.filter((i) => !i.isValid);
    const totalVenta = validItems.reduce((acc, i) => acc + (Number(i.precioVenta) || 0), 0);
    const totalCosto = validItems.reduce((acc, i) => acc + (Number(i.precioCompra) || 0), 0);
    const utilidad = totalVenta - totalCosto;

    return {
      total: stagedItems.length,
      validCount: validItems.length,
      errorCount: errorItems.length,
      totalVenta,
      totalCosto,
      utilidad,
    };
  }, [stagedItems]);

  const filteredStagedItems = useMemo(() => {
    if (filterView === 'VALID') return stagedItems.filter((i) => i.isValid);
    if (filterView === 'ERROR') return stagedItems.filter((i) => !i.isValid);
    return stagedItems;
  }, [stagedItems, filterView]);

  // Export Acta / Guía keeping EVERY row's independent commercial fields
  const handleExportManifest = () => {
    if (stagedItems.length === 0) return;

    const rows = stagedItems.map((item, idx) => ({
      NRO: idx + 1,
      FECHA_SALIDA: item.fechaSalida,
      DOCUMENTO_OC: item.documentoOc || 'SIN_DOCUMENTO',
      PLATAFORMA: item.plataformaVenta,
      TIPO_VENTA: item.tipoVenta,
      EMPRESA_FACTURACION: item.empresaFacturacion,
      CLIENTE: item.cliente || '',
      SKU: item.sku,
      PRODUCTO: item.producto,
      CATEGORIA: item.categoria,
      SERIE: item.serie || 'S/N',
      IMEI1: item.imei1 || '-',
      IMEI2: item.imei2 || '-',
      COSTO_BASE_S: Number((item.precioCompra || 0).toFixed(2)),
      PRECIO_VENTA_S: Number((item.precioVenta || 0).toFixed(2)),
      UTILIDAD_S: Number(((item.precioVenta || 0) - (item.precioCompra || 0)).toFixed(2)),
      OBSERVACIONES: item.observaciones || '',
      ESTADO: item.isValid ? 'Listo para descontar' : `ERROR: ${item.errorMessage || ''}`,
    }));

    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Acta_Despacho');
    XLSX.writeFile(wb, `Acta_Despacho_${todayISO}.xlsx`);
  };

  // --- COMMIT ALL ROWS PRESERVING EVERY ROW'S EXACT INDEPENDENT DATA ---
  const handleCommitBulk = async () => {
    const validItems = stagedItems.filter((i) => i.isValid);
    if (validItems.length === 0) {
      setProcessError('No hay unidades disponibles listas para despachar.');
      return;
    }

    const validationErrors: string[] = [];
    const seenIngresoIds = new Set<string>();
    const seenImeis = new Set<string>();
    const seenSeries = new Set<string>();
    const skuRequestedCount = new Map<string, number>();

    validItems.forEach((item, idx) => {
      const rowNum = idx + 1;
      if (!item.documentoOc.trim()) {
        validationErrors.push(`Fila #${rowNum} (${item.sku}): falta el DOCUMENTO / N° OC.`);
      }
      if (!item.fechaSalida.trim()) {
        validationErrors.push(`Fila #${rowNum} (${item.sku}): falta la Fecha de Salida.`);
      }
      if (!item.plataformaVenta.trim()) {
        validationErrors.push(`Fila #${rowNum} (${item.sku}): falta la Plataforma de Venta.`);
      }

      const skuUp = item.sku.trim().toUpperCase();
      const prevCount = skuRequestedCount.get(skuUp) || 0;
      const availableStock = getCalculatedStock(skuUp);
      if (prevCount + 1 > availableStock) {
        validationErrors.push(
          `${skuUp}: la cantidad a despachar excede el stock disponible (${availableStock} u.).`
        );
      }
      skuRequestedCount.set(skuUp, prevCount + 1);

      if (item.ingresoId) {
        if (seenIngresoIds.has(item.ingresoId)) {
          validationErrors.push(
            `Unidad duplicada en la lista (${item.serie || item.imei1 || item.sku}).`
          );
        }
        seenIngresoIds.add(item.ingresoId);
      }

      const isCel = isStrictCelularCategoria(item.categoria);
      const cImei1 = cleanSerialCode(item.imei1);
      const cImei2 = cleanSerialCode(item.imei2);

      if (isCel && !cImei1) {
        validationErrors.push(`Fila #${rowNum} (${item.producto}): celular sin IMEI obligatorio.`);
      }
      if (cImei1) {
        if (seenImeis.has(cImei1)) {
          validationErrors.push(`IMEI ${item.imei1} duplicado en la lista.`);
        }
        seenImeis.add(cImei1);
      }
      if (cImei2) {
        if (seenImeis.has(cImei2)) {
          validationErrors.push(`IMEI 2 ${item.imei2} duplicado en la lista.`);
        }
        seenImeis.add(cImei2);
      }

      const cSerie = cleanSerialCode(item.serie);
      if (cSerie && !cImei1) {
        if (seenSeries.has(cSerie)) {
          validationErrors.push(`Serie ${item.serie} duplicada en la lista.`);
        }
        seenSeries.add(cSerie);
      }
    });

    if (validationErrors.length > 0) {
      setProcessError(validationErrors.slice(0, 3).join(' • '));
      return;
    }

    setIsProcessing(true);
    setProgressPercent(25);
    setProcessError(null);

    try {
      const loteId = `LOTE-${todayISO.replace(/-/g, '')}-${Math.floor(1000 + Math.random() * 9000)}`;
      const activeUserName = currentUser?.nombre || 'Personal Almacén';

      // Automatically cluster rows with identical commercial profile for batch audit summary
      const groupBuckets = new Map<
        string,
        {
          grupoId: string;
          nombreGrupo: string;
          items: StagedSalidaItem[];
        }
      >();

      validItems.forEach((item) => {
        const key = [
          item.sku.trim().toUpperCase(),
          item.fechaSalida,
          item.documentoOc.trim().toUpperCase(),
          item.plataformaVenta.trim().toUpperCase(),
          item.tipoVenta,
          item.empresaFacturacion,
          Number(item.precioVenta || 0).toFixed(2),
          item.cliente.trim().toUpperCase(),
        ].join('||');

        if (!groupBuckets.has(key)) {
          const nextIdx = groupBuckets.size + 1;
          groupBuckets.set(key, {
            grupoId: `${loteId}-G${nextIdx}`,
            nombreGrupo: `GRUPO ${nextIdx} - ${item.sku.trim().toUpperCase()}`,
            items: [],
          });
        }
        groupBuckets.get(key)!.items.push(item);
      });

      const itemsToSalida: Omit<SalidaItem, 'id' | 'createdAt'>[] = [];
      const gruposResumen: DespachoGrupoResumen[] = [];

      groupBuckets.forEach((bucket) => {
        const first = bucket.items[0];
        const subtotalVenta = bucket.items.reduce((acc, i) => acc + (Number(i.precioVenta) || 0), 0);
        const costoTotal = bucket.items.reduce((acc, i) => acc + (Number(i.precioCompra) || 0), 0);

        gruposResumen.push({
          grupoId: bucket.grupoId,
          nombreGrupo: bucket.nombreGrupo,
          sku: first.sku,
          producto: first.producto,
          categoria: first.categoria,
          marca: first.marca,
          fechaSalida: first.fechaSalida,
          documentoOc: first.documentoOc.trim().toUpperCase(),
          plataformaVenta: first.plataformaVenta.trim(),
          tipoVenta: first.tipoVenta,
          empresaFacturacion: first.empresaFacturacion,
          cliente: first.cliente.trim(),
          observaciones: first.observaciones.trim(),
          cantidad: bucket.items.length,
          precioVentaUnitario: Number(first.precioVenta) || 0,
          subtotalVenta,
          costoTotal,
          utilidadGrupo: subtotalVenta - costoTotal,
          unidades: bucket.items.map((u) => {
            const isCel = isStrictCelularCategoria(u.categoria);
            return {
              ingresoId: u.ingresoId,
              serie: u.serie || '',
              imei1: isCel ? u.imei1 || '' : '',
              imei2: isCel ? u.imei2 || '' : '',
              precioCompra: Number(u.precioCompra) || 0,
              precioVenta: Number(u.precioVenta) || 0,
            };
          }),
        });

        // CRITICAL: Every single unit is written with ITS OWN EXACT row values!
        bucket.items.forEach((item) => {
          const isCel = isStrictCelularCategoria(item.categoria);
          itemsToSalida.push({
            fechaSalida: item.fechaSalida,
            sku: item.sku,
            marca: item.marca,
            plataformaVenta: item.plataformaVenta.trim(),
            documentoOc: item.documentoOc.trim().toUpperCase(),
            tipoVenta: item.tipoVenta,
            empresaFacturacion: item.empresaFacturacion,
            categoria: item.categoria,
            producto: item.producto,
            precioVenta: Number(item.precioVenta) || 0,
            precioCompra: Number(item.precioCompra) || 0,
            imei1: isCel ? item.imei1 || '' : '',
            imei2: isCel ? item.imei2 || '' : '',
            serie: item.serie || '',
            cantidad: 1,
            cliente: item.cliente.trim() || undefined,
            observaciones: item.observaciones.trim() || undefined,
            usuario: activeUserName,
            vendedor: activeUserName,
            ingresoId: item.ingresoId,
            unidadId: item.unitId,
            despachoLoteId: loteId,
            despachoGrupoId: bucket.grupoId,
            despachoGrupoNombre: bucket.nombreGrupo,
          });
        });
      });

      const batchSummary: Omit<DespachoMasivoRecord, 'id' | 'createdAt'> = {
        codigoLote: loteId,
        fechaCreacion: todayISO,
        usuario: activeUserName,
        totalGrupos: gruposResumen.length,
        totalUnidades: itemsToSalida.length,
        totalVentaGeneral: stats.totalVenta,
        totalCostoGeneral: stats.totalCosto,
        utilidadTotalGeneral: stats.utilidad,
        grupos: gruposResumen,
      };

      setProgressPercent(60);
      const result = await addBulkSalidas(itemsToSalida, batchSummary);
      setProgressPercent(100);

      if (result.errors && result.errors.length > 0) {
        setProcessError(`Observaciones: ${result.errors.join(' | ')}`);
      }

      if (result.successCount > 0) {
        setStagedItems([]);
        setSelectedUnitsCatalog(new Set());
        onSuccess(result.successCount, gruposResumen.length);
        onClose();
      }
    } catch (err: any) {
      console.error('Error committing bulk salidas:', err);
      setProcessError(`Error al procesar despacho masivo: ${err.message || 'Error inesperado'}`);
    } finally {
      setIsProcessing(false);
    }
  };

  if (!isOpen) return null;

  const selectedCatalogSkuObj = catalogSku ? skuMap.get(catalogSku.trim().toUpperCase()) : undefined;
  const selectedCatalogRealCat = catalogSku
    ? resolveRealCategoria(selectedCatalogSkuObj, '', ingresos, catalogSku)
    : '';
  const isCatalogCelular = isStrictCelularCategoria(selectedCatalogRealCat);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-[#1B2149]/55 dark:bg-black/80 backdrop-blur-xs animate-soft-in">
      <div className="bg-white dark:bg-[#0b1324] border border-[#D4ECEF] dark:border-[#1d293d] rounded-2xl w-full max-w-7xl max-h-[94vh] flex flex-col shadow-2xl overflow-hidden">
        {/* Modal Header (matches screenshot) */}
        <div className="px-5 py-3.5 bg-white dark:bg-[#0d1527] border-b border-[#D4ECEF] dark:border-[#1d293d] flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/30 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
              <ArrowUpCircle className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base sm:text-lg font-extrabold text-[#1B2149] dark:text-white tracking-tight">
                  Salida Masiva de Inventario (Despacho por Lote)
                </h2>
                <span className="px-2.5 py-0.5 text-[11px] font-bold rounded-full bg-rose-50 dark:bg-rose-500/15 text-rose-600 dark:text-rose-300 border border-rose-200 dark:border-rose-500/30">
                  Despacho Rápido
                </span>
              </div>
              <p className="text-xs text-[#6B7A99] dark:text-slate-400 mt-0.5 truncate">
                Verifica disponibilidad en stock, descuenta unidades de almacén y conserva los datos exactos de cada producto agregado.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-[#6B7A99] hover:text-[#1B2149] dark:text-slate-400 dark:hover:text-white hover:bg-[#EDF9FA] dark:hover:bg-slate-800 rounded-xl transition-colors shrink-0"
            title="Cerrar"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto flex flex-col">
          {/* Top Compact 6-Field Form (Snapshots onto each newly added product without overwriting existing rows) */}
          <div className="px-5 py-3.5 bg-[#EDF9FA] dark:bg-[#0e172a] border-b border-[#D4ECEF] dark:border-[#1d293d]">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
              <div className="flex items-center gap-2">
                <SlidersHorizontal className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />
                <span className="text-xs font-extrabold text-rose-600 dark:text-rose-400">
                  Datos de la Orden para el Producto a Añadir:
                </span>
                <span className="text-[11px] text-[#5B6B8A] dark:text-slate-400 hidden md:inline">
                  (Al añadir, cada producto guarda sus propios datos tal cual; luego puedes cambiarlos para el siguiente producto)
                </span>
              </div>
              <button
                type="button"
                onClick={() => setShowExtraFields((v) => !v)}
                className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#199B98] hover:text-[#147F7D] dark:text-teal-400 transition-colors"
              >
                <UserCheck className="w-3.5 h-3.5" />
                {showExtraFields ? 'Ocultar Cliente / Obs.' : '+ Cliente / Observaciones'}
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
              {/* FECHA SALIDA */}
              <div>
                <label className="block text-[10px] font-bold text-[#5B6B8A] dark:text-slate-400 uppercase tracking-wider mb-1">
                  FECHA SALIDA
                </label>
                <input
                  type="date"
                  value={fechaSalida}
                  onChange={(e) => setFechaSalida(e.target.value)}
                  className="w-full px-3 py-1.5 bg-white dark:bg-[#0b1324] border border-[#CFE7EA] dark:border-slate-700 rounded-xl text-xs font-semibold text-[#1B2149] dark:text-white focus:ring-2 focus:ring-[#199B98] outline-none"
                />
              </div>

              {/* DOCUMENTO / N° OC */}
              <div>
                <label className="block text-[10px] font-bold text-rose-600 dark:text-rose-400 uppercase tracking-wider mb-1">
                  DOCUMENTO / N° OC *
                </label>
                <input
                  type="text"
                  placeholder="Ej. FAC-00125 / OC"
                  value={documentoOc}
                  onChange={(e) => setDocumentoOc(e.target.value.toUpperCase())}
                  className="w-full px-3 py-1.5 bg-white dark:bg-[#0b1324] border border-[#CFE7EA] dark:border-slate-700 rounded-xl text-xs font-bold uppercase text-[#1B2149] dark:text-white placeholder-[#9AA8C0] focus:ring-2 focus:ring-rose-500 outline-none"
                />
              </div>

              {/* PLATAFORMA VENTA */}
              <div>
                <label className="block text-[10px] font-bold text-[#5B6B8A] dark:text-slate-400 uppercase tracking-wider mb-1">
                  PLATAFORMA VENTA
                </label>
                <input
                  type="text"
                  list="bulk-plataformas-list"
                  placeholder="Ej. Mercado Libre"
                  value={plataformaVenta}
                  onChange={(e) => setPlataformaVenta(e.target.value)}
                  className="w-full px-3 py-1.5 bg-white dark:bg-[#0b1324] border border-[#CFE7EA] dark:border-slate-700 rounded-xl text-xs font-semibold text-[#1B2149] dark:text-white placeholder-[#9AA8C0] focus:ring-2 focus:ring-[#199B98] outline-none"
                />
                <datalist id="bulk-plataformas-list">
                  {PLATAFORMAS_SUGERIDAS.map((p) => (
                    <option key={p} value={p} />
                  ))}
                </datalist>
              </div>

              {/* TIPO VENTA */}
              <div>
                <label className="block text-[10px] font-bold text-[#5B6B8A] dark:text-slate-400 uppercase tracking-wider mb-1">
                  TIPO VENTA
                </label>
                <select
                  value={tipoVenta}
                  onChange={(e) => setTipoVenta(e.target.value as TipoVentaSalida)}
                  className="w-full px-3 py-1.5 bg-white dark:bg-[#0b1324] border border-[#CFE7EA] dark:border-slate-700 rounded-xl text-xs font-bold text-[#1B2149] dark:text-white focus:ring-2 focus:ring-[#199B98] outline-none"
                >
                  {VALID_TIPOS_VENTA.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>

              {/* EMPRESA FACTURACIÓN */}
              <div>
                <label className="block text-[10px] font-bold text-[#5B6B8A] dark:text-slate-400 uppercase tracking-wider mb-1">
                  EMPRESA FACTURACIÓN
                </label>
                <select
                  value={empresaFacturacion}
                  onChange={(e) => setEmpresaFacturacion(e.target.value as EmpresaFacturacion)}
                  className="w-full px-3 py-1.5 bg-white dark:bg-[#0b1324] border border-[#CFE7EA] dark:border-slate-700 rounded-xl text-xs font-bold text-[#1B2149] dark:text-white focus:ring-2 focus:ring-[#199B98] outline-none"
                >
                  {VALID_EMPRESAS.map((emp) => (
                    <option key={emp} value={emp}>
                      {emp}
                    </option>
                  ))}
                </select>
              </div>

              {/* PRECIO VENTA */}
              <div>
                <label className="block text-[10px] font-bold text-[#5B6B8A] dark:text-slate-400 uppercase tracking-wider mb-1">
                  PRECIO VENTA (S/)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  placeholder="0 = Usar Catálogo"
                  value={precioVentaDefecto}
                  onChange={(e) => setPrecioVentaDefecto(e.target.value)}
                  className="w-full px-3 py-1.5 bg-white dark:bg-[#0b1324] border border-[#CFE7EA] dark:border-slate-700 rounded-xl text-xs font-bold text-[#1B2149] dark:text-white placeholder-[#9AA8C0] focus:ring-2 focus:ring-[#199B98] outline-none font-mono"
                />
              </div>
            </div>

            {/* Optional Compact Cliente / Observaciones Row */}
            {showExtraFields && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 mt-2.5 pt-2.5 border-t border-[#D4ECEF] dark:border-slate-800">
                <div>
                  <label className="block text-[10px] font-bold text-[#5B6B8A] dark:text-slate-400 uppercase tracking-wider mb-1">
                    CLIENTE (OPCIONAL)
                  </label>
                  <input
                    type="text"
                    list="bulk-clientes-list"
                    placeholder="Nombre o razón social del cliente"
                    value={clienteInput}
                    onChange={(e) => setClienteInput(e.target.value)}
                    className="w-full px-3 py-1.5 bg-white dark:bg-[#0b1324] border border-[#CFE7EA] dark:border-slate-700 rounded-xl text-xs font-medium text-[#1B2149] dark:text-white placeholder-[#9AA8C0] focus:ring-2 focus:ring-[#199B98] outline-none"
                  />
                  <datalist id="bulk-clientes-list">
                    {clientes.map((c) => (
                      <option key={c.id} value={c.nombre} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-[#5B6B8A] dark:text-slate-400 uppercase tracking-wider mb-1">
                    OBSERVACIONES (OPCIONAL)
                  </label>
                  <input
                    type="text"
                    placeholder="Notas para este producto..."
                    value={observacionesInput}
                    onChange={(e) => setObservacionesInput(e.target.value)}
                    className="w-full px-3 py-1.5 bg-white dark:bg-[#0b1324] border border-[#CFE7EA] dark:border-slate-700 rounded-xl text-xs font-medium text-[#1B2149] dark:text-white placeholder-[#9AA8C0] focus:ring-2 focus:ring-[#199B98] outline-none"
                  />
                </div>
              </div>
            )}
          </div>

          {/* 3 Compact Tabs (exact layout from screenshot) */}
          <div className="bg-white dark:bg-[#0d1527] border-b border-[#D4ECEF] dark:border-[#1d293d] px-5 flex items-center gap-1 overflow-x-auto shrink-0">
            <button
              type="button"
              onClick={() => setActiveTab('SCANNER')}
              className={`flex items-center gap-2 px-4 py-3 text-xs font-bold border-b-2 transition-colors whitespace-nowrap ${
                activeTab === 'SCANNER'
                  ? 'border-rose-500 text-rose-600 dark:text-rose-400 bg-rose-50/70 dark:bg-rose-500/10'
                  : 'border-transparent text-[#5B6B8A] dark:text-slate-400 hover:text-[#1B2149] dark:hover:text-white'
              }`}
            >
              <Scan className="w-4 h-4" />
              Pistola de Códigos / Pegar Lista de Series
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('CATALOG')}
              className={`flex items-center gap-2 px-4 py-3 text-xs font-bold border-b-2 transition-colors whitespace-nowrap ${
                activeTab === 'CATALOG'
                  ? 'border-rose-500 text-rose-600 dark:text-rose-400 bg-rose-50/70 dark:bg-rose-500/10'
                  : 'border-transparent text-[#5B6B8A] dark:text-slate-400 hover:text-[#1B2149] dark:hover:text-white'
              }`}
            >
              <Boxes className="w-4 h-4" />
              Seleccionar Unidades de Stock Disponible
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('FILE')}
              className={`flex items-center gap-2 px-4 py-3 text-xs font-bold border-b-2 transition-colors whitespace-nowrap ${
                activeTab === 'FILE'
                  ? 'border-rose-500 text-rose-600 dark:text-rose-400 bg-rose-50/70 dark:bg-rose-500/10'
                  : 'border-transparent text-[#5B6B8A] dark:text-slate-400 hover:text-[#1B2149] dark:hover:text-white'
              }`}
            >
              <FileSpreadsheet className="w-4 h-4" />
              Subir Archivo Excel de Despacho
            </button>
          </div>

          {/* Active Tab Panel */}
          <div className="px-5 py-4 bg-[#F6FCFD] dark:bg-[#0b1324] border-b border-[#D4ECEF] dark:border-[#1d293d]">
            {activeTab === 'CATALOG' && (
              <div className="space-y-3">
                <div className="flex flex-col md:flex-row md:items-end justify-between gap-3">
                  <div className="flex-1 max-w-xl">
                    <label className="block text-[11px] font-extrabold text-[#3B4C6B] dark:text-slate-300 uppercase tracking-wider mb-1.5">
                      SELECCIONAR SKU PARA VER UNIDADES DISPONIBLES EN ALMACÉN:
                    </label>
                    <input
                      type="text"
                      list="bulk-available-skus"
                      placeholder="Buscar por SKU o producto en stock..."
                      value={catalogSku}
                      onChange={(e) => {
                        setCatalogSku(e.target.value.toUpperCase());
                        setSelectedUnitsCatalog(new Set());
                      }}
                      className="w-full px-3.5 py-2 bg-white dark:bg-[#0e172a] border border-[#CFE7EA] dark:border-slate-700 rounded-xl text-xs font-bold text-[#1B2149] dark:text-white placeholder-[#9AA8C0] focus:ring-2 focus:ring-[#199B98] outline-none"
                    />
                    <datalist id="bulk-available-skus">
                      {catalogSkuSuggestions.map((s) => (
                        <option key={s.sku} value={s.sku}>
                          {s.sku} - {s.producto} ({s.count} disponibles)
                        </option>
                      ))}
                    </datalist>
                  </div>

                  {availableUnitsForCatalogSku.length > 0 && (
                    <div className="flex items-center gap-3 text-xs">
                      <span className="text-[#6B7A99] dark:text-slate-400 font-medium">
                        Atajos rápidos:
                      </span>
                      <button
                        type="button"
                        onClick={() => handleSelectFirstNUnits(5)}
                        className="font-bold text-[#1B2149] dark:text-slate-200 hover:text-rose-600 dark:hover:text-rose-400 transition-colors"
                      >
                        Primeros 5
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSelectFirstNUnits(10)}
                        className="font-bold text-[#1B2149] dark:text-slate-200 hover:text-rose-600 dark:hover:text-rose-400 transition-colors"
                      >
                        Primeros 10
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSelectFirstNUnits(availableUnitsForCatalogSku.length)}
                        className="font-bold text-[#1B2149] dark:text-slate-200 hover:text-rose-600 dark:hover:text-rose-400 transition-colors"
                      >
                        Todos ({availableUnitsForCatalogSku.length})
                      </button>
                    </div>
                  )}
                </div>

                {/* Units selection box */}
                {catalogSku.trim() ? (
                  <div className="bg-white dark:bg-[#0e172a] border border-[#D4ECEF] dark:border-slate-800 rounded-2xl p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                      <div className="flex items-center gap-2.5 flex-wrap">
                        <span className="text-xs font-semibold text-[#5B6B8A] dark:text-slate-300">
                          Seleccionadas:{' '}
                          <strong className="text-[#1B2149] dark:text-white">
                            {selectedUnitsCatalog.size} unidad(es)
                          </strong>
                        </span>
                        {selectedCatalogSkuObj && (
                          <span className="text-xs font-bold text-[#199B98] dark:text-teal-400">
                            · {selectedCatalogSkuObj.producto}
                          </span>
                        )}
                        {isCatalogCelular && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#EDF9FA] dark:bg-teal-500/15 text-[#199B98] dark:text-teal-300 border border-[#BFE6E9] dark:border-teal-500/30">
                            <Smartphone className="w-3 h-3" />
                            CELULARES: Control IMEI activo
                          </span>
                        )}
                      </div>

                      <button
                        type="button"
                        disabled={selectedUnitsCatalog.size === 0}
                        onClick={handleAddSelectedFromCatalog}
                        className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-45 disabled:cursor-not-allowed text-white text-xs font-bold shadow-xs transition-colors"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        Añadir {selectedUnitsCatalog.size} a Salida
                      </button>
                    </div>

                    {availableUnitsForCatalogSku.length === 0 ? (
                      <div className="py-6 text-center text-xs text-[#6B7A99] dark:text-slate-400">
                        No quedan unidades disponibles en stock para el SKU{' '}
                        <strong className="text-[#1B2149] dark:text-white">{catalogSku}</strong> (o ya fueron añadidas a la lista inferior).
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-44 overflow-y-auto pr-1">
                        {availableUnitsForCatalogSku.map((u, idx) => {
                          const isChecked = selectedUnitsCatalog.has(u.id);
                          const hasImei = Boolean(cleanSerialCode(u.imei1));
                          return (
                            <label
                              key={u.id}
                              className={`flex items-center gap-2.5 px-3 py-2 rounded-xl border text-xs cursor-pointer transition-all ${
                                isChecked
                                  ? 'bg-rose-50/70 dark:bg-rose-500/15 border-rose-400 dark:border-rose-500 text-[#1B2149] dark:text-white shadow-2xs'
                                  : 'bg-[#FAFDFE] dark:bg-[#0b1324] border-[#DCEFF2] dark:border-slate-700/80 text-[#3B4C6B] dark:text-slate-300 hover:border-[#199B98]'
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={isChecked}
                                onChange={() => handleToggleCatalogUnit(u.id)}
                                className="w-4 h-4 rounded accent-rose-600 shrink-0"
                              />
                              <div className="min-w-0 flex-1 font-mono text-[11px] truncate">
                                {u.serie ? (
                                  <span>Serie: {u.serie}</span>
                                ) : (
                                  <span>Unidad #{idx + 1} (Sin serie)</span>
                                )}
                                {isCatalogCelular && (
                                  <span
                                    className={`block text-[10px] ${
                                      hasImei
                                        ? 'text-[#199B98] dark:text-teal-400'
                                        : 'text-rose-600 dark:text-rose-400 font-bold'
                                    }`}
                                  >
                                    {hasImei ? `IMEI: ${u.imei1}` : '⚠ Sin IMEI registrado'}
                                  </span>
                                )}
                              </div>
                            </label>
                          );
                        })}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="bg-white dark:bg-[#0e172a] border border-dashed border-[#CFE7EA] dark:border-slate-700 rounded-2xl p-5 text-center text-xs text-[#6B7A99] dark:text-slate-400">
                    Escribe o elige un <strong className="text-[#1B2149] dark:text-white">SKU</strong> arriba para ver sus unidades disponibles en almacén y añadirlas con los datos configurados.
                  </div>
                )}
              </div>
            )}

            {activeTab === 'SCANNER' && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <form
                  onSubmit={handleScanSubmit}
                  className="bg-white dark:bg-[#0e172a] border border-[#D4ECEF] dark:border-slate-800 rounded-2xl p-4 space-y-2.5"
                >
                  <label className="block text-[11px] font-extrabold text-[#3B4C6B] dark:text-slate-300 uppercase tracking-wider">
                    ESCANEAR CON PISTOLA DE CÓDIGOS (SERIE O IMEI)
                  </label>
                  <div className="flex gap-2">
                    <input
                      ref={scannerInputRef}
                      type="text"
                      placeholder="Escanea Serie o IMEI y presiona Enter..."
                      value={scannerInput}
                      onChange={(e) => setScannerInput(e.target.value)}
                      className="flex-1 px-3 py-2 bg-[#F6FCFD] dark:bg-[#0b1324] border border-[#CFE7EA] dark:border-slate-700 rounded-xl text-xs font-mono font-bold text-[#1B2149] dark:text-white focus:ring-2 focus:ring-rose-500 outline-none"
                    />
                    <button
                      type="submit"
                      className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition-colors shrink-0"
                    >
                      Añadir
                    </button>
                  </div>
                  <p className="text-[11px] text-[#6B7A99] dark:text-slate-400">
                    Cada unidad escaneada tomará exactamente los datos actuales de la barra superior.
                  </p>
                </form>

                <div className="bg-white dark:bg-[#0e172a] border border-[#D4ECEF] dark:border-slate-800 rounded-2xl p-4 space-y-2.5">
                  <label className="block text-[11px] font-extrabold text-[#3B4C6B] dark:text-slate-300 uppercase tracking-wider">
                    PEGAR LISTA DE SERIES / IMEIS (UNA POR LÍNEA)
                  </label>
                  <textarea
                    rows={3}
                    placeholder={'5100SWP01759\n5080SKD00963\n(Opcional: SKU, SERIE)'}
                    value={pasteListInput}
                    onChange={(e) => setPasteListInput(e.target.value)}
                    className="w-full px-3 py-2 bg-[#F6FCFD] dark:bg-[#0b1324] border border-[#CFE7EA] dark:border-slate-700 rounded-xl text-xs font-mono text-[#1B2149] dark:text-white focus:ring-2 focus:ring-[#199B98] outline-none resize-none"
                  />
                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={!pasteListInput.trim()}
                      onClick={handleParsePasteList}
                      className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-[#199B98] hover:bg-[#147F7D] disabled:opacity-45 text-white text-xs font-bold transition-colors"
                    >
                      <ClipboardPaste className="w-3.5 h-3.5" />
                      Añadir Lista a Salida
                    </button>
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'FILE' && (
              <div className="bg-white dark:bg-[#0e172a] border border-[#D4ECEF] dark:border-slate-800 rounded-2xl p-4 flex flex-col sm:flex-row items-center justify-between gap-4">
                <div className="space-y-1">
                  <h4 className="text-xs font-extrabold text-[#1B2149] dark:text-white">
                    Importar Archivo Excel de Despacho (.xlsx / .csv)
                  </h4>
                  <p className="text-[11px] text-[#6B7A99] dark:text-slate-400">
                    Puedes incluir columnas independientes por fila (<code className="font-mono">FECHA_SALIDA</code>,{' '}
                    <code className="font-mono">DOCUMENTO_OC</code>, <code className="font-mono">PLATAFORMA</code>,{' '}
                    <code className="font-mono">TIPO_VENTA</code>, <code className="font-mono">EMPRESA_FACTURACION</code>,{' '}
                    <code className="font-mono">PRECIO_VENTA</code>, <code className="font-mono">SKU</code>,{' '}
                    <code className="font-mono">SERIE</code>/<code className="font-mono">IMEI</code>). Si alguna columna viene vacía, se usa el valor de la barra superior.
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={handleDownloadTemplate}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#EDF9FA] hover:bg-[#DDF3F5] dark:bg-slate-800 dark:hover:bg-slate-700 text-[#1B2149] dark:text-slate-200 border border-[#CFE7EA] dark:border-slate-700 text-xs font-bold transition-colors"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Descargar Plantilla
                  </button>
                  <label className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer transition-colors">
                    <Upload className="w-3.5 h-3.5" />
                    Subir Excel
                    <input
                      type="file"
                      accept=".xlsx,.xls,.csv"
                      onChange={handleFileUpload}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>
            )}
          </div>

          {/* Error Banner */}
          {processError && (
            <div className="mx-5 mt-3 px-4 py-2.5 rounded-xl bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/30 flex items-center justify-between gap-3 text-xs text-rose-700 dark:text-rose-300 font-semibold">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{processError}</span>
              </div>
              <button
                type="button"
                onClick={() => setProcessError(null)}
                className="text-rose-500 hover:text-rose-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* Bottom Staging Table Section (Matches Screenshot + Independent Per-Row Commercial Data) */}
          <div className="flex-1 flex flex-col bg-white dark:bg-[#0b1324]">
            {/* Staging Toolbar */}
            <div className="px-5 py-3 border-b border-[#E3F2F4] dark:border-[#1d293d] flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 flex-wrap">
                <div className="flex items-center gap-1.5 text-xs font-extrabold text-[#1B2149] dark:text-white">
                  <Boxes className="w-4 h-4 text-rose-600 dark:text-rose-400" />
                  <span>Unidades a Despachar ({stats.total})</span>
                </div>

                <button
                  type="button"
                  onClick={() => setFilterView('ALL')}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors ${
                    filterView === 'ALL'
                      ? 'bg-[#EDF9FA] dark:bg-slate-800 text-[#1B2149] dark:text-white border border-[#CFE7EA] dark:border-slate-700'
                      : 'text-[#6B7A99] dark:text-slate-400 hover:bg-[#F6FCFD] dark:hover:bg-slate-800/50'
                  }`}
                >
                  Todos ({stats.total})
                </button>

                <button
                  type="button"
                  onClick={() => setFilterView('VALID')}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors ${
                    filterView === 'VALID'
                      ? 'bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-500/30'
                      : 'text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50/60 dark:hover:bg-emerald-500/10'
                  }`}
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Disponibles ({stats.validCount})
                </button>

                {stats.errorCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setFilterView('ERROR')}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors ${
                      filterView === 'ERROR'
                        ? 'bg-rose-50 dark:bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-500/30'
                        : 'text-rose-600 dark:text-rose-400 hover:bg-rose-50/60 dark:hover:bg-rose-500/10'
                    }`}
                  >
                    <XCircle className="w-3.5 h-3.5" />
                    No Disponibles ({stats.errorCount})
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={stagedItems.length === 0}
                  onClick={handleExportManifest}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#EDF9FA] hover:bg-[#DDF3F5] dark:bg-slate-800 dark:hover:bg-slate-700 disabled:opacity-40 text-[#1B2149] dark:text-slate-200 border border-[#CFE7EA] dark:border-slate-700 text-xs font-bold transition-colors"
                >
                  <FileText className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />
                  Descargar Acta / Guía
                </button>

                <button
                  type="button"
                  disabled={stagedItems.length === 0}
                  onClick={handleClearAll}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[#5B6B8A] hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400 disabled:opacity-40 text-xs font-bold transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Limpiar Lote
                </button>
              </div>
            </div>

            {/* Staging Table */}
            <div className="overflow-x-auto flex-1">
              <table className="w-full text-left border-collapse min-w-[1180px]">
                <thead>
                  <tr className="bg-[#EDF9FA]/80 dark:bg-[#0d1527] border-b border-[#D4ECEF] dark:border-[#1d293d] text-[10px] font-extrabold text-[#5B6B8A] dark:text-slate-400 uppercase tracking-wider">
                    <th className="py-2.5 px-3">ESTADO STOCK</th>
                    <th className="py-2.5 px-2.5">FECHA</th>
                    <th className="py-2.5 px-2.5">DOC / N° OC</th>
                    <th className="py-2.5 px-2.5">PLATAFORMA</th>
                    <th className="py-2.5 px-2.5">TIPO / EMPRESA</th>
                    <th className="py-2.5 px-2.5">SKU</th>
                    <th className="py-2.5 px-2.5">PRODUCTO / MODELO</th>
                    <th className="py-2.5 px-2.5">SERIE</th>
                    <th className="py-2.5 px-2.5">IMEI 1</th>
                    <th className="py-2.5 px-2.5 text-right">COSTO BASE S/</th>
                    <th className="py-2.5 px-2.5 text-right">PRECIO VENTA S/</th>
                    <th className="py-2.5 px-2.5">DIAGNÓSTICO</th>
                    <th className="py-2.5 px-3 text-center">ACCIÓN</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EAF5F7] dark:divide-[#1d293d]/80 text-xs">
                  {filteredStagedItems.length === 0 ? (
                    <tr>
                      <td
                        colSpan={13}
                        className="py-10 text-center text-xs text-[#6B7A99] dark:text-slate-400"
                      >
                        Aún no hay unidades añadidas al despacho. Configura los datos arriba y añade productos desde las pestañas superiores.
                      </td>
                    </tr>
                  ) : (
                    filteredStagedItems.map((item) => {
                      const missingDoc = item.isValid && !item.documentoOc.trim();
                      return (
                        <tr
                          key={item.id}
                          className={`transition-colors ${
                            !item.isValid
                              ? 'bg-rose-50/50 dark:bg-rose-950/20'
                              : 'hover:bg-[#F5FBFC] dark:hover:bg-[#0f192d]'
                          }`}
                        >
                          {/* ESTADO STOCK */}
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            {item.isValid ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-500/30">
                                <CheckCircle2 className="w-3 h-3" />
                                Disponible
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-50 dark:bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-500/30">
                                <XCircle className="w-3 h-3" />
                                Error
                              </span>
                            )}
                          </td>

                          {/* FECHA (solo lectura) */}
                          <td className="py-2.5 px-2.5 whitespace-nowrap font-mono text-[11px] font-semibold text-[#3B4C6B] dark:text-slate-300">
                            {item.fechaSalida}
                          </td>

                          {/* DOC / N° OC (solo lectura) */}
                          <td className="py-2.5 px-2.5 whitespace-nowrap">
                            {missingDoc ? (
                              <span className="text-[11px] font-bold text-rose-600 dark:text-rose-400">
                                Sin N° OC
                              </span>
                            ) : (
                              <span className="font-mono text-[11px] font-extrabold text-[#1B2149] dark:text-white">
                                {item.documentoOc || '-'}
                              </span>
                            )}
                          </td>

                          {/* PLATAFORMA (solo lectura) */}
                          <td className="py-2.5 px-2.5 whitespace-nowrap text-[11px] font-semibold text-[#3B4C6B] dark:text-slate-300">
                            {item.plataformaVenta || '-'}
                          </td>

                          {/* TIPO / EMPRESA (solo lectura) */}
                          <td className="py-2.5 px-2.5 whitespace-nowrap">
                            <div className="text-[11px] font-bold text-[#199B98] dark:text-teal-400 leading-tight">
                              {item.tipoVenta}
                            </div>
                            <div className="text-[10px] font-medium text-[#6B7A99] dark:text-slate-400 leading-tight">
                              {item.empresaFacturacion}
                            </div>
                          </td>

                          {/* SKU */}
                          <td className="py-2.5 px-2.5 whitespace-nowrap font-mono font-extrabold text-[#1B2149] dark:text-white">
                            {item.sku}
                          </td>

                          {/* PRODUCTO / MODELO */}
                          <td className="py-2.5 px-2.5 max-w-[200px]">
                            <div
                              className="font-semibold text-[#1B2149] dark:text-slate-200 truncate"
                              title={item.producto}
                            >
                              {item.producto}
                            </div>
                            {(item.cliente || item.observaciones) && (
                              <div className="text-[10px] text-[#6B7A99] dark:text-slate-400 truncate">
                                {[item.cliente, item.observaciones].filter(Boolean).join(' · ')}
                              </div>
                            )}
                          </td>

                          {/* SERIE */}
                          <td className="py-2.5 px-2.5 whitespace-nowrap font-mono text-[11px] text-[#3B4C6B] dark:text-slate-300">
                            {item.serie || '-'}
                          </td>

                          {/* IMEI 1 */}
                          <td className="py-2.5 px-2.5 whitespace-nowrap font-mono text-[11px] text-[#3B4C6B] dark:text-slate-300">
                            {item.imei1 || '-'}
                          </td>

                          {/* COSTO BASE */}
                          <td className="py-2.5 px-2.5 whitespace-nowrap text-right font-mono text-[#5B6B8A] dark:text-slate-400">
                            S/ {(Number(item.precioCompra) || 0).toFixed(2)}
                          </td>

                          {/* PRECIO VENTA (solo lectura) */}
                          <td className="py-2.5 px-2.5 whitespace-nowrap text-right font-mono text-xs font-extrabold text-rose-600 dark:text-rose-400">
                            S/ {(Number(item.precioVenta) || 0).toFixed(2)}
                          </td>

                          {/* DIAGNÓSTICO */}
                          <td className="py-2.5 px-2.5 whitespace-nowrap">
                            {item.isValid ? (
                              missingDoc ? (
                                <span className="text-[11px] font-bold text-amber-600 dark:text-amber-400">
                                  Falta N° OC
                                </span>
                              ) : (
                                <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                                  Listo para descontar
                                </span>
                              )
                            ) : (
                              <span className="text-[11px] font-semibold text-rose-600 dark:text-rose-400">
                                {item.errorMessage || 'No disponible'}
                              </span>
                            )}
                          </td>

                          {/* ACCIÓN */}
                          <td className="py-2.5 px-3 text-center whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => handleRemoveStagedRow(item.id)}
                              className="p-1.5 text-[#8A99B5] hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/15 rounded-lg transition-colors"
                              title="Quitar fila"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Footer Totals & Submit */}
        <div className="px-5 py-3.5 bg-[#EDF9FA] dark:bg-[#0d1527] border-t border-[#D4ECEF] dark:border-[#1d293d] flex flex-col sm:flex-row items-center justify-between gap-3 shrink-0">
          <div className="flex items-center flex-wrap gap-4 text-xs">
            <div>
              <span className="text-[#6B7A99] dark:text-slate-400 font-semibold">Unidades: </span>
              <strong className="text-[#1B2149] dark:text-white font-extrabold">
                {stats.validCount}
              </strong>
            </div>
            <div>
              <span className="text-[#6B7A99] dark:text-slate-400 font-semibold">Total Venta: </span>
              <strong className="text-rose-600 dark:text-rose-400 font-mono font-extrabold">
                S/ {stats.totalVenta.toFixed(2)}
              </strong>
            </div>
            <div>
              <span className="text-[#6B7A99] dark:text-slate-400 font-semibold">Costo Total: </span>
              <strong className="text-[#1B2149] dark:text-slate-200 font-mono font-bold">
                S/ {stats.totalCosto.toFixed(2)}
              </strong>
            </div>
            <div>
              <span className="text-[#6B7A99] dark:text-slate-400 font-semibold">Utilidad: </span>
              <strong
                className={`font-mono font-extrabold ${
                  stats.utilidad >= 0
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                S/ {stats.utilidad.toFixed(2)}
              </strong>
            </div>
          </div>

          <div className="flex items-center gap-2.5 w-full sm:w-auto justify-end">
            <button
              type="button"
              onClick={onClose}
              disabled={isProcessing}
              className="px-4 py-2 rounded-xl bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-[#3B4C6B] dark:text-slate-200 border border-[#CFE7EA] dark:border-slate-700 text-xs font-bold transition-colors"
            >
              Cancelar
            </button>

            <button
              type="button"
              disabled={isProcessing || stats.validCount === 0}
              onClick={handleCommitBulk}
              className="inline-flex items-center justify-center gap-2 px-5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-45 disabled:cursor-not-allowed text-white text-xs font-extrabold shadow-sm transition-colors"
            >
              {isProcessing ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  Despachando ({progressPercent}%)...
                </>
              ) : (
                <>
                  <ArrowUpCircle className="w-4 h-4" />
                  Despachar {stats.validCount} Unidad(es)
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
