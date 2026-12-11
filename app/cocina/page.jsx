'use client'
import { useSession, signOut } from 'next-auth/react'
import { useRouter } from 'next/navigation'
import { useState, useEffect, useCallback, useRef } from 'react'
import StockCocina from '@/components/StockCocina'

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
    const resp = window.prompt(`Tiempo de cocción de ${item.product_name} (en minutos).\nDejalo vacío para sacarlo.`, actual)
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
    if (!confirm(`¿Confirmar ${cantidad} ${item.unit} de ${item.product_name}?`)) return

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
    <div style={s.page}><p style={{ color: '#8899aa', margin: 'auto' }}>Cargando...</p></div>
  )

  return (
    <div style={s.page}>

      {/* TOAST */}
      {toast && (
        <div style={{ ...s.toast, background: toast.tipo === 'err' ? '#7f1d1d' : '#14532d', borderColor: toast.tipo === 'err' ? '#ef4444' : '#22c55e' }}>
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
          <button style={s.btnStock} onClick={() => setStockModal(true)}>📦 Stock</button>
          <button style={s.btnSalir} onClick={() => signOut({ callbackUrl: '/' })}>Salir</button>
        </div>
      </header>

      {loading ? (
        <div style={{ padding: '3rem', textAlign: 'center', color: '#8899aa' }}>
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
              titulo="RELLENOS DE EMPANADA"
              color="#92400e"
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
              titulo="OTRAS RECETAS"
              color="#1e40af"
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
                <span style={{ color: '#8899aa', fontSize: '12px' }}>
                  para {cantidades[recetaActiva.item.id] ?? recetaActiva.item.requested_quantity} {recetaActiva.item.unit}
                </span>
                <button style={s.btnCerrarReceta} onClick={() => setRecetaActiva(null)}>✕</button>
              </div>

              {loadingReceta ? (
                <p style={{ color: '#8899aa', padding: '1rem' }}>Calculando...</p>
              ) : recetaActiva.sinReceta ? (
                <p style={{ color: '#8899aa', padding: '1rem' }}>Sin receta cargada para este producto</p>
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
                        <td style={{ ...s.td, ...(ing.opcional ? { color: '#8899aa', fontStyle: 'italic' } : {}) }}>
                          {ing.nombre}
                          {ing.opcional && <span style={{ fontSize: '10px', marginLeft: '6px', color: '#6b7280' }}>(opcional)</span>}
                        </td>
                        <td style={{ ...s.td, textAlign: 'center', fontWeight: '700', color: '#fbbf24' }}>
                          {ing.cantidad}
                        </td>
                        <td style={{ ...s.td, color: '#8899aa', fontSize: '12px' }}>{ing.unidad}</td>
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
              ↻ Recargar órdenes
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
function Columna({ titulo, color, items, cantidades, confirmados, confirmando, recetaActiva, onCantidad, onVerReceta, onConfirmar, ...timerProps }) {
  const pendientes   = items.filter(i => !confirmados[i.id])
  const confirmadosL = items.filter(i => confirmados[i.id])

  return (
    <div style={col.wrapper}>
      <div style={{ ...col.header, borderColor: color }}>
        <span style={{ ...col.titulo, color }}>PEDIDO — {titulo}</span>
        <span style={col.badge}>
          {pendientes.length} pendiente{pendientes.length !== 1 ? 's' : ''}
        </span>
      </div>

      {items.length === 0 ? (
        <p style={{ color: '#8899aa', padding: '1rem', fontSize: '13px', textAlign: 'center' }}>
          Sin órdenes pendientes
        </p>
      ) : (
        <table style={col.tabla}>
          <thead>
            <tr>
              <th style={col.th}>Descripción</th>
              <th style={{ ...col.th, width: '110px', textAlign: 'center' }}>Cant. pedida</th>
              <th style={{ ...col.th, width: '110px', textAlign: 'center' }}>Producir</th>
              <th style={{ ...col.th, width: '40px' }}></th>
              <th style={{ ...col.th, width: '80px', textAlign: 'center' }}>✓</th>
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
        background: confirmado ? '#0d2518' : esActiva ? '#1a2f1a' : 'transparent',
        opacity: confirmado ? 0.6 : 1,
        cursor: 'pointer',
      }}
      onClick={() => !confirmado && onVerReceta(item)}
    >
      <td style={{ ...col.td, textDecoration: confirmado ? 'line-through' : 'none', color: confirmado ? '#6b7280' : '#c8d8e8' }}>
        {item.product_name}
        {item.origen_sector && (
          <span style={{ fontSize: '10px', color: '#4a7fa5', marginLeft: '6px' }}>
            [{item.origen_sector}]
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
      <td style={{ ...col.td, textAlign: 'center', color: '#7dd3fc', fontWeight: '600' }}>
        {item.requested_quantity} {item.unit}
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
            borderColor: Number(cantidad) !== item.requested_quantity ? '#f59e0b' : '#243550',
          }}
        />
      </td>
      <td style={{ ...col.td, textAlign: 'center' }} onClick={e => { e.stopPropagation(); !confirmado && onVerReceta(item) }}>
        <span style={{ fontSize: '14px', cursor: confirmado ? 'default' : 'pointer' }}>
          {confirmado ? '' : '📖'}
        </span>
      </td>
      <td style={{ ...col.td, textAlign: 'center' }} onClick={e => e.stopPropagation()}>
        <button
          style={{
            ...col.btnCheck,
            background:  confirmado ? '#0d2518' : '#162236',
            borderColor: confirmado ? '#22c55e' : '#243550',
            color:       confirmado ? '#22c55e' : '#7a9bb8',
            cursor:      confirmado || confirmando ? 'not-allowed' : 'pointer',
          }}
          disabled={confirmado || confirmando}
          onClick={() => !confirmado && onConfirmar(item)}
        >
          {confirmando ? '...' : '✓'}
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

const COLOR_FASE = { libre: '#7dd3fc', ok: '#4ade80', cerca: '#fbbf24', pasado: '#ef4444' }

// Controles chicos en cada fila: ▶ / ⏸ / ⏹, tiempo y tiempo de cocción
function ControlTimer({ item, timer, limite, segundos, onTimer, onLimite }) {
  const st = timer?.status
  const { restante, fase } = estadoTimer(segundos, limite)
  const color = st === 'RUNNING' ? COLOR_FASE[fase] : '#8899aa'
  const mostrar = restante === null || st === 'STOPPED' ? segundos : restante
  return (
    <div style={pt.fila} onClick={e => e.stopPropagation()}>
      {st === 'RUNNING'
        ? <button style={pt.mini} title="Pausa" onClick={() => onTimer(item, 'pause')}>⏸</button>
        : <button style={{ ...pt.mini, color: '#4ade80' }} title={st === 'PAUSED' ? 'Seguir' : 'Iniciar'} onClick={() => onTimer(item, 'start')}>▶</button>}
      {(st === 'RUNNING' || st === 'PAUSED') && (
        <button style={pt.mini} title="Terminar" onClick={() => onTimer(item, 'stop')}>⏹</button>
      )}
      {timer && (
        <span style={{ fontFamily: 'monospace', fontSize: '13px', fontWeight: 700, color }}>
          {restante !== null && restante <= 0 && st !== 'STOPPED' ? '+' : ''}{fmtTiempo(mostrar)}
        </span>
      )}
      {st === 'STOPPED' && <span style={{ fontSize: '10px', color: '#8899aa' }}>terminado</span>}
      <button style={{ ...pt.mini, fontSize: '10px', color: '#8899aa' }} title="Tiempo de cocción" onClick={() => onLimite(item)}>
        {limite?.minutes ? `⏱ ${limite.minutes} min` : '⏱ fijar tiempo'}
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
        const color = pausado ? '#8899aa' : COLOR_FASE[fase]
        const grande = restante === null ? seg : Math.abs(restante)
        const parpadea = !pausado && (fase === 'cerca' || fase === 'pasado')
        return (
          <div key={item.id} style={{ ...pt.tarjeta, borderColor: color, animation: parpadea ? 'kdsTimerBlink 1s step-start infinite' : 'none' }}>
            <div style={pt.nombre}>{item.product_name}</div>
            <div style={{ ...pt.reloj, color }}>
              {restante !== null && restante <= 0 ? '+' : ''}{fmtTiempo(grande)}
            </div>
            <div style={pt.leyenda}>
              {pausado ? '⏸ en pausa · ' : ''}
              {restante === null
                ? 'transcurrido · sin tiempo fijado'
                : restante > 0 ? `faltan · cocción ${lim.minutes} min` : `pasado de los ${lim.minutes} min`}
            </div>
            <div style={{ display: 'flex', gap: '8px', justifyContent: 'center', flexWrap: 'wrap' }}>
              {pausado
                ? <button style={pt.btn} onClick={() => onTimer(item, 'start')}>▶ Seguir</button>
                : <button style={pt.btn} onClick={() => onTimer(item, 'pause')}>⏸ Pausa</button>}
              <button style={pt.btn} onClick={() => onTimer(item, 'stop')}>⏹ Stop</button>
              <button style={pt.btn} title="Tiempo de cocción" onClick={() => onLimite(item)}>⏱</button>
              {fase === 'pasado' && !silenciados[item.id] && (
                <button style={{ ...pt.btn, borderColor: '#ef4444', color: '#fca5a5' }} onClick={() => onSilenciar(item.id)}>🔕 Silenciar</button>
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
  grilla:  { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: '12px', marginBottom: '20px' },
  tarjeta: { background: '#0d1a2a', border: '2px solid', borderRadius: '12px', padding: '12px 14px' },
  nombre:  { color: '#c8d8e8', fontSize: '14px', fontWeight: '700', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' },
  reloj:   { fontFamily: '"Courier New", monospace', fontSize: '64px', fontWeight: '800', lineHeight: 1.1, textAlign: 'center', letterSpacing: '2px' },
  leyenda: { color: '#8899aa', fontSize: '11px', textAlign: 'center', marginBottom: '10px' },
  btn:     { background: '#162236', border: '1px solid #243550', borderRadius: '8px', color: '#c8d8e8', fontSize: '15px', fontWeight: '600', padding: '8px 14px', cursor: 'pointer' },
  fila:    { display: 'flex', alignItems: 'center', gap: '6px', marginTop: '6px', flexWrap: 'wrap' },
  mini:    { background: '#0f1c2e', border: '1px solid #243550', borderRadius: '5px', color: '#c8d8e8', fontSize: '12px', padding: '2px 8px', cursor: 'pointer' },
}

// ─── Estilos columna ──────────────────────────────────────────────────────────
const col = {
  wrapper:  { background: '#162236', border: '1px solid #243550', borderRadius: '10px', overflow: 'hidden' },
  header:   { display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 16px', background: '#0f1c2e', borderBottom: '2px solid', borderLeft: '4px solid' },
  titulo:   { fontWeight: '700', fontSize: '13px', letterSpacing: '.08em' },
  badge:    { background: '#1e3050', color: '#7a9bb8', fontSize: '11px', padding: '2px 8px', borderRadius: '10px' },
  tabla:    { width: '100%', borderCollapse: 'collapse', fontSize: '13px' },
  th:       { background: '#0f1c2e', color: '#4a7fa5', padding: '6px 10px', textAlign: 'left', fontSize: '10px', fontWeight: '700', letterSpacing: '.06em', textTransform: 'uppercase', borderBottom: '1px solid #243550' },
  td:       { color: '#c8d8e8', padding: '8px 10px', borderBottom: '1px solid #1a2a3a' },
  input:    { background: '#0f1c2e', border: '1px solid #243550', borderRadius: '5px', color: 'white', fontSize: '14px', fontWeight: '600', padding: '4px 6px', width: '80px', textAlign: 'center', outline: 'none' },
  btnCheck: { border: '1px solid', borderRadius: '6px', fontSize: '14px', fontWeight: '700', padding: '4px 10px', width: '40px' },
}

// ─── Estilos página ───────────────────────────────────────────────────────────
const s = {
  page:      { minHeight: '100vh', display: 'flex', flexDirection: 'column', background: '#0f1c2e', fontFamily: 'system-ui, sans-serif' },
  header:    { display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 24px', borderBottom: '1px solid #1e3050', background: '#0d1a2a', flexShrink: 0, gap: '16px' },
  logoBlanco:{ color: 'white', fontSize: '1rem', fontWeight: '700', letterSpacing: '.06em' },
  logoCyan:  { color: '#ef4444', fontSize: '1rem', fontWeight: '700', letterSpacing: '.06em' },
  fecha:     { color: '#8899aa', fontSize: '13px', flex: 1, textAlign: 'center' },
  userLabel: { color: '#8899aa', fontSize: '13px' },
  btnSalir:  { background: 'none', border: '1px solid #243550', borderRadius: '5px', color: '#8899aa', fontSize: '12px', padding: '4px 10px', cursor: 'pointer' },
  btnStock:  { background: 'none', border: '1px solid #243550', borderRadius: '5px', color: '#7dd3fc', fontSize: '12px', padding: '4px 10px', cursor: 'pointer' },
  main:      { flex: 1, padding: '1.5rem 2rem', maxWidth: '1200px', width: '100%', margin: '0 auto' },
  cols:      { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '20px', marginBottom: '20px' },

  insumosPanel:    { background: '#162236', border: '1px solid #F4C430', borderRadius: '10px', overflow: 'hidden', marginBottom: '20px' },
  insumosTitulo:   { display: 'flex', alignItems: 'center', gap: '12px', padding: '10px 16px', background: '#0f1c2e', borderBottom: '1px solid #243550' },
  btnCerrarReceta: { marginLeft: 'auto', background: 'none', border: 'none', color: '#8899aa', fontSize: '16px', cursor: 'pointer' },

  tabla:      { width: '100%', borderCollapse: 'collapse', fontSize: '13px' },
  th:         { background: '#0f1c2e', color: '#4a7fa5', padding: '8px 12px', textAlign: 'left', fontSize: '11px', fontWeight: '700', letterSpacing: '.06em', textTransform: 'uppercase', borderBottom: '1px solid #243550' },
  td:         { color: '#c8d8e8', padding: '8px 12px', borderBottom: '1px solid #1a2a3a' },
  btnRecargar:{ background: 'none', border: '1px solid #243550', borderRadius: '6px', color: '#7a9bb8', fontSize: '13px', padding: '8px 20px', cursor: 'pointer' },
  toast:      { position: 'fixed', bottom: '24px', right: '24px', border: '1px solid', borderRadius: '8px', color: 'white', fontSize: '13px', fontWeight: '600', padding: '12px 20px', zIndex: 200 },
}

// ─── Estilos modal ────────────────────────────────────────────────────────────
const m = {
  overlay:  { position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.75)', zIndex: 100, display: 'flex', alignItems: 'center', justifyContent: 'center' },
  modal:    { background: '#0f1c2e', border: '1px solid #243550', borderRadius: '12px', width: '90%', maxWidth: '820px', maxHeight: '82vh', display: 'flex', flexDirection: 'column', overflow: 'hidden' },
  header:   { display: 'flex', alignItems: 'center', gap: '12px', padding: '14px 20px', borderBottom: '1px solid #243550', flexShrink: 0 },
  titulo:   { color: '#7dd3fc', fontWeight: '700', fontSize: '15px' },
  buscador: { marginLeft: 'auto', background: '#162236', border: '1px solid #243550', borderRadius: '6px', color: 'white', fontSize: '13px', padding: '4px 10px', outline: 'none', width: '180px' },
  btnCerrar:{ background: 'none', border: 'none', color: '#8899aa', fontSize: '18px', cursor: 'pointer' },
  body:     { overflowY: 'auto', flex: 1 },
  tabla:    { width: '100%', borderCollapse: 'collapse', fontSize: '13px' },
  th:       { background: '#0d1a2a', color: '#4a7fa5', padding: '8px 14px', textAlign: 'left', fontSize: '10px', fontWeight: '700', letterSpacing: '.06em', textTransform: 'uppercase', borderBottom: '1px solid #243550', position: 'sticky', top: 0 },
  td:       { color: '#c8d8e8', padding: '7px 14px', borderBottom: '1px solid #1a2a3a' },
}
