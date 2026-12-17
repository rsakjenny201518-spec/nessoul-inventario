import React, { useState, useMemo, useRef } from 'react';
import * as XLSX from 'xlsx';
import { useInventory } from '../context/InventoryContext';
import {
  IngresoItem,
  SKUItem,
  EmpresaFacturacion,
  TipoEmision,
  TipoControlSerieImei,
  EstadoListaBlanca,
} from '../types';
import { detectTipoControl, cleanSerialCode } from '../utils/serieImeiValidation';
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
  ArrowDownCircle,
  Info,
  Sliders,
  Check,
  X,
} from 'lucide-react';

interface BulkIngresosModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (count: number) => void;
}

interface ParsedIngresoRow {
  id: string;
  sku: string;
  producto: string;
  categoria: string;
  marca: string;
  proveedor: string;
  emision: TipoEmision;
  empresaFacturado: EmpresaFacturacion | '';
  cantidad: number;
  precioCompra: number;
  serie: string;
  imei1: string;
  imei2: string;
  tipoControl: TipoControlSerieImei;
  estadoListaBlanca?: EstadoListaBlanca;
  observaciones?: string;
  isValid: boolean;
  statusType: 'VALID' | 'WARNING' | 'ERROR';
  messages: string[];
}

export const BulkIngresosModal: React.FC<BulkIngresosModalProps> = ({
  isOpen,
  onClose,
  onSuccess,
}) => {
  const {
    skus,
    proveedores,
    categorias,
    marcas,
    ingresos,
    salidas,
    devoluciones,
    addBulkIngresos,
    validateIngresoRealTime,
  } = useInventory();

  // Active Tab: FILE (Excel/CSV), PASTE (Clipboard table), SCANNER (Rapid continuous barcode scan)
  const [activeTab, setActiveTab] = useState<'FILE' | 'PASTE' | 'SCANNER'>('FILE');

  // Global Defaults configured by user
  const [defaultFecha, setDefaultFecha] = useState<string>(
    new Date().toISOString().split('T')[0]
  );
  const [defaultProveedor, setDefaultProveedor] = useState<string>('');
  const [defaultEmision, setDefaultEmision] = useState<TipoEmision>('FACTURADO');
  const [defaultEmpresa, setDefaultEmpresa] = useState<EmpresaFacturacion>('CORPORACION M&P');
  const [defaultListaBlanca, setDefaultListaBlanca] = useState<EstadoListaBlanca>('REGISTRADO');
  const [defaultPrecioCompra, setDefaultPrecioCompra] = useState<number>(0);
  const [applyDefaultsToEmpty, setApplyDefaultsToEmpty] = useState<boolean>(true);

  // Parsed Items in staging table
  const [rows, setRows] = useState<ParsedIngresoRow[]>([]);
  const [filterView, setFilterView] = useState<'ALL' | 'VALID' | 'ERROR'>('ALL');
  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  const [progressPercent, setProgressPercent] = useState<number>(0);
  const [processError, setProcessError] = useState<string | null>(null);

  // Paste Text state
  const [pasteContent, setPasteContent] = useState<string>('');

  // Scanner state
  const [scannerSku, setScannerSku] = useState<string>('');
  const [scannerInput, setScannerInput] = useState<string>('');
  const [scannerHistory, setScannerHistory] = useState<string[]>([]);
  const scannerInputRef = useRef<HTMLInputElement>(null);

  const handleDefaultProveedorChange = (val: string) => {
    const cleanVal = (val || '').trim();
    const match = proveedores.find(
      (p) =>
        (p?.empresa || '').toLowerCase() === cleanVal.toLowerCase() ||
        `${p?.empresa || ''} (RUC: ${p?.rucDni || ''})`.toLowerCase() === cleanVal.toLowerCase() ||
        `${p?.empresa || ''} - RUC: ${p?.rucDni || ''}`.toLowerCase() === cleanVal.toLowerCase() ||
        (p?.rucDni && p.rucDni === cleanVal)
    );
    if (match) {
      setDefaultProveedor(match.empresa);
    } else {
      setDefaultProveedor(val);
    }
  };

  // SKU fast lookup map (UPPERCASE)
  const skuLookupMap = new Map<string, SKUItem>(skus.map((s) => [s.sku.trim().toUpperCase(), s]));

  // Existing series and IMEIs in current DB
  const existingSeriesSet = new Set(
    ingresos
      .filter((i) => i.serie && i.serie.trim())
      .map((i) => cleanSerialCode(i.serie))
  );
  const existingImeisSet = new Set(
    ingresos
      .flatMap((i) => [i.imei1, i.imei2])
      .filter(Boolean)
      .map((val) => cleanSerialCode(val!))
  );

  // Validate and Normalize an array of raw objects
  const processAndValidateBatch = (rawRows: Record<string, any>[]) => {
    const seenSeriesInBatch = new Set<string>();
    const seenImeisInBatch = new Set<string>();

    const validated: ParsedIngresoRow[] = rawRows.map((raw, index) => {
      const messages: string[] = [];
      let statusType: 'VALID' | 'WARNING' | 'ERROR' = 'VALID';

      const skuRaw = String(
        raw.SKU || raw.sku || raw.Codigo || raw.codigo || raw.CODIGO || ''
      ).trim().toUpperCase();

      const matchedSku = skuLookupMap.get(skuRaw);

      const prodRaw = String(
        raw.PRODUCTO || raw.producto || raw.Producto || raw.MODELO || raw.modelo || (matchedSku ? matchedSku.producto : '')
      ).trim();

      const catRaw = String(
        raw.CATEGORIA || raw.categoria || raw.Categoria || (matchedSku ? matchedSku.categoria : 'GENERAL')
      ).trim().toUpperCase();

      const marcaRaw = String(
        raw.MARCA || raw.marca || raw.Marca || (matchedSku ? matchedSku.marca : 'GENÉRICO')
      ).trim().toUpperCase();

      const provRaw = String(
        raw.PROVEEDOR || raw.proveedor || raw.Proveedor || (applyDefaultsToEmpty ? defaultProveedor : '')
      ).trim().toUpperCase();

      const emisionRaw = (raw.EMISION || raw.emision || defaultEmision) as TipoEmision;
      const empresaRaw = (raw.EMPRESA || raw.empresa || raw.EMPRESA_FACTURADA || defaultEmpresa) as EmpresaFacturacion;

      const precioCompraRaw = Number(
        raw.PRECIO_COMPRA || raw.precio_compra || raw.PRECIO || raw.precio || raw.COSTO || raw.costo || (applyDefaultsToEmpty ? defaultPrecioCompra : 0)
      ) || 0;

      const serieRaw = cleanSerialCode(
        String(raw.SERIE || raw.serie || raw.Serie || raw.SERIAL || raw.serial || '')
      );

      const imei1Raw = cleanSerialCode(
        String(raw.IMEI1 || raw.imei1 || raw.IMEI || raw.imei || raw.Imei || '')
      );

      const imei2Raw = cleanSerialCode(
        String(raw.IMEI2 || raw.imei2 || raw.Imei2 || '')
      );

      const obsRaw = String(
        raw.OBSERVACIONES || raw.observaciones || raw.NOTAS || raw.notas || ''
      ).trim();

      const listaBlancaRaw = (raw.LISTA_BLANCA || raw.lista_blanca || defaultListaBlanca) as EstadoListaBlanca;

      // 1. Mandatory SKU Check
      if (!skuRaw) {
        messages.push('Falta SKU.');
        statusType = 'ERROR';
      } else if (!matchedSku) {
        messages.push('SKU no existía: se creará automáticamente en el catálogo.');
        if ((statusType as string) !== 'ERROR') statusType = 'WARNING';
      }

      // 2. Control type detection
      const tipoControl = detectTipoControl(matchedSku, catRaw, prodRaw);

      // 3. Serial / IMEI checks
      if (tipoControl === 'SOLO_SERIE' && !serieRaw) {
        messages.push('Este producto requiere SERIE.');
        statusType = 'ERROR';
      } else if (tipoControl === 'IMEI_SERIE') {
        if (!serieRaw && !imei1Raw) {
          messages.push('Smartphone requiere al menos SERIE o IMEI 1.');
          statusType = 'ERROR';
        }
      }

      // Check Duplicates within the uploaded batch (ONLY for SOLO_SERIE. For IMEI_SERIE, serie is model barcode and is repeatable)
      if (serieRaw && tipoControl === 'SOLO_SERIE') {
        if (seenSeriesInBatch.has(serieRaw)) {
          messages.push(`Serie duplicada dentro del archivo/lote: ${serieRaw}`);
          statusType = 'ERROR';
        } else {
          seenSeriesInBatch.add(serieRaw);
        }

        // Check Duplicates in existing DB
        if (existingSeriesSet.has(serieRaw)) {
          // Double check if it's currently available in stock
          const existingIng = ingresos.find((i) => i.serie && cleanSerialCode(i.serie) === serieRaw);
          if (existingIng) {
            messages.push(`Serie ya registrada en el sistema (Ingreso #${existingIng.id}).`);
            statusType = 'ERROR';
          }
        }
      }

      if (imei1Raw) {
        if (seenImeisInBatch.has(imei1Raw)) {
          messages.push(`IMEI 1 duplicado en el archivo: ${imei1Raw}`);
          statusType = 'ERROR';
        } else {
          seenImeisInBatch.add(imei1Raw);
        }

        if (existingImeisSet.has(imei1Raw)) {
          messages.push(`IMEI 1 ya existe registrado en la base de datos (${imei1Raw}).`);
          statusType = 'ERROR';
        }
      }

      if (imei2Raw) {
        if (seenImeisInBatch.has(imei2Raw)) {
          messages.push(`IMEI 2 duplicado en el archivo: ${imei2Raw}`);
          statusType = 'ERROR';
        } else {
          seenImeisInBatch.add(imei2Raw);
        }

        if (existingImeisSet.has(imei2Raw)) {
          messages.push(`IMEI 2 ya existe registrado en la base de datos (${imei2Raw}).`);
          statusType = 'ERROR';
        }
      }

      const catNorm = (catRaw || '')
        .trim()
        .toUpperCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');
      const isCelularCat = catNorm === 'CELULARES' || catNorm === 'CELULAR';

      return {
        id: `row-${Date.now()}-${index}`,
        sku: skuRaw,
        producto: prodRaw || skuRaw,
        categoria: catRaw || 'GENERAL',
        marca: marcaRaw || 'GENÉRICO',
        proveedor: provRaw || defaultProveedor.trim().toUpperCase(),
        emision: emisionRaw,
        empresaFacturado: emisionRaw === 'FACTURADO' ? empresaRaw : '',
        cantidad: 1,
        precioCompra: precioCompraRaw,
        serie: serieRaw,
        imei1: imei1Raw,
        imei2: imei2Raw,
        tipoControl,
        estadoListaBlanca: isCelularCat ? listaBlancaRaw : undefined,
        observaciones: obsRaw,
        isValid: statusType !== 'ERROR',
        statusType,
        messages,
      };
    });

    setRows((prev) => [...prev, ...validated]);
  };

  // 1. File Upload Handler (Excel/CSV)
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

        if (data && data.length > 0) {
          processAndValidateBatch(data);
        } else {
          setProcessError('El archivo seleccionado no contiene filas o datos válidos.');
        }
      } catch (err: any) {
        console.error('Error reading excel file:', err);
        setProcessError(`Error al leer archivo: ${err.message || 'Formato no soportado'}`);
      }
    };
    reader.readAsBinaryString(file);
    e.target.value = '';
  };

  // 2. Parse Pasted Content (Tab / Comma separated)
  const handleParsePaste = () => {
    if (!pasteContent.trim()) return;

    const lines = pasteContent
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);

    if (lines.length === 0) return;

    // Detect delimiter: tab or comma or semicolon
    const firstLine = lines[0];
    const isTab = firstLine.includes('\t');
    const isSemicolon = !isTab && firstLine.includes(';');
    const delim = isTab ? '\t' : isSemicolon ? ';' : ',';

    // Check if line 0 is a header row
    const potentialHeaders = firstLine.split(delim).map((h) => h.trim().toUpperCase());
    const hasHeader = potentialHeaders.some((h) =>
      ['SKU', 'CODIGO', 'PRODUCTO', 'SERIE', 'IMEI', 'PRECIO'].includes(h)
    );

    const dataLines = hasHeader ? lines.slice(1) : lines;
    const headerCols = hasHeader
      ? potentialHeaders
      : ['SKU', 'SERIE', 'IMEI1', 'PRODUCTO', 'PRECIO_COMPRA'];

    const rawRows = dataLines.map((line) => {
      const parts = line.split(delim).map((p) => p.trim());
      const rowObj: Record<string, any> = {};
      headerCols.forEach((colName, idx) => {
        rowObj[colName] = parts[idx] !== undefined ? parts[idx] : '';
      });
      return rowObj;
    });

    processAndValidateBatch(rawRows);
    setPasteContent('');
  };

  // 3. Scanner Rapid Input Handler
  const handleScannerAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const val = scannerInput.trim();
    if (!val) return;

    if (!scannerSku) {
      setProcessError('Por favor selecciona o digita un SKU antes de escanear series/IMEIs.');
      return;
    }

    const cleanVal = cleanSerialCode(val);
    const matchedSku = skuLookupMap.get(scannerSku.trim().toUpperCase());
    const tipoControl = detectTipoControl(
      matchedSku,
      matchedSku?.categoria || 'GENERAL',
      matchedSku?.producto || scannerSku
    );

    const isImei = /^\d{14,16}$/.test(cleanVal);
    const newRowData: Record<string, any> = {
      SKU: scannerSku.trim().toUpperCase(),
      PRODUCTO: matchedSku?.producto || scannerSku,
      CATEGORIA: matchedSku?.categoria || 'GENERAL',
      MARCA: matchedSku?.marca || 'GENÉRICO',
      PROVEEDOR: defaultProveedor.trim().toUpperCase(),
      EMISION: defaultEmision,
      EMPRESA: defaultEmpresa,
      PRECIO_COMPRA: defaultPrecioCompra || (matchedSku ? matchedSku.precioPase : 0),
      SERIE: !isImei ? cleanVal : '',
      IMEI1: isImei ? cleanVal : '',
      LISTA_BLANCA: defaultListaBlanca,
      OBSERVACIONES: 'Ingreso rápido por lector de código',
    };

    processAndValidateBatch([newRowData]);
    setScannerHistory((prev) => [cleanVal, ...prev.slice(0, 9)]);
    setScannerInput('');
    setProcessError(null);
    if (scannerInputRef.current) {
      scannerInputRef.current.focus();
    }
  };

  // Download Sample Template for Staff
  const handleDownloadTemplate = () => {
    const templateData = [
      {
        SKU: 'SAM-S24U-256',
        PRODUCTO: 'Samsung Galaxy S24 Ultra 256GB',
        CATEGORIA: 'SMARTPHONES',
        MARCA: 'SAMSUNG',
        PROVEEDOR: 'IMPORTACIONES GENERALES SAC',
        EMISION: 'FACTURADO',
        EMPRESA: 'CORPORACION M&P',
        PRECIO_COMPRA: 3850,
        SERIE: 'R5CW30A129K',
        IMEI1: '354892110293847',
        IMEI2: '354892110293848',
        LISTA_BLANCA: 'REGISTRADO',
        OBSERVACIONES: 'Lote importación oficial',
      },
      {
        SKU: 'IPHONE-15-128',
        PRODUCTO: 'Apple iPhone 15 128GB',
        CATEGORIA: 'SMARTPHONES',
        MARCA: 'APPLE',
        PROVEEDOR: 'IMPORTACIONES GENERALES SAC',
        EMISION: 'FACTURADO',
        EMPRESA: 'CORPORACION M&P',
        PRECIO_COMPRA: 3200,
        SERIE: 'F2LXK909P',
        IMEI1: '359182049182374',
        IMEI2: '',
        LISTA_BLANCA: 'REGISTRADO',
        OBSERVACIONES: '',
      },
      {
        SKU: 'LG-TV-55-OLED',
        PRODUCTO: 'LG OLED 55 Pulgadas 4K Smart',
        CATEGORIA: 'TELEVISORES',
        MARCA: 'LG',
        PROVEEDOR: 'DISTRIBUIDORA LG PERU',
        EMISION: 'FACTURADO',
        EMPRESA: 'NESSOUL',
        PRECIO_COMPRA: 2600,
        SERIE: '408MXAB1094',
        IMEI1: '',
        IMEI2: '',
        LISTA_BLANCA: '',
        OBSERVACIONES: '',
      },
    ];

    const ws = XLSX.utils.json_to_sheet(templateData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Plantilla_Ingresos');
    XLSX.writeFile(wb, 'Plantilla_Registro_Masivo_Ingresos_Nessoul.xlsx');
  };

  // Remove a single row
  const handleRemoveRow = (id: string) => {
    setRows((prev) => prev.filter((r) => r.id !== id));
  };

  // Clear all staged rows
  const handleClearAll = () => {
    setRows([]);
    setProcessError(null);
  };

  // Stats calculation
  const totalCount = rows.length;
  const validCount = rows.filter((r) => r.isValid).length;
  const errorCount = rows.filter((r) => !r.isValid).length;

  const displayedRows = useMemo(() => {
    if (filterView === 'VALID') return rows.filter((r) => r.isValid);
    if (filterView === 'ERROR') return rows.filter((r) => !r.isValid);
    return rows;
  }, [rows, filterView]);

  // Execute Bulk Commit
  const handleCommitBulk = async () => {
    const validRows = rows.filter((r) => r.isValid);
    if (validRows.length === 0) {
      setProcessError('No hay filas válidas para registrar.');
      return;
    }

    setIsProcessing(true);
    setProgressPercent(10);
    setProcessError(null);

    try {
      const itemsToIngreso: Omit<IngresoItem, 'id' | 'createdAt'>[] = validRows.map((r) => ({
        fechaIngreso: defaultFecha,
        sku: r.sku,
        producto: r.producto,
        categoria: r.categoria,
        marca: r.marca,
        proveedor: r.proveedor,
        emision: r.emision,
        empresaFacturado: r.empresaFacturado,
        cantidad: 1,
        precioCompra: r.precioCompra,
        serie: r.serie,
        imei1: r.imei1,
        imei2: r.imei2,
        tipoControl: r.tipoControl,
        estadoListaBlanca: r.estadoListaBlanca,
        observaciones: r.observaciones || 'Ingreso registrado vía Registro Masivo',
      }));

      setProgressPercent(40);
      const result = await addBulkIngresos(itemsToIngreso);
      setProgressPercent(100);

      if (result.errors && result.errors.length > 0) {
        setProcessError(`Completado con observaciones: ${result.errors.join(' | ')}`);
      }

      onSuccess(result.successCount);
      onClose();
    } catch (err: any) {
      console.error('Error committing bulk ingresos:', err);
      setProcessError(`Error al registrar lote: ${err.message || 'Error inesperado'}`);
    } finally {
      setIsProcessing(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/80 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="bg-[#0b1324] border border-[#1d293d] rounded-2xl w-full max-w-6xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 bg-[#0d1527] border-b border-[#1d293d] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-emerald-500/10 text-emerald-400 rounded-xl border border-emerald-500/20">
              <ArrowDownCircle className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-bold text-white flex items-center gap-2">
                Registro Masivo de Ingresos
                <span className="text-[10px] bg-emerald-500/20 text-emerald-300 px-2 py-0.5 rounded-full font-semibold border border-emerald-500/30">
                  Alta Eficiencia
                </span>
              </h2>
              <p className="text-xs text-slate-400">
                Importa decenas o cientos de productos por archivo Excel, copiado rápido o pistola de código de barras.
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-white hover:bg-slate-800 rounded-xl transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Middle Container */}
        <div className="flex-1 overflow-y-auto min-h-0 flex flex-col">
          {/* Global Configuration Bar / Defaults */}
          <div className="px-6 py-3 bg-[#090f1d] border-b border-[#1d293d]/80 text-xs shrink-0">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-slate-300 font-bold">
                <Sliders className="w-4 h-4 text-emerald-400" />
                <span>Valores Predeterminados para este Lote:</span>
              </div>
            <div className="flex flex-wrap items-center gap-3 text-slate-300">
              <label className="flex items-center gap-1.5">
                <span className="text-slate-400">Fecha:</span>
                <input
                  type="date"
                  value={defaultFecha}
                  onChange={(e) => setDefaultFecha(e.target.value)}
                  className="bg-[#0b1324] border border-slate-700 rounded-lg px-2 py-1 text-white text-xs outline-none focus:border-emerald-500"
                />
              </label>

              <label className="flex items-center gap-1.5">
                <span className="text-slate-400">Proveedor:</span>
                <input
                  type="text"
                  list="bulk-proveedores-datalist"
                  value={defaultProveedor}
                  onChange={(e) => handleDefaultProveedorChange(e.target.value)}
                  placeholder="Escribir proveedor..."
                  autoComplete="off"
                  className="bg-[#0b1324] border border-slate-700 rounded-lg px-2 py-1 text-white text-xs w-44 outline-none focus:border-emerald-500 uppercase placeholder:normal-case"
                />
                <datalist id="bulk-proveedores-datalist">
                  {proveedores.map((p) => (
                    <option key={p.id} value={p.empresa}>
                      {p.rucDni ? `RUC: ${p.rucDni}` : ''} {p.celular ? `• Cel: ${p.celular}` : ''}
                    </option>
                  ))}
                </datalist>
              </label>

              <label className="flex items-center gap-1.5">
                <span className="text-slate-400">Emisión:</span>
                <select
                  value={defaultEmision}
                  onChange={(e) => setDefaultEmision(e.target.value as TipoEmision)}
                  className="bg-[#0b1324] border border-slate-700 rounded-lg px-2 py-1 text-white text-xs outline-none focus:border-emerald-500"
                >
                  <option value="FACTURADO">FACTURADO</option>
                  <option value="LIBRE">LIBRE</option>
                </select>
              </label>

              {defaultEmision === 'FACTURADO' && (
                <label className="flex items-center gap-1.5">
                  <span className="text-slate-400">Empresa:</span>
                  <select
                    value={defaultEmpresa}
                    onChange={(e) => setDefaultEmpresa(e.target.value as EmpresaFacturacion)}
                    className="bg-[#0b1324] border border-slate-700 rounded-lg px-2 py-1 text-white text-xs outline-none focus:border-emerald-500"
                  >
                    <option value="CORPORACION M&P">CORPORACION M&P</option>
                    <option value="NESSOUL">NESSOUL</option>
                    <option value="NESSA SHOP">NESSA SHOP</option>
                    <option value="KANGSAN SHOP">KANGSAN SHOP</option>
                  </select>
                </label>
              )}

              <label className="flex items-center gap-1.5">
                <span className="text-slate-400">Costo Base S/:</span>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={defaultPrecioCompra || ''}
                  placeholder="0.00"
                  onChange={(e) => setDefaultPrecioCompra(Number(e.target.value))}
                  className="bg-[#0b1324] border border-slate-700 rounded-lg px-2 py-1 text-white text-xs w-20 outline-none focus:border-emerald-500"
                />
              </label>

              <label className="flex items-center gap-1.5 cursor-pointer ml-1">
                <input
                  type="checkbox"
                  checked={applyDefaultsToEmpty}
                  onChange={(e) => setApplyDefaultsToEmpty(e.target.checked)}
                  className="rounded text-emerald-500 focus:ring-0"
                />
                <span className="text-[11px] text-slate-300">Rellenar campos vacíos</span>
              </label>
            </div>
          </div>
        </div>

        {/* Tab Selector */}
        <div className="flex border-b border-[#1d293d] bg-[#0d1527] px-6 gap-2">
          <button
            onClick={() => setActiveTab('FILE')}
            className={`py-3 px-4 text-xs font-bold flex items-center gap-2 border-b-2 transition cursor-pointer ${
              activeTab === 'FILE'
                ? 'border-emerald-500 text-emerald-400 bg-emerald-500/5'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <FileSpreadsheet className="w-4 h-4" />
            Cargar Archivo Excel / CSV
          </button>

          <button
            onClick={() => setActiveTab('PASTE')}
            className={`py-3 px-4 text-xs font-bold flex items-center gap-2 border-b-2 transition cursor-pointer ${
              activeTab === 'PASTE'
                ? 'border-emerald-500 text-emerald-400 bg-emerald-500/5'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <ClipboardPaste className="w-4 h-4" />
            Copiar y Pegar de Excel
          </button>

          <button
            onClick={() => setActiveTab('SCANNER')}
            className={`py-3 px-4 text-xs font-bold flex items-center gap-2 border-b-2 transition cursor-pointer ${
              activeTab === 'SCANNER'
                ? 'border-emerald-500 text-emerald-400 bg-emerald-500/5'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Scan className="w-4 h-4" />
            Lector de Códigos / Pistola
          </button>
        </div>

        {/* Tab Body Input Areas */}
        <div className="p-6 bg-[#090f1d] border-b border-[#1d293d]">
          {activeTab === 'FILE' && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-center">
              <div className="md:col-span-2 border-2 border-dashed border-slate-700 hover:border-emerald-500/60 rounded-2xl p-6 text-center bg-[#0d1527]/60 transition">
                <Upload className="w-8 h-8 mx-auto text-emerald-400 mb-2 animate-bounce" />
                <p className="text-sm font-bold text-white mb-1">
                  Arrastra tu archivo Excel (.xlsx, .xls) o CSV aquí
                </p>
                <p className="text-xs text-slate-400 mb-3">
                  Soporta encabezados: SKU, PRODUCTO, SERIE, IMEI1, IMEI2, PRECIO_COMPRA, PROVEEDOR
                </p>
                <label className="inline-flex items-center gap-2 px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs rounded-xl shadow cursor-pointer transition">
                  <Upload className="w-4 h-4" />
                  Examinar Archivo...
                  <input
                    type="file"
                    accept=".xlsx,.xls,.csv"
                    onChange={handleFileUpload}
                    className="hidden"
                  />
                </label>
              </div>

              <div className="bg-[#0d1527] border border-[#1d293d] rounded-2xl p-5 flex flex-col justify-between h-full">
                <div>
                  <h4 className="text-xs font-bold text-white flex items-center gap-2 mb-2">
                    <Download className="w-4 h-4 text-emerald-400" />
                    Plantilla de Ejemplo
                  </h4>
                  <p className="text-[11px] text-slate-400 leading-relaxed mb-4">
                    Descarga nuestra plantilla oficial prediseñada para registrar modelos con series e IMEIs sin errores.
                  </p>
                </div>
                <button
                  onClick={handleDownloadTemplate}
                  className="w-full py-2.5 px-3 bg-[#131f37] hover:bg-[#1a2b4c] text-emerald-300 font-bold text-xs rounded-xl border border-emerald-500/30 flex items-center justify-center gap-2 transition cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  Descargar Plantilla Excel (.xlsx)
                </button>
              </div>
            </div>
          )}

          {activeTab === 'PASTE' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs text-slate-300 font-medium">
                  Copia filas desde Excel o Google Sheets (Ctrl+C) y pégalas aquí (Ctrl+V):
                </span>
                <span className="text-[11px] text-slate-400">
                  Separado por tabulaciones o comas
                </span>
              </div>
              <textarea
                rows={4}
                value={pasteContent}
                onChange={(e) => setPasteContent(e.target.value)}
                placeholder="SKU	SERIE	IMEI1	PRECIO_COMPRA&#10;SAM-S24U-256	R5CW30A129K	354892110293847	3850&#10;IPHONE-15-128	F2LXK909P	359182049182374	3200"
                className="w-full p-3 bg-[#0b1324] border border-slate-700 rounded-xl text-xs font-mono text-white placeholder-slate-500 outline-none focus:border-emerald-500"
              />
              <div className="flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setPasteContent('')}
                  className="px-3 py-1.5 text-xs text-slate-400 hover:text-white cursor-pointer"
                >
                  Limpiar Texto
                </button>
                <button
                  type="button"
                  onClick={handleParsePaste}
                  disabled={!pasteContent.trim()}
                  className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white font-bold text-xs rounded-xl shadow flex items-center gap-2 transition cursor-pointer"
                >
                  <ClipboardPaste className="w-4 h-4" />
                  Procesar Filas Pegadas
                </button>
              </div>
            </div>
          )}

          {activeTab === 'SCANNER' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-300 mb-1">
                    1. SELECCIONAR SKU OBJETIVO:
                  </label>
                  <input
                    type="text"
                    list="scanner-skus-list"
                    value={scannerSku}
                    onChange={(e) => setScannerSku(e.target.value.toUpperCase())}
                    placeholder="Ej. SAM-S24U-256"
                    className="w-full px-3 py-2 bg-[#0b1324] border border-slate-700 rounded-xl text-xs font-bold text-white focus:border-emerald-500 outline-none"
                  />
                  <datalist id="scanner-skus-list">
                    {skus.map((s) => (
                      <option key={s.id} value={s.sku}>
                        {s.producto}
                      </option>
                    ))}
                  </datalist>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-emerald-400 mb-1 flex items-center gap-1.5">
                    <Scan className="w-4 h-4" />
                    2. ESCANEAR CÓDIGO DE BARRA / IMEI / SERIE (DISPARE CON LA PISTOLA):
                  </label>
                  <form onSubmit={handleScannerAdd} className="flex gap-2">
                    <input
                      ref={scannerInputRef}
                      type="text"
                      autoFocus
                      value={scannerInput}
                      onChange={(e) => setScannerInput(e.target.value)}
                      placeholder="Dispare o digite Serie/IMEI y presione Enter..."
                      className="flex-1 px-3 py-2 bg-[#0b1324] border-2 border-emerald-500/60 rounded-xl text-xs font-bold text-white placeholder-slate-500 focus:ring-2 focus:ring-emerald-400 outline-none"
                    />
                    <button
                      type="submit"
                      disabled={!scannerInput.trim()}
                      className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white font-bold text-xs rounded-xl shadow cursor-pointer transition"
                    >
                      Añadir
                    </button>
                  </form>
                </div>
              </div>

              {scannerHistory.length > 0 && (
                <div className="flex items-center gap-2 overflow-x-auto text-[11px] text-slate-400 pt-1">
                  <span className="font-semibold text-slate-300">Últimos escaneados:</span>
                  {scannerHistory.map((code, idx) => (
                    <span
                      key={idx}
                      className="px-2 py-0.5 bg-slate-800 text-slate-200 rounded border border-slate-700 font-mono"
                    >
                      {code}
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Global Error Notice if any */}
        {processError && (
          <div className="px-6 py-2.5 bg-rose-500/15 border-b border-rose-500/30 text-rose-300 text-xs flex items-center justify-between">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
              <span>{processError}</span>
            </div>
            <button
              onClick={() => setProcessError(null)}
              className="text-rose-400 hover:text-white font-bold text-xs"
            >
              ✕
            </button>
          </div>
        )}

        {/* Staging Summary & Filters Bar */}
        <div className="px-6 py-3 bg-[#0d1527] border-y border-[#1d293d] flex flex-wrap items-center justify-between gap-4 sticky top-0 z-10 shadow-sm shrink-0">
          <div className="flex items-center gap-3">
            <span className="text-xs font-bold text-white flex items-center gap-2">
              <FileSpreadsheet className="w-4 h-4 text-emerald-400" />
              Productos en Espera ({totalCount})
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setFilterView('ALL')}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition cursor-pointer ${
                  filterView === 'ALL'
                    ? 'bg-slate-700 text-white'
                    : 'text-slate-400 hover:bg-slate-800'
                }`}
              >
                Todos ({totalCount})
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
                Válidos ({validCount})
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

          {totalCount > 0 && (
            <button
              onClick={handleClearAll}
              className="text-xs text-slate-400 hover:text-rose-400 flex items-center gap-1 cursor-pointer transition"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Limpiar Todo el Lote
            </button>
          )}
        </div>

        {/* Staging Data Table - Guaranteed min-h-[280px] to ensure rows are always visible */}
        <div className="min-h-[280px] max-h-[500px] flex-1 overflow-y-auto overflow-x-auto bg-[#080d1a]">
          {displayedRows.length === 0 ? (
            <div className="py-20 text-center text-slate-500 text-xs">
              <FileSpreadsheet className="w-12 h-12 mx-auto text-slate-600 mb-2 opacity-50" />
              No hay productos cargados en esta vista.
              <br />
              Sube un archivo Excel, pega filas de tu hoja de cálculo o escanea con pistola.
            </div>
          ) : (
            <table className="w-full min-w-[720px] text-left text-xs text-slate-300">
              <thead className="bg-[#0b1324] text-[11px] uppercase tracking-wider text-slate-400 font-bold sticky top-0 border-b border-[#1d293d] z-10 shadow-sm">
                <tr>
                  <th className="py-2.5 px-3">Estado</th>
                  <th className="py-2.5 px-3">SKU</th>
                  <th className="py-2.5 px-3">Producto / Modelo</th>
                  <th className="py-2.5 px-3">Serie</th>
                  <th className="py-2.5 px-3">IMEI 1 / IMEI 2</th>
                  <th className="py-2.5 px-3">Proveedor</th>
                  <th className="py-2.5 px-3">Costo S/</th>
                  <th className="py-2.5 px-3">Observaciones / Alerta</th>
                  <th className="py-2.5 px-3 text-center">Acción</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 font-medium">
                {displayedRows.map((r, idx) => (
                  <tr
                    key={r.id}
                    className={`hover:bg-slate-800/40 transition ${
                      !r.isValid ? 'bg-rose-950/20' : ''
                    }`}
                  >
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      {r.statusType === 'VALID' && (
                        <span className="inline-flex items-center gap-1 text-[10px] bg-emerald-500/20 text-emerald-300 px-2 py-0.5 rounded-full border border-emerald-500/30 font-bold">
                          <Check className="w-3 h-3 text-emerald-400" /> Listo
                        </span>
                      )}
                      {r.statusType === 'WARNING' && (
                        <span className="inline-flex items-center gap-1 text-[10px] bg-amber-500/20 text-amber-300 px-2 py-0.5 rounded-full border border-amber-500/30 font-bold">
                          <Info className="w-3 h-3 text-amber-400" /> Nuevo SKU
                        </span>
                      )}
                      {r.statusType === 'ERROR' && (
                        <span className="inline-flex items-center gap-1 text-[10px] bg-rose-500/20 text-rose-300 px-2 py-0.5 rounded-full border border-rose-500/30 font-bold">
                          <X className="w-3 h-3 text-rose-400" /> Error
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 font-mono font-bold text-white">
                      {r.sku || '-'}
                    </td>
                    <td className="py-2.5 px-3 max-w-[200px] truncate text-slate-200">
                      {r.producto || '-'}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-slate-300">
                      {r.serie || '-'}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-slate-300">
                      {r.imei1 ? r.imei1 : '-'}
                      {r.imei2 ? ` / ${r.imei2}` : ''}
                    </td>
                    <td className="py-2.5 px-3 text-slate-300 truncate max-w-[140px]">
                      {r.proveedor || '-'}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-emerald-400 font-bold">
                      S/ {r.precioCompra.toFixed(2)}
                    </td>
                    <td className="py-2.5 px-3 text-[11px]">
                      {r.messages.length > 0 ? (
                        <span
                          className={`${
                            !r.isValid ? 'text-rose-400 font-semibold' : 'text-amber-400'
                          }`}
                        >
                          {r.messages.join(' • ')}
                        </span>
                      ) : (
                        <span className="text-slate-500">-</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-center">
                      <button
                        onClick={() => handleRemoveRow(r.id)}
                        className="text-slate-500 hover:text-rose-400 transition cursor-pointer p-1"
                        title="Eliminar de la lista"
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

      {/* Footer with progress bar & Execution Buttons */}
      <div className="px-6 py-4 bg-[#0d1527] border-t border-[#1d293d] flex flex-col sm:flex-row items-center justify-between gap-4 shrink-0">
          <div className="text-xs text-slate-400 flex items-center gap-3">
            <span>
              Total: <strong className="text-white">{totalCount}</strong>
            </span>
            <span>•</span>
            <span className="text-emerald-400">
              Válidos para guardar: <strong>{validCount}</strong>
            </span>
            {errorCount > 0 && (
              <>
                <span>•</span>
                <span className="text-rose-400">
                  Ignorados por error: <strong>{errorCount}</strong>
                </span>
              </>
            )}
          </div>

          <div className="flex items-center gap-3 w-full sm:w-auto justify-end">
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
              disabled={isProcessing || validCount === 0}
              className="px-6 py-2.5 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white font-bold text-xs rounded-xl shadow-lg flex items-center gap-2 transition cursor-pointer"
            >
              {isProcessing ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  Procesando {validCount} productos...
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-4 h-4" />
                  Registrar {validCount} Productos Válidos
                </>
              )}
            </button>
          </div>
        </div>

        {/* Processing Progress Bar */}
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
