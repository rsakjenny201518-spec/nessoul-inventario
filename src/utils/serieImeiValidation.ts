import {
  SKUItem,
  IngresoItem,
  SalidaItem,
  DevolucionItem,
  TipoControlSerieImei,
  EstadoUnidad,
  UnidadInventario,
} from '../types';

/**
 * Normaliza textos eliminando acentos y convirtiendo a mayúsculas
 */
export const normalizeText = (text: string = ''): string => {
  return text
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
};

/**
 * Limpia y normaliza un código de serie o IMEI
 */
export const cleanSerialCode = (code?: string): string => {
  if (!code) return '';
  const trimmed = code.trim().toUpperCase();
  if (trimmed === 'N/A' || trimmed === 'NA' || trimmed === '-' || trimmed === 'S/N' || trimmed === 'SN') {
    return '';
  }
  return trimmed;
};

/**
 * Normaliza código para comparación estricta ignorando separadores como guiones o espacios
 */
export const canonicalCode = (code?: string): string => {
  if (!code) return '';
  return cleanSerialCode(code).replace(/[\s\-_/.]/g, '');
};

/**
 * Extrae todas las variantes individuales de IMEI (por ejemplo, si vienen pares con '//' o '/')
 */
export const extractIndividualImeis = (code?: string): string[] => {
  if (!code) return [];
  const clean = cleanSerialCode(code);
  if (!clean) return [];
  const variants = new Set<string>();
  variants.add(clean);
  const canon = canonicalCode(clean);
  if (canon) variants.add(canon);

  const parts = clean.split(/[\/\,\;\s]+/).map((p) => p.trim()).filter((p) => p.length >= 6);
  parts.forEach((p) => {
    variants.add(p);
    const c = canonicalCode(p);
    if (c) variants.add(c);
  });
  return Array.from(variants);
};

/**
 * Compara si dos valores de IMEI coinciden exactamente o comparten un IMEI individual
 */
export const matchImei = (valA?: string, valB?: string): boolean => {
  if (!valA || !valB) return false;
  const cleanA = cleanSerialCode(valA);
  const cleanB = cleanSerialCode(valB);
  if (!cleanA || !cleanB) return false;
  if (cleanA === cleanB) return true;
  if (canonicalCode(cleanA) === canonicalCode(cleanB)) return true;

  const partsA = extractIndividualImeis(cleanA);
  const partsB = extractIndividualImeis(cleanB);
  for (const a of partsA) {
    for (const b of partsB) {
      if (a === b || canonicalCode(a) === canonicalCode(b)) return true;
    }
  }
  return false;
};


/**
 * Determina automáticamente el tipo de control (IMEI+Serie, Solo Serie, Ninguno)
 * basándose en la configuración del SKU o en la categoría/nombre del producto.
 */
export const detectTipoControl = (
  sku?: SKUItem | null,
  categoria?: string,
  producto?: string
): TipoControlSerieImei => {
  // 1. Si el SKU ya tiene configurado explícitamente su tipo de control, usarlo
  if (sku?.tipoControl) {
    return sku.tipoControl;
  }

  const catNorm = normalizeText(categoria || sku?.categoria || '');
  const prodNorm = normalizeText(producto || sku?.producto || '');
  const combined = `${catNorm} ${prodNorm}`;

  // 2. Detección de IMEI + Serie (Celulares, Tablets, Equipos con conectividad celular)
  const imeiKeywords = [
    'CELULAR',
    'TELEFONO',
    'SMARTPHONE',
    'TABLET',
    'IPAD',
    'IPHONE',
    'MOVIL',
    'MÓVIL',
    'GALAXY S',
    'GALAXY A',
    'GALAXY Z',
    'REDMI',
    'POCO',
    'XIAOMI 1',
    'HONOR',
    'MOTO',
    'MOTOROLA',
    'REALME',
    'CHIP',
    'MODEM 4G',
    'MODEM 5G',
  ];

  if (imeiKeywords.some((kw) => combined.includes(kw))) {
    return 'IMEI_SERIE';
  }

  // 3. Detección de Sin Identificación Individual (Accesorios, cables, fundas)
  const noSerialKeywords = [
    'ACCESORIO',
    'CABLE',
    'FUNDA',
    'CARGADOR',
    'MICA',
    'VIDRIO',
    'ADAPTADOR',
    'AUDIFONO BASICO',
    'SOPORTE',
    'PROTECTOR',
    'CASE',
    'CORREA',
    'PACK',
  ];

  if (noSerialKeywords.some((kw) => combined.includes(kw))) {
    return 'NINGUNO';
  }

  // 4. Detección de Solo Serie (Electrodomésticos, TVs, Computación, Audio, Línea blanca)
  const serieKeywords = [
    'COCINA',
    'REFRIGERADORA',
    'LAVADORA',
    'TELEVISOR',
    'TV',
    'SMART TV',
    'MICROONDAS',
    'LICUADORA',
    'FREIDORA',
    'PARLANTE',
    'LAPTOP',
    'NOTEBOOK',
    'MONITOR',
    'CONSOLA',
    'PLAYSTATION',
    'NINTENDO',
    'XBOX',
    'SOUNDBAR',
    'MINICOMPONENTE',
    'AIRE ACONDICIONADO',
    'TERMA',
    'SECADORA',
    'PLANCHA',
    'EXTRACTOR',
    'ASPIRADORA',
    'VENTILADOR',
    'CAMPANA',
  ];

  if (serieKeywords.some((kw) => combined.includes(kw))) {
    return 'SOLO_SERIE';
  }

  // Default para productos en inventario con gestión individual
  return 'SOLO_SERIE';
};

/**
 * Determina si una categoría o nombre de producto corresponde a la familia de celulares / smartphones
 */
export const isCategoriaCelular = (categoria?: string, producto?: string): boolean => {
  const normCat = normalizeText(categoria || '');
  const normProd = normalizeText(producto || '');
  const combined = `${normCat} ${normProd}`;

  // Direct check for mobile/cellular terms in category or combined string
  if (
    normCat.includes('CEL') ||
    normCat.includes('MOVIL') ||
    normCat.includes('TELEFON') ||
    normCat.includes('SMARTPHONE') ||
    combined.includes('CELULAR') ||
    combined.includes('CELULARES') ||
    combined.includes('SMARTPHONE')
  ) {
    return true;
  }

  const cellularKeywords = [
    'CELULAR',
    'CELULARES',
    'SMARTPHONE',
    'SMARTPHONES',
    'TELEFONO',
    'TELEFONOS',
    'TELEFONIA',
    'MOVIL',
    'MOVILES',
    'MÓVIL',
    'IPHONE',
    'REDMI',
    'GALAXY',
    'MOTOROLA',
    'MOTO',
    'XIAOMI',
    'HONOR',
    'POCO',
    'REALME',
    'ZTE',
    'HUAWEI',
    'INFINIX',
    'TECNO',
  ];
  return cellularKeywords.some((kw) => combined.includes(kw));
};

/**
 * Determina estrictamente si la categoría real corresponde a CELULARES.
 * Evalúa únicamente el nombre de la categoría (nunca el nombre o descripción del producto).
 */
export const isStrictCelularCategoria = (categoria?: string): boolean => {
  const normCat = normalizeText(categoria || '');
  return normCat === 'CELULARES' || normCat === 'CELULAR';
};

/**
 * Resuelve la categoría real registrada en inventario para un producto/SKU.
 */
export const resolveRealCategoria = (
  skuObj?: SKUItem | null,
  categoria?: string,
  ingresos: IngresoItem[] = [],
  skuCode?: string
): string => {
  if (skuObj?.categoria && skuObj.categoria.trim()) {
    return skuObj.categoria.trim();
  }
  const skuUpper = (skuCode || skuObj?.sku || '').trim().toUpperCase();
  if (skuUpper && ingresos.length > 0) {
    const matchedIng = ingresos.find(
      (ing) => (ing.sku || '').trim().toUpperCase() === skuUpper && ing.categoria && ing.categoria.trim()
    );
    if (matchedIng?.categoria) {
      return matchedIng.categoria.trim();
    }
  }
  return (categoria || '').trim();
};

