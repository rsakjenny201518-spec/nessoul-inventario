import {
  SKUItem,
  IngresoItem,
  SalidaItem,
  DevolucionItem,
  VentaDirectaItem,
  ProveedorItem,
  MarcaItem,
  CategoriaItem,
  ClienteItem,
} from '../types';
import registeredData from './registeredData.json';

export const initialCategorias: CategoriaItem[] = (registeredData.categorias || []) as CategoriaItem[];

export const initialMarcas: MarcaItem[] = (registeredData.marcas || []) as MarcaItem[];

export const initialProveedores: ProveedorItem[] = (registeredData.proveedores || []) as ProveedorItem[];

export const initialClientes: ClienteItem[] = [
  {
    id: 'cli-1',
    nombre: 'Inversiones Tecnológicas del Sur S.A.C.',
    rucDni: '20556677889',
    celular: '987654321',
    email: 'compras@inversionessur.com',
    direccion: 'Av. Arequipa 2450, Lince, Lima',
    createdAt: new Date().toISOString(),
  },
  {
    id: 'cli-2',
    nombre: 'Juan Carlos Pérez Mendoza',
    rucDni: '45678901',
    celular: '992345678',
    email: 'jcperez@gmail.com',
    direccion: 'Jr. Huancavelica 312, Cercado de Lima',
    createdAt: new Date().toISOString(),
  },
  {
    id: 'cli-3',
    nombre: 'Distribuidora CellPhone Express E.I.R.L.',
    rucDni: '20601987654',
    celular: '912345670',
    email: 'ventas@cellphoneexpress.pe',
    direccion: 'C.C. Polvos Azules Psje. 12 Tda. 44, La Victoria',
    createdAt: new Date().toISOString(),
  },
];

export const initialSKUs: SKUItem[] = (registeredData.skus || []) as SKUItem[];

export const initialIngresos: IngresoItem[] = (registeredData.ingresos || []) as IngresoItem[];

export const initialSalidas: SalidaItem[] = (registeredData.salidas || []) as SalidaItem[];

export const initialDevoluciones: DevolucionItem[] = (registeredData.devoluciones || []) as DevolucionItem[];

export const initialVentasDirectas: VentaDirectaItem[] = (registeredData.ventasDirectas || []) as VentaDirectaItem[];

