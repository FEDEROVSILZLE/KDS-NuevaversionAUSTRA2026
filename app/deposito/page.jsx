'use client'
import { pedirConfirmacion } from '@/components/Dialogo'
import { useSession, signOut } from 'next-auth/react'
import { useRouter } from 'next/navigation'
import { useState, useEffect, useCallback } from 'react'

// Devuelve YYYY-MM-DD en timezone Argentina, con offset de días
function fechaEnAR(offsetDias = 0) {
  const d = new Date()
  d.setDate(d.getDate() + offsetDias)
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Argentina/Buenos_Aires',
    year: 'numeric', month: '2-digit', day: '2-digit'
  }).format(d)
}

function fechaLegible(str) {
  if (!str) return '—'
  const soloFecha = typeof str === 'string' ? str.split('T')[0] : str
  const d = new Date(soloFecha + 'T12:00:00')
  if (isNaN(d)) return '—'
  return new Intl.DateTimeFormat('es-AR', {
    timeZone: 'America/Argentina/Buenos_Aires',
    day: '2-digit', month: '2-digit', year: 'numeric'
  }).format(d)
}

function sigla(nombre) {
  if (!nombre) return '?'
  return nombre.split(/\s+/).map(w => w[0]).join('').toUpperCase().slice(0, 4)
}