/**
 * Determina el tipo de control específico para el módulo de SALIDAS según la categoría real:
 * - EXCLUSIVAMENTE para categoría CELULARES: 'IMEI_SERIE' (control obligatorio de IMEI).
 * - Para TODAS las demás categorías (Tablets, Laptops, TVs, Audífonos, Electrodomésticos, Accesorios, etc.):
 *   NUNCA exige IMEI ('SOLO_SERIE' o 'NINGUNO').
 */
export const detectTipoControlSalida = (
  sku?: SKUItem | null,
  categoria?: string,
  producto?: string,
  ingresos: IngresoItem[] = []
): TipoControlSerieImei => {
  const realCategoria = resolveRealCategoria(sku, categoria, ingresos, sku?.sku);

  // 1. Control obligatorio de IMEI exclusivamente para categoría CELULARES
  if (isStrictCelularCategoria(realCategoria)) {
    return 'IMEI_SERIE';
  }

  // 2. Para cualquier otra categoría, nunca exigir IMEI
  if (sku?.tipoControl === 'NINGUNO') {
    return 'NINGUNO';
  }
  if (sku?.tipoControl === 'SOLO_SERIE') {
    return 'SOLO_SERIE';
  }

  const catNorm = normalizeText(realCategoria);
  const prodNorm = normalizeText(producto || sku?.producto || '');
  const combined = `${catNorm} ${prodNorm}`;

  const noSerialKeywords = [
    'ACCESORIO',
    'CABLE',
    'FUNDA',
    'CARGADOR',
    'MICA',
    'VIDRIO',
    'ADAPTADOR',
    'AUDIFONO BASICO',
    'SOPORTE',
    'PROTECTOR',
    'CASE',
    'CORREA',
    'PACK',
  ];

  if (noSerialKeywords.some((kw) => combined.includes(kw))) {
    return 'NINGUNO';
  }

  return 'SOLO_SERIE';
};

/**
 * Estructura del resumen del ciclo de vida y línea de tiempo de un IMEI
 */
export interface ImeiTimelineSummary {
  cleanImei: string;
  allImeiTokens: string[];
  intakes: IngresoItem[];
  salidas: SalidaItem[];
  devoluciones: DevolucionItem[];
  totalIntakes: number;
  totalSalidas: number;
  availableCount: number;
  isAvailable: boolean;
  status: 'DISPONIBLE' | 'VENDIDO' | 'DEVUELTO_DISPONIBLE' | 'DEVUELTO_VENDIDO';
  nextAvailableIntake?: IngresoItem;
  pairedSalidaForIntake: Map<string, SalidaItem>;
  pairedIntakeForSalida: Map<string, IngresoItem>;
}

/**
 * Estructura del resumen del ciclo de vida para productos SOLO_SERIE
 */
export interface SerieTimelineSummary {
  skuUpper: string;
  canonSerie: string;
  intakes: IngresoItem[];
  salidas: SalidaItem[];
  devoluciones: DevolucionItem[];
  totalIntakes: number;
  totalSalidas: number;
  availableCount: number;
  isAvailable: boolean;
  status: 'DISPONIBLE' | 'VENDIDO' | 'DEVUELTO_DISPONIBLE' | 'DEVUELTO_VENDIDO';
  nextAvailableIntake?: IngresoItem;
  pairedSalidaForIntake: Map<string, SalidaItem>;
  pairedIntakeForSalida: Map<string, IngresoItem>;
}

/**
 * Obtiene la reconstrucción cronológica completa de movimientos para un IMEI específico.
 * Modela con precisión matemática:
 * Ingreso 1 -> Salida 1 -> Devolución 1 -> Salida 2
 * Stock disponible = max(0, totalIntakes - totalSalidas).
 */
export const getImeiTimelineSummary = (
  rawImei: string,
  ingresos: IngresoItem[],
  salidas: SalidaItem[],
  devoluciones: DevolucionItem[] = [],
  excludeSalidaId?: string | null
): ImeiTimelineSummary => {
  const clean = cleanSerialCode(rawImei);
  const imeiTokens = extractIndividualImeis(clean);
  const tokenSet = new Set<string>(imeiTokens);

  const isMatchingImei = (v1?: string, v2?: string): boolean => {
    if (!v1 && !v2) return false;
    if (v1 && tokenSet.has(v1)) return true;
    if (v2 && tokenSet.has(v2)) return true;
    const tokens = [...extractIndividualImeis(v1), ...extractIndividualImeis(v2)];
    return tokens.some((t) => tokenSet.has(t));
  };

  // 1. Filtrar todos los ingresos vinculados a este IMEI
  const matchingIngresos = ingresos.filter((ing) => {
    if (isMatchingImei(ing.imei1, ing.imei2)) return true;
    // Si ing.serie contiene un IMEI (14-16 dígitos) por error de digitación
    const sCanon = canonicalCode(ing.serie);
    if (sCanon && /^\d{14,16}$/.test(sCanon) && tokenSet.has(sCanon)) return true;
    return false;
  });

  // 2. Filtrar devoluciones aceptadas y válidas vinculadas a este IMEI
  const matchingDevoluciones = devoluciones.filter((dev) => {
    const isAccepted =
      (dev.estadoApelacion === 'ACEPTADO' ||
        dev.dictamen === 'ACEPTADO' ||
        dev.sumarStock === true) &&
      dev.condicionProducto !== 'DAÑADO';
    if (!isAccepted) return false;
    return isMatchingImei(dev.imei1, dev.imei2);
  });

  // 3. Crear lista unificada de intakes físicos (ingresos registrados + devoluciones aceptadas no duplicadas)
  const allIntakes: IngresoItem[] = [...matchingIngresos];

  // Si existen devoluciones aceptadas que NO tienen un ingreso en matchingIngresos, añadirlas como intake
  matchingDevoluciones.forEach((dev) => {
    const alreadyInIngresos = matchingIngresos.some(
      (ing) =>
        ing.id === `ing-${dev.id}` ||
        ing.devolucionId === dev.id ||
        (ing.esDevolucion &&
          (ing.nroOrdenDevolucion === dev.nroOrden ||
            (ing.fechaIngreso && ing.fechaIngreso >= (dev.fechaIngreso || dev.fechaDespacho || ''))))
    );

    if (!alreadyInIngresos) {
      const synthIng: IngresoItem = {
        id: `synth-dev-${dev.id}`,
        fechaIngreso: dev.fechaIngreso || dev.fechaDespacho || new Date().toISOString().split('T')[0],
        sku: dev.skuErroneo || dev.sku || dev.skuCorrecto || '',
        producto: dev.productoErroneo || dev.modeloErroneo || dev.productoCorrecto || '',
        categoria: dev.categoria || 'DEVOLUCIONES',
        marca: dev.marca || '',
        proveedor: dev.proveedor || dev.plataformaVenta || 'DEVOLUCION',
        emision: 'LIBRE',
        cantidad: 1,
        precioCompra: Number(dev.precioCompra) || 0,
        serie: dev.serie || '',
        imei1: dev.imei1 || '',
        imei2: dev.imei2 || '',
        tipoControl: 'IMEI_SERIE',
        estadoUnidad: 'DISPONIBLE',
        esDevolucion: true,
        devolucionId: dev.id,
        condicionProducto: dev.condicionProducto,
        createdAt: dev.createdAt || `${dev.fechaIngreso || '2026-01-01'}T00:00:00.000Z`,
      };
      allIntakes.push(synthIng);
    }
  });

  // Ordenar intakes cronológicamente ascendente: fechaIngreso, createdAt, id
  allIntakes.sort((a, b) => {
    const dateA = a.fechaIngreso || '';
    const dateB = b.fechaIngreso || '';
    if (dateA !== dateB) return dateA.localeCompare(dateB);
    const createdA = a.createdAt || '';
    const createdB = b.createdAt || '';
    if (createdA !== createdB) return createdA.localeCompare(createdB);
    return (a.id || '').localeCompare(b.id || '');
  });

  // 4. Filtrar todas las salidas vinculadas a este IMEI
  const matchingSalidas = salidas.filter((sal) => {
    if (excludeSalidaId && sal.id === excludeSalidaId) return false;
    if (isMatchingImei(sal.imei1, sal.imei2)) return true;
    const sCanon = canonicalCode(sal.serie);
    if (sCanon && /^\d{14,16}$/.test(sCanon) && tokenSet.has(sCanon)) return true;
    return false;
  });

  // Ordenar salidas cronológicamente ascendente: fechaSalida, createdAt, id
  matchingSalidas.sort((a, b) => {
    const dateA = a.fechaSalida || '';
    const dateB = b.fechaSalida || '';
    if (dateA !== dateB) return dateA.localeCompare(dateB);
    const createdA = a.createdAt || '';
    const createdB = b.createdAt || '';
    if (createdA !== createdB) return createdA.localeCompare(createdB);
    return (a.id || '').localeCompare(b.id || '');
  });

  // 5. Emparejar salidas con intakes en orden cronológico 1 a 1
  const pairedSalidaForIntake = new Map<string, SalidaItem>();
  const pairedIntakeForSalida = new Map<string, IngresoItem>();

  const pairsCount = Math.min(allIntakes.length, matchingSalidas.length);
  for (let i = 0; i < pairsCount; i++) {
    const intake = allIntakes[i];
    const salida = matchingSalidas[i];
    pairedSalidaForIntake.set(intake.id, salida);
    pairedIntakeForSalida.set(salida.id, intake);
  }

  const availableCount = Math.max(0, allIntakes.length - matchingSalidas.length);
  const isAvailable = availableCount > 0;
  const nextAvailableIntake = isAvailable ? allIntakes[matchingSalidas.length] : undefined;

  let status: 'DISPONIBLE' | 'VENDIDO' | 'DEVUELTO_DISPONIBLE' | 'DEVUELTO_VENDIDO' = 'DISPONIBLE';
  if (isAvailable) {
    if (matchingSalidas.length > 0 || allIntakes.some((i) => i.esDevolucion)) {
      status = 'DEVUELTO_DISPONIBLE';
    } else {
      status = 'DISPONIBLE';
    }
  } else {
    if (allIntakes.length > 1 && matchingSalidas.length >= 2) {
      status = 'DEVUELTO_VENDIDO';
    } else if (matchingSalidas.length >= 1) {
      status = 'VENDIDO';
    } else {
      status = 'DISPONIBLE';
    }
  }

  return {
    cleanImei: clean,
    allImeiTokens: Array.from(tokenSet),
    intakes: allIntakes,
    salidas: matchingSalidas,
    devoluciones: matchingDevoluciones,
    totalIntakes: allIntakes.length,
    totalSalidas: matchingSalidas.length,
    availableCount,
    isAvailable,
    status,
    nextAvailableIntake,
    pairedSalidaForIntake,
    pairedIntakeForSalida,
  };
};

