'use client'
import { pedirConfirmacion } from '@/components/Dialogo'
import { ArrowClockwise, ArrowLeft, Check, CheckCircle, ClipboardText, NotePencil, Package, X } from '@phosphor-icons/react'
import { useSession, signOut } from 'next-auth/react'
import { useRouter } from 'next/navigation'
import { useState, useEffect, useCallback, useRef } from 'react'
import ProduccionDiaria from '@/components/ProduccionDiaria'

function fechaHoy() {
  return new Intl.DateTimeFormat('es-AR', {
    timeZone: 'America/Argentina/Buenos_Aires',
    year: 'numeric', month: '2-digit', day: '2-digit'
  }).format(new Date()).split('/').reverse().join('-')
}

function fechaLegible(str) {
  if (!str) return ''
  return new Intl.DateTimeFormat('es-AR', {
    timeZone: 'America/Argentina/Buenos_Aires',
    day: '2-digit', month: '2-digit', year: 'numeric'
  }).format(new Date(str))
}

function sigla(nombre) {
  if (!nombre) return '?'
  return nombre.split(/\s+/).map(w => w[0]).join('').toUpperCase().slice(0, 4)
}

// ─── Modal de fraccionamiento ─────────────────────────────────────────────────
// ── Etiquetas físicas del bulk ───────────────────────────────────────────────
// Color del día en que Cocina produjo el bulk (el mismo código de colores que las
// etiquetas de las bandejas). Índice 0 = lunes … 6 = domingo.
const COLORES_DIA = [
  { nombre: 'Lunes',     corto: 'LUN', fondo: '#FFFFFF', texto: '#1C1C1A' },
  { nombre: 'Martes',    corto: 'MAR', fondo: '#F2C230', texto: '#1C1C1A' },
  { nombre: 'Miércoles', corto: 'MIÉ', fondo: '#2E8B47', texto: '#FFFFFF' },
  { nombre: 'Jueves',    corto: 'JUE', fondo: '#E8772E', texto: '#1C1C1A' },
  { nombre: 'Viernes',   corto: 'VIE', fondo: '#F4A6C6', texto: '#1C1C1A' },
  { nombre: 'Sábado',    corto: 'SÁB', fondo: '#2D63C8', texto: '#FFFFFF' },
  { nombre: 'Domingo',   corto: 'DOM', fondo: '#C62828', texto: '#FFFFFF' },
]

