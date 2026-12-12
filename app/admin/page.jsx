'use client'
import { Package, Pulse, ClipboardText, ChartBar, ArrowClockwise, X, Check, Warning, BellRinging, CaretDown, CaretUp, Plus, PencilSimple, CheckCircle } from '@phosphor-icons/react'
import { useSession, signOut } from 'next-auth/react'
import { useRouter } from 'next/navigation'
import { useState, useEffect, useCallback, useRef } from 'react'
import { SECTOR_HOME } from '@/lib/access'


// ── Helpers ───────────────────────────────────────────────────────────────────
function tsAR(iso) {
  if (!iso) return '—'
  return new Intl.DateTimeFormat('es-AR', {
    timeZone: 'America/Argentina/Buenos_Aires',
    day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit',
  }).format(new Date(iso))
}
function fechaAR(iso) {
  if (!iso) return '—'
  const d = typeof iso === 'string' && iso.length === 10
    ? new Date(iso + 'T12:00:00') : new Date(iso)
  return new Intl.DateTimeFormat('es-AR', {
    timeZone: 'America/Argentina/Buenos_Aires',
    day: '2-digit', month: '2-digit', year: 'numeric',
  }).format(d)
}
function hoyAR() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Argentina/Buenos_Aires',
    year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date())
}

// BAJO si está en o por debajo del mínimo, EXCESO si llega al máximo (igual que la API)
function estadoStock(qty, minimo, maximo) {
  if (qty === null || qty === undefined) return null
  if (minimo != null && qty <= Number(minimo)) return 'BAJO'
  if (maximo != null && qty >= Number(maximo)) return 'EXCESO'
  return 'OK'
}

// ── Constantes ────────────────────────────────────────────────────────────────
const VALID_UNITS   = ['KG', 'LITRO', 'UNIDAD', 'GRAMO', 'ML', 'DOCENA']
const CONDITIONS    = ['INSUMO', 'MATERIA PRIMA', 'PRODUCIDO', 'REVENTA']
const SUB_CONDITIONS = [
  'aceites','aceituna','aderezo','aguas','almacen','carnes','cerveza',
  'condimento','consumibles','copetin','elementos de trabajo','embutidos',
  'enlatado','envases','etiqueta','fabrica','fraccionados','freir',
  'gaseosa','grasas','harinas','hojaldre','horno','jugos','lacteos',
  'legumbres','limpieza','pizzeria','pollo','postres','receta',
  'sandwiches','supercongelados','vacio','verduleria','vinos',
]
const FIELD_LABELS = {
  official_name:          'Nombre',
  base_unit:              'Unidad',
  condition:              'Condición',
  sub_condition:          'Sub-categoría',
  codigo_tango:           'Código Tango',
  conversion_factor:      'Factor de conversión',
  is_for_branches:        'Para sucursales',
  is_produced_in_kitchen: 'Cocina',
  is_produced_in_fabrica: 'Fábrica',
  is_produced_in_armado:  'Armado',
  is_produced_in_fraccionado: 'Fraccionado',
  is_fractionable:        'Fraccionable',
  is_active:              'Activo',
}
const STATUS_LABEL = {
  DRAFT:'Borrador', PENDING_CONFIRMATION:'Pendiente', CONFIRMED_PARTIAL:'Conf. parcial',
  IN_PRODUCTION:'En producción', READY_FOR_PICKUP:'Listo', DISPATCHED:'Despachado',
  DELIVERED:'Entregado', CANCELLED:'Cancelado',
}
const STATUS_COLOR = {
  DRAFT:'var(--ink-muted)', PENDING_CONFIRMATION:'var(--warn-ink)', CONFIRMED_PARTIAL:'var(--extra)',
  IN_PRODUCTION:'var(--info)', READY_FOR_PICKUP:'var(--ok)', DISPATCHED:'var(--ok)',
  DELIVERED:'var(--ok)', CANCELLED:'var(--ink-muted)',
}
const NAV_ITEMS = [
  { id:'catalogo', label:'Catálogo y stock', Icon: Package       },
  { id:'estado',   label:'Estado en vivo',   Icon: Pulse         },
  { id:'pedidos',  label:'Pedidos',          Icon: ClipboardText },
  { id:'dashboard',label:'Dashboard',        Icon: ChartBar      },
]

// ── Shell ─────────────────────────────────────────────────────────────────────
export default function AdminPage() {
  const { data: session, status } = useSession()
  const router  = useRouter()
  const [seccion, setSeccion] = useState('catalogo')

  // Estado de pendientes — compartido entre menú, badges del catálogo y modal
  const [pendingCount,      setPendingCount]      = useState(0)
  const [pendingProductIds, setPendingProductIds] = useState(new Set())

  // Estado de modales
  const [modalCrear,   setModalCrear]   = useState(false)
  const [modalEditar,  setModalEditar]  = useState(false)
  const [modalAplicar, setModalAplicar] = useState(false)

  const refreshPendingData = useCallback(async () => {
    try {
      const [countRes, listRes] = await Promise.all([
        fetch('/api/admin/articulos/pendientes/count'),
        fetch('/api/admin/articulos/pendientes'),
      ])
      const { count } = await countRes.json()
      const list = await listRes.json()
      setPendingCount(count || 0)
      setPendingProductIds(new Set((Array.isArray(list) ? list : []).map(p => p.product_id)))
    } catch {}
  }, [])

  useEffect(() => { if (status === 'unauthenticated') router.push('/') }, [status, router])
  useEffect(() => { refreshPendingData() }, [refreshPendingData])

  if (status === 'loading') {
    return <div style={s.page}><p style={{ color: 'var(--ink-muted)', margin: 'auto' }}>Cargando...</p></div>
  }

  function onModalSuccess() {
    setModalCrear(false); setModalEditar(false); setModalAplicar(false)
    refreshPendingData()
  }

  return (
    <div style={s.page}>
      <header style={s.header}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span style={s.logoBlanco}>AUSTRA</span>
          <span style={s.logoAmarillo}>ADMIN</span>
          <span style={s.headerSub}>Base de Operaciones</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <select
            value=""
            onChange={e => { if (e.target.value) router.push(e.target.value) }}
            style={{ background: 'var(--surface)', color: 'var(--ink)', border: '1px solid var(--line)', borderRadius: 'var(--radius)', padding: '4px 8px', fontSize: 12 }}
          >
            <option value="">Ir a sector…</option>
            {Object.entries(SECTOR_HOME).filter(([code]) => code !== 'ADMIN').map(([code, ruta]) => (
              <option key={code} value={ruta}>{code}</option>
            ))}
            <option value="/sucursales">SUCURSALES</option>
          </select>
          <span style={s.userLabel}>{session?.user?.sector}</span>
          <button style={s.btnSalir} onClick={() => signOut({ callbackUrl: '/' })}>Salir</button>
        </div>
      </header>

      {/* Barra de acciones de carga */}
      <BarraCarga
        pendingCount={pendingCount}
        onAbrirMenu={refreshPendingData}
        onAgregar={() => setModalCrear(true)}
        onModificar={() => setModalEditar(true)}
        onAplicar={() => setModalAplicar(true)}
      />

      <div style={s.shell}>
        <nav style={s.sidebar} aria-label="Módulos">
          {NAV_ITEMS.map(item => (
            <button
              key={item.id}
              style={{ ...s.navBtn, ...(seccion === item.id ? s.navBtnActivo : {}) }}
              onClick={() => setSeccion(item.id)}
            ><item.Icon size={18} weight={seccion === item.id ? 'bold' : 'regular'} /> {item.label}</button>
          ))}
        </nav>
        <main style={s.main}>
          {seccion === 'catalogo'  && (
            <SeccionCatalogo
              pendingProductIds={pendingProductIds}
              onRefreshPending={refreshPendingData}
            />
          )}
          {seccion === 'estado'    && <SeccionEstado />}
          {seccion === 'pedidos'   && <SeccionPedidos />}
          {seccion === 'dashboard' && <SeccionDashboard />}
        </main>
      </div>

      {/* Modales */}
      {modalCrear   && <ModalCrearArticulo   onClose={() => setModalCrear(false)}   onSuccess={onModalSuccess} />}
      {modalEditar  && <ModalEditarArticulo  onClose={() => setModalEditar(false)}  onSuccess={onModalSuccess} />}
      {modalAplicar && <ModalAplicarPendientes onClose={() => setModalAplicar(false)} onSuccess={onModalSuccess} />}
    </div>
  )
}