/**
 * Obtiene la reconstrucción cronológica para productos SOLO_SERIE (electrodomésticos, TVs, etc.)
 */
export const getSerieTimelineSummary = (
  sku: string,
  serie: string,
  ingresos: IngresoItem[],
  salidas: SalidaItem[],
  devoluciones: DevolucionItem[] = [],
  excludeSalidaId?: string | null
): SerieTimelineSummary => {
  const skuUpper = (sku || '').trim().toUpperCase();
  const canonS = canonicalCode(serie);

  // 1. Filtrar ingresos
  const matchingIngresos = ingresos.filter((ing) => {
    const ingS = canonicalCode(ing.serie);
    if (!ingS || ingS !== canonS) return false;
    const ingSku = (ing.sku || '').trim().toUpperCase();
    if (skuUpper && ingSku && ingSku !== skuUpper) return false;
    return true;
  });

  // 2. Filtrar devoluciones aceptadas
  const matchingDevoluciones = devoluciones.filter((dev) => {
    const isAccepted =
      (dev.estadoApelacion === 'ACEPTADO' ||
        dev.dictamen === 'ACEPTADO' ||
        dev.sumarStock === true) &&
      dev.condicionProducto !== 'DAÑADO';
    if (!isAccepted) return false;
    const devS = canonicalCode(dev.serie);
    return devS === canonS;
  });

  const allIntakes: IngresoItem[] = [...matchingIngresos];

  matchingDevoluciones.forEach((dev) => {
    const already = matchingIngresos.some(
      (ing) => ing.id === `ing-${dev.id}` || ing.devolucionId === dev.id
    );
    if (!already) {
      allIntakes.push({
        id: `synth-dev-${dev.id}`,
        fechaIngreso: dev.fechaIngreso || dev.fechaDespacho || new Date().toISOString().split('T')[0],
        sku: dev.skuErroneo || dev.sku || dev.skuCorrecto || skuUpper,
        producto: dev.productoErroneo || dev.modeloErroneo || dev.productoCorrecto || '',
        categoria: dev.categoria || 'DEVOLUCIONES',
        marca: dev.marca || '',
        proveedor: dev.proveedor || dev.plataformaVenta || 'DEVOLUCION',
        emision: 'LIBRE',
        cantidad: 1,
        precioCompra: Number(dev.precioCompra) || 0,
        serie: dev.serie || serie,
        imei1: '',
        imei2: '',
        tipoControl: 'SOLO_SERIE',
        estadoUnidad: 'DISPONIBLE',
        esDevolucion: true,
        devolucionId: dev.id,
        condicionProducto: dev.condicionProducto,
        createdAt: dev.createdAt || `${dev.fechaIngreso || '2026-01-01'}T00:00:00.000Z`,
      });
    }
  });

  allIntakes.sort((a, b) => {
    const dateA = a.fechaIngreso || '';
    const dateB = b.fechaIngreso || '';
    if (dateA !== dateB) return dateA.localeCompare(dateB);
    const createdA = a.createdAt || '';
    const createdB = b.createdAt || '';
    if (createdA !== createdB) return createdA.localeCompare(createdB);
    return (a.id || '').localeCompare(b.id || '');
  });

  // 3. Filtrar salidas
  const matchingSalidas = salidas.filter((sal) => {
    if (excludeSalidaId && sal.id === excludeSalidaId) return false;
    const salS = canonicalCode(sal.serie);
    if (!salS || salS !== canonS) return false;
    const salSku = (sal.sku || '').trim().toUpperCase();
    if (skuUpper && salSku && salSku !== skuUpper) return false;
    return true;
  });

  matchingSalidas.sort((a, b) => {
    const dateA = a.fechaSalida || '';
    const dateB = b.fechaSalida || '';
    if (dateA !== dateB) return dateA.localeCompare(dateB);
    const createdA = a.createdAt || '';
    const createdB = b.createdAt || '';
    if (createdA !== createdB) return createdA.localeCompare(createdB);
    return (a.id || '').localeCompare(b.id || '');
  });

  const pairedSalidaForIntake = new Map<string, SalidaItem>();
  const pairedIntakeForSalida = new Map<string, IngresoItem>();

  const pairsCount = Math.min(allIntakes.length, matchingSalidas.length);
  for (let i = 0; i < pairsCount; i++) {
    const intake = allIntakes[i];
    const salida = matchingSalidas[i];
    pairedSalidaForIntake.set(intake.id, salida);
    pairedIntakeForSalida.set(salida.id, intake);
  }

  const availableCount = Math.max(0, allIntakes.length - matchingSalidas.length);
  const isAvailable = availableCount > 0;
  const nextAvailableIntake = isAvailable ? allIntakes[matchingSalidas.length] : undefined;

  let status: 'DISPONIBLE' | 'VENDIDO' | 'DEVUELTO_DISPONIBLE' | 'DEVUELTO_VENDIDO' = 'DISPONIBLE';
  if (isAvailable) {
    status = matchingSalidas.length > 0 || allIntakes.some((i) => i.esDevolucion)
      ? 'DEVUELTO_DISPONIBLE'
      : 'DISPONIBLE';
  } else {
    status = allIntakes.length > 1 && matchingSalidas.length >= 2
      ? 'DEVUELTO_VENDIDO'
      : (matchingSalidas.length >= 1 ? 'VENDIDO' : 'DISPONIBLE');
  }

  return {
    skuUpper,
    canonSerie: canonS,
    intakes: allIntakes,
    salidas: matchingSalidas,
    devoluciones: matchingDevoluciones,
    totalIntakes: allIntakes.length,
    totalSalidas: matchingSalidas.length,
    availableCount,
    isAvailable,
    status,
    nextAvailableIntake,
    pairedSalidaForIntake,
    pairedIntakeForSalida,
  };
};

/**
 * Calcula con exactitud matemática pura el stock disponible por SKU para todo el inventario.
 * Fórmula universal e inviolable:
 * Stock Disponible = max(0, Total Ingresos Cantidad - Total Salidas + Devoluciones Aceptadas no duplicadas)
 */