function fechaCorta(str) {
  if (!str) return ''
  const d = new Date(str)
  return `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}

// Cuadrado con el color del día de producción, como la etiqueta pegada en la bandeja
function EtiquetaDia({ lote, chica = false }) {
  const c = COLORES_DIA[lote.dia_semana] || COLORES_DIA[0]
  const lado = chica ? 40 : 60
  return (
    <div
      role="img"
      aria-label={`Producido el ${c.nombre.toLowerCase()} ${fechaCorta(lote.produced_at)}`}
      title={`Producido el ${c.nombre.toLowerCase()} ${fechaCorta(lote.produced_at)}`}
      style={{
        width: lado, height: lado, flexShrink: 0, boxSizing: 'border-box',
        background: c.fondo, color: c.texto, border: '2px solid var(--ink)', borderRadius: '2px',
        display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', lineHeight: 1.05,
      }}
    >
      <span style={{ fontFamily: 'var(--font-cond)', fontWeight: 700, fontSize: chica ? '14px' : '19px' }}>{c.corto}</span>
      {!chica && <span style={{ fontFamily: 'var(--font-num)', fontSize: '12px', fontWeight: 600 }}>{fechaCorta(lote.produced_at)}</span>}
    </div>
  )
}

// Cuadrado rojo con el número de bandeja (la etiqueta roja que marca cada bandeja)
function EtiquetaBandeja({ numero, chica = false }) {
  if (numero == null) return null
  const lado = chica ? 40 : 60
  return (
    <div
      role="img"
      aria-label={`Bandeja ${numero}`}
      title={`Bandeja ${numero}`}
      style={{
        width: lado, height: lado, flexShrink: 0, boxSizing: 'border-box',
        background: '#C62828', color: '#FFFFFF', border: '2px solid var(--ink)', borderRadius: '2px',
        display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', lineHeight: 1.05,
      }}
    >
      {!chica && <span style={{ fontSize: '11px', fontWeight: 600, letterSpacing: '.04em' }}>BANDEJA</span>}
      <span style={{ fontFamily: 'var(--font-num)', fontWeight: 700, fontSize: chica ? '17px' : '22px' }}>{numero}</span>
    </div>
  )
}

function ModalFraccionar({ lote, onConfirmar, onCerrar }) {
  const [kg, setKg] = useState(lote.quantity_kg)
  const porciones = lote.fraction_weight_kg
    ? Math.floor(Number(kg) / lote.fraction_weight_kg)
    : null
  const kgUsado = porciones ? porciones * lote.fraction_weight_kg : 0
  const kgResto = Number(lote.quantity_kg) - kgUsado

  return (
    <div style={m.overlay} onClick={onCerrar}>
      <div style={m.modal} onClick={e => e.stopPropagation()}>
        <div style={m.header}>
          <div style={{ display: 'flex', gap: '6px', marginRight: '12px' }}>
            <EtiquetaDia lote={lote} chica />
            <EtiquetaBandeja numero={lote.tray_number} chica />
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <h3 style={m.titulo}>{lote.product_name}</h3>
            <p style={m.subtitulo}>
              Disponible: {lote.quantity_kg} {lote.unit} · Vence: {fechaLegible(lote.expires_at)}
            </p>
          </div>
          <button style={m.btnClose} aria-label="Cerrar" onClick={onCerrar}><X size={20} weight="bold" /></button>
        </div>

        <div style={m.body}>
          <label style={m.label}>Kg a fraccionar</label>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '1rem' }}>
            <input
              type="number"
              min="0"
              max={lote.quantity_kg}
              step={lote.fraction_weight_kg || 0.5}
              value={kg}
              onChange={e => setKg(Math.min(parseFloat(e.target.value) || 0, lote.quantity_kg))}
              onClick={e => e.target.select()}
              style={m.input}
            />
            <button
              style={m.btnTodo}
              onClick={() => setKg(lote.quantity_kg)}
            >
              Todo ({lote.quantity_kg} {lote.unit})
            </button>
          </div>

          {lote.destino && lote.fraction_weight_kg && (
            <p style={{ margin: '0 0 12px', fontSize: '16px', color: 'var(--ink)' }}>
              Se convierte en <b>{lote.destino.nombre}</b>, de {lote.fraction_weight_kg} {lote.unit} cada uno.
            </p>
          )}

          {/* Resultado calculado */}
          {lote.destino && lote.fraction_weight_kg && (
            <div style={m.resumen}>
              <div style={m.resumenItem}>
                <span style={m.resumenLabel}>Unidades</span>
                <span style={{ ...m.resumenValor, color: 'var(--ok)' }}>{porciones}</span>
              </div>
              <div style={m.resumenItem}>
                <span style={m.resumenLabel}>Kg usado</span>
                <span style={m.resumenValor}>{kgUsado.toFixed(3)}</span>
              </div>
              <div style={m.resumenItem}>
                <span style={m.resumenLabel}>Resto bulk</span>
                <span style={{ ...m.resumenValor, color: kgResto > 0.001 ? 'var(--warn-ink)' : 'var(--ok)' }}>
                  {kgResto.toFixed(3)}
                </span>
              </div>
            </div>
          )}

          {(!lote.destino || !lote.fraction_weight_kg) && (
            <p style={{ color: 'var(--danger)', fontSize: '15px', margin: '0 0 1rem' }}>
              Falta definir {!lote.destino ? 'en qué producto se fracciona' : 'los kg por unidad'} de {lote.product_name}.
              Se carga en Admin → Catálogo y stock (columnas "Se fracciona en" y "Kg por unidad").
            </p>
          )}
        </div>

        <div style={m.footer}>
          <button style={m.btnCancelar} onClick={onCerrar}>Cancelar</button>
          <button
            style={{
              ...m.btnConfirmar,
              opacity: (!porciones || porciones === 0) ? 0.5 : 1,
              cursor:  (!porciones || porciones === 0) ? 'not-allowed' : 'pointer',
            }}
            disabled={!lote.destino || !porciones || porciones === 0}
            onClick={() => onConfirmar(lote.id, Number(kg))}
          >
            Fraccionar → {porciones || 0} {lote.destino ? lote.destino.nombre : 'unidades'}
          </button>
        </div>
      </div>
    </div>
  )
}

// ─── Componente principal ─────────────────────────────────────────────────────
export default function FraccionadoPage() {
  const { data: session, status } = useSession()
  const router = useRouter()

  const [vista, setVista]           = useState('landing')
  const [tabActivo, setTabActivo]   = useState('total')
  const [datos, setDatos]           = useState(null)
  const [lotesBulk, setLotesBulk]   = useState([])
  const [loading, setLoading]       = useState(false)
  const [loadingBulk, setLoadingBulk] = useState(false)
  const [cantidades, setCantidades] = useState({})
  const [enviando, setEnviando]     = useState(false)
  const [fraccionando, setFraccionando] = useState(null) // lote activo en modal
  const [toast, setToast]           = useState(null)
  const savingRef = useRef({})

  useEffect(() => {
    if (status === 'unauthenticated') router.push('/')
  }, [status, router])

  const mostrarToast = (msg, tipo = 'ok') => {
    setToast({ msg, tipo })
    setTimeout(() => setToast(null), 3500)
  }

  // ── Cargar pedidos de sucursales ──────────────────────────────────────────
  const cargarPedidos = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch(`/api/fraccionado/pedidos?fecha=${fechaHoy()}`)
      if (!res.ok) throw new Error()
      const data = await res.json()
      setDatos(data)
      const initCant = {}
      data.por_sucursal.forEach(suc => {
        suc.items.forEach(item => {
          initCant[item.id] = item.confirmed_quantity ?? item.requested_quantity
        })
      })
      setCantidades(initCant)
    } catch {
      mostrarToast('Error al cargar pedidos', 'err')
    } finally {
      setLoading(false)
    }
  }, [])

  // ── Cargar lotes bulk pendientes ──────────────────────────────────────────
  const cargarBulk = useCallback(async () => {
    setLoadingBulk(true)
    try {
      const res = await fetch('/api/fraccionado/bulk')
      if (!res.ok) throw new Error()
      setLotesBulk(await res.json())
    } catch {
      mostrarToast('Error al cargar bulk', 'err')
    } finally {
      setLoadingBulk(false)
    }
  }, [])

  const irAPedidos = () => { setVista('pedidos'); cargarPedidos() }
  const irABulk    = () => { setVista('bulk');    cargarBulk() }

  // ── Marcar/desmarcar → guarda en DB ──────────────────────────────────────
  const toggleMarcado = async (item, marcado) => {
    if (savingRef.current[item.id]) return
    savingRef.current[item.id] = true

    setDatos(prev => ({
      ...prev,
      por_sucursal: prev.por_sucursal.map(suc => ({
        ...suc,
        items: suc.items.map(i =>
          i.id === item.id
            ? { ...i, item_status: marcado ? 'IN_PRODUCTION' : 'PENDING_CONFIRMATION' }
            : i
        ),
      })),
    }))

    try {
      await fetch('/api/fraccionado/marcar', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ item_id: item.id, marcado, cantidad: Number(cantidades[item.id]) }),
      })
    } catch {
      mostrarToast('Error al guardar, reintentá', 'err')
    } finally {
      savingRef.current[item.id] = false
    }
  }

  const cambiarCantidad = async (item, valor) => {
    const nueva = Math.max(0, parseFloat(valor) || 0)
    setCantidades(prev => ({ ...prev, [item.id]: nueva }))
    if (item.item_status === 'IN_PRODUCTION') {
      try {
        await fetch('/api/fraccionado/marcar', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ item_id: item.id, marcado: true, cantidad: nueva }),
        })
      } catch { /* silencioso */ }
    }
  }

  const toggleSucursal = async (suc, marcar) => {
    const pendientes = suc.items.filter(i => i.item_status !== 'READY_FOR_PICKUP')
    await Promise.all(pendientes.map(i => toggleMarcado(i, marcar)))
  }

  // ── Confirmar pedidos ─────────────────────────────────────────────────────
  const confirmar = async () => {
    const todosItems = datos.por_sucursal.flatMap(s => s.items)
    const enProceso  = todosItems.filter(i => i.item_status === 'IN_PRODUCTION')
    if (!enProceso.length) { mostrarToast('No hay items marcados', 'err'); return }
    if (!(await pedirConfirmacion({ titulo: 'Confirmar listos', mensaje: `Se marcan ${enProceso.length} ítem${enProceso.length > 1 ? 's' : ''} como listos.`, textoConfirmar: 'Confirmar listos' }))) return

    setEnviando(true)
    try {
      const res = await fetch('/api/fraccionado/pedidos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          confirmaciones: enProceso.map(i => ({
            item_id: i.id, listo: true,
            confirmed_quantity: Number(cantidades[i.id]),
          })),
        }),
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

  // ── Ejecutar fraccionamiento ──────────────────────────────────────────────
  const ejecutarFraccionamiento = async (lot_id, kg_a_fraccionar) => {
    try {
      const res = await fetch('/api/fraccionado/bulk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lot_id, kg_a_fraccionar }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Error al fraccionar')
      setFraccionando(null)
      mostrarToast(`${data.porciones} × ${data.destino} a Depósito${data.kg_resto > 0.001 ? ` · Resto bulk: ${data.kg_resto.toFixed(3)} kg` : ''}`)
      cargarBulk()
    } catch (e) {
      mostrarToast(e.message || 'Error al fraccionar', 'err')
    }
  }

  if (status === 'loading') return (
    <div style={s.page}><p style={{ color: 'var(--ink-muted)', margin: 'auto' }}>Cargando...</p></div>
  )

  const todosItems  = datos?.por_sucursal?.flatMap(s => s.items) || []
  const enProceso   = todosItems.filter(i => i.item_status === 'IN_PRODUCTION').length
  const confirmados = todosItems.filter(i => i.item_status === 'READY_FOR_PICKUP').length
  const pendientes  = todosItems.filter(i => i.item_status === 'PENDING_CONFIRMATION').length

  return (
    <div style={s.page}>

      {/* TOAST */}
      {toast && (
        <div style={{ ...s.toast, background: toast.tipo === 'err' ? 'var(--danger-bg)' : 'var(--ok-bg)', borderColor: toast.tipo === 'err' ? 'var(--danger)' : 'var(--ok)' }}>
          {toast.msg}
        </div>
      )}

      {/* MODAL FRACCIONAR */}
      {fraccionando && (
        <ModalFraccionar
          lote={fraccionando}
          onConfirmar={ejecutarFraccionamiento}
          onCerrar={() => setFraccionando(null)}
        />
      )}

      {/* HEADER */}
      <header style={s.header}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          {vista !== 'landing' && (
            <button style={s.btnBack} onClick={() => setVista('landing')}><ArrowLeft size={16} weight="bold" /> Volver</button>
          )}
          <span style={s.logoBlanco}>AUSTRA</span>
          <span style={s.logoCyan}>FRACCIONADO</span>
        </div>

        {vista === 'pedidos' && datos && (
          <div style={s.progreso}>
            <span style={{ ...s.progresoBadge, background: 'var(--line-soft)', color: 'var(--info)' }}>
              {pendientes} pendiente{pendientes !== 1 ? 's' : ''}
            </span>
            <span style={{ ...s.progresoBadge, background: 'var(--ok-bg)', color: 'var(--warn-ink)' }}>
              {enProceso} en proceso
            </span>
            <span style={{ ...s.progresoBadge, background: 'var(--ok-bg)', color: 'var(--ok)' }}>
              {confirmados} listo{confirmados !== 1 ? 's' : ''}
            </span>
          </div>
        )}

        {vista === 'bulk' && (
          <span style={{ color: 'var(--ink-muted)', fontSize: '13px' }}>
            {lotesBulk.length} lote{lotesBulk.length !== 1 ? 's' : ''} pendiente{lotesBulk.length !== 1 ? 's' : ''}
          </span>
        )}

        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <span style={s.userLabel}>{session?.user?.name}</span>
          <button style={s.btnSalir} onClick={() => signOut({ callbackUrl: '/' })}>Salir</button>
        </div>
      </header>

      {/* ══ LANDING ══ */}
      {vista === 'landing' && (
        <main style={{ ...s.main, alignItems: 'center', justifyContent: 'center', flexDirection: 'column' }}>
          <h2 style={s.titulo}>Sector Fraccionado</h2>
          <div style={{ display: 'flex', gap: '16px', flexWrap: 'wrap', justifyContent: 'center', marginTop: '1.5rem' }}>
            <button style={s.btnLanding} onClick={irAPedidos}>
              <ClipboardText size={36} />
              <span>Pedidos del día</span>
              <span style={s.btnSub}>Pedidos de sucursales</span>
            </button>
            <button style={s.btnLanding} onClick={irABulk}>
              <Package size={36} />
              <span>Bulk pendiente</span>
              <span style={s.btnSub}>Fraccionar de Cocina</span>
              {lotesBulk.length > 0 && (
                <span style={s.badgeBulk}>{lotesBulk.length}</span>
              )}
            </button>
            <button style={s.btnLanding} onClick={() => setVista('produccion')}>
              <NotePencil size={36} />
              <span>Producción del día</span>
              <span style={s.btnSub}>Cargar insumos y producido</span>
            </button>
          </div>
        </main>
      )}

      {/* ══ PRODUCCIÓN DEL DÍA ══ */}
      {vista === 'produccion' && (
        <ProduccionDiaria sectorCode="FRACCIONADO" sectorLabel="Fraccionado" apiPath="/api/fraccionado/produccion" />
      )}

      {/* ══ PEDIDOS DEL DÍA ══ */}
      {vista === 'pedidos' && (
        <main style={s.main}>
          <div style={s.tabs}>
            <button style={{ ...s.tab, ...(tabActivo === 'total' ? s.tabActivo : {}) }}
              onClick={() => setTabActivo('total')}>Pedido total</button>
            <button style={{ ...s.tab, ...(tabActivo === 'sucursales' ? s.tabActivo : {}) }}
              onClick={() => setTabActivo('sucursales')}>Por sucursales</button>
          </div>

          {loading ? (
            <div style={{ padding: '3rem', textAlign: 'center', color: 'var(--ink-muted)' }}>Cargando...</div>
          ) : !datos ? null : (
            <>
              {/* TAB TOTAL */}
              {tabActivo === 'total' && (
                <div style={{ overflowX: 'auto' }}>
                  <table style={s.tabla}>
                    <thead>
                      <tr>
                        <th style={s.th}>Producto</th>
                        <th style={{ ...s.th, width: '120px', textAlign: 'center' }}>Total pedido</th>
                        <th style={{ ...s.th, width: '120px', textAlign: 'center' }}>Confirmado</th>
                        <th style={{ ...s.th, width: '70px' }}>Un.</th>
                      </tr>
                    </thead>
                    <tbody>
                      {datos.total.length === 0 ? (
                        <tr><td colSpan={4} style={{ ...s.td, textAlign: 'center', color: 'var(--ink-muted)', padding: '2rem' }}>Sin pedidos</td></tr>
                      ) : datos.total.map(item => (
                        <tr key={item.product_id}>
                          <td style={s.td}>{item.product_name}</td>
                          <td style={{ ...s.td, textAlign: 'center', fontWeight: '700', color: 'var(--info)' }}>{item.total_requested}</td>
                          <td style={{ ...s.td, textAlign: 'center', fontWeight: '700', color: 'var(--ok)' }}>{item.total_confirmed || '—'}</td>
                          <td style={{ ...s.td, color: 'var(--ink-muted)', fontSize: '12px' }}>{item.unit}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {/* TAB POR SUCURSALES */}
              {tabActivo === 'sucursales' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
                  {datos.por_sucursal.length === 0 ? (
                    <p style={{ textAlign: 'center', color: 'var(--ink-muted)', padding: '2rem' }}>Sin pedidos</p>
                  ) : datos.por_sucursal.map(suc => {
                    const itemsPend   = suc.items.filter(i => i.item_status !== 'READY_FOR_PICKUP')
                    const todosMarcados = itemsPend.length > 0 &&
                      itemsPend.every(i => i.item_status === 'IN_PRODUCTION')

                    return (
                      <div key={suc.branch_code} style={s.sucCard}>
                        <div style={s.sucHeader}>
                          <div style={s.sucSigla}>{sigla(suc.branch_name)}</div>
                          <div style={{ flex: 1 }}>
                            <div style={s.sucNombre}>{suc.branch_name || suc.branch_code}</div>
                            <div style={s.sucFecha}>Entrega: {fechaLegible(suc.delivery_date)}</div>
                          </div>
                          {itemsPend.length > 0 && (
                            <button
                              style={{ ...s.btnToggleAll, background: todosMarcados ? 'var(--ok-bg)' : 'var(--surface)', borderColor: todosMarcados ? 'var(--ok)' : 'var(--line)', color: todosMarcados ? 'var(--ok)' : 'var(--ink-2)' }}
                              onClick={() => toggleSucursal(suc, !todosMarcados)}
                            >
                              {todosMarcados ? <><Check size={14} weight="bold" /> Todo</> : 'Marcar todo'}
                            </button>
                          )}
                        </div>
                        <table style={s.tabla}>
                          <thead>
                            <tr>
                              <th style={s.th}>Producto</th>
                              <th style={{ ...s.th, width: '100px', textAlign: 'center' }}>Pedido</th>
                              <th style={{ ...s.th, width: '110px', textAlign: 'center' }}>Cantidad</th>
                              <th style={{ ...s.th, width: '80px', textAlign: 'center' }}>Listo</th>
                            </tr>
                          </thead>
                          <tbody>
                            {suc.items.map(item => {
                              const yaConf   = item.item_status === 'READY_FOR_PICKUP'
                              const enProc   = item.item_status === 'IN_PRODUCTION'
                              const cant     = cantidades[item.id] ?? item.requested_quantity
                              return (
                                <tr key={item.id} style={{ background: yaConf ? 'var(--ok-bg)' : enProc ? 'var(--ok-bg)' : 'transparent' }}>
                                  <td style={{ ...s.td, textDecoration: yaConf ? 'line-through' : 'none', color: yaConf ? 'var(--ink-muted)' : 'var(--ink)' }}>
                                    {item.product_name}
                                  </td>
                                  <td style={{ ...s.td, textAlign: 'center', color: 'var(--info)', fontWeight: '600' }}>
                                    {item.requested_quantity} {item.unit}
                                  </td>
                                  <td style={{ ...s.td, textAlign: 'center' }}>
                                    <input
                                      type="number" min="0" value={cant} disabled={yaConf}
                                      onChange={e => cambiarCantidad(item, e.target.value)}
                                      onClick={e => e.target.select()}
                                      style={{ ...s.inputCantidad, opacity: yaConf ? 0.5 : 1, cursor: yaConf ? 'not-allowed' : 'text', borderColor: Number(cant) !== item.requested_quantity ? 'var(--warn)' : 'var(--line)' }}
                                    />
                                  </td>
                                  <td style={{ ...s.td, textAlign: 'center' }}>
                                    {yaConf ? (
                                      <Check size={18} weight="bold" color="var(--ok)" aria-label="Listo" />
                                    ) : (
                                      <input type="checkbox" checked={enProc}
                                        onChange={e => toggleMarcado(item, e.target.checked)}
                                        style={{ width: '20px', height: '20px', cursor: 'pointer', accentColor: 'var(--ok)' }}
                                      />
                                    )}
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

              <div style={{ display: 'flex', gap: '10px', justifyContent: 'center', marginTop: '1.5rem', paddingBottom: '2rem' }}>
                <button style={s.btnRecargar} onClick={cargarPedidos}><ArrowClockwise size={18} weight="bold" /> Recargar</button>
                <button
                  style={{ ...s.btnConfirmar, opacity: (!enProceso || enviando) ? 0.5 : 1, cursor: (!enProceso || enviando) ? 'not-allowed' : 'pointer' }}
                  onClick={confirmar} disabled={!enProceso || enviando}
                >
                  {enviando ? 'Confirmando...' : <><Check size={18} weight="bold" /> Confirmar listos{enProceso > 0 ? ` (${enProceso})` : ''}</>}
                </button>
              </div>
            </>
          )}
        </main>
      )}

      {/* ══ BULK PENDIENTE ══ */}
      {vista === 'bulk' && (
        <main style={s.main}>
          <p style={s.subtitulo}>Lotes bulk de Cocina pendientes de fraccionar</p>
          <p style={{ color: 'var(--ink-muted)', fontSize: '12px', textAlign: 'center', marginBottom: '1.5rem' }}>
            Ordenados por fecha de vencimiento. Fraccionar primero los más próximos a vencer.
          </p>

          {loadingBulk ? (
            <div style={{ padding: '3rem', textAlign: 'center', color: 'var(--ink-muted)' }}>Cargando...</div>
          ) : lotesBulk.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '3rem', color: 'var(--ink-muted)' }}>
              <p style={{ marginBottom: '1rem', color: 'var(--ok)' }}><CheckCircle size={44} /></p>
              <p>No hay bulk pendiente de fraccionar</p>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {lotesBulk.map(lote => (
                <div key={lote.id} style={{
                  ...s.loteCard,
                  borderColor: lote.dias_restantes <= 1 ? 'var(--danger)' :
                               lote.dias_restantes <= 2 ? 'var(--warn)' : 'var(--line)',
                }}>
                  <div style={{ display: 'flex', gap: '8px', flexShrink: 0 }}>
                    <EtiquetaDia lote={lote} />
                    <EtiquetaBandeja numero={lote.tray_number} />
                  </div>
                  <div style={s.loteInfo}>
                    <div style={s.loteNombre}>{lote.product_name}</div>
                    <div style={s.loteDatos}>
                      <span style={{ fontFamily: 'var(--font-num)', fontWeight: '700' }}>{lote.quantity_kg} {lote.unit}</span>
                      <span style={{ color: 'var(--ink-muted)' }}>·</span>
                      {lote.destino && lote.fraction_weight_kg
                        ? <span>→ {lote.porciones_posibles} × {lote.destino.nombre}</span>
                        : <span style={{ color: 'var(--danger)', fontWeight: 600 }}>Falta definir en qué se fracciona</span>}
                      <span style={{ color: 'var(--ink-muted)' }}>·</span>
                      <span style={{
                        color: lote.dias_restantes <= 1 ? 'var(--danger)' :
                               lote.dias_restantes <= 2 ? 'var(--warn-ink)' : 'var(--ok)',
                        fontWeight: '600',
                      }}>
                        {lote.dias_restantes === 0 ? 'Vence HOY' :
                         lote.dias_restantes === 1 ? 'Vence mañana' :
                         `Vence en ${lote.dias_restantes} días`}
                      </span>
                    </div>
                  </div>
                  <button
                    style={s.btnFraccionar}
                    onClick={() => setFraccionando(lote)}
                  >
                    Fraccionar
                  </button>
                </div>
              ))}
            </div>
          )}

          <div style={{ textAlign: 'center', marginTop: '1.5rem', paddingBottom: '2rem' }}>
            <button style={s.btnRecargar} onClick={cargarBulk}><ArrowClockwise size={18} weight="bold" /> Recargar</button>
          </div>
        </main>
      )}
    </div>
  )
}

// ─── Estilos modal ────────────────────────────────────────────────────────────
const m = {
  overlay:      { position: 'fixed', inset: 0, background: 'rgba(28,28,26,.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 100, padding: '1rem' },
  modal:        { background: 'var(--surface)', border: '2px solid var(--ink)', borderRadius: 'var(--radius)', width: '100%', maxWidth: '500px', display: 'flex', flexDirection: 'column', overflow: 'hidden' },
  header:       { display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', padding: '1.25rem', borderBottom: '1px solid var(--line)' },
  titulo:       { fontFamily: 'var(--font-cond)', color: 'var(--ink)', fontSize: '22px', fontWeight: '700', margin: 0 },
  subtitulo:    { color: 'var(--ink-muted)', fontSize: '14px', marginTop: '4px' },
  btnClose:     { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: '40px', height: '40px', background: 'none', border: 'none', color: 'var(--ink)', cursor: 'pointer' },
  body:         { padding: '1.25rem' },
  label:        { color: 'var(--ink-2)', fontSize: '14px', fontWeight: '600', display: 'block', marginBottom: '8px' },
  input:        { background: 'var(--surface)', border: '2px solid var(--ink)', borderRadius: 'var(--radius)', color: 'var(--ink)', fontFamily: 'var(--font-num)', fontSize: '20px', fontWeight: '700', height: '48px', boxSizing: 'border-box', padding: '0 12px', width: '130px', textAlign: 'center', outline: 'none' },
  btnTodo:      { minHeight: '40px', background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 'var(--radius)', color: 'var(--ink)', fontSize: '14px', fontWeight: '600', padding: '0 12px', cursor: 'pointer' },
  resumen:      { display: 'flex', gap: '12px', background: 'var(--surface-2)', borderRadius: 'var(--radius)', padding: '12px' },
  resumenItem:  { flex: 1, textAlign: 'center' },
  resumenLabel: { color: 'var(--ink-muted)', fontSize: '13px', display: 'block', marginBottom: '4px' },
  resumenValor: { fontFamily: 'var(--font-num)', color: 'var(--ink)', fontSize: '22px', fontWeight: '700' },
  footer:       { padding: '1rem 1.25rem', borderTop: '1px solid var(--line)', display: 'flex', justifyContent: 'flex-end', gap: '8px' },
  btnCancelar:  { minHeight: '44px', background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 'var(--radius)', color: 'var(--ink)', fontSize: '15px', padding: '0 16px', cursor: 'pointer' },
  btnConfirmar: { display: 'inline-flex', alignItems: 'center', gap: '8px', minHeight: '44px', background: 'var(--ink)', border: 'none', borderRadius: 'var(--radius)', color: 'var(--on-solid)', fontSize: '15px', fontWeight: '600', padding: '0 20px' },
}

// ─── Estilos página ───────────────────────────────────────────────────────────
const s = {
  page:         { minHeight: '100vh', display: 'flex', flexDirection: 'column', background: 'var(--bg)', fontFamily: 'var(--font-ui)' },
  header:       { display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px', padding: '10px 24px', borderBottom: '2px solid var(--ink)', background: 'var(--surface)', flexShrink: 0 },
  logoBlanco:   { fontFamily: 'var(--font-cond)', color: 'var(--ink)', fontSize: '22px', fontWeight: '700', letterSpacing: '.02em' },
  logoCyan:     { fontFamily: 'var(--font-cond)', color: 'var(--accent)', fontSize: '22px', fontWeight: '700', letterSpacing: '.02em' },
  userLabel:    { color: 'var(--ink-muted)', fontSize: '15px' },
  btnSalir:     { minHeight: '40px', background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 'var(--radius)', color: 'var(--ink-muted)', fontSize: '15px', padding: '0 14px', cursor: 'pointer' },
  btnBack:      { display: 'inline-flex', alignItems: 'center', gap: '6px', minHeight: '40px', background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 'var(--radius)', color: 'var(--ink)', fontSize: '15px', fontWeight: '500', padding: '0 12px', cursor: 'pointer' },
  progreso:     { display: 'flex', gap: '8px', flexWrap: 'wrap' },
  progresoBadge:{ fontFamily: 'var(--font-num)', fontSize: '13px', fontWeight: '600', padding: '2px 10px', borderRadius: '2px' },
  main:         { flex: 1, padding: '1.5rem 2rem', maxWidth: '1100px', width: '100%', margin: '0 auto', display: 'flex', flexDirection: 'column' },
  titulo:       { fontFamily: 'var(--font-cond)', color: 'var(--ink)', fontSize: '30px', fontWeight: '700', textAlign: 'center', margin: 0 },
  subtitulo:    { color: 'var(--ink-2)', fontSize: '15px', textAlign: 'center', marginBottom: '1rem' },
  btnLanding:   { position: 'relative', background: 'var(--surface)', border: '2px solid var(--ink)', borderRadius: 'var(--radius)', color: 'var(--ink)', fontSize: '18px', fontWeight: '600', padding: '1.75rem 2rem', cursor: 'pointer', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px', minWidth: '220px' },
  btnSub:       { color: 'var(--ink-muted)', fontSize: '13px', fontWeight: '400' },
  badgeBulk:    { position: 'absolute', top: '8px', right: '8px', background: 'var(--warn)', color: 'var(--ink)', fontSize: '13px', fontWeight: '700', borderRadius: '50%', width: '20px', height: '20px', display: 'flex', alignItems: 'center', justifyContent: 'center' },
  tabs:         { display: 'flex', flexWrap: 'wrap', gap: '4px', marginBottom: '1rem', borderBottom: '2px solid var(--ink)' },
  tab:          { background: 'none', border: 'none', borderRadius: 'var(--radius) var(--radius) 0 0', color: 'var(--ink)', fontSize: '15px', fontWeight: '500', padding: '10px 18px', cursor: 'pointer' },
  tabActivo:    { background: 'var(--ink)', color: 'var(--on-solid)', fontWeight: '600' },
  tabla:        { width: '100%', borderCollapse: 'separate', borderSpacing: 0, fontSize: '15px' },
  th:           { background: 'var(--surface-2)', color: 'var(--ink-muted)', padding: '8px 12px', textAlign: 'left', fontSize: '13px', fontWeight: '600', borderBottom: '2px solid var(--ink)', position: 'sticky', top: 0 },
  td:           { color: 'var(--ink)', padding: '10px 12px', borderBottom: '1px solid var(--line-soft)', verticalAlign: 'middle' },
  inputCantidad:{ background: 'var(--surface)', border: '2px solid var(--ink)', borderRadius: 'var(--radius)', color: 'var(--ink)', fontFamily: 'var(--font-num)', fontSize: '17px', fontWeight: '700', height: '44px', width: '80px', boxSizing: 'border-box', textAlign: 'center', outline: 'none' },
  sucCard:      { background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 'var(--radius)', overflow: 'hidden' },
  sucHeader:    { display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '12px', padding: '12px 16px', background: 'var(--surface-2)', borderBottom: '2px solid var(--ink)' },
  sucSigla:     { fontFamily: 'var(--font-cond)', background: 'var(--ink)', color: 'var(--on-solid)', fontWeight: '700', fontSize: '20px', padding: '2px 10px', borderRadius: '2px', letterSpacing: '.02em' },
  sucNombre:    { fontFamily: 'var(--font-cond)', color: 'var(--ink)', fontWeight: '700', fontSize: '19px' },
  sucFecha:     { fontFamily: 'var(--font-num)', color: 'var(--ink-muted)', fontSize: '13px' },
  btnToggleAll: { display: 'inline-flex', alignItems: 'center', gap: '6px', minHeight: '36px', border: '1px solid', borderRadius: 'var(--radius)', fontSize: '14px', fontWeight: '600', padding: '0 12px', cursor: 'pointer' },
  loteCard:     { background: 'var(--surface)', border: '1px solid', borderRadius: 'var(--radius)', padding: '16px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '16px' },
  loteInfo:     { flex: 1 },
  loteNombre:   { fontFamily: 'var(--font-cond)', color: 'var(--ink)', fontWeight: '700', fontSize: '19px', marginBottom: '4px' },
  loteDatos:    { display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center', fontSize: '14px', color: 'var(--ink)' },
  btnFraccionar:{ display: 'inline-flex', alignItems: 'center', gap: '8px', minHeight: '44px', background: 'var(--ink)', border: 'none', borderRadius: 'var(--radius)', color: 'var(--on-solid)', fontSize: '15px', fontWeight: '600', padding: '0 20px', cursor: 'pointer', flexShrink: 0 },
  btnRecargar:  { display: 'inline-flex', alignItems: 'center', gap: '8px', minHeight: '44px', background: 'var(--surface)', border: '1px solid var(--ink)', borderRadius: 'var(--radius)', color: 'var(--ink)', fontSize: '15px', fontWeight: '600', padding: '0 20px', cursor: 'pointer' },
  btnConfirmar: { display: 'inline-flex', alignItems: 'center', gap: '8px', minHeight: '44px', background: 'var(--ink)', border: 'none', borderRadius: 'var(--radius)', color: 'var(--on-solid)', fontSize: '15px', fontWeight: '600', padding: '0 24px', cursor: 'pointer' },
  toast:        { position: 'fixed', bottom: '24px', right: '24px', border: '2px solid', borderRadius: 'var(--radius)', color: 'var(--ink)', fontSize: '15px', fontWeight: '600', padding: '12px 20px', zIndex: 200 },
}
