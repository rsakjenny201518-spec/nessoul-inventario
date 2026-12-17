import * as XLSX from 'xlsx';
import {
  AbonoVentaDirecta,
  EstadoPagoDirecta,
  MetodoPagoVentaDirecta,
  VentaDirectaItem,
} from '../types';

export const METODOS_PAGO_VENTA_DIRECTA: MetodoPagoVentaDirecta[] = [
  'YAPE',
  'PLIN',
  'TRANSFERENCIA',
  'EFECTIVO',
  'TARJETA',
  'OTRO',
];

export const roundCurrency = (value: number): number => {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.round((num + Number.EPSILON) * 100) / 100;
};

export const formatMoney = (value: number): string => {
  const safe = roundCurrency(value);
  return `S/ ${safe.toLocaleString('es-PE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
};

export const getLocalDateTimeInputValue = (date: Date = new Date()): string => {
  const pad = (n: number) => String(n).padStart(2, '0');
  const y = date.getFullYear();
  const m = pad(date.getMonth() + 1);
  const d = pad(date.getDate());
  const hh = pad(date.getHours());
  const mm = pad(date.getMinutes());
  return `${y}-${m}-${d}T${hh}:${mm}`;
};

export const formatFechaHoraAbono = (fechaHora?: string | null): string => {
  if (!fechaHora) return 'Sin abonos';
  const parsed = new Date(fechaHora);
  if (Number.isNaN(parsed.getTime())) {
    return fechaHora;
  }
  return parsed.toLocaleString('es-PE', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
};

export const getVentaCodigoDisplay = (venta: VentaDirectaItem): string => {
  if (venta.codigoVenta && venta.codigoVenta.trim()) return venta.codigoVenta.trim();
  if (venta.nroDocumento && venta.nroDocumento.trim() && venta.nroDocumento.trim().toUpperCase() !== 'SIN DOCUMENTO') {
    return venta.nroDocumento.trim();
  }
  const suffix = (venta.id || '').replace(/^vd-/i, '').slice(-6);
  return suffix ? `VD-${suffix}` : 'VD';
};

export interface MovimientoConSaldo {
  abono: AbonoVentaDirecta;
  numeroMovimiento: number;
  etiquetaMovimiento: string;
  acumulado: number;
  saldoRestante: number;
}

export interface VentaPaymentSummary {
  totalVenta: number;
  cantidad: number;
  precioUnitario: number;
  totalAbonado: number;
  saldoPendiente: number;
  porcentajePagado: number;
  estadoCalculado: EstadoPagoDirecta;
  fechaUltimoAbono: string | null;
  abonosOrdenados: AbonoVentaDirecta[];
  movimientosConSaldo: MovimientoConSaldo[];
  esHistoricoCanceladoSinDetalle: boolean;
}

const getSortTimestamp = (a: AbonoVentaDirecta): number => {
  const t1 = Date.parse(a.fechaHora || '');
  if (!Number.isNaN(t1)) return t1;
  const t2 = Date.parse(a.createdAt || '');
  if (!Number.isNaN(t2)) return t2;
  return 0;
};

/**
 * Computes authoritative payment summary for a direct sale from its independent
 * abono records, while preserving 100% backwards compatibility with historical
 * records created before partial-payment tracking was enabled.
 */
export const computeVentaPaymentSummary = (
  venta: VentaDirectaItem,
  abonosDeVenta: AbonoVentaDirecta[] = []
): VentaPaymentSummary => {
  const totalVenta = Math.max(0, roundCurrency(Number(venta.precioVenta) || 0));
  const cantidad = Math.max(1, Number(venta.cantidad) || 1);
  const precioUnitario =
    venta.precioUnitario !== undefined && Number.isFinite(Number(venta.precioUnitario)) && Number(venta.precioUnitario) > 0
      ? roundCurrency(Number(venta.precioUnitario))
      : roundCurrency(totalVenta / cantidad);

  const abonosOrdenados = [...abonosDeVenta].sort((a, b) => {
    const diff = getSortTimestamp(a) - getSortTimestamp(b);
    if (diff !== 0) return diff;
    return (a.createdAt || '').localeCompare(b.createdAt || '');
  });

  const legacyStatus = (venta.estadoPago || '').trim().toUpperCase();
  const isLegacyPaid =
    !venta.usaControlAbonos &&
    abonosOrdenados.length === 0 &&
    (legacyStatus === 'PAGADO' || legacyStatus === 'CANCELADO');

  let totalAbonado = 0;
  let fechaUltimoAbono: string | null = null;
  let esHistoricoCanceladoSinDetalle = false;

  if (abonosOrdenados.length > 0) {
    totalAbonado = roundCurrency(
      abonosOrdenados.reduce((sum, a) => sum + Math.max(0, Number(a.monto) || 0), 0)
    );
    const ultimo = abonosOrdenados[abonosOrdenados.length - 1];
    fechaUltimoAbono = ultimo?.fechaHora || ultimo?.createdAt || null;
  } else if (isLegacyPaid) {
    totalAbonado =
      venta.montoPagado !== undefined && Number.isFinite(Number(venta.montoPagado))
        ? roundCurrency(Number(venta.montoPagado))
        : totalVenta;
    fechaUltimoAbono = venta.fechaUltimoAbono || venta.fechaPedido || null;
    esHistoricoCanceladoSinDetalle = true;
  } else if (!venta.usaControlAbonos && venta.montoPagado !== undefined && Number(venta.montoPagado) > 0) {
    totalAbonado = roundCurrency(Number(venta.montoPagado));
    fechaUltimoAbono = venta.fechaUltimoAbono || venta.fechaPedido || null;
  } else {
    totalAbonado = 0;
    fechaUltimoAbono = null;
  }

  const saldoPendiente = Math.max(0, roundCurrency(totalVenta - totalAbonado));
  const porcentajePagado =
    totalVenta > 0
      ? Math.min(100, roundCurrency((totalAbonado / totalVenta) * 100))
      : totalAbonado > 0 || isLegacyPaid
      ? 100
      : 0;

  let estadoCalculado: EstadoPagoDirecta;
  if (isLegacyPaid && saldoPendiente <= 0.009) {
    estadoCalculado = 'CANCELADO';
  } else if (totalVenta > 0 && saldoPendiente <= 0.009) {
    estadoCalculado = 'CANCELADO';
  } else if (totalAbonado > 0.009 && saldoPendiente > 0.009) {
    estadoCalculado = 'PAGO PARCIAL';
  } else {
    estadoCalculado = 'PENDIENTE';
  }

  let running = 0;
  const movimientosConSaldo: MovimientoConSaldo[] = abonosOrdenados.map((abono, index) => {
    running = roundCurrency(running + Math.max(0, Number(abono.monto) || 0));
    const saldoRestante = Math.max(0, roundCurrency(totalVenta - running));
    const etiquetaMovimiento =
      abono.tipoMovimiento === 'ADELANTO_INICIAL' && index === 0
        ? 'Adelanto inicial'
        : `Abono #${index + 1}`;
    return {
      abono,
      numeroMovimiento: index + 1,
      etiquetaMovimiento,
      acumulado: running,
      saldoRestante,
    };
  });

  return {
    totalVenta,
    cantidad,
    precioUnitario,
    totalAbonado,
    saldoPendiente,
    porcentajePagado,
    estadoCalculado,
    fechaUltimoAbono,
    abonosOrdenados,
    movimientosConSaldo,
    esHistoricoCanceladoSinDetalle,
  };
};