export const calculateMathStockBySku = (
  ingresos: IngresoItem[],
  salidas: SalidaItem[],
  devoluciones: DevolucionItem[] = []
): Map<string, number> => {
  const mathStock = new Map<string, number>();
  const devMap = new Map<string, DevolucionItem>();
  devoluciones.forEach((d) => devMap.set(d.id, d));

  // 1. Sumar ingresos válidos
  ingresos.forEach((ing) => {
    let skuUpper = (ing.sku || '').trim().toUpperCase();
    if (!skuUpper && ing.producto) skuUpper = ing.producto.trim().toUpperCase();
    if (!skuUpper) return;

    if (ing.id.startsWith('ing-dev-')) {
      const devId = ing.id.replace(/^ing-/, '');
      const dev = devMap.get(devId);
      if (dev) {
        const isAccepted =
          (dev.estadoApelacion === 'ACEPTADO' ||
            dev.dictamen === 'ACEPTADO' ||
            dev.sumarStock === true) &&
          dev.condicionProducto !== 'DAÑADO';
        if (!isAccepted) return;
      }
    }

    const qty = Math.max(1, Number(ing.cantidad) || 1);
    mathStock.set(skuUpper, (mathStock.get(skuUpper) || 0) + qty);
  });

  // 2. Descontar salidas registradas (respetando cantidad; registros históricos sin cantidad = 1)
  salidas.forEach((sal) => {
    let skuUpper = (sal.sku || '').trim().toUpperCase();
    if (!skuUpper && sal.producto) skuUpper = sal.producto.trim().toUpperCase();
    if (!skuUpper) return;
    const qty = Math.max(1, Number(sal.cantidad) || 1);
    mathStock.set(skuUpper, (mathStock.get(skuUpper) || 0) - qty);
  });

  // 3. Sumar devoluciones aceptadas que no estén ya en la colección ingresos
  const linkedIngresoIds = new Set(ingresos.map((i) => i.id));
  devoluciones.forEach((dev) => {
    const isAccepted =
      (dev.estadoApelacion === 'ACEPTADO' ||
        dev.dictamen === 'ACEPTADO' ||
        dev.sumarStock === true) &&
      dev.condicionProducto !== 'DAÑADO';

    if (!isAccepted) return;
    if (linkedIngresoIds.has(`ing-${dev.id}`)) return;

    const devSkuUpper = (dev.sku || dev.skuErroneo || dev.skuCorrecto || '').trim().toUpperCase();
    const prodUpper = (dev.productoCorrecto || dev.modeloErroneo || dev.productoErroneo || '').trim().toUpperCase();
    const targetSku = devSkuUpper || prodUpper;
    if (targetSku) {
      mathStock.set(targetSku, (mathStock.get(targetSku) || 0) + 1);
    }
  });

  return mathStock;
};

/**
 * Reconstruye el estado unificado de todas las unidades físicas del inventario.
 * Utiliza el motor de ciclo de vida cronológico y el Waterfall Universal de 5 Niveles:
 * Tier 1: Enlace explícito por unidadId o ingresoId
 * Tier 2: Enlace por IMEI (Identificador principal para celulares y tablets)
 * Tier 3: Enlace por Serie única
 * Tier 4: Enlace FIFO por SKU (Aplica a todas las categorías: televisores, electrohogar, audio, cocina, etc.)
 * Tier 5: Enlace FIFO por nombre de producto
 * Tier 6: Regla de Cap Matemático Estricto: El stock disponible físico nunca puede exceder el stock matemático.
 * Si un producto tiene 1 ingreso y 1 salida, su stock final es exactamente CERO en todo el sistema.
 */