// ── Barra de carga ────────────────────────────────────────────────────────────
function BarraCarga({ pendingCount, onAbrirMenu, onAgregar, onModificar, onAplicar }) {
  const [abierto, setAbierto] = useState(false)
  const ref = useRef(null)

  useEffect(() => {
    function handler(e) { if (ref.current && !ref.current.contains(e.target)) setAbierto(false) }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [])

  function abrir() { onAbrirMenu(); setAbierto(v => !v) }

  return (
    <div style={{ ...s.barra, ...(pendingCount > 0 ? s.barraAviso : {}) }}>
      <div style={{ position: 'relative' }} ref={ref}>
        <button style={s.btnMenu} onClick={abrir}>
          Carga productos {abierto ? <CaretUp size={14} weight="bold" /> : <CaretDown size={14} weight="bold" />}
          {pendingCount > 0 && (
            <span style={s.badgePending}>{pendingCount}</span>
          )}
        </button>
        {abierto && (
          <div style={s.dropdown}>
            <button style={s.dropItem} onClick={() => { setAbierto(false); onAgregar() }}>
              <Plus size={16} weight="bold" /> Agregar artículo a DB
            </button>
            <button style={s.dropItem} onClick={() => { setAbierto(false); onModificar() }}>
              <PencilSimple size={16} weight="bold" /> Modificar artículo existente
            </button>
            <div style={{ borderTop: '1px solid var(--surface-3)', margin: '4px 0' }} />
            {pendingCount === 0 ? (
              <button style={{ ...s.dropItem, color: 'var(--ink-muted)', cursor: 'not-allowed' }} disabled>
                Sin cambios pendientes
              </button>
            ) : (
              <button style={{ ...s.dropItem, color: 'var(--ok)', fontWeight: 700 }} onClick={() => { setAbierto(false); onAplicar() }}>
                <CheckCircle size={16} weight="bold" /> Aplicar cambios pendientes ({pendingCount})
              </button>
            )}
          </div>
        )}
      </div>
      {pendingCount > 0 && (
        <span style={{ color: 'var(--ink)', fontSize: 14, fontWeight: 600 }}>
          {pendingCount} cambio{pendingCount !== 1 ? 's' : ''} pendiente{pendingCount !== 1 ? 's' : ''} sin aplicar
        </span>
      )}
    </div>
  )
}

// ── Campos compartidos de formulario de artículo ──────────────────────────────
function CamposProducto({ values, onChange, modoEdicion = false }) {
  return (
    <div style={col}>
      <div>
        <label style={s.label}>Nombre oficial *</label>
        <input style={s.input} value={values.official_name || ''} onChange={e => onChange('official_name', e.target.value)} placeholder="Nombre del artículo" autoFocus />
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
        <div>
          <label style={s.label}>Unidad base *</label>
          <select style={s.inputSel} value={values.base_unit || ''} onChange={e => onChange('base_unit', e.target.value)}>
            <option value="">— Seleccionar —</option>
            {VALID_UNITS.map(u => <option key={u} value={u}>{u}</option>)}
          </select>
        </div>
        <div>
          <label style={s.label}>Código Tango</label>
          <input style={s.input} type="number" step="any" value={values.codigo_tango ?? ''} onChange={e => onChange('codigo_tango', e.target.value)} placeholder="Opcional" />
        </div>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
        <div>
          <label style={s.label}>Condición</label>
          <select style={s.inputSel} value={values.condition || ''} onChange={e => onChange('condition', e.target.value)}>
            <option value="">— Ninguna —</option>
            {CONDITIONS.map(c => <option key={c} value={c}>{c}</option>)}
          </select>
        </div>
        <div>
          <label style={s.label}>Sub-categoría</label>
          <input style={s.input} list="sub-conds-list" value={values.sub_condition || ''} onChange={e => onChange('sub_condition', e.target.value)} placeholder="Escribir o seleccionar..." />
          <datalist id="sub-conds-list">
            {SUB_CONDITIONS.map(sc => <option key={sc} value={sc} />)}
          </datalist>
        </div>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
        <div>
          <label style={s.label}>Descripción</label>
          <textarea style={{ ...s.input, minHeight: 54, resize: 'vertical' }} value={values.description || ''} onChange={e => onChange('description', e.target.value)} />
        </div>
        <div>
          <label style={s.label}>Código interno</label>
          <input style={s.input} value={values.internal_code || ''} onChange={e => onChange('internal_code', e.target.value)} placeholder="Opcional" />
        </div>
      </div>
      <div>
        <label style={s.label}>Factor de conversión (KG por unidad física)</label>
        <input
          style={s.input} type="number" step="any" min="0"
          value={values.conversion_factor ?? ''}
          onChange={e => onChange('conversion_factor', e.target.value)}
          placeholder="Ej: 7.5 — dejar vacío si no se cuenta por unidades"
        />
      </div>
      <div>
        <p style={{ ...s.label, marginBottom: 8 }}>Flags de producción / distribución</p>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
          {[
            ['is_for_branches',        'Para sucursales'],
            ['is_produced_in_kitchen', 'Cocina'],
            ['is_produced_in_fabrica', 'Fábrica'],
            ['is_produced_in_armado',  'Armado'],
            ['is_produced_in_fraccionado', 'Fraccionado'],
            ['is_fractionable',        'Fraccionable'],
          ].map(([key, label]) => (
            <label key={key} style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--ink)', fontSize: 13, cursor: 'pointer', userSelect: 'none' }}>
              <input type="checkbox" checked={!!values[key]} onChange={e => onChange(key, e.target.checked)} style={{ accentColor: 'var(--warn)', width: 14, height: 14 }} />
              {label}
            </label>
          ))}
          {modoEdicion && (
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--danger)', fontSize: 13, cursor: 'pointer', userSelect: 'none' }}>
              <input type="checkbox" checked={!!values.is_active} onChange={e => onChange('is_active', e.target.checked)} style={{ accentColor: 'var(--danger)', width: 14, height: 14 }} />
              Activo (desmarcar = desactivar)
            </label>
          )}
        </div>
      </div>
    </div>
  )
}

