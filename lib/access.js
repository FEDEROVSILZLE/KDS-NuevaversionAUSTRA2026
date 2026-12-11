// lib/access.js
// Reglas de acceso por sector. Sin dependencias de servidor: lo usan el
// middleware (edge), las rutas API y las páginas.
//
// - Cada sector interno entra solo a su página y a sus APIs.
// - Cada sucursal (LMA, RDT, ...) entra solo a /sucursales, con sus pedidos.
// - ADMIN es llave maestra: entra a todo.

export const SECTOR_HOME = {
  COCINA:      '/cocina',
  FABRICA:     '/fabrica',
  ARMADO:      '/armado',
  DEPOSITO:    '/deposito',
  FRACCIONADO: '/fraccionado',
  REMITOS:     '/remitos',
  STOCK:       '/stock',
  ADMIN:       '/admin',
}

// Mismo listado que la pantalla de login (app/page.tsx).
// Lo usa el selector de sucursal del admin. Cuando exista core.branches (paso 11)
// conviene leerlo de la base.
export const BRANCHES = [
  { code: 'LMA', name: 'La Loma' },
  { code: 'RDT', name: 'Rada Tilly' },
  { code: 'KND', name: 'Kennedy' },
  { code: 'POL', name: 'Polonia' },
  { code: 'KM3', name: 'Km 3' },
  { code: 'KM8', name: 'Km 8' },
  { code: 'CLO', name: 'Caleta Olivia' },
]

// Área que protege cada página
const PAGE_AREAS = [
  ...Object.entries(SECTOR_HOME).map(([area, path]) => [path, area]),
  ['/sucursales', 'SUCURSALES'],
]

export const isAdmin = (sector) => sector === 'ADMIN'

// Todo usuario de sector_users que no es un sector interno es una sucursal.
export const isBranch = (sector) =>
  typeof sector === 'string' && sector.length > 0 && !(sector in SECTOR_HOME)

export function canAccess(sector, area) {
  if (!sector) return false
  if (isAdmin(sector)) return true
  if (area === 'SUCURSALES') return isBranch(sector)
  return sector === area
}

export function homeFor(sector) {
  if (!sector) return '/'
  return SECTOR_HOME[sector] || (isBranch(sector) ? '/sucursales' : '/')
}

export function areaForPath(pathname) {
  const hit = PAGE_AREAS.find(([path]) => pathname === path || pathname.startsWith(path + '/'))
  return hit ? hit[1] : null
}