export const buildInventoryUnits = (
  ingresos: IngresoItem[],
  salidas: SalidaItem[],
  devoluciones: DevolucionItem[] = [],
  skus: SKUItem[] = []
): UnidadInventario[] => {
  const units: UnidadInventario[] = [];

  const skuMap = new Map<string, SKUItem>();
  skus.forEach((s) => skuMap.set(s.sku.trim().toUpperCase(), s));

  // Mapa de tipoControl resuelto
  const getResolvedTipoControl = (
    skuCode?: string,
    cat?: string,
    prod?: string,
    explicit?: TipoControlSerieImei
  ): TipoControlSerieImei => {
    if (explicit) return explicit;
    const s = skuMap.get((skuCode || '').trim().toUpperCase());
    return detectTipoControl(s, cat, prod);
  };

  // Cálculo de stock matemático de base
  const mathStockBySku = calculateMathStockBySku(ingresos, salidas, devoluciones);

  // 1. Expandir todos los ingresos a unidades físicas (manejando ingresos con cantidad > 1)
  ingresos.forEach((ing) => {
    const tipoControl = getResolvedTipoControl(ing.sku, ing.categoria, ing.producto, ing.tipoControl);
    const qty = Math.max(1, Number(ing.cantidad) || 1);

    for (let k = 0; k < qty; k++) {
      const unitId = k === 0 ? `unit-${ing.id}` : `unit-${ing.id}-${k}`;
      const unit: UnidadInventario = {
        id: unitId,
        sku: ing.sku,
        producto: ing.producto,
        categoria: ing.categoria,
        marca: ing.marca,
        tipoControl,
        serie: k === 0 ? (ing.serie || '') : '',
        imei1: k === 0 ? (ing.imei1 || '') : '',
        imei2: k === 0 ? (ing.imei2 || '') : '',
        estado: 'DISPONIBLE',
        precioCompra: ing.precioCompra || 0,
        ingresoId: ing.id,
        fechaIngreso: ing.fechaIngreso,
        proveedor: ing.proveedor,
        esDevolucion: ing.esDevolucion || ing.id.startsWith('ing-dev-'),
        condicionProducto: ing.condicionProducto,
        estadoListaBlanca: ing.estadoListaBlanca,
      };
      units.push(unit);
    }
  });

  // 2. Procesar devoluciones aceptadas que no tengan un IngresoItem explícito (O(U + D))
  const existingIngresoIds = new Set<string>();
  const existingReturnImeis = new Set<string>();
  const existingReturnSeries = new Set<string>();

  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (u.ingresoId) existingIngresoIds.add(u.ingresoId);
    if (u.esDevolucion) {
      if (u.imei1) {
        const tokens = extractIndividualImeis(u.imei1);
        for (let t = 0; t < tokens.length; t++) existingReturnImeis.add(tokens[t]);
      }
      if (u.serie) {
        const cs = canonicalCode(u.serie);
        if (cs) existingReturnSeries.add(cs);
      }
    }
  }

  devoluciones.forEach((dev) => {
    const isAccepted =
      (dev.estadoApelacion === 'ACEPTADO' ||
        dev.dictamen === 'ACEPTADO' ||
        dev.sumarStock === true) &&
      dev.condicionProducto !== 'DAÑADO';
    if (!isAccepted) return;

    let alreadyInUnits = existingIngresoIds.has(`ing-${dev.id}`);
    if (!alreadyInUnits && dev.imei1) {
      const devTokens = extractIndividualImeis(dev.imei1);
      for (let t = 0; t < devTokens.length; t++) {
        if (existingReturnImeis.has(devTokens[t])) {
          alreadyInUnits = true;
          break;
        }
      }
    }
    if (!alreadyInUnits && dev.serie) {
      const devSerieCanon = canonicalCode(dev.serie);
      if (devSerieCanon && existingReturnSeries.has(devSerieCanon)) {
        alreadyInUnits = true;
      }
    }

    if (!alreadyInUnits) {
      const devI1 = cleanSerialCode(dev.imei1);
      const devI2 = cleanSerialCode(dev.imei2);
      const devS = cleanSerialCode(dev.serie);
      const devSku = dev.skuErroneo || dev.sku || dev.skuCorrecto || 'SKU-DEV';
      const synthIngId = `synth-dev-${dev.id}`;
      const tipoControl = devI1 || devI2 ? 'IMEI_SERIE' : devS ? 'SOLO_SERIE' : 'NINGUNO';

      const newUnit: UnidadInventario = {
        id: `unit-${synthIngId}`,
        sku: devSku,
        producto: dev.productoErroneo || dev.modeloErroneo || dev.productoCorrecto || 'DEVOLUCIÓN',
        categoria: dev.categoria || 'DEVOLUCIONES',
        marca: dev.marca || 'GENERAL',
        tipoControl,
        serie: dev.serie || '',
        imei1: dev.imei1 || '',
        imei2: dev.imei2 || '',
        estado: 'DISPONIBLE',
        precioCompra: Number(dev.precioCompra) || 0,
        ingresoId: synthIngId,
        fechaIngreso: dev.fechaIngreso || dev.fechaDespacho || new Date().toISOString().split('T')[0],
        proveedor: dev.proveedor || dev.plataformaVenta || 'DEVOLUCION',
        esDevolucion: true,
        condicionProducto: dev.condicionProducto,
        estadoListaBlanca: dev.estadoListaBlanca,
      };
      units.push(newUnit);
      existingIngresoIds.add(synthIngId);
      if (dev.imei1) {
        extractIndividualImeis(dev.imei1).forEach((t) => existingReturnImeis.add(t));
      }
      if (dev.serie) {
        const cs = canonicalCode(dev.serie);
        if (cs) existingReturnSeries.add(cs);
      }
    }
  });

  // Ordenar unidades cronológicamente (FIFO)
  units.sort((a, b) => {
    const dateA = a.fechaIngreso || '';
    const dateB = b.fechaIngreso || '';
    if (dateA !== dateB) return dateA.localeCompare(dateB);
    return a.id.localeCompare(b.id);
  });

  // 3. Ordenar salidas cronológicamente
  const sortedSalidas = [...salidas].sort((a, b) => {
    const dateA = a.fechaSalida || '';
    const dateB = b.fechaSalida || '';
    if (dateA !== dateB) return dateA.localeCompare(dateB);
    const createdA = a.createdAt || '';
    const createdB = b.createdAt || '';
    if (createdA !== createdB) return createdA.localeCompare(createdB);
    return (a.id || '').localeCompare(b.id || '');
  });

  // 4. Construir índices Hash O(U) en orden FIFO para eliminar búsquedas O(S * U)
  const unitsById = new Map<string, UnidadInventario>();
  const unitsByIngresoId = new Map<string, UnidadInventario[]>();
  const unitsByImeiToken = new Map<string, UnidadInventario[]>();
  const unitsBySkuSerie = new Map<string, UnidadInventario[]>();
  const unitsBySerieOnly = new Map<string, UnidadInventario[]>();
  const unitsBySkuOrProd = new Map<string, UnidadInventario[]>();
  const unitsByProdNorm = new Map<string, UnidadInventario[]>();

  const pushMap = (map: Map<string, UnidadInventario[]>, key: string, u: UnidadInventario) => {
    let arr = map.get(key);
    if (!arr) {
      arr = [];
      map.set(key, arr);
    }
    arr.push(u);
  };

  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    unitsById.set(u.id, u);
    if (u.ingresoId) pushMap(unitsByIngresoId, u.ingresoId, u);

    if (u.imei1 || u.imei2) {
      const seenTok = new Set<string>();
      if (u.imei1) {
        const toks = extractIndividualImeis(u.imei1);
        for (let t = 0; t < toks.length; t++) {
          if (!seenTok.has(toks[t])) {
            seenTok.add(toks[t]);
            pushMap(unitsByImeiToken, toks[t], u);
          }
        }
      }
      if (u.imei2) {
        const toks = extractIndividualImeis(u.imei2);
        for (let t = 0; t < toks.length; t++) {
          if (!seenTok.has(toks[t])) {
            seenTok.add(toks[t]);
            pushMap(unitsByImeiToken, toks[t], u);
          }
        }
      }
    }

    const uSkuUpper = (u.sku || '').trim().toUpperCase();
    const uProdUpper = (u.producto || '').trim().toUpperCase();

    if (u.serie) {
      const uCanonS = canonicalCode(u.serie);
      if (uCanonS) {
        pushMap(unitsBySerieOnly, uCanonS, u);
        if (uSkuUpper) pushMap(unitsBySkuSerie, `${uSkuUpper}::${uCanonS}`, u);
      }
    }

    if (uSkuUpper) pushMap(unitsBySkuOrProd, uSkuUpper, u);
    if (uProdUpper && uProdUpper !== uSkuUpper) pushMap(unitsBySkuOrProd, uProdUpper, u);

    if (u.producto) {
      const pNorm = normalizeText(u.producto);
      if (pNorm) pushMap(unitsByProdNorm, pNorm, u);
    }
  }

  const pairedUnitIds = new Set<string>();
  const pairedCountBySalidaId = new Map<string, number>();

  const isSalidaFullyPaired = (sal: SalidaItem): boolean => {
    const qtyNeeded = Math.max(1, Number(sal.cantidad) || 1);
    return (pairedCountBySalidaId.get(sal.id) || 0) >= qtyNeeded;
  };

  const pairUnit = (unit: UnidadInventario, sal: SalidaItem) => {
    unit.estado = 'VENDIDO';
    unit.salidaId = sal.id;
    unit.fechaSalida = sal.fechaSalida;
    unit.documentoOc = sal.documentoOc;
    pairedUnitIds.add(unit.id);
    pairedCountBySalidaId.set(sal.id, (pairedCountBySalidaId.get(sal.id) || 0) + 1);
  };

  // Cursor helper for O(1) amortized FIFO dequeue from indexed lists
  const takeFirstUnpaired = (
    map: Map<string, UnidadInventario[]>,
    cursors: Map<string, number>,
    key: string
  ): UnidadInventario | undefined => {
    const arr = map.get(key);
    if (!arr) return undefined;
    let idx = cursors.get(key) || 0;
    while (idx < arr.length) {
      const candidate = arr[idx++];
      if (!pairedUnitIds.has(candidate.id)) {
        cursors.set(key, idx);
        return candidate;
      }
    }
    cursors.set(key, idx);
    return undefined;
  };

  const ingresoCursors = new Map<string, number>();
  const imeiCursors = new Map<string, number>();
  const skuSerieCursors = new Map<string, number>();
  const serieOnlyCursors = new Map<string, number>();
  const skuCursors = new Map<string, number>();
  const prodCursors = new Map<string, number>();

  // TIER 1: Emparejamiento por unidadId o ingresoId explícito — O(S)
  for (let i = 0; i < sortedSalidas.length; i++) {
    const sal = sortedSalidas[i];
    if (isSalidaFullyPaired(sal)) continue;
    if (sal.unidadId && !pairedUnitIds.has(sal.unidadId)) {
      const u = unitsById.get(sal.unidadId);
      if (u && !pairedUnitIds.has(u.id)) {
        pairUnit(u, sal);
        continue;
      }
    }
    if (sal.ingresoId) {
      const u = takeFirstUnpaired(unitsByIngresoId, ingresoCursors, sal.ingresoId);
      if (u) {
        pairUnit(u, sal);
      }
    }
  }

  // TIER 2: Emparejamiento por IMEI (Primario absoluto para Celulares) — O(S)
  for (let i = 0; i < sortedSalidas.length; i++) {
    const sal = sortedSalidas[i];
    if (isSalidaFullyPaired(sal)) continue;
    const cleanI1 = cleanSerialCode(sal.imei1);
    const cleanI2 = cleanSerialCode(sal.imei2);
    if (!cleanI1 && !cleanI2) continue;

    let matchedUnit: UnidadInventario | undefined;
    const tokens = [
      ...(cleanI1 ? extractIndividualImeis(cleanI1) : []),
      ...(cleanI2 ? extractIndividualImeis(cleanI2) : []),
    ];
    for (let t = 0; t < tokens.length; t++) {
      const candidate = takeFirstUnpaired(unitsByImeiToken, imeiCursors, tokens[t]);
      if (candidate) {
        matchedUnit = candidate;
        break;
      }
    }

    if (matchedUnit) {
      pairUnit(matchedUnit, sal);
    }
  }

  // TIER 3: Emparejamiento por Serie única — O(S)
  for (let i = 0; i < sortedSalidas.length; i++) {
    const sal = sortedSalidas[i];
    if (isSalidaFullyPaired(sal)) continue;
    const cleanS = cleanSerialCode(sal.serie);
    if (!cleanS) continue;
    const canonS = canonicalCode(cleanS);
    if (!canonS) continue;
    const salSkuUpper = (sal.sku || '').trim().toUpperCase();

    let u: UnidadInventario | undefined;
    if (salSkuUpper) {
      u = takeFirstUnpaired(unitsBySkuSerie, skuSerieCursors, `${salSkuUpper}::${canonS}`);
      // Fallback: units without SKU that share the same serie
      if (!u) {
        const arr = unitsBySerieOnly.get(canonS);
        if (arr) {
          for (let j = 0; j < arr.length; j++) {
            const cand = arr[j];
            if (pairedUnitIds.has(cand.id)) continue;
            const uSkuUpper = (cand.sku || '').trim().toUpperCase();
            if (!uSkuUpper || uSkuUpper === salSkuUpper) {
              u = cand;
              break;
            }
          }
        }
      }
    } else {
      u = takeFirstUnpaired(unitsBySerieOnly, serieOnlyCursors, canonS);
    }

    if (u) {
      pairUnit(u, sal);
    }
  }

  // TIER 4: Emparejamiento FIFO por SKU — O(S) amortizado
  for (let i = 0; i < sortedSalidas.length; i++) {
    const sal = sortedSalidas[i];
    if (isSalidaFullyPaired(sal)) continue;
    const salSkuUpper = (sal.sku || '').trim().toUpperCase();
    if (!salSkuUpper) continue;

    while (!isSalidaFullyPaired(sal)) {
      const u = takeFirstUnpaired(unitsBySkuOrProd, skuCursors, salSkuUpper);
      if (!u) break;
      pairUnit(u, sal);
    }
  }

  // TIER 5: Emparejamiento FIFO por Nombre de Producto — O(S) amortizado
  for (let i = 0; i < sortedSalidas.length; i++) {
    const sal = sortedSalidas[i];
    if (isSalidaFullyPaired(sal)) continue;
    const salProdNorm = normalizeText(sal.producto || '');
    if (!salProdNorm) continue;

    while (!isSalidaFullyPaired(sal)) {
      const u = takeFirstUnpaired(unitsByProdNorm, prodCursors, salProdNorm);
      if (!u) break;
      pairUnit(u, sal);
    }
  }

  // TIER 6: Regla de Cap Matemático Estricto e Invarianza de Stock
  const availableUnitsBySku = new Map<string, UnidadInventario[]>();
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (u.estado === 'DISPONIBLE') {
      const skuUpper = (u.sku || u.producto || '').trim().toUpperCase();
      let list = availableUnitsBySku.get(skuUpper);
      if (!list) {
        list = [];
        availableUnitsBySku.set(skuUpper, list);
      }
      list.push(u);
    }
  }

  availableUnitsBySku.forEach((availList, skuUpper) => {
    const rawMath = mathStockBySku.get(skuUpper) ?? 0;
    const maxAllowed = Math.max(0, rawMath);

    if (availList.length > maxAllowed) {
      const excessCount = availList.length - maxAllowed;
      for (let i = 0; i < excessCount; i++) {
        const u = availList[i];
        u.estado = 'VENDIDO';
        if (!u.documentoOc) {
          u.documentoOc = 'DESCONTADO_HISTORIAL';
        }
      }
    }
  });

  return units;
};

