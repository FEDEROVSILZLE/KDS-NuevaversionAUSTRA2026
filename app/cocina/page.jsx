'use client'
import { pedirConfirmacion, pedirValor } from '@/components/Dialogo'
import { useSession, signOut } from 'next-auth/react'
import { useRouter } from 'next/navigation'
import { useState, useEffect, useCallback, useRef } from 'react'
import StockCocina from '@/components/StockCocina'
import { Package, BookOpen, Play, Pause, Stop, Timer, BellSlash, ArrowClockwise, Check, X } from '@phosphor-icons/react'

function fechaHoy() {
  return new Intl.DateTimeFormat('es-AR', {
    timeZone: 'America/Argentina/Buenos_Aires',
    weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric'
  }).format(new Date())
}

export default function CocinaPage() {
  const { data: session, status } = useSession()
  const router = useRouter()

  const [ordenes, setOrdenes]           = useState({ emp: [], fracc: [] })
  const [loading, setLoading]           = useState(true)
  const [cantidades, setCantidades]     = useState({})
  const [confirmados, setConfirmados]   = useState({})
  const [confirmando, setConfirmando]   = useState({})
  const [recetaActiva, setRecetaActiva] = useState(null)
  const [loadingReceta, setLoadingReceta] = useState(false)
  const [toast, setToast]               = useState(null)

  // ── Stock modal ────────────────────────────────────────────────────────────
  const [stockModal, setStockModal]     = useState(false)

  // ── Temporizadores de cocción (paso 18) ────────────────────────────────────
  // El tiempo lo cuenta el servidor; acá solo se interpola entre una consulta y la siguiente.
  const [timers, setTimers]           = useState({})   // { item_id: { status, elapsed_seconds, fetchedAt } }
  const [tiempos, setTiempos]         = useState({})   // { product_id: { minutes, alarm_before_minutes } }
  const [ahora, setAhora]             = useState(() => Date.now())
  const [silenciados, setSilenciados] = useState({})
  const audioRef  = useRef(null)
  const avisosRef = useRef({})   // { item_id: { pre, over, ultimo } }

  const cargarTimers = useCallback(async () => {
    try {
      const res = await fetch('/api/cocina/timers')
      if (!res.ok) return
      const data = await res.json()
      const t0 = Date.now()
      const map = {}
      ;(data.timers || []).forEach(tm => { map[tm.order_item_id] = { ...tm, fetchedAt: t0 } })
      setTimers(map)
      setTiempos(data.tiempos || {})
    } catch { /* sin red: se reintenta en la próxima vuelta */ }
  }, [])

  useEffect(() => {
    if (status !== 'authenticated') return
    cargarTimers()
    const id = setInterval(cargarTimers, 15000)
    return () => clearInterval(id)
  }, [status, cargarTimers])

  useEffect(() => {
    const id = setInterval(() => setAhora(Date.now()), 1000)
    return () => clearInterval(id)
  }, [])

  // Las tablets solo dejan sonar después de un toque: el audio se habilita con el primer ▶
  const activarAudio = () => {
    try {
      if (!audioRef.current) {
        const Ctx = window.AudioContext || window.webkitAudioContext
        if (Ctx) audioRef.current = new Ctx()
      }
      audioRef.current?.resume?.()
    } catch { /* sin audio */ }
  }

  const sonar = (veces = 3, frecuencia = 880, duracion = 0.25) => {
    const ctx = audioRef.current
    if (ctx) {
      try {
        for (let i = 0; i < veces; i++) {
          const t0 = ctx.currentTime + i * (duracion + 0.15)
          const osc = ctx.createOscillator()
          const gain = ctx.createGain()
          osc.type = 'square'
          osc.frequency.value = frecuencia
          gain.gain.setValueAtTime(0.25, t0)
          gain.gain.setValueAtTime(0, t0 + duracion)
          osc.connect(gain)
          gain.connect(ctx.destination)
          osc.start(t0)
          osc.stop(t0 + duracion)
        }
      } catch { /* sin audio */ }
    }
    try { if (navigator.vibrate) navigator.vibrate([300, 150, 300]) } catch { /* sin vibración */ }
  }

  const segundosDe = (tm) => !tm ? 0 : tm.status === 'RUNNING'
    ? tm.elapsed_seconds + Math.max(0, Math.floor((ahora - tm.fetchedAt) / 1000))
    : tm.elapsed_seconds

  // Aviso cuando falta poco y alarma repetida cada 30 s cuando se pasa del tiempo (hasta 🔕, ⏸ o ⏹)
  useEffect(() => {
    ;[...ordenes.emp, ...ordenes.fracc].forEach(item => {
      const tm = timers[item.id]
      const lim = tiempos[item.product_id]
      if (!tm || tm.status !== 'RUNNING' || !lim?.minutes) { delete avisosRef.current[item.id]; return }
      const restante = lim.minutes * 60 - segundosDe(tm)
      const av = avisosRef.current[item.id] || (avisosRef.current[item.id] = { pre: false, over: false, ultimo: 0 })
      if (restante <= 0) {
        if (!silenciados[item.id] && (!av.over || ahora - av.ultimo > 30000)) {
          sonar(5, 1200, 0.3)
          av.over = true
          av.ultimo = ahora
          mostrarToast(`⏰ ${item.product_name}: se cumplió el tiempo`, 'err')
        }
      } else if (restante <= (lim.alarm_before_minutes ?? 5) * 60 && !av.pre) {
        sonar(3, 880, 0.2)
        av.pre = true
        mostrarToast(`⏳ ${item.product_name}: faltan ${Math.ceil(restante / 60)} min`)
      }
    })
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ahora, timers, tiempos, ordenes, silenciados])

  const accionTimer = async (item, action) => {
    activarAudio()
    try {
      const res = await fetch('/api/cocina/timers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ item_id: item.id, action }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Error con el temporizador')
      if (data.timer) setTimers(prev => ({ ...prev, [item.id]: { ...data.timer, fetchedAt: Date.now() } }))
      if (action === 'start') {
        delete avisosRef.current[item.id]
        setSilenciados(prev => ({ ...prev, [item.id]: false }))
      }
    } catch (e) {
      mostrarToast(e.message || 'Error con el temporizador', 'err')
    }
  }

  const editarLimite = async (item) => {
    activarAudio()
    const actual = tiempos[item.product_id]?.minutes ?? ''
    const resp = await pedirValor({ titulo: 'Tiempo de cocción', mensaje: `${item.product_name}\nEn minutos. Dejalo vacío para sacarlo.`, valor: actual, tipoInput: 'number', placeholder: 'minutos' })
    if (resp === null) return
    const minutos = resp.trim().replace(',', '.')
    if (minutos !== '' && (isNaN(Number(minutos)) || Number(minutos) <= 0)) {
      mostrarToast('Poné un número de minutos', 'err')
      return
    }
    try {
      const res = await fetch('/api/cocina/timers', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ product_id: item.product_id, minutes: minutos === '' ? null : Number(minutos) }),
      })
      if (!res.ok) throw new Error()
      mostrarToast(minutos === '' ? 'Tiempo borrado' : `Tiempo de ${item.product_name}: ${minutos} min ✓`)
      cargarTimers()
    } catch {
      mostrarToast('No se pudo guardar el tiempo', 'err')
    }
  }

  const silenciar = (itemId) => setSilenciados(prev => ({ ...prev, [itemId]: true }))
  const timerProps = { timers, tiempos, segundosDe, onTimer: accionTimer, onLimite: editarLimite }

  useEffect(() => {
    if (status === 'unauthenticated') router.push('/')
  }, [status, router])

  const mostrarToast = (msg, tipo = 'ok') => {
    setToast({ msg, tipo })
    setTimeout(() => setToast(null), 3500)
  }

  const cargarOrdenes = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch('/api/cocina/ordenes')
      if (!res.ok) throw new Error()
      const data = await res.json()
      setOrdenes(data)

      const init = {}
      ;[...data.emp, ...data.fracc].forEach(item => {
        init[item.id] = item.produced_quantity ?? item.requested_quantity
      })
      setCantidades(init)

      const conf = {}
      ;[...data.emp, ...data.fracc].forEach(item => {
        if (item.item_status === 'READY_FOR_PICKUP') conf[item.id] = true
      })
      setConfirmados(conf)

    } catch {
      mostrarToast('Error al cargar órdenes', 'err')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (status === 'authenticated') cargarOrdenes()
  }, [status, cargarOrdenes])

  // ── Ver receta de un item ──────────────────────────────────────────────────
  const verReceta = async (item) => {
    if (recetaActiva?.item.id === item.id) {
      setRecetaActiva(null)
      return
    }
    setLoadingReceta(true)
    setRecetaActiva({ item, ingredientes: null })
    try {
      const qty = cantidades[item.id] ?? item.requested_quantity
      const res = await fetch(
        `/api/cocina/receta?product_id=${item.product_id}&quantity=${qty}`
      )
      if (!res.ok) throw new Error()
      const data = await res.json()
      setRecetaActiva({ item, ...data })
    } catch {
      mostrarToast('Error al cargar receta', 'err')
      setRecetaActiva(null)
    } finally {
      setLoadingReceta(false)
    }
  }

  // ── Confirmar producción ───────────────────────────────────────────────────
  const confirmar = async (item) => {
    const cantidad = cantidades[item.id]
    if (cantidad === undefined || cantidad === '') {
      mostrarToast('Ingresá la cantidad producida', 'err')
      return
    }
    if (!(await pedirConfirmacion({ titulo: 'Confirmar producción', mensaje: 'Se informa a Armado lo producido:', detalle: [[item.product_name, `${cantidad} ${item.unit}`]], textoConfirmar: 'Confirmar' }))) return

    setConfirmando(prev => ({ ...prev, [item.id]: true }))
    try {
      const res = await fetch('/api/cocina/ordenes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ item_id: item.id, produced_quantity: Number(cantidad) }),
      })
      if (!res.ok) throw new Error()
      setConfirmados(prev => ({ ...prev, [item.id]: true }))
      if (['RUNNING', 'PAUSED'].includes(timers[item.id]?.status)) accionTimer(item, 'stop')
      mostrarToast(`${item.product_name} confirmado ✓`)
      if (recetaActiva?.item.id === item.id) setRecetaActiva(null)
    } catch {
      mostrarToast('Error al confirmar', 'err')
    } finally {
      setConfirmando(prev => ({ ...prev, [item.id]: false }))
    }
  }

  if (status === 'loading') return (
    <div style={s.page}><p style={{ color: 'var(--ink-muted)', margin: 'auto' }}>Cargando...</p></div>
  )

  return (
    <div style={s.page}>

      {/* TOAST */}
      {toast && (
        <div style={{ ...s.toast, background: toast.tipo === 'err' ? 'var(--danger-bg)' : 'var(--ok-bg)', borderColor: toast.tipo === 'err' ? 'var(--danger)' : 'var(--ok)' }}>
          {toast.msg}
        </div>
      )}

      {/* HEADER */}
      <header style={s.header}>
        <div>
          <span style={s.logoBlanco}>AUSTRA</span>
          <span style={s.logoCyan}> COCINA</span>
        </div>
        <span style={s.fecha}>{fechaHoy()}</span>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <span style={s.userLabel}>{session?.user?.name}</span>
          <button style={s.btnStock} onClick={() => setStockModal(true)}><Package size={18} weight="bold" /> Stock</button>
          <button style={s.btnSalir} onClick={() => signOut({ callbackUrl: '/' })}>Salir</button>
        </div>
      </header>

      {loading ? (
        <div style={{ padding: '3rem', textAlign: 'center', color: 'var(--ink-muted)' }}>
          Cargando órdenes...
        </div>
      ) : (
        <main style={s.main}>

          {/* ── RELOJES GRANDES: temporizadores en marcha o en pausa ── */}
          <PanelTemporizadores
            items={[...ordenes.emp, ...ordenes.fracc]}
            silenciados={silenciados}
            onSilenciar={silenciar}
            {...timerProps}
          />

          {/* ── DOS COLUMNAS: rellenos de empanada y otras recetas ── */}
          <div style={s.cols}>
            <Columna
              titulo="Rellenos de empanada"
              color="var(--accent)"
              solido
              items={ordenes.emp}
              cantidades={cantidades}
              confirmados={confirmados}
              confirmando={confirmando}
              recetaActiva={recetaActiva}
              onCantidad={(id, val) => setCantidades(prev => ({ ...prev, [id]: val }))}
              onVerReceta={verReceta}
              onConfirmar={confirmar}
              {...timerProps}
            />
            <Columna
              titulo="Otras recetas"
              color="var(--ink)"
              items={ordenes.fracc}
              cantidades={cantidades}
              confirmados={confirmados}
              confirmando={confirmando}
              recetaActiva={recetaActiva}
              onCantidad={(id, val) => setCantidades(prev => ({ ...prev, [id]: val }))}
              onVerReceta={verReceta}
              onConfirmar={confirmar}
              {...timerProps}
            />
          </div>

          {/* ── PANEL DE INSUMOS (receta seleccionada) ── */}
          {recetaActiva && (
            <div style={s.insumosPanel}>
              <div style={s.insumosTitulo}>
                <span>Insumos — <strong>{recetaActiva.item.product_name}</strong></span>
                <span style={{ color: 'var(--ink-muted)', fontSize: '12px' }}>
                  para {cantidades[recetaActiva.item.id] ?? recetaActiva.item.requested_quantity} {recetaActiva.item.unit}
                </span>
                <button style={s.btnCerrarReceta} aria-label="Cerrar receta" onClick={() => setRecetaActiva(null)}><X size={18} weight="bold" /></button>
              </div>

              {loadingReceta ? (
                <p style={{ color: 'var(--ink-muted)', padding: '1rem' }}>Calculando...</p>
              ) : recetaActiva.sinReceta ? (
                <p style={{ color: 'var(--ink-muted)', padding: '1rem' }}>Sin receta cargada para este producto</p>
              ) : (
                <table style={s.tabla}>
                  <thead>
                    <tr>
                      <th style={s.th}>Ingrediente</th>
                      <th style={{ ...s.th, width: '120px', textAlign: 'center' }}>Cantidad</th>
                      <th style={{ ...s.th, width: '80px' }}>Unidad</th>
                    </tr>
                  </thead>
                  <tbody>
                    {recetaActiva.ingredientes?.map((ing, i) => (
                      <tr key={i}>
                        <td style={{ ...s.td, ...(ing.opcional ? { color: 'var(--ink-muted)', fontStyle: 'italic' } : {}) }}>
                          {ing.nombre}
                          {ing.opcional && <span style={{ fontSize: '10px', marginLeft: '6px', color: 'var(--ink-muted)' }}>(opcional)</span>}
                        </td>
                        <td style={{ ...s.td, textAlign: 'center', fontWeight: '700', fontFamily: 'var(--font-num)' }}>
                          {ing.cantidad}
                        </td>
                        <td style={{ ...s.td, color: 'var(--ink-muted)', fontSize: '12px' }}>{ing.unidad}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}

          {/* Botón recargar */}
          <div style={{ textAlign: 'center', padding: '1rem 0 2rem' }}>
            <button style={s.btnRecargar} onClick={cargarOrdenes}>
              <ArrowClockwise size={18} weight="bold" /> Recargar órdenes
            </button>
          </div>

        </main>
      )}

      {/* ── MODAL STOCK ── */}
      {stockModal && <StockCocina onClose={() => setStockModal(false)} />}

    </div>
  )
}

// ─── Componente columna ───────────────────────────────────────────────────────
function Columna({ titulo, color, solido, items, cantidades, confirmados, confirmando, recetaActiva, onCantidad, onVerReceta, onConfirmar, ...timerProps }) {
  const pendientes   = items.filter(i => !confirmados[i.id])
  const confirmadosL = items.filter(i => confirmados[i.id])

  return (
    <div style={col.wrapper}>
      <div style={col.header}>
        <span style={{ ...col.titulo, borderColor: color, background: solido ? color : 'transparent', color: solido ? 'var(--on-solid)' : color }}>{titulo}</span>
        <span style={col.badge}>
          {pendientes.length} pendiente{pendientes.length !== 1 ? 's' : ''}
        </span>
      </div>

      {items.length === 0 ? (
        <p style={{ color: 'var(--ink-muted)', padding: '1rem', fontSize: '13px', textAlign: 'center' }}>
          Sin órdenes pendientes
        </p>
      ) : (
        <table style={col.tabla}>
          <thead>
            <tr>
              <th style={col.th}>Producto</th>
              <th style={{ ...col.th, width: '100px', textAlign: 'right' }}>Pedido</th>
              <th style={{ ...col.th, width: '100px', textAlign: 'center' }}>Hice</th>
              <th style={{ ...col.th, width: '64px', textAlign: 'center' }}>Receta</th>
              <th style={{ ...col.th, width: '64px', textAlign: 'center' }}>Listo</th>
            </tr>
          </thead>
          <tbody>
            {pendientes.map(item => (
              <FilaProduccion
                key={item.id}
                item={item}
                cantidad={cantidades[item.id] ?? item.requested_quantity}
                confirmado={false}
                confirmando={confirmando[item.id]}
                esActiva={recetaActiva?.item.id === item.id}
                onCantidad={onCantidad}
                onVerReceta={onVerReceta}
                onConfirmar={onConfirmar}
                {...timerProps}
              />
            ))}
            {confirmadosL.map(item => (
              <FilaProduccion
                key={item.id}
                item={item}
                cantidad={cantidades[item.id] ?? item.produced_quantity ?? item.requested_quantity}
                confirmado={true}
                confirmando={false}
                esActiva={false}
                onCantidad={onCantidad}
                onVerReceta={onVerReceta}
                onConfirmar={onConfirmar}
                {...timerProps}
              />
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}

// ─── Fila de producción ───────────────────────────────────────────────────────
function FilaProduccion({ item, cantidad, confirmado, confirmando, esActiva, onCantidad, onVerReceta, onConfirmar, timers, tiempos, segundosDe, onTimer, onLimite }) {
  return (
    <tr
      style={{
        background: confirmado ? 'var(--surface-2)' : esActiva ? 'var(--warn-bg)' : 'transparent',
        opacity: confirmado ? 0.75 : 1,
        cursor: 'pointer',
      }}
      onClick={() => !confirmado && onVerReceta(item)}
    >
      <td style={{ ...col.td, color: confirmado ? 'var(--ink-muted)' : 'var(--ink)' }}>
        <span style={{ ...col.nombre, textDecoration: confirmado ? 'line-through' : 'none' }}>{item.product_name}</span>
        {item.origen_sector && (
          <span style={{ display: 'block', fontSize: '13px', color: 'var(--ink-muted)', textTransform: 'capitalize' }}>
            de {String(item.origen_sector).toLowerCase()}
          </span>
        )}
        {!confirmado && onTimer && (
          <ControlTimer
            item={item}
            timer={timers?.[item.id]}
            limite={tiempos?.[item.product_id]}
            segundos={segundosDe(timers?.[item.id])}
            onTimer={onTimer}
            onLimite={onLimite}
          />
        )}
      </td>
      <td style={{ ...col.td, ...col.num, textAlign: 'right' }}>
        {item.requested_quantity} <span style={col.unidad}>{item.unit}</span>
      </td>
      <td style={{ ...col.td, textAlign: 'center' }} onClick={e => e.stopPropagation()}>
        <input
          type="number"
          min="0"
          step="0.5"
          value={cantidad}
          disabled={confirmado}
          onChange={e => onCantidad(item.id, e.target.value)}
          onClick={e => e.target.select()}
          style={{
            ...col.input,
            opacity: confirmado ? 0.5 : 1,
            cursor:  confirmado ? 'not-allowed' : 'text',
            background: !confirmado && Number(cantidad) !== item.requested_quantity ? 'var(--warn)' : 'var(--surface)',
          }}
        />
      </td>
      <td style={{ ...col.td, textAlign: 'center' }} onClick={e => { e.stopPropagation(); !confirmado && onVerReceta(item) }}>
        {!confirmado && (
          <button style={col.btnIcono} aria-label="Ver receta" title="Ver receta">
            <BookOpen size={20} />
          </button>
        )}
      </td>
      <td style={{ ...col.td, textAlign: 'center' }} onClick={e => e.stopPropagation()}>
        <button
          style={{
            ...col.btnCheck,
            background:  confirmado ? 'var(--ok)' : 'var(--surface)',
            borderColor: confirmado ? 'var(--ok)' : 'var(--ink)',
            color:       confirmado ? 'var(--on-solid)' : 'var(--ink)',
            cursor:      confirmado || confirmando ? 'not-allowed' : 'pointer',
          }}
          disabled={confirmado || confirmando}
          aria-label={confirmado ? 'Confirmado' : 'Confirmar'}
          onClick={() => !confirmado && onConfirmar(item)}
        >
          {confirmando ? '…' : <Check size={20} weight="bold" />}
        </button>
      </td>
    </tr>
  )
}

// ─── Temporizador ─────────────────────────────────────────────────────────────
function fmtTiempo(seg) {
  let s = Math.abs(Math.round(seg))
  const h = Math.floor(s / 3600)
  s -= h * 3600
  const m = Math.floor(s / 60)
  const ss = s - m * 60
  const p = n => String(n).padStart(2, '0')
  return h ? `${h}:${p(m)}:${p(ss)}` : `${p(m)}:${p(ss)}`
}

// fase: libre (sin tiempo fijado) · ok · cerca (dentro del aviso) · pasado
function estadoTimer(segundos, limite) {
  if (!limite?.minutes) return { restante: null, fase: 'libre' }
  const restante = limite.minutes * 60 - segundos
  if (restante <= 0) return { restante, fase: 'pasado' }
  if (restante <= (limite.alarm_before_minutes ?? 5) * 60) return { restante, fase: 'cerca' }
  return { restante, fase: 'ok' }
}

const COLOR_FASE = { libre: 'var(--info)', ok: 'var(--ok)', cerca: 'var(--warn-ink)', pasado: 'var(--danger)' }

// Controles chicos en cada fila: ▶ / ⏸ / ⏹, tiempo y tiempo de cocción
function ControlTimer({ item, timer, limite, segundos, onTimer, onLimite }) {
  const st = timer?.status
  const { restante, fase } = estadoTimer(segundos, limite)
  const color = st === 'RUNNING' ? COLOR_FASE[fase] : 'var(--ink-muted)'
  const mostrar = restante === null || st === 'STOPPED' ? segundos : restante
  return (
    <div style={pt.fila} onClick={e => e.stopPropagation()}>
      {st === 'RUNNING'
        ? <button style={pt.mini} title="Pausa" aria-label="Pausa" onClick={() => onTimer(item, 'pause')}><Pause size={14} weight="fill" /></button>
        : <button style={pt.mini} title={st === 'PAUSED' ? 'Seguir' : 'Iniciar'} aria-label={st === 'PAUSED' ? 'Seguir' : 'Iniciar'} onClick={() => onTimer(item, 'start')}><Play size={14} weight="fill" /></button>}
      {(st === 'RUNNING' || st === 'PAUSED') && (
        <button style={pt.mini} title="Terminar" aria-label="Terminar" onClick={() => onTimer(item, 'stop')}><Stop size={14} weight="fill" /></button>
      )}
      {timer && (
        <span style={{ fontFamily: 'var(--font-num)', fontSize: '13px', fontWeight: 700, color }}>
          {restante !== null && restante <= 0 && st !== 'STOPPED' ? '+' : ''}{fmtTiempo(mostrar)}
        </span>
      )}
      {st === 'STOPPED' && <span style={{ fontSize: '12px', color: 'var(--ink-muted)' }}>terminado</span>}
      <button style={{ ...pt.mini, color: 'var(--ink-muted)' }} title="Tiempo de cocción" onClick={() => onLimite(item)}>
        <Timer size={14} /> {limite?.minutes ? `${limite.minutes} min` : 'fijar tiempo'}
      </button>
    </div>
  )
}

// Relojes grandes arriba de las columnas para lo que está en marcha o en pausa
function PanelTemporizadores({ items, timers, tiempos, segundosDe, onTimer, onLimite, silenciados, onSilenciar }) {
  const activos = items.filter(i => ['RUNNING', 'PAUSED'].includes(timers[i.id]?.status))
  if (!activos.length) return null
  return (
    <div style={pt.grilla}>
      {activos.map(item => {
        const tm = timers[item.id]
        const seg = segundosDe(tm)
        const lim = tiempos[item.product_id]
        const { restante, fase } = estadoTimer(seg, lim)
        const pausado = tm.status === 'PAUSED'
        const color = pausado ? 'var(--ink-muted)' : COLOR_FASE[fase]
        const fondo = pausado ? 'var(--surface)' : fase === 'cerca' ? 'var(--warn)' : fase === 'pasado' ? 'var(--danger-bg)' : 'var(--surface)'
        const grande = restante === null ? seg : Math.abs(restante)
        const parpadea = !pausado && (fase === 'cerca' || fase === 'pasado')
        return (
          <div key={item.id} style={{ ...pt.tarjeta, background: fondo, borderColor: fase === 'pasado' && !pausado ? 'var(--danger)' : 'var(--ink)', animation: parpadea ? 'kdsTimerBlink 1s step-start infinite' : 'none' }}>
            <div style={pt.nombre}>{item.product_name}</div>
            <div style={{ ...pt.reloj, color: fase === 'pasado' && !pausado ? 'var(--danger)' : 'var(--ink)' }}>
              {restante !== null && restante <= 0 ? '+' : ''}{fmtTiempo(grande)}
            </div>
            <div style={pt.leyenda}>
              {pausado ? 'en pausa · ' : ''}
              {restante === null
                ? 'transcurrido · sin tiempo fijado'
                : restante > 0 ? `faltan · cocción ${lim.minutes} min` : `pasado de los ${lim.minutes} min`}
            </div>
            <div style={{ display: 'flex', gap: '8px', justifyContent: 'center', flexWrap: 'wrap' }}>
              {pausado
                ? <button style={pt.btn} onClick={() => onTimer(item, 'start')}><Play size={16} weight="fill" /> Seguir</button>
                : <button style={pt.btn} onClick={() => onTimer(item, 'pause')}><Pause size={16} weight="fill" /> Pausa</button>}
              <button style={pt.btn} onClick={() => onTimer(item, 'stop')}><Stop size={16} weight="fill" /> Stop</button>
              <button style={pt.btn} title="Tiempo de cocción" aria-label="Tiempo de cocción" onClick={() => onLimite(item)}><Timer size={18} /></button>
              {fase === 'pasado' && !silenciados[item.id] && (
                <button style={{ ...pt.btn, borderColor: 'var(--danger)', color: 'var(--danger)' }} onClick={() => onSilenciar(item.id)}><BellSlash size={16} weight="bold" /> Silenciar</button>
              )}
            </div>
          </div>
        )
      })}
      <style>{'@keyframes kdsTimerBlink { 50% { opacity: .55 } }'}</style>
    </div>
  )
}

const pt = {
  grilla:  { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: '14px', marginBottom: '20px' },
  tarjeta: { background: 'var(--surface)', border: '2px solid var(--ink)', borderRadius: 'var(--radius)', padding: '12px 16px' },
  nombre:  { fontFamily: 'var(--font-cond)', color: 'var(--ink)', fontSize: '20px', fontWeight: '700', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' },
  reloj:   { fontFamily: 'var(--font-num)', fontSize: '60px', fontWeight: '700', lineHeight: 1.1, textAlign: 'left', letterSpacing: '-0.02em' },
  leyenda: { color: 'var(--ink-2)', fontSize: '13px', fontWeight: '500', marginBottom: '10px' },
  btn:     { display: 'inline-flex', alignItems: 'center', gap: '6px', minHeight: '44px', background: 'var(--surface)', border: '1px solid var(--ink)', borderRadius: 'var(--radius)', color: 'var(--ink)', fontSize: '15px', fontWeight: '600', padding: '0 14px', cursor: 'pointer' },
  fila:    { display: 'flex', alignItems: 'center', gap: '6px', marginTop: '6px', flexWrap: 'wrap' },
  mini:    { display: 'inline-flex', alignItems: 'center', gap: '4px', minHeight: '30px', background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 'var(--radius)', color: 'var(--ink)', fontSize: '12px', fontWeight: '600', padding: '0 8px', cursor: 'pointer' },
}

// ─── Estilos columna ──────────────────────────────────────────────────────────
const col = {
  wrapper:  { background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 'var(--radius)', overflow: 'hidden' },
  header:   { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', padding: '12px 16px', borderBottom: '2px solid var(--ink)' },
  titulo:   { fontFamily: 'var(--font-cond)', fontWeight: '700', fontSize: '20px', letterSpacing: '.01em', border: '2px solid', borderRadius: '2px', padding: '2px 10px' },
  badge:    { fontFamily: 'var(--font-num)', color: 'var(--ink)', fontSize: '14px', fontWeight: '600' },
  tabla:    { width: '100%', borderCollapse: 'collapse', fontSize: '15px' },
  th:       { background: 'var(--surface-2)', color: 'var(--ink-muted)', padding: '8px 12px', textAlign: 'left', fontSize: '13px', fontWeight: '600', borderBottom: '1px solid var(--line)' },
  td:       { color: 'var(--ink)', padding: '10px 12px', borderBottom: '1px solid var(--line-soft)', verticalAlign: 'middle' },
  nombre:   { fontFamily: 'var(--font-cond)', fontSize: '19px', fontWeight: '600', lineHeight: 1.15 },
  num:      { fontFamily: 'var(--font-num)', fontSize: '17px', fontWeight: '700', whiteSpace: 'nowrap' },
  unidad:   { fontSize: '13px', fontWeight: '500', color: 'var(--ink-muted)' },
  input:    { background: 'var(--surface)', border: '2px solid var(--ink)', borderRadius: 'var(--radius)', color: 'var(--ink)', fontFamily: 'var(--font-num)', fontSize: '17px', fontWeight: '700', height: '44px', width: '76px', boxSizing: 'border-box', textAlign: 'center', outline: 'none' },
  btnIcono: { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: '44px', height: '44px', background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 'var(--radius)', color: 'var(--ink)', cursor: 'pointer' },
  btnCheck: { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', border: '2px solid', borderRadius: 'var(--radius)', width: '44px', height: '44px', padding: 0 },
}

// ─── Estilos página ───────────────────────────────────────────────────────────
const s = {
  page:      { minHeight: '100vh', display: 'flex', flexDirection: 'column', background: 'var(--bg)', fontFamily: 'var(--font-ui)', color: 'var(--ink)' },
  header:    { display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', padding: '10px 24px', borderBottom: '2px solid var(--ink)', background: 'var(--surface)', flexShrink: 0, gap: '16px' },
  logoBlanco:{ fontFamily: 'var(--font-cond)', color: 'var(--ink)', fontSize: '22px', fontWeight: '700', letterSpacing: '.02em' },
  logoCyan:  { fontFamily: 'var(--font-cond)', color: 'var(--accent)', fontSize: '22px', fontWeight: '700', letterSpacing: '.02em' },
  fecha:     { color: 'var(--ink-2)', fontSize: '15px', flex: 1, textAlign: 'center', textTransform: 'capitalize' },
  userLabel: { color: 'var(--ink-muted)', fontSize: '15px' },
  btnSalir:  { minHeight: '40px', background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 'var(--radius)', color: 'var(--ink-muted)', fontSize: '15px', fontWeight: '500', padding: '0 14px', cursor: 'pointer' },
  btnStock:  { display: 'inline-flex', alignItems: 'center', gap: '6px', minHeight: '40px', background: 'var(--surface)', border: '1px solid var(--ink)', borderRadius: 'var(--radius)', color: 'var(--ink)', fontSize: '15px', fontWeight: '600', padding: '0 14px', cursor: 'pointer' },
  main:      { flex: 1, padding: '1.25rem 1.5rem', maxWidth: '1280px', width: '100%', margin: '0 auto', boxSizing: 'border-box' },
  cols:      { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(460px, 1fr))', gap: '20px', marginBottom: '20px', alignItems: 'start' },

  insumosPanel:    { background: 'var(--surface)', border: '2px solid var(--ink)', borderRadius: 'var(--radius)', overflow: 'hidden', marginBottom: '20px' },
  insumosTitulo:   { display: 'flex', alignItems: 'center', gap: '12px', padding: '10px 16px', background: 'var(--warn-bg)', borderBottom: '1px solid var(--line)', fontSize: '15px' },
  btnCerrarReceta: { marginLeft: 'auto', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: '40px', height: '40px', background: 'none', border: 'none', color: 'var(--ink)', cursor: 'pointer' },

  tabla:      { width: '100%', borderCollapse: 'collapse', fontSize: '15px' },
  th:         { background: 'var(--surface-2)', color: 'var(--ink-muted)', padding: '8px 12px', textAlign: 'left', fontSize: '13px', fontWeight: '600', borderBottom: '1px solid var(--line)' },
  td:         { color: 'var(--ink)', padding: '8px 12px', borderBottom: '1px solid var(--line-soft)' },
  btnRecargar:{ display: 'inline-flex', alignItems: 'center', gap: '8px', minHeight: '44px', background: 'var(--surface)', border: '1px solid var(--ink)', borderRadius: 'var(--radius)', color: 'var(--ink)', fontSize: '15px', fontWeight: '600', padding: '0 20px', cursor: 'pointer' },
  toast:      { position: 'fixed', bottom: '24px', right: '24px', border: '2px solid', borderRadius: 'var(--radius)', color: 'var(--ink)', fontSize: '15px', fontWeight: '600', padding: '12px 20px', zIndex: 200 },
}

// ─── Estilos modal ────────────────────────────────────────────────────────────
const m = {
  overlay:  { position: 'fixed', inset: 0, background: 'rgba(28,28,26,.45)', zIndex: 100, display: 'flex', alignItems: 'center', justifyContent: 'center' },
  modal:    { background: 'var(--bg)', border: '1px solid var(--line)', borderRadius: '12px', width: '90%', maxWidth: '820px', maxHeight: '82vh', display: 'flex', flexDirection: 'column', overflow: 'hidden' },
  header:   { display: 'flex', alignItems: 'center', gap: '12px', padding: '14px 20px', borderBottom: '1px solid var(--line)', flexShrink: 0 },
  titulo:   { color: 'var(--info)', fontWeight: '700', fontSize: '15px' },
  buscador: { marginLeft: 'auto', background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: '6px', color: 'var(--ink)', fontSize: '13px', padding: '4px 10px', outline: 'none', width: '180px' },
  btnCerrar:{ background: 'none', border: 'none', color: 'var(--ink-muted)', fontSize: '18px', cursor: 'pointer' },
  body:     { overflowY: 'auto', flex: 1 },
  tabla:    { width: '100%', borderCollapse: 'collapse', fontSize: '13px' },
  th:       { background: 'var(--surface)', color: 'var(--ink-muted)', padding: '8px 14px', textAlign: 'left', fontSize: '10px', fontWeight: '700', letterSpacing: '.06em', textTransform: 'uppercase', borderBottom: '1px solid var(--line)', position: 'sticky', top: 0 },
  td:       { color: 'var(--ink)', padding: '7px 14px', borderBottom: '1px solid var(--line-soft)' },
}
