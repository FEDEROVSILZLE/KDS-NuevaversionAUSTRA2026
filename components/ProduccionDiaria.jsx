'use client'
import { Check, Warning, X } from '@phosphor-icons/react'
import { useState, useEffect, useCallback } from 'react'

function fechaHoyAR() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Argentina/Buenos_Aires',
    year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date())
}

function nuevoInsumo() {
  return {
    _key: Math.random().toString(36).slice(2),
    product_id: '', quantity: '', unit: 'KG', brand: '', lot_code: '', expires_at: '',
  }
}

// Pantalla de "Producción del día": reemplaza la planilla de papel RC-7397-2.
// Se usa igual en Fábrica, Armado, Fraccionado y Cocina — solo cambia sectorCode/sectorLabel/apiPath.
// Al guardar, el servidor mueve el stock (retiros de Depósito / producción a Depósito).
// Cocina carga solo insumos (solo_insumos): lo que produce entra por los pedidos.
export default function ProduccionDiaria({ sectorCode, sectorLabel, apiPath }) {
  const [fecha, setFecha]                     = useState(fechaHoyAR())
  const [loading, setLoading]                 = useState(false)
  const [guardando, setGuardando]             = useState(false)
  const [toast, setToast]                     = useState(null)
  const [notes, setNotes]                     = useState('')
  const [productosSector, setProductosSector] = useState([])
  const [productosInsumo, setProductosInsumo] = useState([])
  const [insumos, setInsumos]                 = useState([nuevoInsumo()])
  const [producido, setProducido]             = useState({}) // { product_id: cantidad }
  const [soloInsumos, setSoloInsumos]         = useState(false)
  const [sinContabilizar, setSinContabilizar] = useState([])

  const mostrarToast = (msg, tipo = 'ok') => {
    setToast({ msg, tipo })
    setTimeout(() => setToast(null), 3500)
  }

  const cargar = useCallback(async (f) => {
    setLoading(true)
    try {
      const res = await fetch(`${apiPath}?fecha=${f}`)
      if (!res.ok) throw new Error()
      const data = await res.json()

      setProductosSector(data.productos_sector || [])
      setProductosInsumo(data.productos_insumo || [])
      setSoloInsumos(!!data.solo_insumos)
      setSinContabilizar(data.sin_contabilizar || [])
      setNotes(data.notes || '')

      setInsumos(
        (data.insumos || []).length
          ? data.insumos.map(i => ({
              _key: i.id,
              product_id: i.product_id, quantity: String(i.quantity),
              unit: i.unit, brand: i.brand || '', lot_code: i.lot_code || '',
              expires_at: i.expires_at || '',
            }))
          : [nuevoInsumo()]
      )

      const prod = {}
      ;(data.producido || []).forEach(o => { prod[o.product_id] = String(o.quantity) })
      setProducido(prod)
    } catch {
      mostrarToast('Error al cargar la producción del día', 'err')
    } finally {
      setLoading(false)
    }
  }, [apiPath])

  useEffect(() => { cargar(fecha) }, [fecha, cargar])

  const cambiarInsumo = (key, campo, valor) => {
    setInsumos(prev => prev.map(row => {
      if (row._key !== key) return row
      // Al elegir el producto, la unidad pasa a ser la del producto (así el stock no queda "sin contabilizar")
      if (campo === 'product_id') {
        const p = productosInsumo.find(prod => prod.id === valor)
        return { ...row, product_id: valor, unit: p?.base_unit || row.unit }
      }
      return { ...row, [campo]: valor }
    }))
  }

  const agregarInsumo = () => setInsumos(prev => [...prev, nuevoInsumo()])

  const quitarInsumo = (key) => {
    setInsumos(prev => {
      const resto = prev.filter(row => row._key !== key)
      return resto.length ? resto : [nuevoInsumo()]
    })
  }

  const cambiarProducido = (productId, valor) => {
    setProducido(prev => ({ ...prev, [productId]: valor }))
  }

  const guardar = async () => {
    const insumosLimpios = insumos
      .filter(i => i.product_id && Number(i.quantity) > 0)
      .map(i => ({
        product_id: i.product_id, quantity: Number(i.quantity), unit: i.unit || 'KG',
        brand: i.brand || null, lot_code: i.lot_code || null, expires_at: i.expires_at || null,
      }))

    const producidoLimpio = Object.entries(producido)
      .filter(([, cant]) => Number(cant) > 0)
      .map(([product_id, cant]) => {
        const p = productosSector.find(prod => prod.id === product_id)
        return { product_id, quantity: Number(cant), unit: p?.base_unit || 'KG' }
      })

    if (!insumosLimpios.length && !producidoLimpio.length) {
      mostrarToast('Cargá al menos un insumo o un producto', 'err')
      return
    }

    setGuardando(true)
    try {
      const res = await fetch(apiPath, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fecha, notes, insumos: insumosLimpios, producido: producidoLimpio }),
      })
      if (!res.ok) throw new Error()
      const data = await res.json()
      const pendientes = (data.sin_contabilizar || []).length
      if (data.stock?.error) {
        mostrarToast(data.stock.error, 'err')
      } else if (pendientes) {
        mostrarToast(`Guardada ✓ — ${pendientes} renglón${pendientes !== 1 ? 'es' : ''} sin contabilizar en stock`, 'err')
      } else {
        mostrarToast(`Producción del día guardada ✓${data.stock?.registrados ? ` — stock actualizado (${data.stock.registrados})` : ''}`)
      }
      cargar(fecha)
    } catch {
      mostrarToast('Error al guardar', 'err')
    } finally {
      setGuardando(false)
    }
  }

  return (
    <main style={st.main}>
      {toast && (
        <div style={{ ...st.toast, background: toast.tipo === 'err' ? 'var(--danger-bg)' : 'var(--ok-bg)', borderColor: toast.tipo === 'err' ? 'var(--danger)' : 'var(--ok)' }}>
          {toast.msg}
        </div>
      )}

      <h2 style={st.titulo}>Producción del día — {sectorLabel}</h2>

      <div style={st.fechaBar}>
        <label style={st.label}>Fecha:</label>
        <input type="date" value={fecha} onChange={e => setFecha(e.target.value)} style={st.inputFecha} />
      </div>

      {loading ? (
        <div style={{ padding: '3rem', textAlign: 'center', color: 'var(--ink-muted)' }}>Cargando...</div>
      ) : (
        <>
          <section style={st.seccion}>
            <h3 style={st.tituloSeccion}>Materia prima e insumos retirados de Depósito</h3>
            <div style={{ overflowX: 'auto' }}>
              <table style={st.tabla}>
                <thead>
                  <tr>
                    <th style={st.th}>Producto</th>
                    <th style={{ ...st.th, width: '90px' }}>Cantidad</th>
                    <th style={{ ...st.th, width: '90px' }}>Unidad</th>
                    <th style={{ ...st.th, width: '120px' }}>Marca</th>
                    <th style={{ ...st.th, width: '110px' }}>Lote</th>
                    <th style={{ ...st.th, width: '150px' }}>Vencimiento</th>
                    <th style={{ ...st.th, width: '40px' }}></th>
                  </tr>
                </thead>
                <tbody>
                  {insumos.map(row => (
                    <tr key={row._key}>
                      <td style={st.td}>
                        <select value={row.product_id} onChange={e => cambiarInsumo(row._key, 'product_id', e.target.value)} style={st.select}>
                          <option value="">— Elegir —</option>
                          {productosInsumo.map(p => (
                            <option key={p.id} value={p.id}>{p.official_name}</option>
                          ))}
                        </select>
                      </td>
                      <td style={st.td}>
                        <input
                          type="number" min="0" value={row.quantity}
                          onChange={e => cambiarInsumo(row._key, 'quantity', e.target.value)}
                          onClick={e => e.target.select()}
                          style={st.inputNum}
                        />
                      </td>
                      <td style={st.td}>
                        <select value={row.unit} onChange={e => cambiarInsumo(row._key, 'unit', e.target.value)} style={st.select}>
                          <option value="KG">KG</option>
                          <option value="ML">ML</option>
                          <option value="UNIDAD">UNIDAD</option>
                        </select>
                      </td>
                      <td style={st.td}>
                        <input type="text" value={row.brand} onChange={e => cambiarInsumo(row._key, 'brand', e.target.value)} style={st.inputText} />
                      </td>
                      <td style={st.td}>
                        <input type="text" value={row.lot_code} onChange={e => cambiarInsumo(row._key, 'lot_code', e.target.value)} style={st.inputText} />
                      </td>
                      <td style={st.td}>
                        <input type="date" value={row.expires_at} onChange={e => cambiarInsumo(row._key, 'expires_at', e.target.value)} style={st.inputText} />
                      </td>
                      <td style={{ ...st.td, textAlign: 'center' }}>
                        <button onClick={() => quitarInsumo(row._key)} style={st.btnQuitar} title="Quitar fila" aria-label="Quitar fila"><X size={16} weight="bold" /></button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <button onClick={agregarInsumo} style={st.btnAgregar}>+ Agregar insumo</button>
          </section>

          {!soloInsumos && (
          <section style={st.seccion}>
            <h3 style={st.tituloSeccion}>Carga de producción diaria de {sectorLabel}</h3>
            {productosSector.length === 0 ? (
              <p style={{ color: 'var(--ink-muted)', fontSize: '13px' }}>
                Todavía no hay productos marcados como producidos en {sectorLabel}. Se marcan desde Admin → Catálogo.
              </p>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table style={st.tabla}>
                  <thead>
                    <tr>
                      <th style={st.th}>Descripción</th>
                      <th style={{ ...st.th, width: '120px', textAlign: 'center' }}>Cantidad</th>
                      <th style={{ ...st.th, width: '80px' }}>Unidad</th>
                    </tr>
                  </thead>
                  <tbody>
                    {productosSector.map(p => (
                      <tr key={p.id}>
                        <td style={st.td}>{p.official_name}</td>
                        <td style={st.td}>
                          <input
                            type="number" min="0" value={producido[p.id] || ''}
                            onChange={e => cambiarProducido(p.id, e.target.value)}
                            onClick={e => e.target.select()}
                            style={st.inputNum}
                          />
                        </td>
                        <td style={{ ...st.td, color: 'var(--ink-muted)', fontSize: '12px' }}>{p.base_unit}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
          )}

          {sinContabilizar.length > 0 && (
            <section style={{ ...st.seccion, background: 'var(--warn-bg)', border: '1px solid var(--warn)', borderRadius: 'var(--radius)', padding: '12px 16px' }}>
              <h3 style={{ ...st.tituloSeccion, color: 'var(--warn-ink)' }}><Warning size={18} weight="bold" style={{ verticalAlign: '-3px', marginRight: 6 }} />Sin contabilizar en stock ({sinContabilizar.length})</h3>
              <p style={{ color: 'var(--ink)', fontSize: '12px', margin: '0 0 8px' }}>
                Estos renglones quedaron guardados pero no movieron el stock. Revisalos con el encargado.
              </p>
              <ul style={{ margin: 0, paddingLeft: '18px', color: 'var(--ink-2)', fontSize: '13px' }}>
                {sinContabilizar.map((r, i) => (
                  <li key={i}><b>{r.producto}</b> ({r.tipo}{r.cantidad != null ? `, ${r.cantidad}` : ''}): {r.problema}</li>
                ))}
              </ul>
            </section>
          )}

          <section style={st.seccion}>
            <label style={st.label}>Notas</label>
            <textarea value={notes} onChange={e => setNotes(e.target.value)} rows={2} style={st.textarea} />
          </section>

          <div style={{ display: 'flex', justifyContent: 'center', marginTop: '1rem', paddingBottom: '2rem' }}>
            <button onClick={guardar} disabled={guardando} style={{ ...st.btnGuardar, opacity: guardando ? 0.5 : 1, cursor: guardando ? 'not-allowed' : 'pointer' }}>
              {guardando ? 'Guardando...' : <><Check size={18} weight="bold" /> Guardar producción del día</>}
            </button>
          </div>
        </>
      )}
    </main>
  )
}

const st = {
  main:          { flex: 1, padding: '1.5rem 2rem', maxWidth: '1100px', width: '100%', margin: '0 auto', display: 'flex', flexDirection: 'column' },
  titulo:        { fontFamily: 'var(--font-cond)', color: 'var(--ink)', fontSize: '28px', fontWeight: '700', margin: '0 0 1rem' },
  fechaBar:      { display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '1rem', flexWrap: 'wrap', padding: '10px 14px', background: 'var(--surface)', borderRadius: 'var(--radius)', border: '1px solid var(--line)' },
  label:         { color: 'var(--ink-2)', fontSize: '14px', fontWeight: '600' },
  inputFecha:    { minHeight: '40px', boxSizing: 'border-box', background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 'var(--radius)', color: 'var(--ink)', fontSize: '15px', padding: '0 10px', cursor: 'pointer', outline: 'none' },
  seccion:       { marginBottom: '1.8rem' },
  tituloSeccion: { fontFamily: 'var(--font-cond)', color: 'var(--ink)', fontSize: '20px', fontWeight: '700', margin: '0 0 8px' },
  tabla:         { width: '100%', borderCollapse: 'separate', borderSpacing: 0, fontSize: '15px' },
  th:            { background: 'var(--surface-2)', color: 'var(--ink-muted)', padding: '8px 12px', textAlign: 'left', fontSize: '13px', fontWeight: '600', borderBottom: '2px solid var(--ink)', position: 'sticky', top: 0 },
  td:            { color: 'var(--ink)', padding: '6px 10px', borderBottom: '1px solid var(--line-soft)', verticalAlign: 'middle' },
  select:        { background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 'var(--radius)', color: 'var(--ink)', fontSize: '15px', minHeight: '40px', padding: '0 8px', width: '100%', outline: 'none', cursor: 'pointer' },
  inputNum:      { background: 'var(--surface)', border: '1px solid var(--ink)', borderRadius: 'var(--radius)', color: 'var(--ink)', fontFamily: 'var(--font-num)', fontSize: '16px', fontWeight: '600', minHeight: '40px', boxSizing: 'border-box', padding: '0 8px', width: '90px', textAlign: 'right', outline: 'none' },
  inputText:     { background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 'var(--radius)', color: 'var(--ink)', fontSize: '15px', minHeight: '40px', boxSizing: 'border-box', padding: '0 8px', width: '100%', outline: 'none' },
  textarea:      { background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 'var(--radius)', color: 'var(--ink)', fontSize: '15px', padding: '8px 10px', width: '100%', boxSizing: 'border-box', outline: 'none', fontFamily: 'inherit' },
  btnAgregar:    { display: 'inline-flex', alignItems: 'center', gap: '6px', marginTop: '8px', minHeight: '40px', background: 'var(--surface)', border: '1px dashed var(--ink)', borderRadius: 'var(--radius)', color: 'var(--ink)', fontSize: '14px', fontWeight: '600', padding: '0 14px', cursor: 'pointer' },
  btnQuitar:     { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: '40px', height: '40px', background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 'var(--radius)', color: 'var(--danger)', cursor: 'pointer' },
  btnGuardar:    { display: 'inline-flex', alignItems: 'center', gap: '8px', minHeight: '44px', background: 'var(--ink)', border: 'none', borderRadius: 'var(--radius)', color: 'var(--on-solid)', fontSize: '15px', fontWeight: '600', padding: '0 24px', cursor: 'pointer' },
  toast:         { position: 'fixed', bottom: '24px', right: '24px', border: '2px solid', borderRadius: 'var(--radius)', color: 'var(--ink)', fontSize: '15px', fontWeight: '600', padding: '12px 20px', zIndex: 200 },
}