const escapeHtml = (value: string | number | undefined | null): string => {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
};

export const buildClientReceiptHtml = (
  venta: VentaDirectaItem,
  summary: VentaPaymentSummary
): string => {
  const codigo = getVentaCodigoDisplay(venta);
  const fechaEmision = new Date().toLocaleString('es-PE', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
  const productoDesc = venta.producto
    ? `${venta.producto} — ${venta.modelo}`
    : venta.modelo;

  const badgeBg =
    summary.estadoCalculado === 'CANCELADO'
      ? '#DFF6F4'
      : summary.estadoCalculado === 'PAGO PARCIAL'
      ? '#FEF7D6'
      : '#FDECEF';
  const badgeColor =
    summary.estadoCalculado === 'CANCELADO'
      ? '#0E7874'
      : summary.estadoCalculado === 'PAGO PARCIAL'
      ? '#9A7000'
      : '#C22D4E';

  const rowsHtml =
    summary.movimientosConSaldo.length > 0
      ? summary.movimientosConSaldo
          .map(
            (m) => `
          <tr>
            <td style="text-align:center;">${m.numeroMovimiento}</td>
            <td><strong>${escapeHtml(m.etiquetaMovimiento)}</strong></td>
            <td>${escapeHtml(formatFechaHoraAbono(m.abono.fechaHora))}</td>
            <td>${escapeHtml(m.abono.metodoPago)}</td>
            <td style="font-family:monospace;">${escapeHtml(m.abono.nroOperacion || '-')}</td>
            <td style="text-align:right;font-weight:700;color:#0E7874;">${escapeHtml(formatMoney(m.abono.monto))}</td>
            <td style="text-align:right;font-weight:600;">${escapeHtml(formatMoney(m.saldoRestante))}</td>
            <td>${escapeHtml(m.abono.usuario || '-')}</td>
            <td>${escapeHtml(m.abono.observaciones || '-')}</td>
          </tr>`
          )
          .join('')
      : summary.esHistoricoCanceladoSinDetalle
      ? `
          <tr>
            <td style="text-align:center;">1</td>
            <td><strong>Pago completo (Registro histórico)</strong></td>
            <td>${escapeHtml(venta.fechaPedido)}</td>
            <td>${escapeHtml(venta.metodoPago || '-')}</td>
            <td>${escapeHtml(venta.nroDocumento || '-')}</td>
            <td style="text-align:right;font-weight:700;color:#0E7874;">${escapeHtml(formatMoney(summary.totalAbonado))}</td>
            <td style="text-align:right;font-weight:600;">S/ 0.00</td>
            <td>${escapeHtml(venta.vendedor || '-')}</td>
            <td>Cancelado previamente</td>
          </tr>`
      : `
          <tr>
            <td colspan="9" style="text-align:center;color:#64758B;padding:18px;">
              Aún no se han registrado abonos para esta venta.
            </td>
          </tr>`;

  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <title>Estado de Cuenta - ${escapeHtml(codigo)}</title>
  <style>
    * { box-sizing: border-box; }
    body {
      font-family: 'Segoe UI', system-ui, -apple-system, sans-serif;
      color: #1B2149;
      margin: 0;
      padding: 24px;
      background: #fff;
      font-size: 12px;
    }
    .header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      border-bottom: 2px solid #199B98;
      padding-bottom: 14px;
      margin-bottom: 18px;
    }
    .brand h1 { margin: 0; font-size: 20px; color: #199B98; letter-spacing: 0.5px; }
    .brand p { margin: 3px 0 0; color: #5B6B82; font-size: 11px; }
    .doc-box { text-align: right; }
    .doc-box .code { font-size: 15px; font-weight: 800; color: #1B2149; }
    .badge {
      display: inline-block;
      margin-top: 6px;
      padding: 4px 10px;
      border-radius: 999px;
      font-weight: 800;
      font-size: 11px;
      background: ${badgeBg};
      color: ${badgeColor};
    }
    .grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 14px;
      margin-bottom: 18px;
    }
    .card {
      border: 1px solid #DCECF0;
      border-radius: 10px;
      padding: 12px 14px;
      background: #F7FCFD;
    }
    .card h3 {
      margin: 0 0 8px;
      font-size: 11px;
      text-transform: uppercase;
      letter-spacing: 0.6px;
      color: #137F7C;
    }
    .row-kv { display: flex; justify-content: space-between; margin: 4px 0; gap: 10px; }
    .row-kv span:first-child { color: #5B6B82; }
    .row-kv span:last-child { font-weight: 700; text-align: right; }
    .kpis {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 10px;
      margin-bottom: 18px;
    }
    .kpi {
      border: 1px solid #DCECF0;
      border-radius: 10px;
      padding: 10px 12px;
      text-align: center;
    }
    .kpi .label { font-size: 10px; text-transform: uppercase; color: #64758B; font-weight: 700; }
    .kpi .val { font-size: 16px; font-weight: 800; margin-top: 4px; }
    h2.section-title {
      font-size: 13px;
      margin: 0 0 8px;
      color: #1B2149;
      text-transform: uppercase;
      letter-spacing: 0.4px;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      margin-bottom: 18px;
    }
    th, td {
      border: 1px solid #DCECF0;
      padding: 7px 8px;
      font-size: 11px;
      text-align: left;
    }
    th {
      background: #EFF9FA;
      color: #1B2149;
      font-weight: 700;
      text-transform: uppercase;
      font-size: 10px;
    }
    .footer {
      border-top: 1px solid #DCECF0;
      padding-top: 10px;
      display: flex;
      justify-content: space-between;
      color: #64758B;
      font-size: 10px;
    }
    @media print {
      body { padding: 0; }
      @page { margin: 14mm; }
    }
  </style>
</head>
<body>
  <div class="header">
    <div class="brand">
      <h1>${escapeHtml(venta.ventaEmpresa || 'NESSOUL')}</h1>
      <p>COMPROBANTE DE VENTA DIRECTA Y ESTADO DE ABONOS</p>
      <p>Emitido el: ${escapeHtml(fechaEmision)}</p>
    </div>
    <div class="doc-box">
      <div class="code">Venta: ${escapeHtml(codigo)}</div>
      <div style="color:#5B6B82;margin-top:2px;">${escapeHtml(venta.documento || 'VENTA DIRECTA')} ${venta.nroDocumento ? `• ${escapeHtml(venta.nroDocumento)}` : ''}</div>
      <span class="badge">${escapeHtml(summary.estadoCalculado)}</span>
    </div>
  </div>

  <div class="grid">
    <div class="card">
      <h3>Datos del Cliente</h3>
      <div class="row-kv"><span>Cliente:</span><span>${escapeHtml(venta.cliente)}</span></div>
      <div class="row-kv"><span>DNI / RUC:</span><span>${escapeHtml(venta.rucDni || '-')}</span></div>
      <div class="row-kv"><span>Celular:</span><span>${escapeHtml(venta.celularCliente || '-')}</span></div>
      <div class="row-kv"><span>Vendedor:</span><span>${escapeHtml(venta.vendedor || '-')}</span></div>
    </div>
    <div class="card">
      <h3>Detalle del Producto</h3>
      <div class="row-kv"><span>Fecha de Venta:</span><span>${escapeHtml(venta.fechaPedido)}</span></div>
      <div class="row-kv"><span>Producto / Modelo:</span><span>${escapeHtml(productoDesc)}</span></div>
      <div class="row-kv"><span>Cantidad x P. Unit:</span><span>${summary.cantidad} x ${escapeHtml(formatMoney(summary.precioUnitario))}</span></div>
      <div class="row-kv"><span>Serie / IMEI:</span><span>${escapeHtml(venta.serie || venta.imei1 || '-')}</span></div>
    </div>
  </div>

  <div class="kpis">
    <div class="kpi">
      <div class="label">Total de Venta</div>
      <div class="val" style="color:#1B2149;">${escapeHtml(formatMoney(summary.totalVenta))}</div>
    </div>
    <div class="kpi">
      <div class="label">Total Abonado</div>
      <div class="val" style="color:#0E7874;">${escapeHtml(formatMoney(summary.totalAbonado))}</div>
    </div>
    <div class="kpi">
      <div class="label">Saldo Pendiente</div>
      <div class="val" style="color:${summary.saldoPendiente > 0 ? '#C22D4E' : '#0E7874'};">${escapeHtml(formatMoney(summary.saldoPendiente))}</div>
    </div>
    <div class="kpi">
      <div class="label">Avance de Pago</div>
      <div class="val" style="color:#199B98;">${summary.porcentajePagado.toFixed(1)}%</div>
    </div>
  </div>

  ${
    Array.isArray(venta.itemsDetalle) && venta.itemsDetalle.length > 1
      ? `<h2 class="section-title">Detalle de Equipos del Bloque (${summary.cantidad} uds.)</h2>
  <table>
    <thead>
      <tr>
        <th style="text-align:center;">#</th>
        <th>Modelo / Producto</th>
        <th>Serie / IMEI</th>
        <th style="text-align:center;">Cant.</th>
        <th style="text-align:right;">P. Unitario</th>
        <th style="text-align:right;">Subtotal</th>
      </tr>
    </thead>
    <tbody>
      ${venta.itemsDetalle
        .map(
          (det, idx) => `
      <tr>
        <td style="text-align:center;">${idx + 1}</td>
        <td><strong>${escapeHtml(det.modelo || det.producto)}</strong></td>
        <td style="font-family:monospace;">${escapeHtml(
          [det.serie ? `S: ${det.serie}` : '', det.imei1 ? `IMEI: ${det.imei1}` : '']
            .filter(Boolean)
            .join(' | ') || '-'
        )}</td>
        <td style="text-align:center;">${det.cantidad}</td>
        <td style="text-align:right;">${escapeHtml(formatMoney(det.precioUnitario))}</td>
        <td style="text-align:right;font-weight:700;">${escapeHtml(formatMoney(det.subtotal))}</td>
      </tr>`
        )
        .join('')}
    </tbody>
  </table>`
      : ''
  }

  <h2 class="section-title">Historial Cronológico de Abonos</h2>
  <table>
    <thead>
      <tr>
        <th style="text-align:center;">#</th>
        <th>Movimiento</th>
        <th>Fecha y Hora</th>
        <th>Método</th>
        <th>N° Operación</th>
        <th style="text-align:right;">Monto Abonado</th>
        <th style="text-align:right;">Saldo Restante</th>
        <th>Registrado Por</th>
        <th>Observaciones</th>
      </tr>
    </thead>
    <tbody>
      ${rowsHtml}
    </tbody>
  </table>

  ${
    venta.observaciones
      ? `<div class="card" style="margin-bottom:14px;"><h3>Observaciones de la Venta</h3><div>${escapeHtml(venta.observaciones)}</div></div>`
      : ''
  }

  <div class="footer">
    <span>Sistema de Control de Ventas Directas — NESSOUL</span>
    <span>Último abono: ${escapeHtml(formatFechaHoraAbono(summary.fechaUltimoAbono))}</span>
  </div>
</body>
</html>`;
};

/**
 * Prints the receipt using a hidden iframe so it works cleanly inside embedded
 * iframes without ever calling window.open().
 */
export const printVentaAbonosReceipt = (
  venta: VentaDirectaItem,
  summary: VentaPaymentSummary
): void => {
  const html = buildClientReceiptHtml(venta, summary);
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);

  const doc = iframe.contentWindow?.document;
  if (!doc || !iframe.contentWindow) {
    document.body.removeChild(iframe);
    return;
  }

  doc.open();
  doc.write(html);
  doc.close();

  setTimeout(() => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } finally {
      setTimeout(() => {
        if (iframe.parentNode) {
          iframe.parentNode.removeChild(iframe);
        }
      }, 1500);
    }
  }, 250);
};

export const downloadVentaAbonosExcel = (
  venta: VentaDirectaItem,
  summary: VentaPaymentSummary
): void => {
  const codigo = getVentaCodigoDisplay(venta);
  const productoDesc = venta.producto
    ? `${venta.producto} - ${venta.modelo}`
    : venta.modelo;

  const sheetData: (string | number)[][] = [
    ['ESTADO DE CUENTA E HISTORIAL DE ABONOS - NESSOUL'],
    [],
    ['Código / N° Venta', codigo, 'Fecha de Venta', venta.fechaPedido],
    ['Cliente', venta.cliente, 'DNI / RUC', venta.rucDni || '-'],
    ['Celular', venta.celularCliente || '-', 'Vendedor', venta.vendedor || '-'],
    ['Empresa', venta.ventaEmpresa || '-', 'Documento', `${venta.documento} ${venta.nroDocumento || ''}`.trim()],
    ['Producto / Modelo', productoDesc, 'Cantidad', summary.cantidad],
    ['Precio Unitario (S/)', summary.precioUnitario, 'Total de Venta (S/)', summary.totalVenta],
    ['Total Abonado (S/)', summary.totalAbonado, 'Saldo Pendiente (S/)', summary.saldoPendiente],
    ['Porcentaje Pagado', `${summary.porcentajePagado.toFixed(1)}%`, 'Estado de Pago', summary.estadoCalculado],
    ['Último Abono', formatFechaHoraAbono(summary.fechaUltimoAbono), 'Observaciones', venta.observaciones || '-'],
    [],
    ['HISTORIAL DE ABONOS'],
    [
      '#',
      'Movimiento',
      'Fecha y Hora',
      'Método de Pago',
      'N° Operación / Comprobante',
      'Monto Abonado (S/)',
      'Total Acumulado (S/)',
      'Saldo Restante (S/)',
      'Usuario Registro',
      'Observaciones',
    ],
  ];

  if (summary.movimientosConSaldo.length > 0) {
    summary.movimientosConSaldo.forEach((m) => {
      sheetData.push([
        m.numeroMovimiento,
        m.etiquetaMovimiento,
        formatFechaHoraAbono(m.abono.fechaHora),
        m.abono.metodoPago,
        m.abono.nroOperacion || '-',
        m.abono.monto,
        m.acumulado,
        m.saldoRestante,
        m.abono.usuario || '-',
        m.abono.observaciones || '-',
      ]);
    });
  } else if (summary.esHistoricoCanceladoSinDetalle) {
    sheetData.push([
      1,
      'Pago completo (Registro histórico)',
      venta.fechaPedido,
      venta.metodoPago || '-',
      venta.nroDocumento || '-',
      summary.totalAbonado,
      summary.totalAbonado,
      0,
      venta.vendedor || '-',
      'Cancelado previamente',
    ]);
  }

  sheetData.push([]);
  sheetData.push(['', '', '', '', 'TOTAL ABONADO (S/)', summary.totalAbonado, '', '', '', '']);
  sheetData.push(['', '', '', '', 'SALDO PENDIENTE (S/)', summary.saldoPendiente, '', '', '', '']);

  const ws = XLSX.utils.aoa_to_sheet(sheetData);
  ws['!cols'] = [
    { wch: 22 },
    { wch: 26 },
    { wch: 22 },
    { wch: 18 },
    { wch: 24 },
    { wch: 18 },
    { wch: 18 },
    { wch: 18 },
    { wch: 18 },
    { wch: 28 },
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Historial_Abonos');
  const safeClient = (venta.cliente || 'cliente')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .slice(0, 28);
  XLSX.writeFile(wb, `Abonos_${codigo}_${safeClient}.xlsx`);
};