/**
 * Validador para INGRESOS
 * Comprueba:
 * 1. Para productos con IMEI: IMEI 1 obligatorio.
 *    - Si el IMEI ya está disponible en stock: BLOQUEA ingreso duplicado.
 *    - Si el IMEI ya salió (fue vendido previamente):
 *      - Si 'esDevolucion' está activo: PERMITE reingreso válido.
 *      - Si 'esDevolucion' no está activo: Advierte y solicita marcar Ingreso por Devolución.
 * 2. Para productos con Solo Serie: Serie obligatoria y única mientras esté en stock.
 */
export const validateIngresoUnidad = (
  params: {
    sku?: string;
    producto?: string;
    categoria?: string;
    serie?: string;
    imei1?: string;
    imei2?: string;
    tipoControl?: TipoControlSerieImei;
    editingIngresoId?: string | null;
    esDevolucion?: boolean;
    devolucionId?: string | null;
  },
  existingIngresos: IngresoItem[],
  skus: SKUItem[] = [],
  salidas: SalidaItem[] = [],
  devoluciones: DevolucionItem[] = []
): {
  isValid: boolean;
  errorMessage: string | null;
  duplicateField?: 'imei1' | 'imei2' | 'serie';
  isReturnEntry?: boolean;
  isPreviouslySold?: boolean;
} => {
  const {
    sku,
    producto,
    categoria,
    serie,
    imei1,
    imei2,
    editingIngresoId,
    esDevolucion,
  } = params;

  const skuObj = skus.find((s) => s.sku.trim().toUpperCase() === (sku || '').trim().toUpperCase());
  const tipoControl =
    params.tipoControl || detectTipoControl(skuObj, categoria, producto);

  const cleanS = cleanSerialCode(serie);
  const canonS = canonicalCode(serie);
  const cleanI1 = cleanSerialCode(imei1);
  const cleanI2 = cleanSerialCode(imei2);

  const otherIngresos = existingIngresos.filter(
    (ing) => !editingIngresoId || ing.id !== editingIngresoId
  );

  // 1. PRODUCTO CON IMEI (Celulares, Tablets, etc.)
  if (tipoControl === 'IMEI_SERIE') {
    if (!cleanI1) {
      return {
        isValid: false,
        errorMessage: 'Este producto requiere el registro de IMEI 1 (15 dígitos).',
        duplicateField: 'imei1',
      };
    }

    if (cleanI2 && cleanI1 === cleanI2) {
      return {
        isValid: false,
        errorMessage: 'ERROR: El IMEI 1 y el IMEI 2 no pueden ser idénticos.',
        duplicateField: 'imei2',
      };
    }

    // SI ES INGRESO POR DEVOLUCIÓN DECLARADO: Se autoriza reingreso
    if (esDevolucion) {
      return { isValid: true, errorMessage: null, isReturnEntry: true };
    }

    // Evaluar ciclo de vida existente del IMEI
    const summary1 = getImeiTimelineSummary(cleanI1, otherIngresos, salidas, devoluciones);

    if (summary1.totalIntakes > 0) {
      if (summary1.isAvailable) {
        // El equipo ya está físicamente en inventario y disponible
        return {
          isValid: false,
          errorMessage: `ERROR: El IMEI ${cleanI1} ya se encuentra disponible en el inventario (${summary1.intakes[0]?.producto || 'Producto'}).\nNo se puede registrar un duplicado mientras el equipo figure como stock disponible.`,
          duplicateField: 'imei1',
        };
      }

      // El equipo ya fue vendido/despachado
      return {
        isValid: false,
        errorMessage: `💡 Este IMEI (${cleanI1}) pertenece a un equipo previamente vendido/despachado.\nSi está ingresando el producto por DEVOLUCIÓN o GARANTÍA, active la casilla "Ingreso por Devolución" para registrarlo sin ningún problema.`,
        duplicateField: 'imei1',
        isPreviouslySold: true,
      };
    }

    // Comprobar duplicidad de IMEI 2 si se suministró
    if (cleanI2) {
      const summary2 = getImeiTimelineSummary(cleanI2, otherIngresos, salidas, devoluciones);
      if (summary2.totalIntakes > 0 && summary2.isAvailable) {
        return {
          isValid: false,
          errorMessage: `ERROR: El IMEI 2 (${cleanI2}) ya se encuentra registrado y disponible en el inventario.`,
          duplicateField: 'imei2',
        };
      }
    }

    return { isValid: true, errorMessage: null };
  }

  // 2. PRODUCTO SOLO CON SERIE
  if (tipoControl === 'SOLO_SERIE') {
    if (!cleanS) {
      return {
        isValid: false,
        errorMessage: 'Este producto requiere el registro de una SERIE única.',
        duplicateField: 'serie',
      };
    }

    if (esDevolucion) {
      return { isValid: true, errorMessage: null, isReturnEntry: true };
    }

    const summary = getSerieTimelineSummary(sku || '', cleanS, otherIngresos, salidas, devoluciones);
    if (summary.totalIntakes > 0) {
      if (summary.isAvailable) {
        return {
          isValid: false,
          errorMessage: `⚠️ SERIE DUPLICADA: La serie ${cleanS} ya se encuentra registrada y disponible en inventario (${summary.intakes[0]?.producto}).`,
          duplicateField: 'serie',
        };
      }

      return {
        isValid: false,
        errorMessage: `💡 Esta serie (${cleanS}) pertenece a una unidad previamente vendida.\nSi está ingresando por DEVOLUCIÓN, active la casilla "Ingreso por Devolución" para registrarlo.`,
        duplicateField: 'serie',
        isPreviouslySold: true,
      };
    }

    return { isValid: true, errorMessage: null };
  }

  // 3. PRODUCTO SIN IDENTIFICADOR (Accesorios)
  return { isValid: true, errorMessage: null };
};

