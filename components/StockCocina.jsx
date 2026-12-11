'use client'
import { Package, ArrowClockwise, X } from '@phosphor-icons/react'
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
  if (it.cantidad === null) return 'var(--ink-muted)'
  if (it.cantidad <= 0) return 'var(--danger)'
  if (it.min_stock !== null && it.cantidad <= it.min_stock) return 'var(--warn-ink)'
  return 'var(--ok)'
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
          <span style={{ ...m.titulo, display: 'inline-flex', alignItems: 'center', gap: '8px' }}><Package size={20} weight="bold" /> Stock para Cocina</span>
          <span style={m.sub}>stock de Depósito</span>
          <button style={{ ...m.btnAccion, display: 'inline-flex', alignItems: 'center', gap: '6px' }} onClick={cargar} disabled={loading}><ArrowClockwise size={16} weight="bold" /> Actualizar</button>
          <button style={m.btnCerrar} aria-label="Cerrar" onClick={onClose}><X size={20} weight="bold" /></button>
        </div>

        <div style={m.barra}>
          <button style={tab === 'INSUMO' ? m.tabOn : m.tab} onClick={() => { setTab('INSUMO'); setGrupo('') }}>
            Lo que usamos ({nInsumos})
          </button>
          <button style={tab === 'PRODUCE' ? m.tabOn : m.tab} onClick={() => { setTab('PRODUCE'); setGrupo('') }}>
            Lo que producimos ({nProduce})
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
          <p style={{ ...m.msg, color: 'var(--danger)' }}>{error}</p>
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
                    <tr key={it.product_id} style={{ background: i % 2 ? 'var(--surface)' : 'transparent' }}>
                      <td style={{ ...m.td, fontWeight: 600 }}>{it.nombre}</td>
                      <td style={{ ...m.td, color: 'var(--ink-muted)', fontSize: '12px' }}>{it.sub_condition || it.condition}</td>
                      <td style={{ ...m.td, textAlign: 'right', fontWeight: 800, fontSize: '17px', color: colorStock(it) }}>
                        {it.cantidad === null ? 'sin contar' : `${fmtNum(it.cantidad)} ${it.unidad}`}
                        {it.unidades !== null && it.unidad !== 'UNIDAD' && (
                          <div style={{ fontSize: '11px', color: 'var(--ink-muted)', fontWeight: 400 }}>{fmtNum(it.unidades)} u.</div>
                        )}
                      </td>
                      <td style={{ ...m.td, textAlign: 'right', color: hoy ? 'var(--info)' : 'var(--ink-muted)' }}>
                        {hoy ? `${fmtNum(hoy)} ${it.unidad}` : '—'}
                      </td>
                      <td style={{ ...m.td, color: 'var(--ink-muted)', fontSize: '11px' }}>{fmtFecha(it.ultimo_conteo)}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}

        <div style={m.pie}>
          <span><b style={{ color: 'var(--ok)' }}>●</b> ok</span>
          <span><b style={{ color: 'var(--warn-ink)' }}>●</b> bajo mínimo</span>
          <span><b style={{ color: 'var(--danger)' }}>●</b> sin stock</span>
          <span><b style={{ color: 'var(--ink-muted)' }}>●</b> sin contar</span>
          <span style={{ marginLeft: 'auto' }}>{visibles.length} productos</span>
        </div>
      </div>
    </div>
  )
}

const m = {
  overlay:  { position: 'fixed', inset: 0, background: 'rgba(28,28,26,.45)', zIndex: 100, display: 'flex', alignItems: 'center', justifyContent: 'center' },
  modal:    { background: 'var(--bg)', border: '1px solid var(--line)', borderRadius: '12px', width: '96%', maxWidth: '1100px', height: '90vh', display: 'flex', flexDirection: 'column', overflow: 'hidden' },
  header:   { display: 'flex', alignItems: 'center', gap: '12px', padding: '14px 20px', borderBottom: '1px solid var(--line)', flexShrink: 0 },
  titulo:   { color: 'var(--info)', fontWeight: '700', fontSize: '17px' },
  sub:      { color: 'var(--ink-muted)', fontSize: '12px', marginRight: 'auto' },
  barra:    { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px', padding: '10px 20px', borderBottom: '1px solid var(--line-soft)', flexShrink: 0 },
  tab:      { background: 'none', border: '1px solid var(--line)', borderRadius: '6px', color: 'var(--ink-muted)', fontSize: '14px', padding: '8px 14px', cursor: 'pointer' },
  tabOn:    { background: 'var(--info-bg)', border: '1px solid var(--info)', borderRadius: '6px', color: 'var(--info)', fontSize: '14px', fontWeight: 700, padding: '8px 14px', cursor: 'pointer' },
  select:   { background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: '6px', color: 'var(--ink)', fontSize: '14px', padding: '7px 10px' },
  check:    { color: 'var(--ink)', fontSize: '13px', display: 'flex', alignItems: 'center', gap: '6px' },
  buscador: { marginLeft: 'auto', background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: '6px', color: 'var(--ink)', fontSize: '14px', padding: '7px 10px', outline: 'none', width: '200px' },
  btnAccion:{ background: 'none', border: '1px solid var(--line)', borderRadius: '6px', color: 'var(--info)', fontSize: '13px', padding: '6px 12px', cursor: 'pointer' },
  btnCerrar:{ background: 'none', border: 'none', color: 'var(--ink-muted)', fontSize: '22px', cursor: 'pointer' },
  body:     { overflowY: 'auto', flex: 1 },
  msg:      { color: 'var(--ink-muted)', padding: '2rem', textAlign: 'center' },
  tabla:    { width: '100%', borderCollapse: 'collapse', fontSize: '14px' },
  th:       { background: 'var(--surface)', color: 'var(--ink-muted)', padding: '8px 14px', textAlign: 'left', fontSize: '11px', fontWeight: '700', letterSpacing: '.06em', textTransform: 'uppercase', borderBottom: '1px solid var(--line)', position: 'sticky', top: 0 },
  td:       { color: 'var(--ink)', padding: '9px 14px', borderBottom: '1px solid var(--line-soft)' },
  pie:      { display: 'flex', gap: '16px', padding: '8px 20px', borderTop: '1px solid var(--line)', color: 'var(--ink-muted)', fontSize: '12px', flexShrink: 0 },
}