export default function DepositoPage() {
  const { data: session, status } = useSession()
  const router = useRouter()

  const [vista, setVista]                   = useState('landing')
  const [tabActivo, setTabActivo]           = useState('total')
  const [datos, setDatos]                   = useState(null)
  const [loading, setLoading]               = useState(false)
  const [cantidades, setCantidades]         = useState({})
  const [listos, setListos]                 = useState({})
  const [enviando, setEnviando]             = useState(false)
  const [toast, setToast]                   = useState(null)
  // Default: mañana (pedidos hechos anoche)
  const [fechaSeleccionada, setFechaSeleccionada] = useState(fechaEnAR(1))
  const [sucursalSeleccionada, setSucursalSeleccionada] = useState('')
  // "Para cargar": lo de Fábrica / Fraccionado que Depósito controla al subir al camión
  const [carga, setCarga]                   = useState(null)
  const [cantCarga, setCantCarga]           = useState({})
  const [selCarga, setSelCarga]             = useState({})

  useEffect(() => {
    if (status === 'unauthenticated') router.push('/')
  }, [status, router])

  useEffect(() => {
    if (!datos?.por_sucursal?.length) return
    setSucursalSeleccionada(prev =>
      prev && datos.por_sucursal.some(s => s.branch_code === prev)
        ? prev
        : datos.por_sucursal[0].branch_code
    )
  }, [datos])

  const sucursalActual = tabActivo === 'sucursales'
    ? (datos?.por_sucursal?.find(s => s.branch_code === sucursalSeleccionada) || datos?.por_sucursal?.[0] || null)
    : null

  const idsSucursalActual = sucursalActual ? new Set(sucursalActual.items.map(i => i.id)) : null

  const listosRelevantes = idsSucursalActual
    ? Object.entries(listos).filter(([id, v]) => v && idsSucursalActual.has(id))
    : Object.entries(listos).filter(([, v]) => v)

  const hayListos   = listosRelevantes.length > 0
  const totalListos = listosRelevantes.length

  const mostrarToast = (msg, tipo = 'ok') => {
    setToast({ msg, tipo })
    setTimeout(() => setToast(null), 3500)
  }

  const cargarPedidos = useCallback(async (fecha) => {
    setLoading(true)
    const f = fecha || fechaSeleccionada
    try {
      const res = await fetch(`/api/deposito/pedidos?fecha=${f}`)
      if (!res.ok) throw new Error()
      const data = await res.json()
      setDatos(data)

      const initCant = {}
      const initListos = {}
      data.por_sucursal.forEach(suc => {
        suc.items.forEach(item => {
          initCant[item.id]   = item.confirmed_quantity ?? item.requested_quantity
          initListos[item.id] = item.item_status === 'READY_FOR_PICKUP'
        })
      })
      setCantidades(initCant)
      setListos(initListos)
    } catch {
      mostrarToast('Error al cargar pedidos', 'err')
    } finally {
      setLoading(false)
    }
  }, [fechaSeleccionada])

  const cargarParaCargar = useCallback(async (fecha) => {
    setLoading(true)
    const f = fecha || fechaSeleccionada
    try {
      const res = await fetch(`/api/deposito/cargar?fecha=${f}`)
      if (!res.ok) throw new Error()
      const data = await res.json()
      const init = {}
      data.forEach(suc => suc.items.forEach(i => { init[i.id] = i.confirmed_quantity ?? i.requested_quantity }))
      setCarga(data)
      setCantCarga(init)
      setSelCarga({})
    } catch {
      mostrarToast('Error al cargar lo de Fábrica y Fraccionado', 'err')
    } finally {
      setLoading(false)
    }
  }, [fechaSeleccionada])

  const cambiarFecha = (nuevaFecha) => {
    setFechaSeleccionada(nuevaFecha)
    if (vista === 'cargar') { setCarga(null); cargarParaCargar(nuevaFecha) }
    else { setDatos(null); cargarPedidos(nuevaFecha) }
  }

  const irAPedidos = () => {
    setVista('pedidos')
    cargarPedidos()
  }

  const irACargar = () => {
    setVista('cargar')
    cargarParaCargar()
  }

  // ── "No se envía": el ítem no sale; el pedido se cierra igual ──
  const noSeEnvia = async (items, recargar) => {
    if (!items.length) return
    const ok = await pedirConfirmacion({
      titulo: 'No se envía',
      mensaje: items.length === 1
        ? `${items[0].product_name} no sale para la sucursal. Queda en 0 y el pedido se cierra sin ese ítem.`
        : `${items.length} ítems no salen para la sucursal. Quedan en 0 y el pedido se cierra sin ellos.`,
      detalle: items.length > 1 ? items.map(i => [i.product_name, `${i.requested_quantity} ${String(i.unit || '').toLowerCase()}`]) : undefined,
      textoConfirmar: 'No se envía',
      peligro: true,
    })
    if (!ok) return
    try {
      const res = await fetch('/api/pedidos/no-se-envia', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ como: 'DEPOSITO', item_ids: items.map(i => i.id) }),
      })
      if (!res.ok) throw new Error()
      const { marcados, rechazados = 0 } = await res.json()
      if (rechazados > 0) mostrarToast(`${marcados} marcado${marcados !== 1 ? 's' : ''} · ${rechazados} ya había${rechazados > 1 ? 'n' : ''} salido o cambiado. Se actualizó la lista.`, 'err')
      else mostrarToast(`${marcados} ítem${marcados !== 1 ? 's' : ''} marcado${marcados !== 1 ? 's' : ''} como No se envía`)
    } catch {
      mostrarToast('Error al marcar No se envía', 'err')
    }
    recargar()
  }

  // ── OK de carga de lo que preparó Fábrica / Fraccionado ──
  const okDeCarga = async () => {
    const lista = (carga || []).flatMap(suc => suc.items).filter(i => i.listo && selCarga[i.id])
    if (!lista.length) { mostrarToast('Marcá al menos un ítem cargado', 'err'); return }
    if (!(await pedirConfirmacion({
      titulo: 'OK de carga',
      mensaje: `${lista.length} ítem${lista.length > 1 ? 's' : ''} pasa${lista.length > 1 ? 'n' : ''} a Remitos con estas cantidades:`,
      detalle: lista.map(i => [i.product_name, `${cantCarga[i.id]} ${String(i.unit || '').toLowerCase()}`]),
      textoConfirmar: 'Confirmar carga',
    }))) return
    setEnviando(true)
    try {
      const res = await fetch('/api/deposito/cargar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cargas: lista.map(i => ({ item_id: i.id, cantidad: Number(cantCarga[i.id]) })) }),
      })
      if (!res.ok) throw new Error()
      const { cargados, rechazados = 0 } = await res.json()
      if (rechazados > 0) mostrarToast(`${cargados} cargado${cargados !== 1 ? 's' : ''} · ${rechazados} ya no estaba${rechazados > 1 ? 'n' : ''} disponible${rechazados > 1 ? 's' : ''}. Se actualizó la lista.`, 'err')
      else mostrarToast(`${cargados} ítem${cargados !== 1 ? 's' : ''} cargado${cargados !== 1 ? 's' : ''} ✓ — ya están en Remitos`)
      cargarParaCargar()
    } catch {
      mostrarToast('Error al confirmar la carga', 'err')
    } finally {
      setEnviando(false)
    }
  }

  const confirmar = async () => {
    const payload = listosRelevantes
      .map(([item_id]) => ({
        item_id,
        listo: true,
        confirmed_quantity: Number(cantidades[item_id]),
      }))

    if (!payload.length) { mostrarToast('Marcá al menos un item como listo', 'err'); return }
    if (!(await pedirConfirmacion({ titulo: 'Confirmar pickeo', mensaje: `Se marcan ${payload.length} ítem${payload.length > 1 ? 's' : ''} como pickeados.`, textoConfirmar: 'Confirmar pickeados' }))) return

    setEnviando(true)
    try {
      const res = await fetch('/api/deposito/pedidos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirmaciones: payload }),
      })
      if (!res.ok) throw new Error()
      const { confirmados, rechazados = 0 } = await res.json()
      if (rechazados > 0) {
        mostrarToast(`${confirmados} confirmado${confirmados !== 1 ? 's' : ''} · ${rechazados} ya no estaba${rechazados > 1 ? 'n' : ''} pendiente${rechazados > 1 ? 's' : ''} (otra pantalla o ya despachado). Se actualizó la lista.`, 'err')
      } else {
        mostrarToast(`${confirmados} item${confirmados > 1 ? 's' : ''} confirmado${confirmados > 1 ? 's' : ''} ✓`)
      }
      cargarPedidos()
    } catch {
      mostrarToast('Error al confirmar', 'err')
    } finally {
      setEnviando(false)
    }
  }

  const toggleSucursal = (suc, valor) => {
    const update = {}
    suc.items.filter(i => i.item_status !== 'READY_FOR_PICKUP').forEach(i => { update[i.id] = valor })
    setListos(prev => ({ ...prev, ...update }))
  }

  if (status === 'loading') return (
    <div style={s.page}><p style={{ color: 'var(--ink-muted)', margin: 'auto' }}>Cargando...</p></div>
  )

  return (
    <div style={s.page}>

      {toast && (
        <div style={{ ...s.toast, background: toast.tipo === 'err' ? 'var(--danger-bg)' : 'var(--ok-bg)', borderColor: toast.tipo === 'err' ? 'var(--danger)' : 'var(--ok)' }}>
          {toast.msg}
        </div>
      )}

      <header style={s.header}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          {vista !== 'landing' && (
            <button style={s.btnBack} onClick={() => setVista('landing')}>← Volver</button>
          )}
          <span style={s.logoBlanco}>AUSTRA</span>
          <span style={s.logoCyan}>DEPÓSITO</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <span style={s.userLabel}>{session?.user?.name}</span>
          <button style={s.btnSalir} onClick={() => signOut({ callbackUrl: '/' })}>Salir</button>
        </div>
      </header>

      {/* ══ LANDING ══ */}
      {vista === 'landing' && (
        <main style={{ ...s.main, alignItems: 'center', justifyContent: 'center', flexDirection: 'column' }}>
          <h2 style={s.titulo}>Sector Depósito</h2>
          <div style={{ display: 'flex', gap: '16px', flexWrap: 'wrap', justifyContent: 'center', marginTop: '1.5rem' }}>
            <button style={s.btnLanding} onClick={irAPedidos}>
              <span style={{ fontSize: '2rem' }}>📦</span>
              <span>Pedidos del día</span>
              <span style={s.btnSub}>Ver y pickear mercadería</span>
            </button>
            <button style={s.btnLanding} onClick={irACargar}>
              <span style={{ fontSize: '2rem' }}>🚚</span>
              <span>Para cargar</span>
              <span style={s.btnSub}>Fábrica y Fraccionado · OK de carga</span>
            </button>
          </div>
        </main>
      )}

      {/* ══ PEDIDOS ══ */}
      {vista === 'pedidos' && (
        <main style={s.main}>

          {/* ── Selector de fecha ── */}
          <div style={s.fechaBar}>
            <button
              style={{ ...s.btnFechaShortcut, ...(fechaSeleccionada === fechaEnAR(0) ? s.btnFechaActivo : {}) }}
              onClick={() => cambiarFecha(fechaEnAR(0))}
            >
              Hoy
            </button>
            <button
              style={{ ...s.btnFechaShortcut, ...(fechaSeleccionada === fechaEnAR(1) ? s.btnFechaActivo : {}) }}
              onClick={() => cambiarFecha(fechaEnAR(1))}
            >
              Mañana
            </button>
            <input
              type="date"
              value={fechaSeleccionada}
              onChange={e => cambiarFecha(e.target.value)}
              style={s.inputFecha}
            />
            <span style={s.fechaLabel}>
              Pendientes hasta: <strong style={{ color: 'var(--info)' }}>{fechaLegible(fechaSeleccionada)}</strong>
            </span>
          </div>

          {/* Tabs */}
          <div style={s.tabs}>
            <button style={{ ...s.tab, ...(tabActivo === 'total' ? s.tabActivo : {}) }} onClick={() => setTabActivo('total')}>
              Pedido total
            </button>
            <button style={{ ...s.tab, ...(tabActivo === 'sucursales' ? s.tabActivo : {}) }} onClick={() => setTabActivo('sucursales')}>
              Por sucursales
            </button>
          </div>

          {loading ? (
            <div style={{ padding: '3rem', textAlign: 'center', color: 'var(--ink-muted)' }}>Cargando pedidos...</div>
          ) : !datos ? null : (
            <>
              {/* ── TAB TOTAL ── */}
              {tabActivo === 'total' && (
                <div>
                  <p style={s.subtitulo}>Mercadería total a pickear — pendientes hasta {fechaLegible(fechaSeleccionada)}</p>
                  <div style={{ overflowX: 'auto' }}>
                    <table style={s.tabla}>
                      <thead>
                        <tr>
                          <th style={s.th}>Producto</th>
                          <th style={{ ...s.th, width: '80px' }}>Categoría</th>
                          <th style={{ ...s.th, width: '120px', textAlign: 'center' }}>Total pedido</th>
                          <th style={{ ...s.th, width: '120px', textAlign: 'center' }}>Confirmado</th>
                          <th style={{ ...s.th, width: '70px' }}>Un.</th>
                        </tr>
                      </thead>
                      <tbody>
                        {datos.total.length === 0 ? (
                          <tr><td colSpan={5} style={{ ...s.td, textAlign: 'center', color: 'var(--ink-muted)', padding: '2rem' }}>Sin pedidos pendientes para esta fecha</td></tr>
                        ) : datos.total.map(item => (
                          <tr key={item.product_id}>
                            <td style={s.td}>{item.product_name}</td>
                            <td style={{ ...s.td, fontSize: '11px', color: 'var(--ink-muted)' }}>{item.sub_condition || '—'}</td>
                            <td style={{ ...s.td, textAlign: 'center', fontWeight: '700', color: 'var(--info)' }}>{item.total_requested}</td>
                            <td style={{ ...s.td, textAlign: 'center', fontWeight: '700', color: 'var(--ok)' }}>{item.total_confirmed || '—'}</td>
                            <td style={{ ...s.td, color: 'var(--ink-muted)', fontSize: '12px' }}>{item.unit}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* ── TAB POR SUCURSALES ── */}
              {tabActivo === 'sucursales' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
                  {datos.por_sucursal.length === 0 ? (
                    <p style={{ textAlign: 'center', color: 'var(--ink-muted)', padding: '2rem' }}>Sin pedidos pendientes para esta fecha</p>
                  ) : (
                    <>
                      <div style={s.selectorSucursalBar}>
                        <label style={s.selectorSucursalLabel}>Sucursal:</label>
                        <select
                          value={sucursalActual?.branch_code || ''}
                          onChange={e => setSucursalSeleccionada(e.target.value)}
                          style={s.selectSucursal}
                        >
                          {datos.por_sucursal.map(op => (
                            <option key={op.branch_code} value={op.branch_code}>
                              {op.branch_name || op.branch_code}
                            </option>
                          ))}
                        </select>
                      </div>

                      {sucursalActual && (() => {
                    const suc           = sucursalActual
                    const pendientes    = suc.items.filter(i => i.item_status !== 'READY_FOR_PICKUP')
                    const todosMarcados = pendientes.length > 0 && pendientes.every(i => listos[i.id])

                    return (
                      <div key={suc.branch_code} style={s.sucCard}>
                        <div style={s.sucHeader}>
                          <div style={s.sucSigla}>{sigla(suc.branch_name)}</div>
                          <div style={{ flex: 1 }}>
                            <div style={s.sucNombre}>{suc.branch_name || suc.branch_code}</div>
                            <div style={s.sucFecha}>Entrega: {fechaLegible(suc.delivery_date)}</div>
                          </div>
                          {pendientes.length > 0 && (
                            <button
                              style={{ ...s.btnToggleAll, background: todosMarcados ? 'var(--ok-bg)' : 'var(--surface)', borderColor: todosMarcados ? 'var(--ok)' : 'var(--line)', color: todosMarcados ? 'var(--ok)' : 'var(--ink-2)' }}
                              onClick={() => toggleSucursal(suc, !todosMarcados)}
                            >
                              {todosMarcados ? '✓ Todo marcado' : 'Marcar todo'}
                            </button>
                          )}
                        </div>

                        <table style={s.tabla}>
                          <thead>
                            <tr>
                              <th style={s.th}>Producto</th>
                              <th style={{ ...s.th, width: '100px', textAlign: 'center' }}>Pedido</th>
                              <th style={{ ...s.th, width: '120px', textAlign: 'center' }}>Cantidad</th>
                              <th style={{ ...s.th, width: '80px', textAlign: 'center' }}>Pickeado</th>
                              <th style={{ ...s.th, width: '110px', textAlign: 'center' }}>No envía</th>
                            </tr>
                          </thead>
                          <tbody>
                            {suc.items.map(item => {
                              const estaListo    = listos[item.id] || false
                              const yaConfirmado = item.item_status === 'READY_FOR_PICKUP'
                              const cant         = cantidades[item.id] ?? item.requested_quantity

                              return (
                                <tr key={item.id} style={{ background: estaListo || yaConfirmado ? 'var(--ok-bg)' : 'transparent' }}>
                                  <td style={{ ...s.td, textDecoration: yaConfirmado ? 'line-through' : 'none', color: yaConfirmado ? 'var(--ink-muted)' : 'var(--ink)' }}>
                                    {item.product_name}
                                  </td>
                                  <td style={{ ...s.td, textAlign: 'center', color: 'var(--info)', fontWeight: '600' }}>
                                    {item.requested_quantity} {item.unit}
                                  </td>
                                  <td style={{ ...s.td, textAlign: 'center' }}>
                                    <input
                                      type="number" min="0" value={cant}
                                      disabled={yaConfirmado}
                                      onChange={e => setCantidades(prev => ({ ...prev, [item.id]: Math.max(0, parseFloat(e.target.value) || 0) }))}
                                      onClick={e => e.target.select()}
                                      style={{ ...s.inputCantidad, opacity: yaConfirmado ? 0.5 : 1, cursor: yaConfirmado ? 'not-allowed' : 'text', borderColor: Number(cant) !== item.requested_quantity ? 'var(--warn)' : 'var(--line)' }}
                                    />
                                  </td>
                                  <td style={{ ...s.td, textAlign: 'center' }}>
                                    {yaConfirmado ? (
                                      <span style={{ color: 'var(--ok)', fontWeight: '700', fontSize: '16px' }}>✓</span>
                                    ) : (
                                      <input type="checkbox" checked={estaListo}
                                        onChange={e => setListos(prev => ({ ...prev, [item.id]: e.target.checked }))}
                                        style={{ width: '20px', height: '20px', cursor: 'pointer', accentColor: 'var(--ok)' }}
                                      />
                                    )}
                                  </td>
                                  <td style={{ ...s.td, textAlign: 'center' }}>
                                    {!yaConfirmado && (
                                      <button style={s.btnNoEnvia} onClick={() => noSeEnvia([item], () => cargarPedidos())}>No se envía</button>
                                    )}
                                  </td>
                                </tr>
                              )
                            })}
                          </tbody>
                        </table>
                      </div>
                    )
                  })()}
                    </>
                  )}
                </div>
              )}

              <div style={{ display: 'flex', gap: '10px', justifyContent: 'center', flexWrap: 'wrap', marginTop: '1.5rem', paddingBottom: '2rem' }}>
                <button style={s.btnRecargar} onClick={() => cargarPedidos()}>↻ Recargar</button>
                <button
                  style={{ ...s.btnConfirmar, opacity: (!hayListos || enviando) ? 0.5 : 1, cursor: (!hayListos || enviando) ? 'not-allowed' : 'pointer' }}
                  onClick={confirmar} disabled={!hayListos || enviando}
                >
                  {enviando ? 'Confirmando...' : `✓ Confirmar pickeados${totalListos > 0 ? ` (${totalListos})` : ''}`}
                </button>
              </div>
            </>
          )}
        </main>
      )}

      {/* ══ PARA CARGAR (Fábrica / Fraccionado) ══ */}
      {vista === 'cargar' && (
        <main style={s.main}>
          <div style={s.fechaBar}>
            <button
              style={{ ...s.btnFechaShortcut, ...(fechaSeleccionada === fechaEnAR(0) ? s.btnFechaActivo : {}) }}
              onClick={() => cambiarFecha(fechaEnAR(0))}
            >
              Hoy
            </button>
            <button
              style={{ ...s.btnFechaShortcut, ...(fechaSeleccionada === fechaEnAR(1) ? s.btnFechaActivo : {}) }}
              onClick={() => cambiarFecha(fechaEnAR(1))}
            >
              Mañana
            </button>
            <input type="date" value={fechaSeleccionada} onChange={e => cambiarFecha(e.target.value)} style={s.inputFecha} />
            <span style={s.fechaLabel}>
              Entregas hasta: <strong style={{ color: 'var(--info)' }}>{fechaLegible(fechaSeleccionada)}</strong>
            </span>
          </div>

          <p style={s.subtitulo}>
            Lo que confirmaron Fábrica y Fraccionado. Controlá la cantidad al subirlo al camión: con el OK de carga pasa a Remitos.
          </p>

          {loading ? (
            <div style={{ padding: '3rem', textAlign: 'center', color: 'var(--ink-muted)' }}>Cargando...</div>
          ) : !carga ? null : carga.length === 0 ? (
            <p style={{ textAlign: 'center', color: 'var(--ink-muted)', padding: '2rem' }}>Nada para cargar de Fábrica ni Fraccionado</p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
              {carga.map(suc => {
                const listos       = suc.items.filter(i => i.listo)
                const todosMarcados = listos.length > 0 && listos.every(i => selCarga[i.id])
                return (
                  <div key={suc.branch_code} style={s.sucCard}>
                    <div style={s.sucHeader}>
                      <div style={s.sucSigla}>{sigla(suc.branch_name)}</div>
                      <div style={{ flex: 1 }}>
                        <div style={s.sucNombre}>{suc.branch_name || suc.branch_code}</div>
                        <div style={s.sucFecha}>{listos.length} listo{listos.length !== 1 ? 's' : ''} · {suc.items.length - listos.length} en preparación</div>
                      </div>
                      {listos.length > 0 && (
                        <button
                          style={{ ...s.btnToggleAll, background: todosMarcados ? 'var(--ok-bg)' : 'var(--surface)', borderColor: todosMarcados ? 'var(--ok)' : 'var(--line)', color: todosMarcados ? 'var(--ok)' : 'var(--ink-2)' }}
                          onClick={() => setSelCarga(prev => { const u = { ...prev }; listos.forEach(i => { u[i.id] = !todosMarcados }); return u })}
                        >
                          {todosMarcados ? '✓ Todo marcado' : 'Marcar todo'}
                        </button>
                      )}
                    </div>
                    <table style={s.tabla}>
                      <thead>
                        <tr>
                          <th style={s.th}>Producto</th>
                          <th style={{ ...s.th, width: '110px' }}>De</th>
                          <th style={{ ...s.th, width: '90px', textAlign: 'center' }}>Pedido</th>
                          <th style={{ ...s.th, width: '120px', textAlign: 'center' }}>Sale</th>
                          <th style={{ ...s.th, width: '80px', textAlign: 'center' }}>Cargado</th>
                          <th style={{ ...s.th, width: '110px', textAlign: 'center' }}>No envía</th>
                        </tr>
                      </thead>
                      <tbody>
                        {suc.items.map(item => {
                          const marcado = !!selCarga[item.id]
                          const cant    = cantCarga[item.id] ?? item.requested_quantity
                          return (
                            <tr key={item.id} style={{ background: marcado ? 'var(--ok-bg)' : 'transparent', opacity: item.listo ? 1 : 0.6 }}>
                              <td style={s.td}>
                                {item.product_name}
                                <div style={{ color: 'var(--ink-faint)', fontSize: '11px' }}>{item.order_number}</div>
                              </td>
                              <td style={{ ...s.td, fontSize: '11px', fontWeight: '700', color: 'var(--ink-muted)' }}>
                                {item.sector === 'FRACCIONADO' ? 'FRACCIONADO' : 'FÁBRICA'}
                              </td>
                              <td style={{ ...s.td, textAlign: 'center', color: 'var(--info)', fontWeight: '600' }}>
                                {item.requested_quantity} {item.unit}
                              </td>
                              <td style={{ ...s.td, textAlign: 'center' }}>
                                {item.listo ? (
                                  <input
                                    type="number" min="0" value={cant}
                                    onChange={e => setCantCarga(prev => ({ ...prev, [item.id]: Math.max(0, parseFloat(e.target.value) || 0) }))}
                                    onClick={e => e.target.select()}
                                    style={{ ...s.inputCantidad, borderColor: Number(cant) !== item.requested_quantity ? 'var(--warn)' : 'var(--line)' }}
                                  />
                                ) : (
                                  <span style={{ color: 'var(--ink-muted)', fontSize: '12px' }}>en preparación</span>
                                )}
                              </td>
                              <td style={{ ...s.td, textAlign: 'center' }}>
                                {item.listo && (
                                  <input type="checkbox" checked={marcado}
                                    onChange={e => setSelCarga(prev => ({ ...prev, [item.id]: e.target.checked }))}
                                    style={{ width: '20px', height: '20px', cursor: 'pointer', accentColor: 'var(--ok)' }}
                                  />
                                )}
                              </td>
                              <td style={{ ...s.td, textAlign: 'center' }}>
                                <button style={s.btnNoEnvia} onClick={() => noSeEnvia([item], () => cargarParaCargar())}>No se envía</button>
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                )
              })}
            </div>
          )}

          {carga && (
            <div style={{ display: 'flex', gap: '10px', justifyContent: 'center', flexWrap: 'wrap', marginTop: '1.5rem', paddingBottom: '2rem' }}>
              <button style={s.btnRecargar} onClick={() => cargarParaCargar()}>↻ Recargar</button>
              {(() => {
                const n = carga.flatMap(x => x.items).filter(i => i.listo && selCarga[i.id]).length
                return (
                  <button
                    style={{ ...s.btnConfirmar, opacity: (!n || enviando) ? 0.5 : 1, cursor: (!n || enviando) ? 'not-allowed' : 'pointer' }}
                    onClick={okDeCarga} disabled={!n || enviando}
                  >
                    {enviando ? 'Confirmando...' : `✓ OK de carga${n ? ` (${n})` : ''}`}
                  </button>
                )
              })()}
            </div>
          )}
        </main>
      )}
    </div>
  )
}

const s = {
  page:              { minHeight: '100vh', display: 'flex', flexDirection: 'column', background: 'var(--bg)', fontFamily: 'var(--font-ui)' },
  header:            { display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 24px', borderBottom: '1px solid var(--surface-3)', background: 'var(--surface)', flexShrink: 0 },
  logoBlanco:        { color: 'var(--ink)', fontSize: '1rem', fontWeight: '700', letterSpacing: '.06em' },
  logoCyan:          { color: 'var(--info)', fontSize: '1rem', fontWeight: '700', letterSpacing: '.06em' },
  userLabel:         { color: 'var(--ink-muted)', fontSize: '13px' },
  btnSalir:          { background: 'none', border: '1px solid var(--line)', borderRadius: '5px', color: 'var(--ink-muted)', fontSize: '12px', padding: '4px 10px', cursor: 'pointer' },
  btnBack:           { background: 'none', border: '1px solid var(--line)', borderRadius: '6px', color: 'var(--ink-2)', fontSize: '13px', padding: '5px 12px', cursor: 'pointer' },
  main:              { flex: 1, padding: '1.5rem 2rem', maxWidth: '1100px', width: '100%', margin: '0 auto', display: 'flex', flexDirection: 'column' },
  titulo:            { color: 'var(--ink)', fontSize: '1.5rem', fontWeight: '700', textAlign: 'center' },
  subtitulo:         { color: 'var(--ink-2)', fontSize: '14px', textAlign: 'center', marginBottom: '1rem' },
  btnLanding:        { background: 'var(--surface)', border: '2px solid var(--info)', borderRadius: '12px', color: 'var(--ink)', fontSize: '15px', fontWeight: '700', padding: '2rem 2.5rem', cursor: 'pointer', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px', minWidth: '200px' },
  btnSub:            { color: 'var(--ink-muted)', fontSize: '11px', fontWeight: '400' },
  // Selector de fecha
  fechaBar:          { display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '1rem', flexWrap: 'wrap', padding: '10px 14px', background: 'var(--surface)', borderRadius: '8px', border: '1px solid var(--surface-3)' },
  btnFechaShortcut:  { background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: '6px', color: 'var(--ink-2)', fontSize: '12px', fontWeight: '600', padding: '5px 14px', cursor: 'pointer' },
  btnFechaActivo:    { background: 'var(--info-bg)', border: '1px solid var(--info)', color: 'var(--info)' },
  inputFecha:        { background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: '6px', color: 'var(--ink)', fontSize: '13px', padding: '5px 10px', cursor: 'pointer', outline: 'none' },
  fechaLabel:        { color: 'var(--ink-muted)', fontSize: '12px', marginLeft: '4px' },
  // Resto
  tabs:              { display: 'flex', gap: '4px', marginBottom: '1rem', borderBottom: '1px solid var(--line)' },
  tab:               { background: 'none', border: 'none', color: 'var(--ink-muted)', fontSize: '14px', fontWeight: '600', padding: '8px 20px', cursor: 'pointer', borderBottom: '2px solid transparent' },
  tabActivo:         { color: 'var(--info)', borderBottom: '2px solid var(--info)' },
  selectorSucursalBar:   { display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '4px' },
  selectorSucursalLabel: { color: 'var(--ink-2)', fontSize: '12px', fontWeight: '600' },
  selectSucursal:        { background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: '6px', color: 'var(--ink)', fontSize: '13px', fontWeight: '600', padding: '6px 12px', cursor: 'pointer', outline: 'none', minWidth: '220px' },
  tabla:             { width: '100%', borderCollapse: 'collapse', fontSize: '13px' },
  th:                { background: 'var(--bg)', color: 'var(--ink-muted)', padding: '8px 12px', textAlign: 'left', fontSize: '11px', fontWeight: '700', letterSpacing: '.06em', textTransform: 'uppercase', borderBottom: '1px solid var(--line)', position: 'sticky', top: 0 },
  td:                { color: 'var(--ink)', padding: '8px 12px', borderBottom: '1px solid var(--line-soft)' },
  inputCantidad:     { background: 'var(--bg)', border: '1px solid var(--line)', borderRadius: '5px', color: 'var(--ink)', fontSize: '14px', fontWeight: '600', padding: '4px 6px', width: '80px', textAlign: 'center', outline: 'none' },
  sucCard:           { background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: '10px', overflow: 'hidden' },
  sucHeader:         { display: 'flex', alignItems: 'center', gap: '12px', padding: '12px 16px', background: 'var(--bg)', borderBottom: '1px solid var(--line)' },
  sucSigla:          { background: 'var(--info)', color: 'var(--on-solid)', fontWeight: '900', fontSize: '18px', padding: '4px 10px', borderRadius: '6px', letterSpacing: '1px' },
  sucNombre:         { color: 'var(--ink)', fontWeight: '700', fontSize: '14px' },
  sucFecha:          { color: 'var(--ink-muted)', fontSize: '11px' },
  btnToggleAll:      { border: '1px solid', borderRadius: '6px', fontSize: '12px', fontWeight: '600', padding: '5px 12px', cursor: 'pointer' },
  btnRecargar:       { background: 'none', border: '1px solid var(--line)', borderRadius: '7px', color: 'var(--ink-2)', fontSize: '13px', fontWeight: '600', padding: '10px 20px', cursor: 'pointer' },
  btnNoEnvia:        { background: 'none', border: '1px solid var(--danger)', borderRadius: '6px', color: 'var(--danger)', fontSize: '12px', fontWeight: '600', padding: '5px 10px', cursor: 'pointer', whiteSpace: 'nowrap' },
  btnConfirmar:      { background: 'var(--ok)', border: 'none', borderRadius: '7px', color: 'var(--on-solid)', fontSize: '13px', fontWeight: '700', padding: '10px 24px', cursor: 'pointer' },
  toast:             { position: 'fixed', bottom: '24px', right: '24px', border: '1px solid', borderRadius: '8px', color: 'var(--ink)', fontSize: '13px', fontWeight: '600', padding: '12px 20px', zIndex: 200 },
}