/**
 * Validador estricto para SALIDAS (diferenciado por categoría real del producto):
 * 1. EXCLUSIVAMENTE PARA CATEGORÍA CELULARES:
 *    - El IMEI es obligatorio y debe existir en ingresos o devoluciones válidas disponibles.
 *    - Si totalSalidas >= totalIntakes: Bloquea con error explícito de unidad ya vendida.
 *    - Si está disponible: Selecciona exactamente la unidad física disponible.
 * 2. PARA TODAS LAS DEMÁS CATEGORÍAS (Tablets, Laptops, TVs, Audífonos, Electrodomésticos, Accesorios, etc.):
 *    - NO exige ni solicita IMEI.
 *    - Valida existencias disponibles en stock (y cantidad solicitada).
 *    - Si incluye serie opcional, la valida sin exigirla obligatoriamente.
 */
export const validateSalidaUnidad = (
  params: {
    sku: string;
    producto: string;
    categoria?: string;
    serie?: string;
    imei1?: string;
    imei2?: string;
    cantidad?: number;
    tipoControl?: TipoControlSerieImei;
    editingSalidaId?: string | null;
    ingresoId?: string | null;
  },
  ingresos: IngresoItem[],
  salidas: SalidaItem[],
  devoluciones: DevolucionItem[] = [],
  skus: SKUItem[] = [],
  precomputedMathStockMap?: Map<string, number>
): {
  isValid: boolean;
  errorMessage: string | null;
  matchedIngreso?: IngresoItem;
  tipoControl: TipoControlSerieImei;
} => {
  const {
    sku,
    producto,
    categoria,
    serie,
    imei1,
    imei2,
    cantidad,
    editingSalidaId,
    ingresoId,
  } = params;

  const skuUpper = (sku || '').trim().toUpperCase();
  const skuObj = skus.find((s) => s.sku.trim().toUpperCase() === skuUpper);
  const realCategoria = resolveRealCategoria(skuObj, categoria, ingresos, skuUpper);
  const isCelularSalida = isStrictCelularCategoria(realCategoria);

  const tipoControl = isCelularSalida
    ? 'IMEI_SERIE'
    : detectTipoControlSalida(skuObj, realCategoria, producto, ingresos);

  const cleanS = cleanSerialCode(serie);
  const cleanI1 = cleanSerialCode(imei1);
  const cleanI2 = cleanSerialCode(imei2);
  const requestedQty = Math.max(1, Number(cantidad) || 1);

  // Filtrar salidas excluyendo la que se está editando (solo si se está editando)
  const otherSalidas = editingSalidaId
    ? salidas.filter((sal) => sal.id !== editingSalidaId)
    : salidas;

  // 0. Stock matemático estricto disponible para este SKU (O(1) si se pasa precalculado)
  const mathStockMap =
    !editingSalidaId && precomputedMathStockMap
      ? precomputedMathStockMap
      : calculateMathStockBySku(ingresos, otherSalidas, devoluciones);
  const availableStockForSku =
    mathStockMap.get(skuUpper) ?? (mathStockMap.get((producto || '').trim().toUpperCase()) ?? 0);

  // 1. CONTROL OBLIGATORIO DE IMEI EXCLUSIVAMENTE PARA CATEGORÍA CELULARES
  if (isCelularSalida) {
    const targetImei = cleanI1 || cleanI2 || (/^\d{14,16}$/.test(canonicalCode(cleanS)) ? canonicalCode(cleanS) : '');

    if (!targetImei) {
      return {
        isValid: false,
        errorMessage: 'Debe ingresar o escanear el IMEI del equipo celular a despachar.',
        tipoControl: 'IMEI_SERIE',
      };
    }

    const summary = getImeiTimelineSummary(targetImei, ingresos, otherSalidas, devoluciones, editingSalidaId);

    // Regla: ¿Existe algún ingreso o devolución previa para este IMEI?
    if (summary.totalIntakes === 0) {
      return {
        isValid: false,
        errorMessage: `NO SE PUEDE REALIZAR LA SALIDA.\nERROR: No se encontró ningún registro de ingreso ni devolución en el sistema para el IMEI ${targetImei}. Verifique que el equipo cuente con ingresos registrados en el almacén.`,
        tipoControl: 'IMEI_SERIE',
      };
    }

    // Regla: ¿Está realmente disponible en inventario? (totalIntakes > totalSalidas)
    if (!summary.isAvailable) {
      const lastSal = summary.salidas[summary.salidas.length - 1];
      const descEstado = summary.totalIntakes > 1
        ? 'DEVUELTO Y NUEVAMENTE VENDIDO (FUERA DE STOCK)'
        : 'VENDIDO / SALIDA (FUERA DE STOCK)';

      return {
        isValid: false,
        errorMessage: `⚠️ UNIDAD NO DISPONIBLE: El equipo con IMEI ${targetImei} ya cuenta con salida registrada y no tiene un reingreso por devolución pendiente.\n(Ingresos registrados: ${summary.totalIntakes}, Salidas registradas: ${summary.totalSalidas}).\nÚltima salida: ${lastSal?.fechaSalida || '-'} (Doc OC: ${lastSal?.documentoOc || '-'}).\nEstado actual: ${descEstado}.`,
        tipoControl: 'IMEI_SERIE',
      };
    }

    // Unidad disponible verificada: obtener el ingreso pendiente de consumo
    let matchedIngreso = summary.nextAvailableIntake;

    // Si el usuario seleccionó un ingresoId específico en el formulario, validar coherencia
    if (ingresoId) {
      const specificIng = summary.intakes.find((i) => i.id === ingresoId);
      if (specificIng && !summary.pairedSalidaForIntake.has(specificIng.id)) {
        matchedIngreso = specificIng;
      }
    }

    if (!matchedIngreso) {
      matchedIngreso = summary.intakes[summary.intakes.length - 1];
    }

    // Validar concordancia de SKU si fue especificado
    if (skuUpper && matchedIngreso) {
      const uSku = (matchedIngreso.sku || '').trim().toUpperCase();
      const uProd = (matchedIngreso.producto || '').trim().toUpperCase();
      if (uSku && uSku !== skuUpper && uProd !== skuUpper) {
        return {
          isValid: false,
          errorMessage: `⚠️ PRODUCTO NO COINCIDE: El IMEI ${targetImei} pertenece a ${matchedIngreso.sku} - ${matchedIngreso.producto}.\nNo corresponde al producto seleccionado (${skuUpper} - ${producto}).`,
          tipoControl: 'IMEI_SERIE',
        };
      }
    }

    return {
      isValid: true,
      errorMessage: null,
      matchedIngreso,
      tipoControl: 'IMEI_SERIE',
    };
  }

  // 2. PARA TODAS LAS DEMÁS CATEGORÍAS: Validar existencias disponibles (SIN exigir IMEI)
  if (availableStockForSku <= 0) {
    return {
      isValid: false,
      errorMessage: `⚠️ STOCK AGOTADO: El producto "${producto || skuUpper}" no cuenta con unidades disponibles en almacén (Stock actual: 0 unidades). No se puede registrar la salida. Registre un ingreso o devolución con existencias disponibles antes de realizar la salida.`,
      tipoControl,
    };
  }

  if (availableStockForSku < requestedQty) {
    return {
      isValid: false,
      errorMessage: `⚠️ STOCK INSUFICIENTE: El producto "${producto || skuUpper}" solo cuenta con ${availableStockForSku} unidad(es) disponible(s) en almacén (solicitadas: ${requestedQty}).`,
      tipoControl,
    };
  }

  // 3. Si el producto tiene serie opcional y se proporcionó, validar que no esté vendida y vincularla
  if (tipoControl === 'SOLO_SERIE' && cleanS) {
    const summary = getSerieTimelineSummary(skuUpper, cleanS, ingresos, otherSalidas, devoluciones, editingSalidaId);

    if (summary.totalIntakes > 0 && !summary.isAvailable) {
      const lastSal = summary.salidas[summary.salidas.length - 1];
      return {
        isValid: false,
        errorMessage: `⚠️ UNIDAD NO DISPONIBLE: La unidad con Serie ${cleanS} ya tiene registrada una salida el ${lastSal?.fechaSalida || '-'} (Doc OC: ${lastSal?.documentoOc || '-'}). Estado: VENDIDO / SALIDA.`,
        tipoControl: 'SOLO_SERIE',
      };
    }

    if (summary.isAvailable && summary.nextAvailableIntake) {
      return {
        isValid: true,
        errorMessage: null,
        matchedIngreso: summary.nextAvailableIntake,
        tipoControl: 'SOLO_SERIE',
      };
    }
  }

  // Seleccionar el ingreso disponible más antiguo (FIFO) para el SKU
  const matchedIngreso = ingresos.find((ing) => {
    const iSku = (ing.sku || '').trim().toUpperCase();
    const iProd = (ing.producto || '').trim().toUpperCase();
    const matchesSku = iSku === skuUpper || (iProd && iProd === skuUpper);
    return matchesSku && ing.estadoUnidad !== 'SALIDA';
  });

  return { isValid: true, errorMessage: null, matchedIngreso, tipoControl };
};

