// lib/rellenos.js
// Regla única para saber si un producto de Cocina es relleno de empanada (va para Armado)
// o es otra receta (salsas, tucos, etc.: va como bulk para Fraccionado).
// Se reconoce por el nombre ("RELL. EMPANADA ...", "RELLENO EMPANADA ...") o por la
// sub-categoría, que se puede asignar desde Admin → Catálogo.
export const EMP_SUBCONDITIONS = ['relleno', 'relleno empanada', 'rellenos', 'horno', 'freir', 'semillas', 'hojaldre', 'copetin']

export function esRellenoEmpanada(nombre, subCondicion) {
  const sub = (subCondicion || '').toLowerCase().trim()
  return EMP_SUBCONDITIONS.includes(sub) || /^RELL(\.|ENO)?\s*(DE\s+)?EMP/i.test((nombre || '').trim())
}