// ── Modal: Crear artículo ─────────────────────────────────────────────────────
function ModalCrearArticulo({ onClose, onSuccess }) {
  const [values, setValues] = useState({
    official_name: '', base_unit: 'KG', condition: '', sub_condition: '',
    codigo_tango: '', conversion_factor: '', description: '', internal_code: '',
    is_for_branches: false, is_produced_in_kitchen: false, is_produced_in_fabrica: false,
    is_produced_in_armado: false, is_produced_in_fraccionado: false, is_fractionable: false,
  })
  const [loading, setLoading] = useState(false)
  const [error,   setError]   = useState(null)
  const [exito,   setExito]   = useState(null)

  function handleChange(key, val) { setValues(v => ({ ...v, [key]: val })) }

  async function handleSubmit(e) {
    e.preventDefault()
    setLoading(true); setError(null); setExito(null)
    try {
      const res = await fetch('/api/admin/articulos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(values),
      })
      const d = await res.json()
      if (!res.ok) { setError(d.error); return }
      setExito(`Artículo "${d.official_name}" creado correctamente.`)
      setTimeout(() => onSuccess(), 1200)
    } catch (e) { setError(e.message) }
    finally { setLoading(false) }
  }

  return (
    <div style={s.overlay} onClick={e => e.target === e.currentTarget && onClose()}>
      <div style={s.modal}>
        <div style={s.modalHeader}>
          <h3 style={s.modalTitulo}>Agregar artículo</h3>
          <button style={s.btnCerrar} aria-label="Cerrar" onClick={onClose}><X size={20} weight="bold" /></button>
        </div>
        <form onSubmit={handleSubmit} style={col}>
          <CamposProducto values={values} onChange={handleChange} />
          {error && <div style={s.errorBox}><Warning size={16} weight="bold" style={{ verticalAlign: '-3px', marginRight: 6 }} />{error}</div>}
          {exito && <div style={s.okBox}><Check size={16} weight="bold" /> {exito}</div>}
          <div style={s.modalFooter}>
            <button type="button" style={s.btnGris} onClick={onClose}>Cancelar</button>
            <button type="submit" style={s.btnAmarillo} disabled={loading || !!exito}>
              {loading ? 'Guardando...' : 'Crear artículo'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

// ── Modal: Editar artículo (encola pending) ───────────────────────────────────
function ModalEditarArticulo({ onClose, onSuccess }) {
  const [buscar,      setBuscar]      = useState('')
  const [resultados,  setResultados]  = useState([])
  const [buscando,    setBuscando]    = useState(false)
  const [seleccionado, setSeleccionado] = useState(null)
  const [values,      setValues]      = useState({})
  const [loading,     setLoading]     = useState(false)
  const [error,       setError]       = useState(null)
  const [exito,       setExito]       = useState(null)

  async function buscarProductos() {
    if (buscar.length < 2) return
    setBuscando(true); setResultados([])
    try {
      const res = await fetch(`/api/admin/articulos?buscar=${encodeURIComponent(buscar)}`)
      const d   = await res.json()
      setResultados(Array.isArray(d) ? d : [])
    } catch {}
    finally { setBuscando(false) }
  }

  function seleccionar(prod) {
    setSeleccionado(prod)
    setValues({
      official_name:          prod.official_name          || '',
      base_unit:              prod.base_unit              || 'KG',
      condition:              prod.condition              || '',
      sub_condition:          prod.sub_condition          || '',
      codigo_tango:           prod.codigo_tango           ?? '',
      conversion_factor:      prod.conversion_factor       ?? '',
      description:            prod.description            || '',
      internal_code:          prod.internal_code          || '',
      is_for_branches:        !!prod.is_for_branches,
      is_produced_in_kitchen: !!prod.is_produced_in_kitchen,
      is_produced_in_fabrica: !!prod.is_produced_in_fabrica,
      is_produced_in_armado:  !!prod.is_produced_in_armado,
      is_produced_in_fraccionado: !!prod.is_produced_in_fraccionado,
      is_fractionable:        !!prod.is_fractionable,
      is_active:              prod.is_active ?? true,
    })
    setError(null); setExito(null)
  }

  function handleChange(key, val) { setValues(v => ({ ...v, [key]: val })) }

  async function handleSubmit(e) {
    e.preventDefault()
    setLoading(true); setError(null); setExito(null)
    try {
      const res = await fetch(`/api/admin/articulos/${seleccionado.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(values),
      })
      const d = await res.json()
      if (!res.ok) { setError(d.error); return }
      setExito('Cambio encolado. Se aplicará cuando uses "Aplicar cambios pendientes".')
      onSuccess()
    } catch (e) { setError(e.message) }
    finally { setLoading(false) }
  }

  return (
    <div style={s.overlay} onClick={e => e.target === e.currentTarget && onClose()}>
      <div style={{ ...s.modal, maxWidth: 640 }}>
        <div style={s.modalHeader}>
          <h3 style={s.modalTitulo}>Modificar artículo</h3>
          <button style={s.btnCerrar} aria-label="Cerrar" onClick={onClose}><X size={20} weight="bold" /></button>
        </div>

        {/* Fase 1: buscar */}
        {!seleccionado && (
          <div style={col}>
            <p style={{ color: 'var(--ink-muted)', fontSize: 12, margin: 0 }}>Buscá el artículo que querés modificar:</p>
            <div style={{ display: 'flex', gap: 8 }}>
              <input
                style={{ ...s.input, flex: 1 }}
                value={buscar}
                onChange={e => setBuscar(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && (e.preventDefault(), buscarProductos())}
                placeholder="Nombre del artículo (mín. 2 caracteres)..."
                autoFocus
              />
              <button type="button" style={s.btnAmarillo} onClick={buscarProductos} disabled={buscando || buscar.length < 2}>
                {buscando ? '…' : 'Buscar'}
              </button>
            </div>
            {resultados.length > 0 && (
              <div style={{ border: '1px solid var(--line)', borderRadius: 'var(--radius)', overflow: 'auto', maxHeight: 300 }}>
                {resultados.map(p => (
                  <button key={p.id} type="button"
                    style={{ ...s.dropItem, display: 'flex', alignItems: 'center', gap: 8, width: '100%' }}
                    onClick={() => seleccionar(p)}
                  >
                    <span style={{ color: 'var(--ink)', flex: 1, textAlign: 'left' }}>{p.official_name}</span>
                    <span style={{ color: 'var(--ink-muted)', fontSize: 11 }}>{p.base_unit}</span>
                    {!p.is_active && <span style={{ color: 'var(--danger)', fontSize: 10, fontWeight: 700 }}>INACTIVO</span>}
                  </button>
                ))}
              </div>
            )}
            {!buscando && buscar.length >= 2 && resultados.length === 0 && (
              <p style={{ color: 'var(--ink-muted)', fontSize: 12 }}>Sin resultados para "{buscar}".</p>
            )}
          </div>
        )}

        {/* Fase 2: editar */}
        {seleccionado && (
          <form onSubmit={handleSubmit} style={col}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <p style={{ color: 'var(--info)', fontSize: 12, margin: 0 }}>
                Editando: <strong style={{ color: 'var(--warn-ink)' }}>{seleccionado.official_name}</strong>
              </p>
              <button type="button" style={{ ...s.btnGris, fontSize: 11, padding: '3px 8px' }}
                onClick={() => { setSeleccionado(null); setExito(null); setError(null) }}>
                ← Volver a buscar
              </button>
            </div>
            <CamposProducto values={values} onChange={handleChange} modoEdicion />
            {error && <div style={s.errorBox}><Warning size={16} weight="bold" style={{ verticalAlign: '-3px', marginRight: 6 }} />{error}</div>}
            {exito && <div style={s.okBox}>⏳ {exito}</div>}
            <div style={s.modalFooter}>
              <button type="button" style={s.btnGris} onClick={onClose}>Cerrar</button>
              <button type="submit" style={s.btnAmarillo} disabled={loading || !!exito}>
                {loading ? 'Encolando...' : '⏳ Encolar cambio'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  )
}

// ── Modal: Aplicar pendientes ─────────────────────────────────────────────────
function ModalAplicarPendientes({ onClose, onSuccess }) {
  const [pendientes, setPendientes] = useState([])
  const [loading,    setLoading]    = useState(true)
  const [aplicando,  setAplicando]  = useState(false)
  const [error,      setError]      = useState(null)
  const [resultado,  setResultado]  = useState(null)

  useEffect(() => {
    fetch('/api/admin/articulos/pendientes')
      .then(r => r.json())
      .then(d => setPendientes(Array.isArray(d) ? d : []))
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [])

  async function handleCancelar(id) {
    await fetch(`/api/admin/articulos/pendientes/${id}`, { method: 'DELETE' })
    setPendientes(p => p.filter(x => x.id !== id))
    onSuccess()
  }

  async function handleAplicar() {
    setAplicando(true); setError(null)
    try {
      const res = await fetch('/api/admin/articulos/pendientes/aplicar', { method: 'POST' })
      const d   = await res.json()
      if (!res.ok) { setError(d.error); return }
      setResultado(d)
      onSuccess()
    } catch (e) { setError(e.message) }
    finally { setAplicando(false) }
  }

  return (
    <div style={s.overlay} onClick={e => e.target === e.currentTarget && !aplicando && onClose()}>
      <div style={{ ...s.modal, maxWidth: 720 }}>
        <div style={s.modalHeader}>
          <h3 style={s.modalTitulo}>Aplicar cambios pendientes</h3>
          <button style={s.btnCerrar} aria-label="Cerrar" onClick={onClose} disabled={aplicando}><X size={20} weight="bold" /></button>
        </div>

        {loading && <p style={{ color: 'var(--ink-muted)' }}>Cargando pendientes...</p>}

        {!loading && !resultado && (<>
          {pendientes.length === 0 ? (
            <p style={{ color: 'var(--ink-muted)' }}>No hay cambios pendientes en este momento.</p>
          ) : (<>
            <p style={{ color: 'var(--ink-muted)', fontSize: 12, marginBottom: 12 }}>
              Se van a aplicar <strong style={{ color: 'var(--ink)' }}>{pendientes.length}</strong> cambio{pendientes.length !== 1 ? 's' : ''} a core.products de forma atómica:
            </p>
            <div style={{ ...s.tablaWrap, maxHeight: '52vh', overflow: 'auto' }}>
              <table style={s.tabla}>
                <thead>
                  <tr>
                    <th style={s.th}>Artículo actual</th>
                    <th style={s.th}>Cambios propuestos</th>
                    <th style={s.th}>Encolado</th>
                    <th style={s.th}></th>
                  </tr>
                </thead>
                <tbody>
                  {pendientes.map(p => (
                    <tr key={p.id}>
                      <td style={{ ...s.td, color: 'var(--warn-ink)', fontWeight: 600, whiteSpace: 'nowrap' }}>
                        {p.product_name}
                        {!p.product_active && <span style={{ color: 'var(--danger)', fontSize: 10, marginLeft: 6 }}>INACTIVO</span>}
                      </td>
                      <td style={{ ...s.td, fontSize: 11 }}>
                        {Object.entries(p.payload).map(([key, val]) => (
                          <div key={key} style={{ marginBottom: 2 }}>
                            <span style={{ color: 'var(--ink-muted)' }}>{FIELD_LABELS[key] || key}: </span>
                            <span style={{ color: 'var(--warn-ink)', fontWeight: 600 }}>
                              {val === null ? '—' : val === true ? 'sí' : val === false ? 'no' : String(val)}
                            </span>
                          </div>
                        ))}
                      </td>
                      <td style={{ ...s.td, fontSize: 10, color: 'var(--ink-muted)', whiteSpace: 'nowrap' }}>{tsAR(p.created_at)}</td>
                      <td style={s.td}>
                        <button
                          style={{ ...s.btnGris, fontSize: 10, padding: '2px 7px', color: 'var(--danger)', border: '1px solid #ef444433' }}
                          onClick={() => handleCancelar(p.id)}
                          disabled={aplicando}
                        >Cancelar</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {error && <div style={s.errorBox}><Warning size={16} weight="bold" style={{ verticalAlign: '-3px', marginRight: 6 }} />{error}</div>}
            <div style={s.modalFooter}>
              <button style={s.btnGris} onClick={onClose} disabled={aplicando}>Cerrar</button>
              <button
                style={{ ...s.btnAmarillo, background: 'var(--ok-bg)', border: '1px solid var(--ok)', color: 'var(--ok)' }}
                onClick={handleAplicar}
                disabled={aplicando || pendientes.length === 0}
              >
                {aplicando ? 'Aplicando...' : `Confirmar y aplicar ${pendientes.length} cambio${pendientes.length !== 1 ? 's' : ''}`}
              </button>
            </div>
          </>)}
        </>)}

        {resultado && (
          <div style={col}>
            <div style={{ background: 'var(--ok-bg)', border: '1px solid var(--ok)', borderRadius: 'var(--radius)', padding: 16 }}>
              <p style={{ color: 'var(--ok)', fontWeight: 700, fontSize: '1rem', margin: '0 0 8px' }}>Aplicación completada</p>
              <p style={{ color: 'var(--ink)', margin: '0 0 4px' }}>Aplicados correctamente: <strong>{resultado.applied}</strong></p>
              {resultado.failed > 0 && (
                <p style={{ color: 'var(--danger)', margin: 0 }}>Fallidos: <strong>{resultado.failed}</strong> — marcados como FAILED en la cola (ver logs del servidor)</p>
              )}
            </div>
            <div style={s.modalFooter}>
              <button style={s.btnAmarillo} onClick={onClose}>Cerrar</button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

// ═══════════════════════════════════════════════════════════════════════════════
// MÓDULO B — Catálogo & Stock
// ═══════════════════════════════════════════════════════════════════════════════
function SeccionCatalogo({ pendingProductIds = new Set(), onRefreshPending }) {
  const [sectores,    setSectores]    = useState([])
  const [sectorId,    setSectorId]    = useState('')
  const [modoAlertas, setModoAlertas] = useState(false)
  const [buscar,      setBuscar]      = useState('')
  const [productos,   setProductos]   = useState([])
  const [loading,     setLoading]     = useState(false)
  const [error,       setError]       = useState(null)
  const [pagina,      setPagina]      = useState(0)
  const POR_PAGINA = 80

  useEffect(() => {
    fetch('/api/admin/sectores').then(r => r.json()).then(d => { if (!d.error) setSectores(d) }).catch(() => {})
  }, [])

  const cargar = useCallback(async () => {
    setLoading(true); setError(null); setPagina(0)
    try {
      const p = new URLSearchParams()
      if (modoAlertas) { p.set('alertas', 'true') }
      else { if (sectorId) p.set('sector_id', sectorId); if (buscar) p.set('buscar', buscar) }
      const res  = await fetch(`/api/admin/catalogo?${p}`)
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Error del servidor')
      setProductos(data)
    } catch (e) { setError(e.message); setProductos([]) }
    finally     { setLoading(false) }
  }, [sectorId, buscar, modoAlertas])

  useEffect(() => { cargar() }, [modoAlertas]) // eslint-disable-line

  async function guardarLimite(productId, campo, valor) {
    const res  = await fetch('/api/admin/stock-limites', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sector_id: sectorId, product_id: productId, campo, valor }),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(data.error || 'No se pudo guardar')
    setProductos(prev => prev.map(p => p.id !== productId ? p : {
      ...p,
      reorder_point: data.reorder_point,
      max_stock:     data.max_stock,
      stock_status:  estadoStock(p.stock_qty, data.reorder_point, data.max_stock),
    }))
  }

  async function guardarPorcion(productId, valor) {
    const res  = await fetch('/api/admin/productos/porcion', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ product_id: productId, valor }),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(data.error || 'No se pudo guardar')
    setProductos(prev => prev.map(p => p.id !== productId ? p : { ...p, porcion_kg: data.porcion_kg }))
  }

  async function guardarDestino(productId, target) {
    const res  = await fetch('/api/admin/productos/destino', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ product_id: productId, target_id: target?.id || null }),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(data.error || 'No se pudo guardar')
    setProductos(prev => prev.map(p => p.id !== productId ? p : { ...p, destino_id: data.destino_id, destino_nombre: data.destino_nombre }))
  }

  const sectorNombre = sectores.find(x => x.id === parseInt(sectorId))?.name || null
  const totalPags    = Math.ceil(productos.length / POR_PAGINA)
  const paginados    = productos.slice(pagina * POR_PAGINA, (pagina + 1) * POR_PAGINA)

  function stockColor(st) {
    if (st === 'BAJO')   return { color: 'var(--on-solid)', bg: 'var(--danger)' }
    if (st === 'EXCESO') return { color: 'var(--ink)', bg: 'var(--warn)' }
    if (st === 'OK')     return { color: 'var(--ink)', bg: 'transparent', border: '1px solid var(--ink)' }
    return { color: 'var(--ink-muted)', bg: 'transparent' }
  }

  return (
    <div style={col}>
      <div style={s.seccionHeader}>
        <h2 style={s.seccionTitulo}>Catálogo y stock</h2>
        <p style={s.seccionSub}>
          {modoAlertas
            ? 'Productos bajo punto de reorden — todos los sectores'
            : sectorId
              ? `${productos.length} productos · stock en ${sectorNombre || '?'}`
              : 'Seleccioná un sector para ver el catálogo filtrado por supply_rules'}
        </p>
      </div>

      <div style={s.controlesBar}>
        <button
          style={{ ...s.btnToggle, ...(modoAlertas ? s.btnToggleRojo : {}) }}
          onClick={() => { setModoAlertas(v => !v); setBuscar(''); setSectorId('') }}
        ><BellRinging size={16} weight="bold" /> Alertas de stock</button>
        {!modoAlertas && (
          <select value={sectorId} onChange={e => setSectorId(e.target.value)} style={s.select}>
            <option value="">— Sin sector —</option>
            {sectores.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}
          </select>
        )}
        {!modoAlertas && (
          <input type="text" placeholder="Buscar por nombre..."
            value={buscar} onChange={e => setBuscar(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && cargar()}
            style={{ ...s.inputBuscar, flex: 1 }} />
        )}
        <button style={s.btnAmarillo} onClick={cargar} disabled={loading}>
          {loading ? 'Cargando...' : <><ArrowClockwise size={16} weight="bold" /> Cargar</>}
        </button>
      </div>

      {(sectorId && !modoAlertas) && (
        <p style={s.ayuda}>
          <b>Mínimo</b>: si el stock contado queda en ese valor o menos, el producto pasa a BAJO, aparece en Alertas de stock y se avisa por mail.
          {' '}<b>Máximo</b>: marca EXCESO. Escribí el número y apretá Enter; dejalo vacío para borrarlo. Mínimo y máximo son por sector.
          {' '}<b>Se fracciona en</b> y <b>Kg por unidad</b>: en qué producto se convierte al fraccionarlo y cuántos kg lleva cada unidad (ej. 4 QUESOS → FRACC. SALSA 4 QUESOS 2KG, 2). Son del producto, valen para todos los sectores.
        </p>
      )}
      {error   && <div style={s.errorBox}><Warning size={16} weight="bold" style={{ verticalAlign: '-3px', marginRight: 6 }} />{error}</div>}
      {loading && <div style={s.cargando}>Cargando productos...</div>}

      {!loading && !error && productos.length === 0 && (
        <div style={s.cargando}>
          {modoAlertas ? 'No hay productos bajo punto de reorden.' :
           sectorId    ? 'Sin productos para este sector.' :
                         'Seleccioná un sector y hacé clic en "Cargar".'}
        </div>
      )}

      {!loading && !error && productos.length > 0 && (<>
        <div style={s.tablaWrap}>
          <table style={s.tabla}>
            <thead>
              <tr>
                <th style={s.th}>Producto</th>
                <th style={s.th}>Condición</th>
                <th style={s.th}>Unid.</th>
                {modoAlertas && <th style={s.th}>Sector</th>}
                <th style={{ ...s.th, textAlign: 'right' }}>Stock</th>
                {!modoAlertas && <th style={{ ...s.th, textAlign: 'right' }}>Cant.</th>}
                {(sectorId || modoAlertas) && <th style={{ ...s.th, textAlign: 'right' }} title="Si el stock queda en este valor o menos, el producto pasa a BAJO">Mínimo</th>}
                {(sectorId && !modoAlertas) && <th style={{ ...s.th, textAlign: 'right' }} title="Si el stock llega a este valor, el producto pasa a EXCESO">Máximo</th>}
                <th style={{ ...s.th, textAlign: 'center' }}>Estado</th>
                {(sectorId || modoAlertas) && <th style={s.th}>Último mov.</th>}
                <th style={{ ...s.th, textAlign: 'center' }}>Tango</th>
                <th style={{ ...s.th, textAlign: 'center' }}>Conv.</th>
                {!modoAlertas && <th style={s.th} title="Producto en el que se fracciona (ej. 4 QUESOS → FRACC. SALSA 4 QUESOS 2KG)">Se fracciona en</th>}
                {!modoAlertas && <th style={{ ...s.th, textAlign: 'right' }} title="Kg de este producto que lleva cada unidad del producto fraccionado">Kg por unidad</th>}
              </tr>
            </thead>
            <tbody>
              {paginados.map(p => {
                const sc      = stockColor(p.stock_status)
                const pending = pendingProductIds.has(p.id)
                return (
                  <tr key={p.id} style={{ background: pending ? 'var(--warn-bg)' : 'transparent' }}>
                    <td style={s.td}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <span style={{ fontFamily: 'var(--font-cond)', fontSize: 16, fontWeight: 600, color: 'var(--ink)' }}>{p.nombre}</span>
                        {pending && (
                          <span style={{ background: 'var(--warn)', color: 'var(--ink)', borderRadius: 2, fontSize: 11, fontWeight: 600, padding: '1px 6px', whiteSpace: 'nowrap' }}>
                            cambio pendiente
                          </span>
                        )}
                        {p.sub_condition && <span style={s.chip}>{p.sub_condition}</span>}
                      </div>
                      <div style={{ display: 'flex', gap: 6, marginTop: 1, flexWrap: 'wrap' }}>
                        {p.para_sucursal && <span style={s.flag}>suc</span>}
                        {p.cocina        && <span style={s.flag}>coc</span>}
                        {p.fabrica       && <span style={s.flag}>fab</span>}
                        {p.armado        && <span style={s.flag}>arm</span>}
                        {p.fraccionado   && <span style={s.flag}>fracc</span>}
                        {p.fracionable   && <span style={s.flag}>frac</span>}
                      </div>
                    </td>
                    <td style={{ ...s.td, color: 'var(--ink-2)' }}>{p.condition || ''}</td>
                    <td style={{ ...s.td, color: 'var(--ink-2)' }}>{p.unidad}</td>
                    {modoAlertas && <td style={{ ...s.td, color: 'var(--info)', fontSize: 12 }}>{p.sector_name}</td>}
                    <td style={{ ...s.td, ...s.num, textAlign: 'right', fontWeight: 700, color: p.stock_qty !== null ? 'var(--ink)' : 'var(--ink-faint)' }}>
                      {p.stock_qty !== null ? p.stock_qty : '·'}
                    </td>
                    {!modoAlertas && (
                      <td
                        style={{ ...s.td, textAlign: 'right', color: p.stock_units === null ? 'var(--ink-faint)' : (p.conversion_factor ? 'var(--info)' : 'var(--warn-ink)'), fontSize: 12 }}
                        title={p.stock_units !== null && !p.conversion_factor ? 'Cantidad contada a mano con el conversor, sin factor de conversión oficial cargado en el catálogo' : undefined}
                      >
                        {p.stock_units !== null ? p.stock_units : '—'}
                        {p.stock_units !== null && !p.conversion_factor ? ' *' : ''}
                      </td>
                    )}
                    {(sectorId && !modoAlertas) && (<>
                      <td style={{ ...s.td, textAlign: 'right' }}>
                        <CeldaLimite valor={p.reorder_point} etiqueta={`Mínimo de ${p.nombre}`} onGuardar={v => guardarLimite(p.id, 'reorder_point', v)} />
                      </td>
                      <td style={{ ...s.td, textAlign: 'right' }}>
                        <CeldaLimite valor={p.max_stock} etiqueta={`Máximo de ${p.nombre}`} onGuardar={v => guardarLimite(p.id, 'max_stock', v)} />
                      </td>
                    </>)}
                    {modoAlertas && (
                      <td style={{ ...s.td, ...s.num, textAlign: 'right' }}>{p.reorder_point ?? ''}</td>
                    )}
                    <td style={{ ...s.td, textAlign: 'center' }}>
                      {p.stock_status
                        ? <span style={{ background: sc.bg, color: sc.color, border: sc.border || 'none', borderRadius: 2, padding: '1px 7px', fontSize: 12, fontWeight: 600 }}>{p.stock_status}</span>
                        : <span style={{ color: 'var(--ink-faint)', fontSize: 12 }}>·</span>}
                    </td>
                    {(sectorId || modoAlertas) && (
                      <td style={{ ...s.td, fontSize: 10, color: 'var(--ink-muted)' }}>
                        {p.last_updated ? tsAR(p.last_updated) : '—'}
                        {p.last_movement && <div style={{ color: 'var(--ink-muted)', marginTop: 1 }}>{p.last_movement}</div>}
                      </td>
                    )}
                    <td style={{ ...s.td, textAlign: 'center', color: 'var(--ink-muted)', fontSize: 11 }}>{p.codigo_tango || ''}</td>
                    <td style={{ ...s.td, textAlign: 'center', color: 'var(--ink-muted)', fontSize: 11 }}>
                      {p.conversion_factor ? `${p.conversion_factor} kg` : ''}
                    </td>
                    {!modoAlertas && (() => {
                      const fraccionable = p.cocina || p.fracionable || p.porcion_kg != null || p.destino_id
                      return (<>
                        <td style={{ ...s.td, minWidth: 220 }}>
                          {fraccionable
                            ? <SelectorDestino
                                valorId={p.destino_id}
                                valorNombre={p.destino_nombre}
                                excluirId={p.id}
                                etiqueta={`En qué se fracciona ${p.nombre}`}
                                onGuardar={t => guardarDestino(p.id, t)}
                              />
                            : null}
                        </td>
                        <td style={{ ...s.td, textAlign: 'right' }}>
                          {fraccionable
                            ? <CeldaLimite valor={p.porcion_kg} etiqueta={`Kg por unidad de ${p.nombre}`} onGuardar={v => guardarPorcion(p.id, v)} />
                            : null}
                        </td>
                      </>)
                    })()}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        {totalPags > 1 && (
          <div style={s.paginacion}>
            <button style={s.btnGris} disabled={pagina === 0} onClick={() => setPagina(v => v - 1)}>← Anterior</button>
            <span style={{ color: 'var(--ink-muted)', fontSize: 12 }}>Pág. {pagina + 1} / {totalPags} · {productos.length} productos</span>
            <button style={s.btnGris} disabled={pagina >= totalPags - 1} onClick={() => setPagina(v => v + 1)}>Siguiente →</button>
          </div>
        )}
      </>)}
    </div>
  )
}

// Input chico para editar un límite de stock en la tabla. Guarda al salir o con Enter,
// Escape descarta. Verde = guardado, rojo = error (el motivo queda en el tooltip).
function CeldaLimite({ valor, etiqueta, onGuardar }) {
  const [texto, setTexto]   = useState(valor ?? '')
  const [estado, setEstado] = useState('idle') // idle | guardando | ok | error
  const [msg, setMsg]       = useState('')
  const cancelar = useRef(false)

  useEffect(() => { setTexto(valor ?? '') }, [valor])

  async function guardar() {
    if (cancelar.current) { cancelar.current = false; setTexto(valor ?? ''); return }
    const limpio = String(texto).trim().replace(',', '.')
    const actual = valor == null ? '' : String(valor)
    if (limpio === actual) return
    setEstado('guardando'); setMsg('')
    try {
      await onGuardar(limpio === '' ? null : limpio)
      setEstado('ok'); setTimeout(() => setEstado('idle'), 1200)
    } catch (e) {
      setEstado('error'); setMsg(e.message)
    }
  }

  return (
    <input
      type="text"
      inputMode="decimal"
      value={texto}
      placeholder="·"
      aria-label={etiqueta}
      title={estado === 'error' ? msg : 'Enter para guardar · vacío para borrar · Esc para cancelar'}
      disabled={estado === 'guardando'}
      onChange={e => { setTexto(e.target.value); if (estado === 'error') setEstado('idle') }}
      onBlur={guardar}
      onKeyDown={e => {
        if (e.key === 'Enter')  e.currentTarget.blur()
        if (e.key === 'Escape') { cancelar.current = true; e.currentTarget.blur() }
      }}
      style={{
        ...s.inputLimite,
        borderColor: estado === 'error' ? 'var(--danger)' : estado === 'ok' ? 'var(--ok)' : 'var(--line)',
        background:  estado === 'error' ? 'var(--danger-bg)' : estado === 'ok' ? 'var(--ok-bg)' : 'var(--surface)',
      }}
    />
  )
}

// Selector de producto con búsqueda, para "Se fracciona en". Guarda al elegir.
function SelectorDestino({ valorId, valorNombre, excluirId, etiqueta, onGuardar }) {
  const [abierto, setAbierto]     = useState(false)
  const [texto, setTexto]         = useState('')
  const [resultados, setResultados] = useState([])
  const [estado, setEstado]       = useState('idle') // idle | buscando | guardando | ok | error
  const [msg, setMsg]             = useState('')
  const caja = useRef(null)

  useEffect(() => {
    if (!abierto) return
    function fuera(e) { if (caja.current && !caja.current.contains(e.target)) setAbierto(false) }
    document.addEventListener('mousedown', fuera)
    return () => document.removeEventListener('mousedown', fuera)
  }, [abierto])

  useEffect(() => {
    if (!abierto || texto.trim().length < 2) { setResultados([]); return }
    const t = setTimeout(async () => {
      setEstado('buscando')
      try {
        const res = await fetch(`/api/admin/articulos?buscar=${encodeURIComponent(texto.trim())}`)
        const data = await res.json()
        setResultados((Array.isArray(data) ? data : []).filter(r => r.id !== excluirId && r.is_active !== false).slice(0, 8))
      } catch { setResultados([]) }
      setEstado('idle')
    }, 250)
    return () => clearTimeout(t)
  }, [texto, abierto, excluirId])

  async function elegir(prod) {
    setAbierto(false); setEstado('guardando'); setMsg('')
    try {
      await onGuardar(prod)
      setEstado('ok'); setTimeout(() => setEstado('idle'), 1200)
    } catch (e) { setEstado('error'); setMsg(e.message) }
  }

  const borde = estado === 'error' ? 'var(--danger)' : estado === 'ok' ? 'var(--ok)' : 'var(--line)'
  const fondo = estado === 'error' ? 'var(--danger-bg)' : estado === 'ok' ? 'var(--ok-bg)' : 'var(--surface)'

  return (
    <div ref={caja} style={{ position: 'relative' }}>
      {!abierto ? (
        <button
          type="button"
          aria-label={etiqueta}
          title={estado === 'error' ? msg : 'Elegir el producto en el que se fracciona'}
          disabled={estado === 'guardando'}
          onClick={() => { setTexto(''); setAbierto(true) }}
          style={{ ...s.selectorDestino, borderColor: borde, background: fondo, color: valorNombre ? 'var(--ink)' : 'var(--ink-muted)' }}
        >
          {estado === 'guardando' ? 'Guardando…' : (valorNombre || 'Elegir…')}
        </button>
      ) : (
        <>
          <input
            autoFocus
            value={texto}
            placeholder="Buscar producto…"
            aria-label={etiqueta}
            onChange={e => setTexto(e.target.value)}
            onKeyDown={e => { if (e.key === 'Escape') setAbierto(false) }}
            style={{ ...s.selectorDestino, borderColor: 'var(--ink)', cursor: 'text' }}
          />
          <div style={s.selectorLista} role="listbox">
            {valorId && (
              <button type="button" style={{ ...s.selectorItem, color: 'var(--danger)' }} onClick={() => elegir(null)}>
                Quitar ({valorNombre})
              </button>
            )}
            {texto.trim().length < 2 && <div style={s.selectorAyuda}>Escribí al menos 2 letras</div>}
            {estado === 'buscando' && <div style={s.selectorAyuda}>Buscando…</div>}
            {texto.trim().length >= 2 && estado !== 'buscando' && resultados.length === 0 && <div style={s.selectorAyuda}>Sin resultados</div>}
            {resultados.map(r => (
              <button key={r.id} type="button" role="option" aria-selected={r.id === valorId} style={s.selectorItem} onClick={() => elegir(r)}>
                <span>{r.official_name}</span>
                <span style={{ color: 'var(--ink-muted)', fontSize: 12 }}>{r.base_unit}</span>
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  )
}

// ═══════════════════════════════════════════════════════════════════════════════
// MÓDULO C — Estado en vivo
// ═══════════════════════════════════════════════════════════════════════════════
function SeccionEstado() {
  const [data,    setData]    = useState(null)
  const [loading, setLoading] = useState(false)
  const [error,   setError]   = useState(null)

  const cargar = useCallback(async () => {
    setLoading(true); setError(null)
    try {
      const res = await fetch('/api/admin/estado-live')
      const d   = await res.json()
      if (!res.ok) throw new Error(d.error)
      setData(d)
    } catch (e) { setError(e.message) }
    finally { setLoading(false) }
  }, [])

  useEffect(() => { cargar() }, [cargar])
  useEffect(() => { const t = setInterval(cargar, 60_000); return () => clearInterval(t) }, [cargar])

  function semaforoColor(sec) {
    const pend  = sec.items_pendientes ?? 0
    const listos = sec.items_listos    ?? 0
    const horas  = sec.promedio_horas_espera ?? 0
    if (pend === 0)  return { border: 'var(--ok)', bg: 'var(--ok-bg)', dot: 'var(--ok)', label: 'Sin pendientes' }
    if (horas > 4)   return { border: 'var(--danger)', bg: 'var(--danger-bg)', dot: 'var(--danger)', label: 'Demorado' }
    if (listos > 0)  return { border: 'var(--warn)', bg: 'var(--warn-bg)', dot: 'var(--warn-ink)', label: 'En progreso' }
    return              { border: 'var(--warn)', bg: 'var(--warn-bg)', dot: 'var(--warn-ink)', label: 'Pendiente' }
  }

  return (
    <div style={col}>
      <div style={{ ...s.seccionHeader, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div>
          <h2 style={s.seccionTitulo}>Estado en vivo</h2>
          <p style={s.seccionSub}>Auto-actualización cada 60 segundos</p>
        </div>
        <button style={s.btnGris} onClick={cargar} disabled={loading}><ArrowClockwise size={16} weight="bold" /> Actualizar</button>
      </div>

      {error   && <div style={s.errorBox}><Warning size={16} weight="bold" style={{ verticalAlign: '-3px', marginRight: 6 }} />{error}</div>}
      {loading && !data && <div style={s.cargando}>Cargando estado...</div>}

      {data && (<>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 12 }}>
          {data.workload.map(sec => {
            const c = semaforoColor(sec)
            return (
              <div key={sec.sector} style={{ background: c.bg, border: `1px solid ${c.border}`, borderRadius: 'var(--radius)', padding: '14px 16px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
                  <span style={{ width: 10, height: 10, borderRadius: '50%', background: c.dot, flexShrink: 0, boxShadow: `0 0 6px ${c.dot}` }} />
                  <span style={{ color: 'var(--ink)', fontWeight: 700, fontSize: 13 }}>{sec.sector}</span>
                  <span style={{ marginLeft: 'auto', color: c.dot, fontSize: 10, fontWeight: 600 }}>{c.label}</span>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                  <MetricaMini label="Items pend." valor={sec.items_pendientes ?? 0} color={sec.items_pendientes > 0 ? 'var(--danger)' : 'var(--ok)'} />
                  <MetricaMini label="Listos"      valor={sec.items_listos     ?? 0} color="var(--ok)" />
                  <MetricaMini label="En prod."    valor={sec.ordenes_en_produccion ?? 0} color="var(--info)" />
                  <MetricaMini label="Hs espera"   valor={sec.promedio_horas_espera != null ? `${sec.promedio_horas_espera}h` : '—'} color={sec.promedio_horas_espera > 4 ? 'var(--danger)' : 'var(--ink-muted)'} />
                </div>
              </div>
            )
          })}
        </div>

        {data.pedidosActivos.length > 0 && (
          <div>
            <p style={s.subSeccion}>Pedidos activos de sucursales</p>
            <div style={s.tablaWrap}>
              <table style={s.tabla}>
                <thead>
                  <tr>
                    <th style={s.th}>Nro. pedido</th>
                    <th style={s.th}>Sucursal</th>
                    <th style={s.th}>Entrega</th>
                    <th style={s.th}>Estado</th>
                    <th style={{ ...s.th, textAlign: 'center' }}>Items</th>
                    <th style={{ ...s.th, textAlign: 'center' }}>Confirmados</th>
                    <th style={s.th}>Sectores</th>
                    <th style={{ ...s.th, textAlign: 'right' }}>Horas</th>
                  </tr>
                </thead>
                <tbody>
                  {data.pedidosActivos.map(p => {
                    const sc = STATUS_COLOR[p.status] || 'var(--ink-muted)'
                    return (
                      <tr key={p.id}>
                        <td style={{ ...s.td, color: 'var(--warn-ink)', fontFamily: 'var(--font-num)', fontSize: 12 }}>{p.order_number}</td>
                        <td style={s.td}>{p.branch_name || p.branch_code}</td>
                        <td style={{ ...s.td, fontSize: 12 }}>{fechaAR(p.requested_delivery_date)}</td>
                        <td style={s.td}>
                          <span style={{ color: sc, background: sc + '22', border: `1px solid ${sc}55`, borderRadius: 4, padding: '1px 7px', fontSize: 11, fontWeight: 600 }}>
                            {STATUS_LABEL[p.status] || p.status}
                          </span>
                        </td>
                        <td style={{ ...s.td, textAlign: 'center' }}>{p.total_items}</td>
                        <td style={{ ...s.td, textAlign: 'center', color: 'var(--ok)' }}>{p.confirmed_items}</td>
                        <td style={{ ...s.td, fontSize: 11, color: 'var(--ink-muted)' }}>{p.sectors_involved || '—'}</td>
                        <td style={{ ...s.td, textAlign: 'right', fontSize: 12, color: p.hours_since_created > 8 ? 'var(--danger)' : 'var(--ink-muted)' }}>
                          {p.hours_since_created != null ? `${p.hours_since_created}h` : '—'}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {data.actividad.length > 0 && (
          <div>
            <p style={s.subSeccion}>Actividad reciente (últimas 8 hs)</p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              {data.actividad.map((ev, i) => {
                const cPrev = STATUS_COLOR[ev.previous_status] || 'var(--ink-muted)'
                const cNew  = STATUS_COLOR[ev.new_status]      || 'var(--ink-muted)'
                const meta  = ev.metadata || {}
                const label = meta.order_number || meta.branch_code || ev.entity_type
                return (
                  <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '5px 10px', background: 'var(--surface)', borderRadius: 'var(--radius)', fontSize: 12 }}>
                    <span style={{ color: 'var(--ink-muted)', flexShrink: 0, fontSize: 11 }}>{tsAR(ev.changed_at)}</span>
                    <span style={{ color: 'var(--warn-ink)', fontFamily: 'var(--font-num)', fontSize: 11, flexShrink: 0 }}>{label}</span>
                    <span style={{ color: cPrev, flexShrink: 0 }}>{STATUS_LABEL[ev.previous_status] || ev.previous_status || '·'}</span>
                    <span style={{ color: 'var(--ink-muted)', flexShrink: 0 }}>→</span>
                    <span style={{ color: cNew, fontWeight: 600, flexShrink: 0 }}>{STATUS_LABEL[ev.new_status] || ev.new_status}</span>
                    {meta.branch_name && <span style={{ color: 'var(--ink-muted)', marginLeft: 'auto', flexShrink: 0 }}>{meta.branch_name}</span>}
                  </div>
                )
              })}
            </div>
          </div>
        )}
      </>)}
    </div>
  )
}

function MetricaMini({ label, valor, color }) {
  return (
    <div style={{ background: 'var(--bg)', borderRadius: 'var(--radius)', padding: '5px 8px' }}>
      <div style={{ color: 'var(--ink-muted)', fontSize: 9, fontWeight: 700, letterSpacing: '.04em', textTransform: 'uppercase' }}>{label}</div>
      <div style={{ fontFamily: 'var(--font-num)', color, fontWeight: 700, fontSize: 18, marginTop: 1 }}>{valor}</div>
    </div>
  )
}

// ═══════════════════════════════════════════════════════════════════════════════
// MÓDULO D — Pedidos
// ═══════════════════════════════════════════════════════════════════════════════
function SeccionPedidos() {
  const [tab,        setTab]        = useState('sucursal')
  const [fecha,      setFecha]      = useState(hoyAR())
  const [estado,     setEstado]     = useState('')
  const [branchCode, setBranchCode] = useState('')
  const [data,       setData]       = useState(null)
  const [loading,    setLoading]    = useState(false)
  const [error,      setError]      = useState(null)
  const [pagina,     setPagina]     = useState(0)
  const [detalle,    setDetalle]    = useState(null)
  const [loadingDet, setLoadingDet] = useState(false)

  const SUCURSALES = ['LMA','RDT','KND','POL','KM3','KM8','CLO']
  const ESTADOS    = Object.keys(STATUS_LABEL)

  const cargar = useCallback(async (pag = 0) => {
    setLoading(true); setError(null); setDetalle(null); setPagina(pag)
    try {
      const p = new URLSearchParams({ tipo: tab, pagina: pag })
      if (fecha)      p.set('fecha', fecha)
      if (estado)     p.set('estado', estado)
      if (tab === 'sucursal' && branchCode) p.set('branch_code', branchCode)
      const res = await fetch(`/api/admin/pedidos?${p}`)
      const d   = await res.json()
      if (!res.ok) throw new Error(d.error)
      setData(d)
    } catch (e) { setError(e.message) }
    finally { setLoading(false) }
  }, [tab, fecha, estado, branchCode])

  useEffect(() => { cargar(0) }, [tab]) // eslint-disable-line

  async function verDetalle(id, entityType) {
    if (detalle?.id === id) { setDetalle(null); return }
    setLoadingDet(true); setDetalle({ id, entity_type: entityType, data: null })
    try {
      const res = await fetch(`/api/admin/pedidos/${id}?entity_type=${entityType}`)
      const d   = await res.json()
      if (!res.ok) throw new Error(d.error)
      setDetalle({ id, entity_type: entityType, data: d })
    } catch (e) { setDetalle({ id, entity_type: entityType, data: null, error: e.message }) }
    finally { setLoadingDet(false) }
  }

  return (
    <div style={col}>
      <h2 style={s.seccionTitulo}>Pedidos <span style={{ fontFamily: 'var(--font-ui)', fontSize: 14, fontWeight: 500, color: 'var(--ink-muted)' }}>solo lectura</span></h2>
      <div style={s.tabs}>
        {[['sucursal','Pedidos de sucursal'],['interna','Órdenes internas']].map(([id, label]) => (
          <button key={id} style={{ ...s.tab, ...(tab === id ? s.tabActivo : {}) }} onClick={() => setTab(id)}>{label}</button>
        ))}
      </div>
      <div style={s.controlesBar}>
        <input type="date" value={fecha} onChange={e => setFecha(e.target.value)} style={s.inputFecha} />
        <select value={estado} onChange={e => setEstado(e.target.value)} style={s.select}>
          <option value="">Todos los estados</option>
          {ESTADOS.map(e => <option key={e} value={e}>{STATUS_LABEL[e]}</option>)}
        </select>
        {tab === 'sucursal' && (
          <select value={branchCode} onChange={e => setBranchCode(e.target.value)} style={s.select}>
            <option value="">Todas las sucursales</option>
            {SUCURSALES.map(c => <option key={c} value={c}>{c}</option>)}
          </select>
        )}
        <button style={s.btnAmarillo} onClick={() => cargar(0)} disabled={loading}>{loading ? 'Cargando...' : <><ArrowClockwise size={16} weight="bold" /> Buscar</>}</button>
        {fecha && <button style={s.btnGris} onClick={() => setFecha('')}><X size={16} weight="bold" /> Sin fecha</button>}
      </div>

      {error   && <div style={s.errorBox}><Warning size={16} weight="bold" style={{ verticalAlign: '-3px', marginRight: 6 }} />{error}</div>}
      {loading && <div style={s.cargando}>Cargando pedidos...</div>}

      {!loading && data && (<>
        <p style={{ color: 'var(--ink-muted)', fontSize: 12, margin: '4px 0' }}>
          {data.total} resultado{data.total !== 1 ? 's' : ''}
          {data.total > data.por_pagina && ` · página ${data.pagina + 1}`}
        </p>
        <div style={s.tablaWrap}>
          <table style={s.tabla}>
            <thead>
              <tr>
                <th style={s.th}>Nro. pedido</th>
                {tab === 'sucursal' ? <>
                  <th style={s.th}>Sucursal</th><th style={s.th}>Entrega</th>
                </> : <>
                  <th style={s.th}>Desde</th><th style={s.th}>Hacia</th><th style={s.th}>Tipo</th>
                </>}
                <th style={s.th}>Estado</th>
                <th style={{ ...s.th, textAlign: 'center' }}>Items</th>
                <th style={s.th}>Creado</th>
                <th style={{ ...s.th, textAlign: 'center' }}>Detalle</th>
              </tr>
            </thead>
            <tbody>
              {data.rows.length === 0 ? (
                <tr><td colSpan={8} style={{ ...s.td, textAlign: 'center', color: 'var(--ink-muted)', padding: '2rem' }}>Sin resultados</td></tr>
              ) : data.rows.map(row => {
                const sc         = STATUS_COLOR[row.status] || 'var(--ink-muted)'
                const entityType = tab === 'sucursal' ? 'branch_order' : 'internal_order'
                const abierto    = detalle?.id === row.id
                return (
                  <>
                    <tr key={row.id} style={{ background: abierto ? 'var(--surface)' : 'transparent', cursor: 'pointer' }}
                      onClick={() => verDetalle(row.id, entityType)}>
                      <td style={{ ...s.td, color: 'var(--warn-ink)', fontFamily: 'var(--font-num)', fontSize: 12 }}>{row.order_number}</td>
                      {tab === 'sucursal' ? <>
                        <td style={s.td}>{row.branch_name || row.branch_code}</td>
                        <td style={{ ...s.td, fontSize: 12 }}>{fechaAR(row.requested_delivery_date)}</td>
                      </> : <>
                        <td style={{ ...s.td, fontSize: 12 }}>{row.from_sector?.name || '—'}</td>
                        <td style={{ ...s.td, fontSize: 12 }}>{row.to_sector?.name || '—'}</td>
                        <td style={{ ...s.td, fontSize: 11, color: 'var(--ink-muted)' }}>{row.order_type}</td>
                      </>}
                      <td style={s.td}>
                        <span style={{ color: sc, background: sc + '22', border: `1px solid ${sc}55`, borderRadius: 4, padding: '1px 7px', fontSize: 11, fontWeight: 600 }}>
                          {STATUS_LABEL[row.status] || row.status}
                        </span>
                      </td>
                      <td style={{ ...s.td, textAlign: 'center' }}>{row.total_items}</td>
                      <td style={{ ...s.td, fontSize: 11, color: 'var(--ink-muted)' }}>{tsAR(row.created_at)}</td>
                      <td style={{ ...s.td, textAlign: 'center', color: 'var(--ink-muted)', fontSize: 13 }}>{abierto ? <CaretUp size={14} weight="bold" /> : <CaretDown size={14} weight="bold" />}</td>
                    </tr>
                    {abierto && (
                      <tr key={row.id + '-det'}>
                        <td colSpan={8} style={{ padding: 0, borderBottom: '2px solid var(--surface-3)' }}>
                          <FilaDetalle detalle={detalle} loading={loadingDet} />
                        </td>
                      </tr>
                    )}
                  </>
                )
              })}
            </tbody>
          </table>
        </div>
        {data.total > data.por_pagina && (
          <div style={s.paginacion}>
            <button style={s.btnGris} disabled={pagina === 0} onClick={() => cargar(pagina - 1)}>← Anterior</button>
            <span style={{ color: 'var(--ink-muted)', fontSize: 12 }}>Pág. {pagina + 1} · {data.total} resultados</span>
            <button style={s.btnGris} disabled={(pagina + 1) * data.por_pagina >= data.total} onClick={() => cargar(pagina + 1)}>Siguiente →</button>
          </div>
        )}
      </>)}
    </div>
  )
}

function FilaDetalle({ detalle, loading }) {
  if (loading || !detalle.data) {
    return (
      <div style={{ padding: '16px 24px', color: 'var(--ink-muted)', fontSize: 13 }}>
        {detalle.error ? detalle.error : 'Cargando detalle...'}
      </div>
    )
  }
  const { pedido, historia } = detalle.data
  return (
    <div style={{ padding: '16px 24px', background: 'var(--surface)', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 20 }}>
      <div>
        <p style={s.subSeccion}>Items ({pedido.items.length})</p>
        <table style={{ ...s.tabla, fontSize: 12 }}>
          <thead>
            <tr>
              <th style={s.th}>Producto</th>
              <th style={{ ...s.th, textAlign: 'right' }}>Pedido</th>
              <th style={{ ...s.th, textAlign: 'right' }}>{pedido.items[0]?.producido !== undefined ? 'Producido' : 'Confirmado'}</th>
              <th style={s.th}>Estado</th>
              {pedido.items[0]?.sector && <th style={s.th}>Sector</th>}
            </tr>
          </thead>
          <tbody>
            {pedido.items.map(it => {
              const sc  = STATUS_COLOR[it.estado] || 'var(--ink-muted)'
              const qty = it.producido ?? it.confirmado
              return (
                <tr key={it.id}>
                  <td style={s.td}>{it.producto}</td>
                  <td style={{ ...s.td, textAlign: 'right' }}>{it.pedido} {it.unidad}</td>
                  <td style={{ ...s.td, textAlign: 'right', color: 'var(--ok)' }}>{qty != null ? `${qty} ${it.unidad}` : '—'}</td>
                  <td style={s.td}><span style={{ color: sc, fontSize: 10, fontWeight: 600 }}>{STATUS_LABEL[it.estado] || it.estado}</span></td>
                  {it.sector && <td style={{ ...s.td, color: 'var(--ink-muted)', fontSize: 11 }}>{it.sector}</td>}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <div>
        <p style={s.subSeccion}>Historial de estados</p>
        {historia.length === 0 ? (
          <p style={{ color: 'var(--ink-muted)', fontSize: 12 }}>Sin registros en audit.</p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {historia.map((ev, i) => {
              const cNew = STATUS_COLOR[ev.new_status] || 'var(--ink-muted)'
              return (
                <div key={i} style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', flexShrink: 0 }}>
                    <span style={{ width: 8, height: 8, borderRadius: '50%', background: cNew, marginTop: 4 }} />
                    {i < historia.length - 1 && <span style={{ width: 1, height: 20, background: 'var(--surface-3)' }} />}
                  </div>
                  <div>
                    <span style={{ color: cNew, fontWeight: 600, fontSize: 12 }}>{STATUS_LABEL[ev.new_status] || ev.new_status}</span>
                    {ev.previous_status && <span style={{ color: 'var(--ink-muted)', fontSize: 11, marginLeft: 6 }}>← {STATUS_LABEL[ev.previous_status] || ev.previous_status}</span>}
                    <div style={{ color: 'var(--ink-muted)', fontSize: 10, marginTop: 2 }}>{tsAR(ev.changed_at)}{ev.changed_by ? ` · ${ev.changed_by}` : ''}</div>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}

// ═══════════════════════════════════════════════════════════════════════════════
// MÓDULO E — Dashboard
// ═══════════════════════════════════════════════════════════════════════════════
function SeccionDashboard() {
  const [data,    setData]    = useState(null)
  const [loading, setLoading] = useState(false)
  const [error,   setError]   = useState(null)

  const cargar = useCallback(async () => {
    setLoading(true); setError(null)
    try {
      const res = await fetch('/api/admin/dashboard')
      const d   = await res.json()
      if (!res.ok) throw new Error(d.error)
      setData(d)
    } catch (e) { setError(e.message) }
    finally { setLoading(false) }
  }, [])

  useEffect(() => { cargar() }, [cargar])

  return (
    <div style={col}>
      <div style={{ ...s.seccionHeader, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div>
          <h2 style={s.seccionTitulo}>Dashboard</h2>
          {data?.generado_at && <p style={s.seccionSub}>Datos al {tsAR(data.generado_at)}</p>}
        </div>
        <button style={s.btnGris} onClick={cargar} disabled={loading}><ArrowClockwise size={16} weight="bold" /> Actualizar</button>
      </div>

      {error   && <div style={s.errorBox}><Warning size={16} weight="bold" style={{ verticalAlign: '-3px', marginRight: 6 }} />{error}</div>}
      {loading && !data && <div style={s.cargando}>Cargando dashboard...</div>}
      {data?.errores?.length > 0 && (
        <div style={s.errorBox}><Warning size={16} weight="bold" style={{ verticalAlign: '-3px', marginRight: 6 }} />Algunos bloques no cargaron: {data.errores.join(' · ')}</div>
      )}

      {data && (<>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(160px, 1fr))', gap: 10 }}>
          {data.kpis.map(k => (
            <div key={k.metrica} style={{ background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 'var(--radius)', padding: '12px 16px' }}>
              <div style={{ color: 'var(--ink-muted)', fontSize: 10, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.04em', marginBottom: 4 }}>{k.metrica}</div>
              <div style={{ fontFamily: 'var(--font-num)', color: 'var(--ink)', fontWeight: 700, fontSize: 28 }}>{k.valor}</div>
            </div>
          ))}
        </div>

        {data.produccion.length > 0 && (
          <div>
            <p style={s.subSeccion}>Producción últimos 30 días</p>
            <div style={s.tablaWrap}>
              <table style={s.tabla}>
                <thead>
                  <tr>
                    <th style={s.th}>Fecha</th><th style={s.th}>Sector</th>
                    <th style={{ ...s.th, textAlign: 'center' }}>Órdenes</th>
                    <th style={{ ...s.th, textAlign: 'center' }}>Items</th>
                    <th style={{ ...s.th, textAlign: 'right' }}>Cantidad</th>
                    <th style={{ ...s.th, textAlign: 'right' }}>Min. prom.</th>
                  </tr>
                </thead>
                <tbody>
                  {data.produccion.map((r, i) => (
                    <tr key={i}>
                      <td style={{ ...s.td, fontSize: 12, color: 'var(--warn-ink)', fontFamily: 'var(--font-num)' }}>{fechaAR(r.fecha)}</td>
                      <td style={s.td}>{r.sector}</td>
                      <td style={{ ...s.td, textAlign: 'center' }}>{r.ordenes_completadas}</td>
                      <td style={{ ...s.td, textAlign: 'center' }}>{r.items_producidos}</td>
                      <td style={{ ...s.td, textAlign: 'right', color: 'var(--info)' }}>{r.cantidad_total != null ? Number(r.cantidad_total).toFixed(1) : '—'}</td>
                      <td style={{ ...s.td, textAlign: 'right', color: 'var(--ink-muted)', fontSize: 12 }}>{r.minutos_promedio_produccion != null ? `${Number(r.minutos_promedio_produccion).toFixed(0)} min` : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {data.remitos.length > 0 && (
          <div>
            <p style={s.subSeccion}>Remitos — últimos 7 días</p>
            <div style={s.tablaWrap}>
              <table style={s.tabla}>
                <thead>
                  <tr>
                    <th style={s.th}>Remito</th><th style={s.th}>Tipo</th><th style={s.th}>Sucursal</th>
                    <th style={s.th}>Estado</th><th style={{ ...s.th, textAlign: 'center' }}>Items</th>
                    <th style={s.th}>Despachado</th><th style={s.th}>Entregado</th>
                    <th style={{ ...s.th, textAlign: 'right' }}>Hs</th>
                  </tr>
                </thead>
                <tbody>
                  {data.remitos.map((r, i) => {
                    const sc = r.status === 'DELIVERED' ? 'var(--ok)' : r.status === 'IN_TRANSIT' ? 'var(--info)' : 'var(--ink-muted)'
                    return (
                      <tr key={i}>
                        <td style={{ ...s.td, color: 'var(--warn-ink)', fontFamily: 'var(--font-num)', fontSize: 11 }}>{r.shipment_number}</td>
                        <td style={{ ...s.td, fontSize: 11, color: 'var(--ink-muted)' }}>{r.shipment_type}</td>
                        <td style={s.td}>{r.branch_name || r.branch_code}</td>
                        <td style={s.td}><span style={{ color: sc, fontSize: 11, fontWeight: 600 }}>{r.status}</span></td>
                        <td style={{ ...s.td, textAlign: 'center' }}>{r.total_items}</td>
                        <td style={{ ...s.td, fontSize: 11, color: 'var(--ink-muted)' }}>{tsAR(r.dispatched_at)}</td>
                        <td style={{ ...s.td, fontSize: 11, color: 'var(--ok)' }}>{r.delivered_at ? tsAR(r.delivered_at) : '—'}</td>
                        <td style={{ ...s.td, textAlign: 'right', fontSize: 11, color: 'var(--ink-muted)' }}>{r.delivery_hours != null ? `${Number(r.delivery_hours).toFixed(1)}h` : '—'}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {data.stockMovimientos.length > 0 && (
          <div>
            <p style={s.subSeccion}>Movimientos de stock — últimas 24 hs</p>
            <div style={s.tablaWrap}>
              <table style={s.tabla}>
                <thead>
                  <tr>
                    <th style={s.th}>Hora</th><th style={s.th}>Sector</th><th style={s.th}>Producto</th>
                    <th style={s.th}>Tipo</th><th style={{ ...s.th, textAlign: 'right' }}>Cant.</th>
                    <th style={{ ...s.th, textAlign: 'right' }}>Antes</th><th style={{ ...s.th, textAlign: 'right' }}>Después</th>
                    <th style={s.th}>Usuario</th>
                  </tr>
                </thead>
                <tbody>
                  {data.stockMovimientos.map((m, i) => (
                    <tr key={i}>
                      <td style={{ ...s.td, fontSize: 11, color: 'var(--ink-muted)', fontFamily: 'var(--font-num)' }}>{tsAR(m.created_at)}</td>
                      <td style={{ ...s.td, fontSize: 12 }}>{m.sector}</td>
                      <td style={s.td}>{m.producto}</td>
                      <td style={{ ...s.td, fontSize: 11, color: 'var(--extra)' }}>{m.tipo_movimiento}</td>
                      <td style={{ ...s.td, textAlign: 'right', fontWeight: 700, color: 'var(--info)' }}>{m.cantidad} {m.unidad}</td>
                      <td style={{ ...s.td, textAlign: 'right', color: 'var(--ink-muted)', fontSize: 12 }}>{m.stock_antes}</td>
                      <td style={{ ...s.td, textAlign: 'right', color: 'var(--ok)', fontSize: 12 }}>{m.stock_despues}</td>
                      <td style={{ ...s.td, fontSize: 11, color: 'var(--ink-muted)' }}>{m.usuario || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {data.produccion.length === 0 && data.remitos.length === 0 && data.stockMovimientos.length === 0 && (
          <div style={s.cargando}>Sin datos de producción ni movimientos recientes aún.</div>
        )}
      </>)}
    </div>
  )
}

// ── Estilos ───────────────────────────────────────────────────────────────────
const col = { display: 'flex', flexDirection: 'column', gap: 16 }

const s = {
  // Layout
  page:          { minHeight: '100vh', display: 'flex', flexDirection: 'column', background: 'var(--bg)', fontFamily: 'var(--font-ui)' },
  header:        { display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12, padding: '10px 24px', background: 'var(--surface)', flexShrink: 0 },
  logoBlanco:    { fontFamily: 'var(--font-cond)', color: 'var(--ink)', fontSize: 22, fontWeight: 700, letterSpacing: '.02em' },
  logoAmarillo:  { fontFamily: 'var(--font-cond)', color: 'var(--accent)', fontSize: 22, fontWeight: 700, letterSpacing: '.02em' },
  headerSub:     { color: 'var(--ink-muted)', fontSize: 14, marginLeft: 6 },
  userLabel:     { color: 'var(--ink-muted)', fontSize: 14 },
  btnSalir:      { background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 'var(--radius)', color: 'var(--ink-muted)', fontSize: 14, minHeight: 36, padding: '0 12px', cursor: 'pointer' },
  shell:         { display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 },
  sidebar:       { order: -1, display: 'flex', flexWrap: 'wrap', gap: 4, padding: '0 24px', background: 'var(--surface)', borderBottom: '2px solid var(--ink)' },
  sidebarTitulo: { display: 'none' },
  navBtn:        { display: 'inline-flex', alignItems: 'center', gap: 8, background: 'none', border: 'none', borderRadius: 'var(--radius) var(--radius) 0 0', color: 'var(--ink)', fontSize: 15, fontWeight: 500, padding: '10px 16px', cursor: 'pointer' },
  navBtnActivo:  { background: 'var(--ink)', color: 'var(--on-solid)', fontWeight: 600 },
  main:          { flex: 1, padding: '1.25rem 1.5rem', overflowY: 'auto' },

  // Barra de carga
  barra:         { background: 'var(--surface-2)', borderBottom: '1px solid var(--line)', padding: '8px 24px', display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap', flexShrink: 0 },
  barraAviso:    { background: 'var(--warn)', borderBottom: '1px solid var(--ink)' },
  btnMenu:       { background: 'var(--surface)', border: '1px solid var(--ink)', borderRadius: 'var(--radius)', color: 'var(--ink)', fontSize: 14, fontWeight: 600, minHeight: 36, padding: '0 14px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 8 },
  badgePending:  { fontFamily: 'var(--font-num)', background: 'var(--ink)', color: 'var(--on-solid)', borderRadius: 2, fontSize: 12, fontWeight: 700, minWidth: 18, height: 18, padding: '0 4px', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  dropdown:      { position: 'absolute', top: 'calc(100% + 4px)', left: 0, background: 'var(--surface)', border: '1px solid var(--ink)', borderRadius: 'var(--radius)', zIndex: 200, minWidth: 300, display: 'flex', flexDirection: 'column', overflow: 'hidden', boxShadow: '0 6px 18px rgba(28,28,26,.18)' },
  dropItem:      { display: 'flex', alignItems: 'center', gap: 8, background: 'none', border: 'none', color: 'var(--ink)', fontSize: 14, padding: '11px 16px', cursor: 'pointer', textAlign: 'left' },

  // Secciones
  seccionHeader: { marginBottom: 4 },
  seccionTitulo: { fontFamily: 'var(--font-cond)', color: 'var(--ink)', fontSize: 28, fontWeight: 700, margin: 0, lineHeight: 1.1 },
  seccionSub:    { fontFamily: 'var(--font-num)', color: 'var(--ink-muted)', fontSize: 13, marginTop: 6 },
  subSeccion:    { fontFamily: 'var(--font-cond)', color: 'var(--ink)', fontSize: 18, fontWeight: 700, margin: '8px 0 6px' },

  // Controles
  controlesBar:  { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  select:        { background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 'var(--radius)', color: 'var(--ink)', fontSize: 14, fontWeight: 600, minHeight: 36, padding: '0 10px', cursor: 'pointer', outline: 'none' },
  inputBuscar:   { background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 'var(--radius)', color: 'var(--ink)', fontSize: 14, minHeight: 36, padding: '0 10px', outline: 'none', minWidth: 200, boxSizing: 'border-box' },
  inputFecha:    { background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 'var(--radius)', color: 'var(--ink)', fontSize: 14, minHeight: 36, padding: '0 10px', outline: 'none', cursor: 'pointer' },
  btnToggle:     { display: 'inline-flex', alignItems: 'center', gap: 6, background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 'var(--radius)', color: 'var(--ink)', fontSize: 14, fontWeight: 600, minHeight: 36, padding: '0 14px', cursor: 'pointer' },
  btnToggleRojo: { background: 'var(--danger)', border: '1px solid var(--danger)', color: 'var(--on-solid)' },
  btnAmarillo:   { display: 'inline-flex', alignItems: 'center', gap: 6, background: 'var(--ink)', border: '1px solid var(--ink)', borderRadius: 'var(--radius)', color: 'var(--on-solid)', fontSize: 14, fontWeight: 600, minHeight: 36, padding: '0 16px', cursor: 'pointer' },
  btnGris:       { display: 'inline-flex', alignItems: 'center', gap: 6, background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 'var(--radius)', color: 'var(--ink)', fontSize: 14, fontWeight: 600, minHeight: 36, padding: '0 14px', cursor: 'pointer' },

  // Tabs
  tabs:          { display: 'flex', gap: 4, borderBottom: '2px solid var(--ink)' },
  tab:           { background: 'none', border: 'none', borderRadius: 'var(--radius) var(--radius) 0 0', color: 'var(--ink)', fontSize: 14, fontWeight: 500, padding: '8px 18px', cursor: 'pointer' },
  tabActivo:     { background: 'var(--ink)', color: 'var(--on-solid)', fontWeight: 600 },

  // Tabla
  tablaWrap:     { overflow: 'auto', background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 'var(--radius)' },
  tabla:         { width: '100%', borderCollapse: 'separate', borderSpacing: 0, fontSize: 14 },
  th:            { background: 'var(--surface-2)', color: 'var(--ink-muted)', padding: '8px 12px', textAlign: 'left', fontSize: 13, fontWeight: 600, borderBottom: '2px solid var(--ink)', position: 'sticky', top: 0, whiteSpace: 'nowrap' },
  td:            { color: 'var(--ink)', padding: '8px 12px', borderBottom: '1px solid var(--line-soft)', verticalAlign: 'middle' },

  num:           { fontFamily: 'var(--font-num)' },
  inputLimite:   { fontFamily: 'var(--font-num)', fontSize: 14, fontWeight: 600, textAlign: 'right', width: 84, height: 32, boxSizing: 'border-box', padding: '0 8px', border: '1px solid var(--line)', borderRadius: 'var(--radius)', color: 'var(--ink)', outline: 'none' },
  selectorDestino: { width: '100%', minHeight: 32, boxSizing: 'border-box', textAlign: 'left', fontSize: 14, padding: '0 8px', border: '1px solid var(--line)', borderRadius: 'var(--radius)', background: 'var(--surface)', cursor: 'pointer', outline: 'none', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' },
  selectorLista:   { marginTop: 4, minWidth: 260, maxHeight: 280, overflowY: 'auto', zIndex: 300, background: 'var(--surface)', border: '1px solid var(--ink)', borderRadius: 'var(--radius)', boxShadow: '0 6px 18px rgba(28,28,26,.18)', display: 'flex', flexDirection: 'column' },
  selectorItem:    { display: 'flex', justifyContent: 'space-between', gap: 12, background: 'none', border: 'none', borderBottom: '1px solid var(--line-soft)', textAlign: 'left', fontSize: 14, color: 'var(--ink)', padding: '10px 12px', cursor: 'pointer' },
  selectorAyuda:   { fontSize: 13, color: 'var(--ink-muted)', padding: '10px 12px' },
  ayuda:         { color: 'var(--ink-2)', fontSize: 13, margin: 0, lineHeight: 1.5 },

  // Badges / chips
  chip:          { display: 'inline-block', color: 'var(--ink-muted)', fontSize: 12, fontWeight: 500, marginLeft: 4, verticalAlign: 'baseline' },
  flag:          { color: 'var(--ink-muted)', fontSize: 12 },

  // Paginación / mensajes
  paginacion:    { display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 16, padding: '12px 0' },
  cargando:      { padding: '3rem', textAlign: 'center', color: 'var(--ink-muted)' },
  errorBox:      { background: 'var(--danger-bg)', border: '1px solid var(--danger)', borderRadius: 'var(--radius)', color: 'var(--ink)', padding: '12px 16px', fontSize: 14 },
  okBox:         { background: 'var(--ok-bg)', border: '1px solid var(--ok)', borderRadius: 'var(--radius)', color: 'var(--ink)', padding: '12px 16px', fontSize: 14 },

  // Modales
  overlay:       { position: 'fixed', inset: 0, background: 'rgba(28,28,26,.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: 24 },
  modal:         { background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 'var(--radius)', padding: '24px 28px', width: '100%', maxWidth: 580, maxHeight: '90vh', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 16 },
  modalHeader:   { display: 'flex', justifyContent: 'space-between', alignItems: 'center' },
  modalTitulo:   { fontFamily: 'var(--font-cond)', color: 'var(--ink)', margin: 0, fontSize: 22, fontWeight: 700 },
  modalFooter:   { display: 'flex', gap: 8, justifyContent: 'flex-end' },
  btnCerrar:     { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 40, height: 40, background: 'none', border: 'none', color: 'var(--ink)', cursor: 'pointer' },

  // Formulario (modales)
  label:         { color: 'var(--ink-2)', fontSize: 13, fontWeight: 600, marginBottom: 4, display: 'block' },
  input:         { background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 'var(--radius)', color: 'var(--ink)', fontSize: 14, padding: '8px 10px', width: '100%', outline: 'none', boxSizing: 'border-box' },
  inputSel:      { background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 'var(--radius)', color: 'var(--ink)', fontSize: 14, padding: '8px 10px', width: '100%', outline: 'none', cursor: 'pointer' },
}