/**
 * Función de Auditoría y Reconciliación Histórica de Estados de Inventario.
 * Audita TODAS LAS CATEGORÍAS (Celulares, Tablets, TVs, Electrohogar, Audio, Licuadoras, Accesorios):
 * Detecta todos los ingresos cuyo estadoUnidad en la base de datos discrepa
 * con la reconstrucción cronológica de movimientos reales.
 * No borra ni modifica ningún historial, preservando la trazabilidad total.
 */
export const reconcileHistoricalInventoryStates = (
  ingresos: IngresoItem[],
  salidas: SalidaItem[],
  devoluciones: DevolucionItem[] = []
): {
  repairedIngresos: Array<{
    id: string;
    newEstado: EstadoUnidad;
    previousEstado?: EstadoUnidad;
    imei1?: string;
    serie?: string;
    producto: string;
    reason: string;
  }>;
  affectedImeisCount: number;
  affectedCount: number;
} => {
  const repairedIngresos: Array<{
    id: string;
    newEstado: EstadoUnidad;
    previousEstado?: EstadoUnidad;
    imei1?: string;
    serie?: string;
    producto: string;
    reason: string;
  }> = [];

  const auditedIngresoIds = new Set<string>();
  const processedClusters = new Set<string>();

  // 1. Auditar equipos con IMEI (Celulares / Tablets)
  ingresos.forEach((ing) => {
    const cleanI1 = cleanSerialCode(ing.imei1);
    const cleanI2 = cleanSerialCode(ing.imei2);

    if (cleanI1 || cleanI2) {
      const key = cleanI1 || cleanI2;
      if (processedClusters.has(key)) return;
      processedClusters.add(key);

      const summary = getImeiTimelineSummary(key, ingresos, salidas, devoluciones);

      summary.intakes.forEach((intakeItem) => {
        auditedIngresoIds.add(intakeItem.id);
        if (intakeItem.id.startsWith('synth-dev-')) return;

        const isPairedToSalida = summary.pairedSalidaForIntake.has(intakeItem.id);
        const correctEstado: EstadoUnidad = isPairedToSalida ? 'SALIDA' : 'DISPONIBLE';

        if (intakeItem.estadoUnidad !== correctEstado) {
          repairedIngresos.push({
            id: intakeItem.id,
            newEstado: correctEstado,
            previousEstado: intakeItem.estadoUnidad,
            imei1: intakeItem.imei1,
            serie: intakeItem.serie,
            producto: intakeItem.producto,
            reason: isPairedToSalida
              ? `El IMEI cuenta con salida registrada (Salidas: ${summary.totalSalidas}, Ingresos: ${summary.totalIntakes}) pero figuraba como ${intakeItem.estadoUnidad || 'DISPONIBLE'}. Corregido a SALIDA.`
              : `El IMEI cuenta con reingreso/devolución válida no consumida. Corregido a DISPONIBLE.`,
          });
        }
      });
    } else if (ing.tipoControl === 'SOLO_SERIE' && ing.serie) {
      const key = `${(ing.sku || '').trim().toUpperCase()}:${canonicalCode(ing.serie)}`;
      if (processedClusters.has(key)) return;
      processedClusters.add(key);

      const summary = getSerieTimelineSummary(ing.sku, ing.serie, ingresos, salidas, devoluciones);
      summary.intakes.forEach((intakeItem) => {
        auditedIngresoIds.add(intakeItem.id);
        if (intakeItem.id.startsWith('synth-dev-')) return;
        const isPaired = summary.pairedSalidaForIntake.has(intakeItem.id);
        const correctEstado: EstadoUnidad = isPaired ? 'SALIDA' : 'DISPONIBLE';

        if (intakeItem.estadoUnidad !== correctEstado) {
          repairedIngresos.push({
            id: intakeItem.id,
            newEstado: correctEstado,
            previousEstado: intakeItem.estadoUnidad,
            serie: intakeItem.serie,
            producto: intakeItem.producto,
            reason: isPaired
              ? `La serie cuenta con salida registrada pero figuraba como ${intakeItem.estadoUnidad || 'DISPONIBLE'}. Corregido a SALIDA.`
              : `La serie cuenta con reingreso válido. Corregido a DISPONIBLE.`,
          });
        }
      });
    }
  });

  // 2. Auditar todas las demás categorías (TVs, Electrohogar, Licuadoras, Audio, Cocina, Accesorios, etc.)
  const remainingIngresosBySku = new Map<string, IngresoItem[]>();
  ingresos.forEach((ing) => {
    if (auditedIngresoIds.has(ing.id) || ing.id.startsWith('synth-dev-')) return;
    const skuUpper = (ing.sku || ing.producto || '').trim().toUpperCase();
    if (!skuUpper) return;
    let list = remainingIngresosBySku.get(skuUpper);
    if (!list) {
      list = [];
      remainingIngresosBySku.set(skuUpper, list);
    }
    list.push(ing);
  });

  remainingIngresosBySku.forEach((skuIntakes, skuUpper) => {
    // Total salidas registradas para este SKU que no fueron emparejadas a un IMEI o serie específica
    const skuSalidas = salidas.filter((sal) => {
      const salSkuUpper = (sal.sku || sal.producto || '').trim().toUpperCase();
      if (salSkuUpper !== skuUpper) return false;
      const cleanI1 = cleanSerialCode(sal.imei1);
      const cleanI2 = cleanSerialCode(sal.imei2);
      if (cleanI1 || cleanI2) return false;
      return true;
    });

    let totalSalidasToConsume = skuSalidas.reduce(
      (acc, s) => acc + Math.max(1, Number(s.cantidad) || 1),
      0
    );

    // Ordenar ingresos del SKU cronológicamente FIFO
    skuIntakes.sort((a, b) => {
      const dateA = a.fechaIngreso || '';
      const dateB = b.fechaIngreso || '';
      if (dateA !== dateB) return dateA.localeCompare(dateB);
      return (a.id || '').localeCompare(b.id || '');
    });

    skuIntakes.forEach((ing) => {
      const qty = Math.max(1, Number(ing.cantidad) || 1);
      const isConsumed = totalSalidasToConsume >= qty;
      const correctEstado: EstadoUnidad = isConsumed ? 'SALIDA' : 'DISPONIBLE';

      if (totalSalidasToConsume >= qty) {
        totalSalidasToConsume -= qty;
      } else {
        totalSalidasToConsume = 0;
      }

      if (ing.estadoUnidad !== correctEstado) {
        repairedIngresos.push({
          id: ing.id,
          newEstado: correctEstado,
          previousEstado: ing.estadoUnidad,
          serie: ing.serie,
          producto: ing.producto,
          reason: isConsumed
            ? `El producto (${skuUpper}) cuenta con ${skuSalidas.length} salida(s) registrada(s) que cubren este ingreso. Corregido a SALIDA.`
            : `El producto (${skuUpper}) cuenta con existencias disponibles sin salida. Corregido a DISPONIBLE.`,
        });
      }
    });
  });

  return {
    repairedIngresos,
    affectedImeisCount: repairedIngresos.length,
    affectedCount: repairedIngresos.length,
  };
};
