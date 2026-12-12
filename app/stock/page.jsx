'use client'
import { pedirConfirmacion } from '@/components/Dialogo'
import { useSession, signOut } from 'next-auth/react'
import { useRouter } from 'next/navigation'
import { useState, useEffect, useCallback, useRef } from 'react'

function horaActual() {
  return new Intl.DateTimeFormat('es-AR', {
    timeZone: 'America/Argentina/Buenos_Aires',
    hour: '2-digit', minute: '2-digit'
  }).format(new Date())
}

function fechaHoy() {
  return new Intl.DateTimeFormat('es-AR', {
    timeZone: 'America/Argentina/Buenos_Aires',
    day: '2-digit', month: '2-digit', year: 'numeric'
  }).format(new Date())
}

// Color por sector
const SECTOR_COLORS = {
  COCINA:      { border: 'var(--danger)', label: 'var(--danger)', bg: 'var(--danger-bg)' },
  FABRICA:     { border: 'var(--extra)', label: 'var(--extra)', bg: 'var(--extra-bg)' },
  ARMADO:      { border: 'var(--warn)', label: 'var(--warn-ink)', bg: 'var(--warn-bg)' },
  FRACCIONADO: { border: 'var(--ok)', label: 'var(--ok)', bg: 'var(--ok-bg)' },
  DEPOSITO:    { border: 'var(--info)', label: 'var(--info)', bg: 'var(--info-bg)' },
  default:     { border: 'var(--ink-muted)', label: 'var(--ink)', bg: 'var(--surface)' },
}

function getSectorColor(code) {
  return SECTOR_COLORS[code] || SECTOR_COLORS.default
}

// Reventa (botellas, latas, packs) y productos en UNIDAD se cuentan directo por unidad: sin conversor
function usaConversor(p) {
  return p.condition !== 'REVENTA' && p.base_unit !== 'UNIDAD'
}

// Fecha (AAAA-MM-DD) y hora de Buenos Aires para mostrar el conteo anterior
const diaAR  = d => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(d))
const horaAR = d => new Intl.DateTimeFormat('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', hour: '2-digit', minute: '2-digit' }).format(new Date(d))
const fechaCortaAR = d => new Intl.DateTimeFormat('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', day: '2-digit', month: '2-digit' }).format(new Date(d))

// ── Borrador del conteo en la tablet (sobrevive a cortes de WiFi y recargas) ──
const BORRADOR_HORAS = 24
function claveBorrador(sectorId) { return `conteo_borrador_${sectorId}` }
function guardarBorrador(sectorId, cantidades) {
  try { localStorage.setItem(claveBorrador(sectorId), JSON.stringify({ ts: Date.now(), cantidades })) } catch {}
}
function leerBorrador(sectorId) {
  try {
    const raw = localStorage.getItem(claveBorrador(sectorId))
    if (!raw) return null
    const { ts, cantidades } = JSON.parse(raw)
    if (!ts || Date.now() - ts > BORRADOR_HORAS * 3600 * 1000) { localStorage.removeItem(claveBorrador(sectorId)); return null }
    return cantidades || null
  } catch { return null }
}
function borrarBorrador(sectorId) {
  try { localStorage.removeItem(claveBorrador(sectorId)) } catch {}
}

