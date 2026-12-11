'use client'
import { useState, useEffect, useCallback } from 'react'

// Stock de Depósito de los productos que usa / produce Cocina
const fmtNum = (n) => n === null || n === undefined ? '—'
  : Number(n).toLocaleString('es-AR', { maximumFractionDigits: 3 })

const fmtFecha = (f) => f
  ? new Date(f).toLocaleString('es-AR', {
      timeZone: 'America/Argentina/Buenos_Aires',
      day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
    })
  : '—'

function colorStock(it) {
  if (it.cantidad === null) return '#6b7280'
  if (it.cantidad <= 0) return '#ef4444'
  if (it.min_stock !== null && it.cantidad <= it.min_stock) return '#f59e0b'
  return '#22c55e'
}

export default function StockCocina({ onClose }) {
  const [data, setData]         = useState([])
  const [loading, setLoading]   = useState(true)
  const [error, setError]       = useState(null)
  const [tab, setTab]           = useState('INSUMO')   // INSUMO | PRODUCE
  const [grupo, setGrupo]       = useState('')
  const [filtro, setFiltro]     = useState('')
  const [soloAlerta, setSoloAlerta] = useState(false)

  const cargar = useCallback(async () => {
    setLoading(true); setError(null)
    try {
      const res = await fetch('/api/cocina/stock', { cache: 'no-store' })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || 'Error al cargar stock')
      setData(json)
    } catch (e) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { cargar() }, [cargar])

  const deTab = data.filter(it => tab === 'INSUMO' ? it.es_insumo : it.es_produce)
  const grupos = [...new Set(deTab.map(it => it.sub_condition || it.condition).filter(Boolean))].sort()
  const q = filtro.trim().toLowerCase()
  const visibles = deTab.filter(it =>
    (!grupo || (it.sub_condition || it.condition) === grupo) &&
    (!q || it.nombre.toLowerCase().includes(q)) &&
    (!soloAlerta || it.cantidad === null || it.cantidad <= 0 ||
      (it.min_stock !== null && it.cantidad <= it.min_stock))
  )
  const nInsumos = data.filter(i => i.es_insumo).length
  const nProduce = data.filter(i => i.es_produce).length

  return (
    <div style={m.overlay} onClick={onClose}>
      <div style={m.modal} onClick={e => e.stopPropagation()}>

        <div style={m.header}>
          <span style={m.titulo}>📦 Stock para Cocina</span>
          <span style={m.sub}>stock de Depósito</span>
          <button style={m.btnAccion} onClick={cargar} disabled={loading}>↻ Actualizar</button>
          <button style={m.btnCerrar} onClick={onClose}>✕</button>
        </div>

        <div style={m.barra}>
          <button style={tab === 'INSUMO' ? m.tabOn : m.tab} onClick={() => { setTab('INSUMO'); setGrupo('') }}>
            🧂 Lo que usamos ({nInsumos})
          </button>
          <button style={tab === 'PRODUCE' ? m.tabOn : m.tab} onClick={() => { setTab('PRODUCE'); setGrupo('') }}>
            🍲 Lo que producimos ({nProduce})
          </button>
          <select style={m.select} value={grupo} onChange={e => setGrupo(e.target.value)}>
            <option value="">Todos los grupos</option>
            {grupos.map(g => <option key={g} value={g}>{g}</option>)}
          </select>
          <label style={m.check}>
            <input type="checkbox" checked={soloAlerta} onChange={e => setSoloAlerta(e.target.checked)} />
            Solo faltantes / bajos
          </label>
          <input style={m.buscador} type="text" placeholder="Buscar producto..."
                 value={filtro} onChange={e => setFiltro(e.target.value)} />
        </div>

        {loading ? (
          <p style={m.msg}>Cargando stock...</p>
        ) : error ? (
          <p style={{ ...m.msg, color: '#ef4444' }}>{error}</p>
        ) : visibles.length === 0 ? (
          <p style={m.msg}>Sin productos para mostrar</p>
        ) : (
          <div style={m.body}>
            <table style={m.tabla}>
              <thead>
                <tr>
                  <th style={m.th}>Producto</th>
                  <th style={{ ...m.th, width: '140px' }}>Grupo</th>
                  <th style={{ ...m.th, width: '150px', textAlign: 'right' }}>En Depósito</th>
                  <th style={{ ...m.th, width: '120px', textAlign: 'right' }}>
                    {tab === 'INSUMO' ? 'Retiramos hoy' : 'Producido hoy'}
                  </th>
                  <th style={{ ...m.th, width: '110px' }}>Últ. conteo</th>
                </tr>
              </thead>
              <tbody>
                {visibles.map((it, i) => {
                  const hoy = tab === 'INSUMO' ? it.retirado_hoy - it.devuelto_hoy : it.producido_hoy
                  return (
                    <tr key={it.product_id} style={{ background: i % 2 ? '#0d1a2a' : 'transparent' }}>
                      <td style={{ ...m.td, fontWeight: 600 }}>{it.nombre}</td>
                      <td style={{ ...m.td, color: '#8899aa', fontSize: '12px' }}>{it.sub_condition || it.condition}</td>
                      <td style={{ ...m.td, textAlign: 'right', fontWeight: 800, fontSize: '17px', color: colorStock(it) }}>
                        {it.cantidad === null ? 'sin contar' : `${fmtNum(it.cantidad)} ${it.unidad}`}
                        {it.unidades !== null && it.unidad !== 'UNIDAD' && (
                          <div style={{ fontSize: '11px', color: '#8899aa', fontWeight: 400 }}>{fmtNum(it.unidades)} u.</div>
                        )}
                      </td>
                      <td style={{ ...m.td, textAlign: 'right', color: hoy ? '#7dd3fc' : '#4b5563' }}>
                        {hoy ? `${fmtNum(hoy)} ${it.unidad}` : '—'}
                      </td>
                      <td style={{ ...m.td, color: '#6b7280', fontSize: '11px' }}>{fmtFecha(it.ultimo_conteo)}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}

        <div style={m.pie}>
          <span><b style={{ color: '#22c55e' }}>●</b> ok</span>
          <span><b style={{ color: '#f59e0b' }}>●</b> bajo mínimo</span>
          <span><b style={{ color: '#ef4444' }}>●</b> sin stock</span>
          <span><b style={{ color: '#6b7280' }}>●</b> sin contar</span>
          <span style={{ marginLeft: 'auto' }}>{visibles.length} productos</span>
        </div>
      </div>
    </div>
  )
}

const m = {
  overlay:  { position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.75)', zIndex: 100, display: 'flex', alignItems: 'center', justifyContent: 'center' },
  modal:    { background: '#0f1c2e', border: '1px solid #243550', borderRadius: '12px', width: '96%', maxWidth: '1100px', height: '90vh', display: 'flex', flexDirection: 'column', overflow: 'hidden' },
  header:   { display: 'flex', alignItems: 'center', gap: '12px', padding: '14px 20px', borderBottom: '1px solid #243550', flexShrink: 0 },
  titulo:   { color: '#7dd3fc', fontWeight: '700', fontSize: '17px' },
  sub:      { color: '#6b7280', fontSize: '12px', marginRight: 'auto' },
  barra:    { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px', padding: '10px 20px', borderBottom: '1px solid #1a2a3a', flexShrink: 0 },
  tab:      { background: 'none', border: '1px solid #243550', borderRadius: '6px', color: '#8899aa', fontSize: '14px', padding: '8px 14px', cursor: 'pointer' },
  tabOn:    { background: '#16304d', border: '1px solid #7dd3fc', borderRadius: '6px', color: '#7dd3fc', fontSize: '14px', fontWeight: 700, padding: '8px 14px', cursor: 'pointer' },
  select:   { background: '#162236', border: '1px solid #243550', borderRadius: '6px', color: 'white', fontSize: '14px', padding: '7px 10px' },
  check:    { color: '#c8d8e8', fontSize: '13px', display: 'flex', alignItems: 'center', gap: '6px' },
  buscador: { marginLeft: 'auto', background: '#162236', border: '1px solid #243550', borderRadius: '6px', color: 'white', fontSize: '14px', padding: '7px 10px', outline: 'none', width: '200px' },
  btnAccion:{ background: 'none', border: '1px solid #243550', borderRadius: '6px', color: '#7dd3fc', fontSize: '13px', padding: '6px 12px', cursor: 'pointer' },
  btnCerrar:{ background: 'none', border: 'none', color: '#8899aa', fontSize: '22px', cursor: 'pointer' },
  body:     { overflowY: 'auto', flex: 1 },
  msg:      { color: '#8899aa', padding: '2rem', textAlign: 'center' },
  tabla:    { width: '100%', borderCollapse: 'collapse', fontSize: '14px' },
  th:       { background: '#0d1a2a', color: '#4a7fa5', padding: '8px 14px', textAlign: 'left', fontSize: '11px', fontWeight: '700', letterSpacing: '.06em', textTransform: 'uppercase', borderBottom: '1px solid #243550', position: 'sticky', top: 0 },
  td:       { color: '#c8d8e8', padding: '9px 14px', borderBottom: '1px solid #1a2a3a' },
  pie:      { display: 'flex', gap: '16px', padding: '8px 20px', borderTop: '1px solid #243550', color: '#8899aa', fontSize: '12px', flexShrink: 0 },
}