export default function StockPage() {
  const { data: session, status } = useSession()
  const router = useRouter()

  const [vista, setVista]           = useState('sectores')  // sectores | conteo | resumen
  const [sectores, setSectores]     = useState([])
  const [sectorActivo, setSectorAct]= useState(null)
  const [productos, setProductos]   = useState([])
  const [cantidades, setCantidades] = useState({})          // { product_id: cantidad }
  const [loadingSec, setLoadingSec] = useState(true)
  const [loadingProd, setLoadingProd] = useState(false)
  const [guardando, setGuardando]   = useState(false)
  const [toast, setToast]           = useState(null)
  const inputRefs = useRef({})

  // Filtro por tipo (condition) y grupo (sub_condition): solo cambia lo que se ve,
  // al guardar se manda todo lo cargado en cualquier grupo.
  const [filtroTipo, setFiltroTipo]   = useState('')
  const [filtroGrupo, setFiltroGrupo] = useState('')
  // Impresión: hoja completa o solo los productos contados
  const [soloContados, setSoloContados] = useState(false)

  // ── Conversor de unidades (persiste en localStorage por product_id) ─────────
  const UNIDADES_CONTEO = ['Lata', 'Caja', 'Pack', 'Unidad', 'Bolsa']
  const [conversor, setConversor] = useState({})
  // conversor = { [product_id]: { activo: bool, unidad: string, peso: number } }

  // Cargar conversor desde localStorage al entrar al sector
  const cargarConversor = (prods) => {
    const saved = {}
    prods.forEach(p => {
      const key = `conv_${p.product_id}`
      try {
        const v = localStorage.getItem(key)
        saved[p.product_id] = v ? JSON.parse(v) : { activo: false, unidad: 'Lata', peso: '' }
      } catch {
        saved[p.product_id] = { activo: false, unidad: 'Lata', peso: '' }
      }
      // Si en esta tablet se había prendido el conversor en un producto que no lo usa, se ignora
      if (!usaConversor(p)) saved[p.product_id] = { ...saved[p.product_id], activo: false }
    })
    setConversor(saved)
    return saved
  }

  const updateConversor = (product_id, changes) => {
    setConversor(prev => {
      const updated = { ...prev, [product_id]: { ...prev[product_id], ...changes } }
      // Persistir en localStorage
      try { localStorage.setItem(`conv_${product_id}`, JSON.stringify(updated[product_id])) } catch {}
      return updated
    })
  }

  // Calcular KG a partir del conversor. Si el producto tiene conversion_factor
  // cargado en el catálogo (admin), ese es el peso oficial y pisa cualquier
  // valor tipeado a mano — evita que cada tablet tenga un peso de envase distinto.
  const calcularKG = (prod, cantUnidades) => {
    const c = conversor[prod.product_id]
    if (!c?.activo || !usaConversor(prod) || cantUnidades === '' || cantUnidades === undefined) return cantUnidades
    const peso = prod.conversion_factor || c.peso
    // Conversor activo pero sin peso (ni oficial ni tipeado a mano): no hay forma
    // de convertir. Devolver undefined en vez de la cantidad cruda — así el
    // llamador puede detectar la conversión incompleta en vez de guardarla
    // silenciosamente como si "cantidad de artículos" fuera KG.
    if (!peso) return undefined
    return Math.round(Number(cantUnidades) * Number(peso) * 1000) / 1000
  }

  useEffect(() => {
    if (status === 'unauthenticated') router.push('/')
  }, [status, router])

  const mostrarToast = (msg, tipo = 'ok', ms = 3000) => {
    setToast({ msg, tipo })
    setTimeout(() => setToast(null), ms)
  }

  // Autoguardado del conteo en la tablet mientras se carga
  useEffect(() => {
    if (vista === 'conteo' && sectorActivo && Object.keys(cantidades).length) {
      guardarBorrador(sectorActivo.id, cantidades)
    }
  }, [cantidades, vista, sectorActivo])

  // ── Cargar sectores disponibles ───────────────────────────────────────────
  const cargarSectores = useCallback(async () => {
    setLoadingSec(true)
    try {
      const res = await fetch('/api/stock/config')
      if (!res.ok) throw new Error()
      setSectores(await res.json())
    } catch {
      mostrarToast('Error al cargar sectores', 'err')
    } finally {
      setLoadingSec(false)
    }
  }, [])

  useEffect(() => {
    if (status === 'authenticated') cargarSectores()
  }, [status, cargarSectores])

  // ── Entrar a un sector para hacer el conteo ───────────────────────────────
  const entrarSector = async (sector) => {
    setSectorAct(sector)
    setLoadingProd(true)
    setVista('conteo')
    setCantidades({})
    setFiltroTipo('')
    setFiltroGrupo('')
    try {
      const res = await fetch(`/api/stock/config?sector_id=${sector.id}`)
      if (!res.ok) throw new Error()
      const data = await res.json()
      setProductos(data)
      const conv = cargarConversor(data)
      // Los campos arrancan VACÍOS: solo cuenta lo que se tipea en este conteo.
      // (Antes se precargaba el último conteo y, al confirmar, esos valores viejos
      // viajaban como conteo nuevo y podían pisar stock que había cambiado.)
      // El conteo anterior se muestra al lado como referencia y se puede copiar.
      const initCant = {}
      data.forEach(p => { initCant[p.product_id] = '' })
      // Borrador guardado en la tablet (conteo que no llegó al servidor)
      const borrador = leerBorrador(sector.id)
      let recuperados = 0
      if (borrador) {
        data.forEach(p => {
          const v = borrador[p.product_id]
          if (v !== undefined && v !== '' && String(v) !== String(initCant[p.product_id])) {
            initCant[p.product_id] = v
            recuperados++
          }
        })
      }
      setCantidades(initCant)
      if (recuperados > 0) {
        mostrarToast(`Recuperé ${recuperados} cantidad${recuperados > 1 ? 'es' : ''} sin guardar de esta tablet`)
      }
    } catch {
      mostrarToast('Error al cargar productos', 'err')
      setVista('sectores')
    } finally {
      setLoadingProd(false)
    }
  }

  // ── Navegar con Enter entre inputs ────────────────────────────────────────
  const handleKeyDown = (e, productId, index) => {
    if (e.key === 'Enter' || e.key === 'Tab') {
      e.preventDefault()
      const nextProduct = productosVisibles[index + 1]
      if (nextProduct && inputRefs.current[nextProduct.product_id]) {
        inputRefs.current[nextProduct.product_id].focus()
        inputRefs.current[nextProduct.product_id].select()
      }
    }
  }

  // ── Confirmar conteo ──────────────────────────────────────────────────────
  const confirmarConteo = async () => {
    const contados = productos.filter(
      p => cantidades[p.product_id] !== '' && cantidades[p.product_id] !== undefined
    )

    // Conversor activo pero sin peso cargado (ni oficial ni tipeado a mano):
    // calcularKG no puede convertir — bloquear el envío en vez de guardar la
    // cantidad de artículos como si fuera KG.
    const incompletos = contados.filter(p => calcularKG(p, cantidades[p.product_id]) === undefined)
    if (incompletos.length > 0) {
      mostrarToast(
        `Falta el peso para convertir: ${incompletos.map(p => p.product_name).join(', ')}`,
        'err'
      )
      return
    }

    const conteos = contados.map(p => ({
      product_id: p.product_id,
      quantity:   Number(calcularKG(p, cantidades[p.product_id])),
      // Si el conversor está activo, lo que se tipeó es "cantidad de envases",
      // no KG — se manda tal cual para que quede guardada y visible en admin,
      // sin depender de que el producto tenga conversion_factor oficial.
      quantity_units: conversor[p.product_id]?.activo ? Number(cantidades[p.product_id]) : null,
      unit:       p.base_unit,
    }))

    if (!conteos.length) {
      mostrarToast('Ingresá al menos una cantidad', 'err')
      return
    }

    const sinContar = productos.filter(
      p => cantidades[p.product_id] === '' || cantidades[p.product_id] === undefined
    )

    if (sinContar.length > 0) {
      const sinContarGrupo = productosVisibles.filter(p => !tieneCant(p)).length
      const msg = hayFiltro
        ? `En este grupo hay ${sinContarGrupo} sin contar (${sinContar.length} en todo el sector). Se guarda solo lo que cargaste. ¿Confirmás?`
        : `Hay ${sinContar.length} producto${sinContar.length > 1 ? 's' : ''} sin contar. ¿Confirmás igual?`
      if (!(await pedirConfirmacion({ titulo: 'Hay productos sin contar', mensaje: msg, textoConfirmar: 'Guardar igual' }))) return
    }

    setGuardando(true)
    guardarBorrador(sectorActivo.id, cantidades)
    const body = JSON.stringify({ sector_id: sectorActivo.id, conteos })
    let ultimoError = null
    try {
      // El conteo pisa valores absolutos, así que reintentar es seguro
      for (let intento = 1; intento <= 3; intento++) {
        const ctrl = new AbortController()
        const timer = setTimeout(() => ctrl.abort(), 20000)
        try {
          const res = await fetch('/api/stock/conteo', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body,
            signal: ctrl.signal,
          })
          clearTimeout(timer)
          if (!res.ok) {
            const j = await res.json().catch(() => ({}))
            // Error del servidor (datos inválidos, sesión vencida): no tiene sentido reintentar
            ultimoError = { red: false, msg: j.error || `Error ${res.status} al guardar` }
            break
          }
          borrarBorrador(sectorActivo.id)
          setVista('resumen')
          return
        } catch {
          clearTimeout(timer)
          ultimoError = { red: true }
          if (intento < 3) await new Promise(r => setTimeout(r, 2000 * intento))
        }
      }
      if (ultimoError?.red) {
        mostrarToast('Sin conexión con el servidor. El conteo quedó guardado en la tablet: acercate al WiFi y tocá Guardar de nuevo', 'err', 8000)
      } else {
        mostrarToast(`${ultimoError?.msg || 'Error al guardar conteo'} (lo cargado quedó en la tablet)`, 'err', 8000)
      }
    } finally {
      setGuardando(false)
    }
  }

  // ── Totales del conteo actual ─────────────────────────────────────────────
  const tieneCant = p => cantidades[p.product_id] !== '' && cantidades[p.product_id] !== undefined
  const totalContados = productos.filter(tieneCant).length
  const totalProductos = productos.length

  // ── Filtro por tipo / grupo ───────────────────────────────────────────────
  const tipoDe  = p => p.condition || 'SIN TIPO'
  const grupoDe = p => p.sub_condition || 'sin grupo'
  const contadosDe = lista => lista.filter(tieneCant).length
  const tipos  = [...new Set(productos.map(tipoDe))].sort()
  const grupos = [...new Set(productos.filter(p => !filtroTipo || tipoDe(p) === filtroTipo).map(grupoDe))].sort()
  const productosVisibles = productos.filter(p =>
    (!filtroTipo || tipoDe(p) === filtroTipo) && (!filtroGrupo || grupoDe(p) === filtroGrupo)
  )
  const hayFiltro = !!(filtroTipo || filtroGrupo)

  // Imprime la hoja (completa o solo lo contado). Espera un render para que la hoja se actualice.
  const imprimir = (solo) => {
    if (solo && contadosDe(productosVisibles) === 0) {
      mostrarToast('Todavía no hay productos contados para imprimir', 'err')
      return
    }
    setSoloContados(solo)
    setTimeout(() => window.print(), 100)
  }

  if (status === 'loading') return (
    <div style={s.page}><p style={{ color: 'var(--ink-muted)', margin: 'auto' }}>Cargando...</p></div>
  )

  const colSector = sectorActivo ? getSectorColor(sectorActivo.code) : SECTOR_COLORS.default

  return (
    <>
    <style>{PRINT_CSS}</style>
    <div style={s.page} className="no-print">

      {/* TOAST */}
      {toast && (
        <div style={{ ...s.toast, background: toast.tipo === 'err' ? 'var(--danger-bg)' : 'var(--ok-bg)', borderColor: toast.tipo === 'err' ? 'var(--danger)' : 'var(--ok)' }}>
          {toast.msg}
        </div>
      )}

      {/* HEADER */}
      <header style={s.header}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          {vista !== 'sectores' && (
            <button style={s.btnBack} onClick={() => setVista('sectores')}>← Sectores</button>
          )}
          <span style={s.logoBlanco}>AUSTRA</span>
          <span style={s.logoCyan}>STOCK</span>
          {sectorActivo && vista !== 'sectores' && (
            <span style={{ ...s.sectorBadge, background: colSector.bg, borderColor: colSector.border, color: colSector.label }}>
              {sectorActivo.name}
            </span>
          )}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          {vista !== 'sectores' && productos.length > 0 && (
            <>
              <button style={s.btnImprimir} onClick={() => imprimir(false)} title="Imprimir hoja completa">🖨 Imprimir hoja</button>
              <button style={s.btnImprimir} onClick={() => imprimir(true)} title="Imprimir solo los productos contados">🖨 Solo contados</button>
            </>
          )}
          <span style={{ color: 'var(--ink-muted)', fontSize: '12px' }}>{fechaHoy()}</span>
          <button style={s.btnSalir} onClick={() => signOut({ callbackUrl: '/' })}>Salir</button>
        </div>
      </header>

      {/* ══ PANTALLA DE SECTORES ══ */}
      {vista === 'sectores' && (
        <main style={{ ...s.main, alignItems: 'center', justifyContent: 'center', flexDirection: 'column', gap: '24px' }}>
          <div style={{ textAlign: 'center' }}>
            <h2 style={s.titulo}>Conteo de stock</h2>
            <p style={s.subtitulo}>Elegí el sector a contar</p>
          </div>

          {loadingSec ? (
            <p style={{ color: 'var(--ink-muted)' }}>Cargando sectores...</p>
          ) : sectores.length === 0 ? (
            <div style={{ textAlign: 'center', color: 'var(--ink-muted)' }}>
              <p>No hay sectores configurados para conteo.</p>
              <p style={{ fontSize: '12px', marginTop: '8px' }}>
                Configurá los productos a contar en stock_count_config.
              </p>
            </div>
          ) : (
            <div style={s.gridSectores}>
              {sectores.map(sec => {
                const col = getSectorColor(sec.code)
                return (
                  <button
                    key={sec.id}
                    style={{ ...s.btnSector, borderColor: col.border, background: col.bg }}
                    onClick={() => entrarSector(sec)}
                  >
                    <span style={{ fontSize: '2.5rem' }}>
                      {sec.code === 'COCINA' ? '🍳' :
                       sec.code === 'FABRICA' ? '⚙️' :
                       sec.code === 'ARMADO' ? '🥟' :
                       sec.code === 'FRACCIONADO' ? '📦' :
                       sec.code === 'DEPOSITO' ? '🏪' : '📋'}
                    </span>
                    <span style={{ color: col.label, fontWeight: '700', fontSize: '16px' }}>
                      {sec.name}
                    </span>
                    <span style={{ color: 'var(--ink-muted)', fontSize: '12px' }}>
                      {sec.productos} producto{sec.productos !== 1 ? 's' : ''}
                    </span>
                  </button>
                )
              })}
            </div>
          )}
        </main>
      )}

      {/* ══ CONTEO DEL SECTOR ══ */}
      {vista === 'conteo' && (
        <main style={s.main}>

          {/* Filtro por tipo / grupo de producto */}
          <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center', marginBottom: '10px' }}>
            <select
              value={filtroTipo}
              onChange={e => { setFiltroTipo(e.target.value); setFiltroGrupo('') }}
              style={{ background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: '8px', color: 'var(--ink)', fontSize: '15px', padding: '10px 12px', minWidth: '220px' }}
            >
              <option value="">Todos los tipos ({totalContados}/{totalProductos})</option>
              {tipos.map(t => {
                const lista = productos.filter(p => tipoDe(p) === t)
                return <option key={t} value={t}>{t} ({contadosDe(lista)}/{lista.length})</option>
              })}
            </select>
            <select value={filtroGrupo} onChange={e => setFiltroGrupo(e.target.value)} style={{ background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: '8px', color: 'var(--ink)', fontSize: '15px', padding: '10px 12px', minWidth: '220px' }}>
              <option value="">Todos los grupos</option>
              {grupos.map(g => {
                const lista = productos.filter(p => grupoDe(p) === g && (!filtroTipo || tipoDe(p) === filtroTipo))
                return <option key={g} value={g}>{g} ({contadosDe(lista)}/{lista.length})</option>
              })}
            </select>
            {hayFiltro && (
              <button
                onClick={() => { setFiltroTipo(''); setFiltroGrupo('') }}
                style={{ background: 'transparent', border: '1px solid var(--line)', borderRadius: '8px', color: 'var(--ink-muted)', fontSize: '13px', padding: '10px 12px', cursor: 'pointer' }}
              >
                ✕ Quitar filtro
              </button>
            )}
          </div>

          {/* Barra de progreso */}
          <div style={s.progresoBarra}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
              <span style={{ color: 'var(--ink-muted)', fontSize: '12px' }}>Progreso del conteo</span>
              <span style={{ color: 'var(--ink)', fontWeight: '700', fontSize: '13px' }}>
                {totalContados} / {totalProductos}
                {hayFiltro && ` · este grupo ${contadosDe(productosVisibles)} / ${productosVisibles.length}`}
              </span>
            </div>
            <div style={s.barraFondo}>
              <div style={{
                ...s.barraRelleno,
                width: `${totalProductos > 0 ? (totalContados / totalProductos) * 100 : 0}%`,
                background: colSector.border,
              }} />
            </div>
          </div>

          {loadingProd ? (
            <div style={{ padding: '3rem', textAlign: 'center', color: 'var(--ink-muted)' }}>Cargando productos...</div>
          ) : (
            <>
              {/* Lista de productos — optimizada para tablet */}
              <div style={s.listaProductos}>
                {productosVisibles.map((prod, index) => {
                  const cant = cantidades[prod.product_id]
                  const tieneValor = cant !== '' && cant !== undefined
                  // ultimo_conteo siempre está en KG/base_unit — cuando el conversor está
                  // activo, "cant" es cantidad de artículos, así que hay que comparar
                  // contra el KG equivalente, no contra el valor crudo tipeado.
                  const kgEquivalente = tieneValor ? calcularKG(prod, cant) : undefined
                  const cambioDesdeUltimo = tieneValor && prod.ultimo_conteo !== null &&
                    kgEquivalente !== undefined && Number(kgEquivalente) !== prod.ultimo_conteo
                  const contadoHoy = !!prod.ultima_fecha && diaAR(prod.ultima_fecha) === diaAR(Date.now())
                  const convActivo = !!conversor[prod.product_id]?.activo

                  return (
                    <div
                      key={prod.product_id}
                      style={{
                        ...s.filaProducto,
                        background: tieneValor ? 'var(--ok-bg)' : 'var(--surface)',
                        borderColor: tieneValor ? colSector.border : 'var(--line)',
                      }}
                    >
                      {/* Nombre y datos */}
                      <div style={s.productoInfo}>
                        <div style={s.productoNombre}>{prod.product_name}</div>
                        <div style={s.productoMeta}>
                          {prod.base_unit}
                          {contadoHoy && (
                            <span style={{ marginLeft: '8px', fontWeight: 600, color: 'var(--ok)' }}>
                              · contado hoy {horaAR(prod.ultima_fecha)}
                            </span>
                          )}
                          {cambioDesdeUltimo && (
                            <span style={{
                              marginLeft: '8px', fontSize: '10px', fontWeight: '700',
                              color: Number(kgEquivalente) > prod.ultimo_conteo ? 'var(--ok)' : 'var(--danger)'
                            }}>
                              {Number(kgEquivalente) > prod.ultimo_conteo ? '▲' : '▼'}
                              {Math.abs(Number(kgEquivalente) - prod.ultimo_conteo)} vs anterior
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Conteo anterior: referencia; tocarlo copia el valor al campo */}
                      <button
                        type="button"
                        style={{ ...s.celdaAnterior, cursor: prod.ultimo_conteo !== null && !convActivo ? 'pointer' : 'default' }}
                        disabled={prod.ultimo_conteo === null || convActivo}
                        title={prod.ultimo_conteo === null ? 'Sin conteo anterior'
                          : convActivo ? 'Con el conversor activo el campo es cantidad de artículos: no se copia'
                          : 'Copiar el conteo anterior (no cambió)'}
                        onClick={() => setCantidades(prev => ({ ...prev, [prod.product_id]: prod.ultimo_conteo }))}
                      >
                        <span style={s.anteriorEtiqueta}>Anterior</span>
                        {prod.ultimo_conteo !== null ? (
                          <>
                            <span style={s.anteriorValor}>{prod.ultimo_conteo} <span style={s.anteriorUnidad}>{prod.base_unit}</span></span>
                            <span style={s.anteriorFecha}>{fechaCortaAR(prod.ultima_fecha)}{prod.ultimo_usuario ? ` · ${prod.ultimo_usuario}` : ''}</span>
                          </>
                        ) : (
                          <span style={s.anteriorValor}>·</span>
                        )}
                      </button>

                      {/* Input de cantidad + conversor */}
                      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '6px', flexShrink: 0 }}>
                        {/* Fila principal: input + unidad */}
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          {conversor[prod.product_id]?.activo && (
                            <span style={{ color: 'var(--ok)', fontSize: '11px', fontWeight: '600' }}>Cant. artículos</span>
                          )}
                          <input
                            ref={el => inputRefs.current[prod.product_id] = el}
                            type="number"
                            min="0"
                            step="0.5"
                            inputMode="decimal"
                            placeholder={conversor[prod.product_id]?.activo ? 'cant.' : '—'}
                            value={cant === '' ? '' : cant}
                            onChange={e => {
                              const val = e.target.value
                              setCantidades(prev => ({
                                ...prev,
                                [prod.product_id]: val === '' ? '' : Math.max(0, parseFloat(val) || 0)
                              }))
                            }}
                            onFocus={e => e.target.select()}
                            onKeyDown={e => handleKeyDown(e, prod.product_id, index)}
                            style={{
                              ...s.inputCantidad,
                              borderColor: tieneValor ? colSector.border : 'var(--line)',
                              color: tieneValor ? 'var(--ink)' : 'var(--ink-muted)',
                            }}
                          />
                          {/* Botón conversor (no aplica a reventa ni a productos por unidad) */}
                          {usaConversor(prod) && (
                          <button
                            onClick={() => {
                              const activarNuevo = !conversor[prod.product_id]?.activo
                              updateConversor(prod.product_id, { activo: activarNuevo })
                              // Al activar, limpiar el campo: pasa a significar "cantidad
                              // de artículos", no el KG total que pudiera tener cargado.
                              if (activarNuevo) {
                                setCantidades(prev => ({ ...prev, [prod.product_id]: '' }))
                              }
                            }}
                            style={{
                              background: conversor[prod.product_id]?.activo ? 'var(--ok-bg)' : 'var(--surface)',
                              border: `1px solid ${conversor[prod.product_id]?.activo ? 'var(--ok)' : 'var(--line)'}`,
                              borderRadius: '6px', color: conversor[prod.product_id]?.activo ? 'var(--ok)' : 'var(--ink-muted)',
                              fontSize: '13px', padding: '6px 10px', cursor: 'pointer', flexShrink: 0,
                            }}
                            title="Convertir desde otra unidad"
                          >⇄</button>
                          )}
                        </div>

                        {/* Panel conversor — se muestra si está activo */}
                        {conversor[prod.product_id]?.activo && (
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', background: 'var(--ok-bg)', border: '1px solid var(--ok)', borderRadius: '8px', padding: '6px 10px' }}>
                            {prod.conversion_factor ? (
                              // Factor oficial cargado en el catálogo — solo lectura, no se tipea a mano
                              <>
                                <span style={{ color: 'var(--ink-muted)', fontSize: '11px' }}>1 unidad =</span>
                                <span style={{ color: 'var(--ink)', fontSize: '12px', fontWeight: '700' }}>{prod.conversion_factor}</span>
                                <span style={{ color: 'var(--ink-muted)', fontSize: '11px' }}>{prod.base_unit}</span>
                              </>
                            ) : (
                              <>
                                <select
                                  value={conversor[prod.product_id]?.unidad || 'Lata'}
                                  onChange={e => updateConversor(prod.product_id, { unidad: e.target.value })}
                                  style={{ background: 'var(--bg)', border: '1px solid var(--line)', borderRadius: '5px', color: 'var(--ink)', fontSize: '12px', padding: '3px 6px', cursor: 'pointer' }}
                                >
                                  {UNIDADES_CONTEO.map(u => <option key={u}>{u}</option>)}
                                </select>
                                <span style={{ color: 'var(--ink-muted)', fontSize: '11px' }}>=</span>
                                <input
                                  type="number"
                                  min="0"
                                  step="0.1"
                                  placeholder="kg"
                                  value={conversor[prod.product_id]?.peso || ''}
                                  onChange={e => updateConversor(prod.product_id, { peso: e.target.value })}
                                  style={{ background: 'var(--bg)', border: '1px solid var(--line)', borderRadius: '5px', color: 'var(--ink)', fontSize: '12px', fontWeight: '600', padding: '3px 6px', width: '55px', textAlign: 'center', outline: 'none' }}
                                />
                                <span style={{ color: 'var(--ink-muted)', fontSize: '11px' }}>kg</span>
                              </>
                            )}
                            {tieneValor && (prod.conversion_factor || conversor[prod.product_id]?.peso) && (
                              <span style={{ color: 'var(--ok)', fontSize: '12px', fontWeight: '700', marginLeft: '4px' }}>
                                = {calcularKG(prod, cant)} {prod.base_unit}
                              </span>
                            )}
                          </div>
                        )}

                        {/* KG label cuando no hay conversor */}
                        {tieneValor && !conversor[prod.product_id]?.activo && (
                          <span style={{ color: colSector.label, fontSize: '12px' }}>
                            {prod.base_unit}
                          </span>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>

              {/* Botón confirmar fijo abajo */}
              <div style={s.accionesConteo}>
                <div style={{ color: 'var(--ink-muted)', fontSize: '12px' }}>
                  {totalProductos - totalContados > 0
                    ? `${totalProductos - totalContados} sin contar`
                    : '✓ Todos contados'}
                </div>
                <button
                  style={{
                    ...s.btnConfirmar,
                    background: colSector.border,
                    color: colSector.border === 'var(--warn)' ? 'var(--ink)' : 'var(--on-solid)',
                    opacity: guardando ? 0.6 : 1,
                    cursor: guardando ? 'not-allowed' : 'pointer',
                  }}
                  onClick={confirmarConteo}
                  disabled={guardando}
                >
                  {guardando ? 'Guardando...' : `✓ Confirmar conteo (${totalContados})`}
                </button>
              </div>
            </>
          )}
        </main>
      )}

      {/* ══ RESUMEN POST-CONTEO ══ */}
      {vista === 'resumen' && (
        <main style={{ ...s.main, alignItems: 'center', justifyContent: 'center', flexDirection: 'column', gap: '24px' }}>
          <div style={{ textAlign: 'center' }}>
            <div style={{ fontSize: '4rem', marginBottom: '1rem' }}>✓</div>
            <h2 style={{ ...s.titulo, color: colSector.label }}>
              Conteo guardado
            </h2>
            <p style={s.subtitulo}>
              {sectorActivo?.name} · {fechaHoy()} · {horaActual()}
            </p>
          </div>

          {/* Resumen de lo que se contó */}
          <div style={{ background: 'var(--surface)', border: `1px solid ${colSector.border}`, borderRadius: '12px', padding: '16px', width: '100%', maxWidth: '500px' }}>
            <p style={{ color: colSector.label, fontWeight: '700', fontSize: '13px', marginBottom: '12px', textTransform: 'uppercase', letterSpacing: '.04em' }}>
              Resumen del conteo
            </p>
            <div style={{ display: 'flex', justifyContent: 'space-around', textAlign: 'center' }}>
              <div>
                <div style={{ color: 'var(--ink)', fontWeight: '700', fontSize: '28px' }}>{totalContados}</div>
                <div style={{ color: 'var(--ink-muted)', fontSize: '11px' }}>contados</div>
              </div>
              <div>
                <div style={{ color: 'var(--danger)', fontWeight: '700', fontSize: '28px' }}>
                  {totalProductos - totalContados}
                </div>
                <div style={{ color: 'var(--ink-muted)', fontSize: '11px' }}>sin contar</div>
              </div>
              <div>
                <div style={{ color: 'var(--ink)', fontWeight: '700', fontSize: '28px' }}>{totalProductos}</div>
                <div style={{ color: 'var(--ink-muted)', fontSize: '11px' }}>total</div>
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', justifyContent: 'center' }}>
            <button
              style={{ ...s.btnVolverSectores, background: colSector.border, borderColor: colSector.border, color: 'var(--ink)' }}
              onClick={() => imprimir(false)}
            >
              🖨 Imprimir hoja para compras
            </button>
            <button
              style={{ ...s.btnVolverSectores, borderColor: colSector.border, color: colSector.label }}
              onClick={() => imprimir(true)}
            >
              🖨 Imprimir solo contados
            </button>
            <button
              style={s.btnVolverSectores}
              onClick={() => { setVista('sectores'); setSectorAct(null); setProductos([]) }}
            >
              Contar otro sector
            </button>
            <button
              style={{ ...s.btnVolverSectores, borderColor: colSector.border, color: colSector.label }}
              onClick={() => entrarSector(sectorActivo)}
            >
              Rehacer este sector
            </button>
          </div>
        </main>
      )}
    </div>
    {sectorActivo && vista !== 'sectores' && productos.length > 0 && (
      <HojaStock
        sector={sectorActivo}
        productos={productosVisibles}
        cantidades={cantidades}
        conversor={conversor}
        calcularKG={calcularKG}
        usuario={session?.user?.name || session?.user?.sector || ''}
        borrador={vista === 'conteo'}
        soloContados={soloContados}
      />
    )}
    </>
  )
}

// ─── Hoja imprimible para compras ─────────────────────────────────────────────
const PRINT_CSS = `
.hoja-print { display: none; }
@media print {
  @page { size: A4; margin: 12mm; }
  html, body { background: #fff !important; }
  .no-print { display: none !important; }
  .hoja-print { display: block !important; }
  .hoja-print tr { page-break-inside: avoid; }
}
`

const fmt = (n) =>
  n === null || n === undefined || n === '' ? '' :
  Number(n).toLocaleString('es-AR', { maximumFractionDigits: 3 })

function HojaStock({ sector, productos, cantidades, conversor, calcularKG, usuario, borrador, soloContados }) {
  const todas = productos.map(p => {
    const cant = cantidades[p.product_id]
    const tieneValor = cant !== '' && cant !== undefined
    const conv = conversor[p.product_id]
    const contado = tieneValor ? calcularKG(p, cant) : undefined
    const anterior = p.ultimo_conteo
    const dif = contado !== undefined && anterior !== null && anterior !== undefined
      ? Math.round((Number(contado) - Number(anterior)) * 1000) / 1000
      : null
    return {
      id: p.product_id,
      nombre: p.product_name,
      unidad: p.base_unit,
      contado,
      envases: conv?.activo && tieneValor ? `${fmt(cant)} ${conv.unidad || 'u.'}` : '',
      anterior,
      dif,
    }
  })
  const contados = todas.filter(f => f.contado !== undefined).length
  // "Solo contados": se imprimen únicamente los productos con cantidad cargada
  const filas = soloContados ? todas.filter(f => f.contado !== undefined) : todas

  return (
    <div className="hoja-print" style={h.hoja}>
      <div style={h.cabecera}>
        <div>
          <div style={h.titulo}>HOJA DE STOCK · {sector.name}</div>
          <div style={h.sub}>Fecha: {fechaHoy()} · Hora: {horaActual()}{usuario ? ` · Contó: ${usuario}` : ''}</div>
        </div>
        <div style={h.sub}>{contados} de {todas.length} productos contados{soloContados ? ' · se imprimen solo los contados' : ''}</div>
      </div>

      {borrador && <div style={h.borrador}>BORRADOR · conteo todavía no confirmado en el sistema</div>}

      <table style={h.tabla}>
        <thead>
          <tr>
            <th style={{ ...h.th, textAlign: 'left' }}>Producto</th>
            <th style={h.th}>Contado</th>
            <th style={h.th}>Unidad</th>
            <th style={h.th}>Envases</th>
            <th style={h.th}>Anterior</th>
            <th style={h.th}>Dif.</th>
            <th style={{ ...h.th, width: '22%' }}>Pedir / Obs.</th>
          </tr>
        </thead>
        <tbody>
          {filas.map(f => (
            <tr key={f.id}>
              <td style={{ ...h.td, textAlign: 'left' }}>{f.nombre}</td>
              <td style={{ ...h.td, fontWeight: 700 }}>{f.contado === undefined ? 'sin contar' : fmt(f.contado)}</td>
              <td style={h.td}>{f.unidad}</td>
              <td style={h.td}>{f.envases}</td>
              <td style={h.td}>{fmt(f.anterior)}</td>
              <td style={h.td}>{f.dif === null ? '' : (f.dif > 0 ? '+' : '') + fmt(f.dif)}</td>
              <td style={h.td}></td>
            </tr>
          ))}
        </tbody>
      </table>

      <div style={h.firmas}>
        <div style={h.firma}>Firma de quien contó</div>
        <div style={h.firma}>Recibió (Compras)</div>
      </div>
    </div>
  )
}

const h = {
  hoja:     { color: '#000', background: '#fff', fontFamily: 'var(--font-ui)', fontSize: '10.5pt' },
  cabecera: { display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', borderBottom: '2px solid #000', paddingBottom: '6px', marginBottom: '8px' },
  titulo:   { fontSize: '15pt', fontWeight: 700 },
  sub:      { fontSize: '9.5pt', marginTop: '2px' },
  borrador: { border: '1px dashed #000', padding: '4px 8px', marginBottom: '8px', fontWeight: 700, textAlign: 'center' },
  tabla:    { width: '100%', borderCollapse: 'collapse' },
  th:       { border: '1px solid #000', padding: '4px 6px', background: '#e5e5e5', fontSize: '9.5pt', textAlign: 'center', WebkitPrintColorAdjust: 'exact', printColorAdjust: 'exact' },
  td:       { border: '1px solid #000', padding: '4px 6px', textAlign: 'center' },
  firmas:   { display: 'flex', justifyContent: 'space-between', gap: '40px', marginTop: '40px' },
  firma:    { flex: 1, borderTop: '1px solid #000', paddingTop: '4px', textAlign: 'center', fontSize: '9.5pt' },
}

// ─── Estilos ──────────────────────────────────────────────────────────────────
const s = {
  page:           { minHeight: '100vh', display: 'flex', flexDirection: 'column', background: 'var(--bg)', fontFamily: 'var(--font-ui)' },
  header:         { display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 20px', borderBottom: '1px solid var(--surface-3)', background: 'var(--surface)', flexShrink: 0 },
  logoBlanco:     { color: 'var(--ink)', fontSize: '1rem', fontWeight: '700', letterSpacing: '.06em' },
  logoCyan:       { color: 'var(--info)', fontSize: '1rem', fontWeight: '700', letterSpacing: '.06em' },
  sectorBadge:    { fontSize: '11px', fontWeight: '700', padding: '2px 10px', borderRadius: '10px', border: '1px solid' },
  btnImprimir:    { background: 'none', border: '1px solid var(--info)', borderRadius: '5px', color: 'var(--info)', fontSize: '12px', fontWeight: '600', padding: '4px 10px', cursor: 'pointer' },
  btnSalir:       { background: 'none', border: '1px solid var(--line)', borderRadius: '5px', color: 'var(--ink-muted)', fontSize: '12px', padding: '4px 10px', cursor: 'pointer' },
  btnBack:        { background: 'none', border: '1px solid var(--line)', borderRadius: '6px', color: 'var(--ink-2)', fontSize: '13px', padding: '5px 12px', cursor: 'pointer' },
  main:           { flex: 1, padding: '1.5rem', maxWidth: '700px', width: '100%', margin: '0 auto', display: 'flex', flexDirection: 'column' },
  titulo:         { color: 'var(--ink)', fontSize: '1.5rem', fontWeight: '700' },
  subtitulo:      { color: 'var(--ink-muted)', fontSize: '14px', marginTop: '4px' },

  gridSectores:   { display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '16px', width: '100%', maxWidth: '500px' },
  btnSector:      { border: '2px solid', borderRadius: '14px', padding: '2rem 1rem', cursor: 'pointer', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px', transition: 'opacity .15s' },

  progresoBarra:  { marginBottom: '1rem', flexShrink: 0 },
  barraFondo:     { background: 'var(--surface)', borderRadius: '4px', height: '6px', overflow: 'hidden' },
  barraRelleno:   { height: '100%', borderRadius: '4px', transition: 'width .3s' },

  listaProductos: { display: 'flex', flexDirection: 'column', gap: '8px', flex: 1, overflowY: 'auto', paddingBottom: '80px' },
  filaProducto:   { display: 'flex', alignItems: 'center', justifyContent: 'space-between', border: '1px solid', borderRadius: '10px', padding: '12px 16px', gap: '12px', transition: 'all .15s' },
  productoInfo:   { flex: 1, minWidth: 0 },
  celdaAnterior:  { display: 'flex', flexDirection: 'column', alignItems: 'flex-end', justifyContent: 'center', gap: '1px', minWidth: '96px', minHeight: '56px', padding: '4px 10px', background: 'var(--surface-2)', border: '1px dashed var(--line)', borderRadius: 'var(--radius)', color: 'var(--ink-2)', flexShrink: 0, textAlign: 'right' },
  anteriorEtiqueta: { fontSize: '11px', color: 'var(--ink-muted)' },
  anteriorValor:  { fontFamily: 'var(--font-num)', fontSize: '18px', fontWeight: 600, color: 'var(--ink-2)', lineHeight: 1.1 },
  anteriorUnidad: { fontSize: '12px', fontWeight: 500, color: 'var(--ink-muted)' },
  anteriorFecha:  { fontSize: '11px', color: 'var(--ink-muted)', whiteSpace: 'nowrap', maxWidth: '140px', overflow: 'hidden', textOverflow: 'ellipsis' },
  productoNombre: { color: 'var(--ink)', fontWeight: '600', fontSize: '14px', lineHeight: 1.3 },
  productoMeta:   { color: 'var(--ink-muted)', fontSize: '11px', marginTop: '2px' },

  // Input grande para tablet — fácil de tipear parado
  inputCantidad:  {
    background: 'var(--bg)', border: '2px solid', borderRadius: '8px',
    color: 'var(--ink)', fontSize: '20px', fontWeight: '700',
    padding: '8px 12px', width: '90px', textAlign: 'center', outline: 'none',
    WebkitAppearance: 'none',
  },

  accionesConteo: {
    position: 'fixed', bottom: 0, left: 0, right: 0,
    display: 'flex', alignItems: 'center', justifyContent: 'space-between',
    padding: '12px 20px', background: 'var(--surface)',
    borderTop: '1px solid var(--surface-3)', gap: '12px', zIndex: 10,
  },
  btnConfirmar:   { border: 'none', borderRadius: '8px', fontSize: '15px', fontWeight: '700', padding: '12px 28px', flexShrink: 0 },

  btnVolverSectores: { background: 'none', border: '1px solid var(--line)', borderRadius: '8px', color: 'var(--ink-2)', fontSize: '14px', fontWeight: '600', padding: '12px 24px', cursor: 'pointer' },

  toast: { position: 'fixed', bottom: '80px', right: '20px', border: '1px solid', borderRadius: '8px', color: 'var(--ink)', fontSize: '13px', fontWeight: '600', padding: '10px 18px', zIndex: 200 },
}
