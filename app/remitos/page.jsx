'use client'
import { pedirConfirmacion } from '@/components/Dialogo'
import { useSession, signOut } from 'next-auth/react'
import { useRouter } from 'next/navigation'
import { useState, useEffect, useCallback } from 'react'

// ─── Datos de la empresa (para el PDF) ───────────────────────────────────────
const EMPRESA = {
  nombre:    'La Chacha S.R.L',
  domicilio: 'Av. Rivadavia 1630',
  codPostal: '9000',
  ciudad:    'Cdro. Rivadavia – Chubut',
  ingBrutos: '907-333021-1',
  cuit:      '30-67025596-0',
  inicio:    '01-09-1994',
  iva:       'RESPONSABLE INSCRIPTO',
  tel:       '(0297) 446-4029',
  cod:       '091',
}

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

// ─── Generador de PDF del remito (abre ventana de impresión) ─────────────────
function imprimirRemito(sucursal, items, fecha, numero = '') {
  const filas = items.map((item, i) => `
    <tr>
      <td style="border:1px solid #ccc;padding:6px 8px;font-size:12px">${item.codigo_tango || ''}</td>
      <td style="border:1px solid #ccc;padding:6px 8px;font-size:12px">${item.product_name}</td>
      <td style="border:1px solid #ccc;padding:6px 8px;font-size:12px;text-align:center">${item.confirmed_quantity} ${item.unit}</td>
    </tr>
  `).join('')

  const ventana = window.open('', '_blank')
  ventana.document.write(`
    <!DOCTYPE html><html><head>
    <meta charset="utf-8"/>
    <title>Remito — ${sucursal.branch_name || sucursal.branch_code}</title>
    <style>
      *{box-sizing:border-box;margin:0;padding:0}
      body{font-family:Arial,sans-serif;padding:16px;font-size:12px;color:#000}
      @media print{@page{size:A4;margin:10mm}body{padding:0}}
      .remito{border:2px solid #000;padding:0;max-width:780px;margin:0 auto}
      .header{display:flex;border-bottom:2px solid #000}
      .header-logo{padding:12px 16px;border-right:2px solid #000;display:flex;align-items:center;min-width:260px}
      .header-tipo{padding:12px 16px;border-right:2px solid #000;display:flex;flex-direction:column;align-items:center;justify-content:center;min-width:80px}
      .header-tipo .letra{font-size:40px;font-weight:900;line-height:1}
      .header-tipo .cod{font-size:11px;font-weight:700}
      .header-titulo{padding:12px 16px;display:flex;align-items:center;flex:1}
      .header-titulo h1{font-size:32px;font-weight:900;letter-spacing:2px}
      .datos{display:flex;border-bottom:2px solid #000}
      .datos-left{padding:10px 16px;border-right:2px solid #000;flex:1;line-height:1.6}
      .datos-right{padding:10px 16px;flex:1;line-height:1.6}
      .destino{padding:12px 16px;border-bottom:2px solid #000;min-height:60px}
      .destino strong{font-size:12px}
      .destino-nombre{font-size:14px;font-weight:700;margin-top:4px}
      .tabla-header{display:flex;background:#f0f0f0;border-bottom:2px solid #000;padding:6px 8px}
      .col-cod{width:80px;font-weight:700;font-size:11px}
      .col-prod{flex:1;font-weight:700;font-size:11px}
      .col-cant{width:80px;text-align:center;font-weight:700;font-size:11px}
      table{width:100%;border-collapse:collapse}
      .items-body{min-height:300px}
      .firma{border-top:2px solid #000;padding:16px;min-height:80px}
      .fecha-row{padding:8px 16px;border-top:1px solid #ccc;font-size:11px;color:#555}
    </style></head><body>
    <div class="remito">
      <div class="header">
        <div class="header-logo">
          <div style="font-size:22px;font-weight:900;color:#cc0000;letter-spacing:2px">LA CHACHA</div>
        </div>
        <div class="header-tipo">
          <div class="letra">R</div>
          <div class="cod">COD. ${EMPRESA.cod}</div>
        </div>
        <div class="header-titulo" style="justify-content:space-between">
          <h1>REMITO</h1>
          ${numero ? `<div style="font-size:16px;font-weight:700">N° ${numero}</div>` : ''}
        </div>
      </div>

      <div class="datos">
        <div class="datos-left">
          <strong>Razón Social:</strong> ${EMPRESA.nombre}<br/>
          <strong>Domicilio Legal:</strong> ${EMPRESA.domicilio}<br/>
          <strong>Cod. Postal:</strong> ${EMPRESA.codPostal}<br/>
          ${EMPRESA.ciudad}<br/>
          <strong>Ing. Brutos:</strong> ${EMPRESA.ingBrutos}
        </div>
        <div class="datos-right">
          <strong>CUIT:</strong> ${EMPRESA.cuit}<br/>
          <strong>Inicio de Actividades:</strong> ${EMPRESA.inicio}<br/>
          <strong>Condición frente al IVA:</strong> ${EMPRESA.iva}<br/><br/>
          <strong>Tel:</strong> ${EMPRESA.tel}
        </div>
      </div>

      <div class="destino">
        <strong>Sucursal destino:</strong>
        <div class="destino-nombre">${sucursal.branch_name || sucursal.branch_code}</div>
      </div>

      <div class="tabla-header">
        <div class="col-cod">Código</div>
        <div class="col-prod">Producto</div>
        <div class="col-cant">Cant.</div>
      </div>

      <div class="items-body">
        <table>
          <tbody>${filas}</tbody>
        </table>
      </div>

      <div class="firma"></div>
      <div class="fecha-row">Fecha: ${fecha} · Generado por sistema KDS</div>
    </div>
    <script>window.onload=()=>window.print()<\/script>
    </body></html>
  `)
  ventana.document.close()
}

// ─── Componente principal ─────────────────────────────────────────────────────
export default function RemitosPage() {
  const { data: session, status } = useSession()
  const router = useRouter()

  const [vista, setVista]             = useState('landing')
  const [modo, setModo]               = useState('pedidos')   // pedidos | retiros
  const [sucursalActiva, setSucActiva]= useState(null)
  const [datos, setDatos]             = useState([])
  const [emitidos, setEmitidos]       = useState([])
  const [retiros, setRetiros]         = useState([])
  const [loading, setLoading]         = useState(false)
  const [generando, setGenerando]     = useState(null)
  const [toast, setToast]             = useState(null)
  const [fecha, setFecha]             = useState(fechaHoy)

  useEffect(() => {
    if (status === 'unauthenticated') router.push('/')
  }, [status, router])

  const mostrarToast = (msg, tipo = 'ok') => {
    setToast({ msg, tipo })
    setTimeout(() => setToast(null), 3500)
  }

  const cargarPedidos = useCallback(async (f) => {
    setLoading(true)
    setSucActiva(null)
    try {
      const res = await fetch(`/api/remitos/pedidos?fecha=${f || fecha}`)
      if (!res.ok) throw new Error()
      const data = await res.json()
      setDatos(data.sucursales || [])
      setEmitidos(data.emitidos || [])
    } catch {
      mostrarToast('Error al cargar pedidos', 'err')
    } finally {
      setLoading(false)
    }
  }, [fecha])

  const cargarRetiros = useCallback(async (f) => {
    setLoading(true)
    try {
      const res = await fetch(`/api/remitos/retiros?fecha=${f || fecha}`)
      if (!res.ok) throw new Error()
      setRetiros(await res.json())
    } catch {
      mostrarToast('Error al cargar retiros', 'err')
    } finally {
      setLoading(false)
    }
  }, [fecha])

  const irAPedidos = () => {
    setVista('pedidos')
    setModo('pedidos')
    cargarPedidos()
  }

  const irARetiros = () => {
    setVista('retiros')
    setModo('retiros')
    cargarRetiros()
  }

  const cambiarFecha = (nuevaFecha) => {
    setFecha(nuevaFecha)
    setSucActiva(null)
    if (modo === 'pedidos') cargarPedidos(nuevaFecha)
    else cargarRetiros(nuevaFecha)
  }

  // ── Generar remito (un remito por sucursal, puede juntar varios pedidos) ──
  const generarRemito = async (suc) => {
    const ceros = suc.items.filter(i => Number(i.confirmed_quantity) <= 0).length
    if (!(await pedirConfirmacion({
      titulo: 'Generar remito',
      mensaje: `Se genera el remito para ${suc.branch_name || suc.branch_code} con ${suc.items.length - ceros} ítem${suc.items.length - ceros !== 1 ? 's' : ''}. Quedan despachados y le aparecen a la sucursal para recibir.`
        + (ceros ? ` ${ceros} ítem${ceros > 1 ? 's' : ''} en 0 queda${ceros > 1 ? 'n' : ''} como No se envía.` : ''),
      textoConfirmar: 'Generar remito',
    }))) return

    setGenerando(suc.branch_code)
    try {
      const res = await fetch('/api/remitos/pedidos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ branch_code: suc.branch_code, item_ids: suc.items.map(i => i.id) }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        mostrarToast(data.error || 'Error al generar remito', 'err')
        cargarPedidos()
        return
      }
      imprimirRemito(suc, data.items, fecha, data.shipment_number)
      mostrarToast(`Remito ${data.shipment_number} generado ✓`)
      cargarPedidos()
    } catch {
      mostrarToast('Error al generar remito', 'err')
    } finally {
      setGenerando(null)
    }
  }

  // ── Reimprimir un remito ya emitido ──
  const reimprimir = (r) => {
    const suc = datos.find(d => d.branch_code === r.branch_code)
    imprimirRemito({ branch_code: r.branch_code, branch_name: suc?.branch_name || r.branch_code }, r.items, fecha, r.shipment_number)
  }

  if (status === 'loading') return (
    <div style={s.page}><p style={{ color: 'var(--ink-muted)', margin: 'auto' }}>Cargando...</p></div>
  )

  const esModoRetiro = modo === 'retiros'

  return (
    <div style={{ ...s.page, background: esModoRetiro ? 'var(--danger-bg)' : 'var(--bg)' }}>

      {/* TOAST */}
      {toast && (
        <div style={{ ...s.toast, background: toast.tipo === 'err' ? 'var(--danger-bg)' : 'var(--ok-bg)', borderColor: toast.tipo === 'err' ? 'var(--danger)' : 'var(--ok)' }}>
          {toast.msg}
        </div>
      )}

      {/* HEADER */}
      <header style={s.header}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          {vista !== 'landing' && (
            <button style={s.btnBack} onClick={() => { setVista('landing'); setModo('pedidos') }}>← Volver</button>
          )}
          <span style={s.logoBlanco}>AUSTRA</span>
          <span style={{ ...s.logoCyan, color: esModoRetiro ? 'var(--danger)' : 'var(--ink)' }}>REMITOS</span>
          {esModoRetiro && (
            <span style={s.retiroBadge}>MODO RETIRO</span>
          )}
        </div>

        {/* Selector de fecha cuando está en una vista */}
        {vista !== 'landing' && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <label style={{ color: 'var(--ink-muted)', fontSize: '12px' }}>Fecha:</label>
            <input
              type="date"
              value={fecha}
              onChange={e => cambiarFecha(e.target.value)}
              style={s.inputFecha}
            />
            <button style={s.btnRecargar} onClick={() => modo === 'pedidos' ? cargarPedidos() : cargarRetiros()}>
              ↻
            </button>
          </div>
        )}

        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <span style={s.userLabel}>{session?.user?.name}</span>
          <button style={s.btnSalir} onClick={() => signOut({ callbackUrl: '/' })}>Salir</button>
        </div>
      </header>

      {/* ══ LANDING ══ */}
      {vista === 'landing' && (
        <main style={{ ...s.main, alignItems: 'center', justifyContent: 'center', flexDirection: 'column' }}>
          <h2 style={s.titulo}>Sector Remitos</h2>
          <div style={{ display: 'flex', gap: '16px', flexWrap: 'wrap', justifyContent: 'center', marginTop: '1.5rem' }}>
            <button style={s.btnLanding} onClick={irAPedidos}>
              <span style={{ fontSize: '2rem' }}>📄</span>
              <span>Pedidos confirmados</span>
              <span style={s.btnSub}>Generar y despachar remitos</span>
            </button>
            <button style={{ ...s.btnLanding, borderColor: 'var(--danger)', background: 'var(--danger-bg)' }} onClick={irARetiros}>
              <span style={{ fontSize: '2rem' }}>🔄</span>
              <span>Retiros express</span>
              <span style={s.btnSub}>Retiros sin pedido previo</span>
            </button>
          </div>
        </main>
      )}

      {/* ══ PEDIDOS CONFIRMADOS ══ */}
      {vista === 'pedidos' && (
        <main style={s.main}>
          <p style={s.subtitulo}>
            Items confirmados por Armado y Depósito listos para despachar · {fechaLegible(fecha)}
          </p>

          {loading ? (
            <div style={{ padding: '3rem', textAlign: 'center', color: 'var(--ink-muted)' }}>Cargando...</div>
          ) : datos.length === 0 && emitidos.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '3rem', color: 'var(--ink-muted)' }}>
              <p style={{ fontSize: '2rem', marginBottom: '1rem' }}>✓</p>
              <p>No hay pedidos listos para despachar en esta fecha</p>
            </div>
          ) : (
            <div style={{ display: 'flex', gap: '20px', flex: 1 }}>

              {/* Lista de sucursales */}
              <div style={s.listaSuc}>
                {datos.length === 0 && (
                  <div style={{ color: 'var(--ink-muted)', fontSize: '13px', padding: '8px 4px' }}>Nada pendiente de remitir</div>
                )}
                {datos.map(suc => (
                  <button
                    key={suc.branch_code}
                    style={{
                      ...s.sucBtn,
                      borderColor: sucursalActiva?.branch_code === suc.branch_code
                        ? 'var(--surface-3)' : 'var(--line)',
                      background: sucursalActiva?.branch_code === suc.branch_code
                        ? 'var(--surface-3)' : 'var(--surface)',
                    }}
                    onClick={() => setSucActiva(suc)}
                  >
                    <div style={s.sucBtnSigla}>{sigla(suc.branch_name)}</div>
                    <div style={{ flex: 1, textAlign: 'left' }}>
                      <div style={{ color: 'var(--ink)', fontWeight: '700', fontSize: '13px' }}>
                        {suc.branch_name || suc.branch_code}
                      </div>
                      <div style={{ color: 'var(--ink-muted)', fontSize: '11px' }}>
                        {suc.items.length} item{suc.items.length !== 1 ? 's' : ''}
                        {suc.pedidos.length > 1 && ` · ${suc.pedidos.length} pedidos`}
                      </div>
                    </div>
                    <span style={{ color: 'var(--warn-ink)', fontSize: '12px' }}>Pendiente</span>
                  </button>
                ))}

                {emitidos.length > 0 && (
                  <>
                    <div style={s.emitidosTitulo}>Emitidos este día</div>
                    {emitidos.map(r => (
                      <div key={r.id} style={s.emitidoRow}>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ color: 'var(--ink)', fontWeight: '700', fontSize: '12px', fontFamily: 'var(--font-num)' }}>{r.shipment_number}</div>
                          <div style={{ color: 'var(--ink-muted)', fontSize: '11px' }}>
                            {r.branch_code} · {r.items.length} ítem{r.items.length !== 1 ? 's' : ''} · {r.status === 'DELIVERED' ? 'recibido' : 'en tránsito'}
                          </div>
                        </div>
                        <button style={s.btnReimprimir} onClick={() => reimprimir(r)} title="Reimprimir">🖨️</button>
                      </div>
                    ))}
                  </>
                )}
              </div>

              {/* Detalle de la sucursal seleccionada */}
              {sucursalActiva ? (
                <div style={s.detallePanel}>
                  <div style={s.detalleTitulo}>
                    <div>
                      <div style={{ color: 'var(--ink)', fontWeight: '700', fontSize: '15px' }}>
                        {sucursalActiva.branch_name || sucursalActiva.branch_code}
                      </div>
                      <div style={{ color: 'var(--ink-muted)', fontSize: '12px' }}>
                        Entrega: {fechaLegible(sucursalActiva.delivery_date)} · {sucursalActiva.pedidos.join(', ')}
                      </div>
                    </div>
                  </div>

                  {/* Tabla de items */}
                  <div style={{ overflowY: 'auto', flex: 1 }}>
                    <table style={s.tabla}>
                      <thead>
                        <tr>
                          <th style={{ ...s.th, width: '80px' }}>Código</th>
                          <th style={s.th}>Producto</th>
                          <th style={{ ...s.th, width: '100px' }}>De</th>
                          <th style={{ ...s.th, width: '100px', textAlign: 'center' }}>Cantidad</th>
                          <th style={{ ...s.th, width: '60px' }}>Un.</th>
                        </tr>
                      </thead>
                      <tbody>
                        {sucursalActiva.items.map((item, i) => (
                          <tr key={item.id} style={{ background: i % 2 === 0 ? 'transparent' : 'var(--surface)' }}>
                            <td style={{ ...s.td, color: 'var(--ink-muted)', fontSize: '11px' }}>{item.codigo_tango || '—'}</td>
                            <td style={s.td}>
                              {item.product_name}
                              {sucursalActiva.pedidos.length > 1 && (
                                <div style={{ color: 'var(--ink-faint)', fontSize: '11px' }}>{item.order_number}</div>
                              )}
                            </td>
                            <td style={{ ...s.td, color: 'var(--ink-muted)', fontSize: '11px', fontWeight: '600' }}>{item.sector}</td>
                            <td style={{ ...s.td, textAlign: 'center', fontWeight: '700', color: Number(item.confirmed_quantity) <= 0 ? 'var(--danger)' : 'var(--info)' }}>
                              {item.confirmed_quantity}
                              {Number(item.confirmed_quantity) !== item.requested_quantity && (
                                <div style={{ color: 'var(--ink-faint)', fontSize: '10px', fontWeight: '400' }}>pedido {item.requested_quantity}</div>
                              )}
                            </td>
                            <td style={{ ...s.td, color: 'var(--ink-muted)', fontSize: '12px' }}>{item.unit}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Acciones */}
                  <div style={s.detalleAcciones}>
                    {/* AFIP — deshabilitado, próximamente */}
                    <button
                      style={{ ...s.btnAfip, opacity: 0.4, cursor: 'not-allowed' }}
                      disabled
                      title="Integración AFIP — próximamente"
                    >
                      🏛️ Emisión oficial AFIP
                    </button>

                    <button
                      style={{
                        ...s.btnGenerar,
                        opacity: generando === sucursalActiva.branch_code ? 0.6 : 1,
                        cursor:  generando === sucursalActiva.branch_code ? 'not-allowed' : 'pointer',
                      }}
                      disabled={generando === sucursalActiva.branch_code}
                      onClick={() => generarRemito(sucursalActiva)}
                    >
                      {generando === sucursalActiva.branch_code
                        ? 'Generando...'
                        : '📄 Generar remito e imprimir'}
                    </button>
                  </div>
                </div>
              ) : (
                <div style={{ ...s.detallePanel, alignItems: 'center', justifyContent: 'center' }}>
                  <p style={{ color: 'var(--ink-muted)', fontSize: '14px' }}>
                    Seleccioná una sucursal para ver el detalle
                  </p>
                </div>
              )}
            </div>
          )}
        </main>
      )}

      {/* ══ RETIROS EXPRESS ══ */}
      {vista === 'retiros' && (
        <main style={s.main}>
          <p style={{ ...s.subtitulo, color: 'var(--danger)' }}>
            Retiros express del día · {fechaLegible(fecha)}
          </p>
          <p style={{ color: 'var(--ink-muted)', fontSize: '12px', textAlign: 'center', marginBottom: '1.5rem' }}>
            Los retiros los inician las sucursales desde su pantalla
          </p>

          {loading ? (
            <div style={{ padding: '3rem', textAlign: 'center', color: 'var(--ink-muted)' }}>Cargando...</div>
          ) : retiros.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '3rem', color: 'var(--ink-muted)' }}>
              <p style={{ fontSize: '2rem', marginBottom: '1rem' }}>🔄</p>
              <p>Sin retiros express hoy</p>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              {retiros.map(retiro => (
                <div key={retiro.id} style={{ ...s.sucCard, borderColor: 'var(--danger)' }}>
                  <div style={{ ...s.sucHeader, background: 'var(--danger-bg)' }}>
                    <div style={{ ...s.sucSigla, background: 'var(--danger)' }}>
                      {sigla(retiro.branch_code)}
                    </div>
                    <div style={{ flex: 1 }}>
                      <div style={{ color: 'var(--ink)', fontWeight: '700' }}>{retiro.branch_code}</div>
                      <div style={{ color: 'var(--ink-muted)', fontSize: '11px' }}>
                        {retiro.shipment_number} · {new Date(retiro.created_at).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })}
                      </div>
                    </div>
                    <span style={{
                      fontSize: '11px', fontWeight: '600', padding: '3px 10px',
                      borderRadius: '10px',
                      background: retiro.status === 'DELIVERED' ? 'var(--ok-bg)' : 'var(--line-soft)',
                      color:      retiro.status === 'DELIVERED' ? 'var(--ok)' : 'var(--info)',
                    }}>
                      {retiro.status}
                    </span>
                  </div>
                  <table style={s.tabla}>
                    <thead>
                      <tr>
                        <th style={{ ...s.th, width: '80px' }}>Código</th>
                        <th style={s.th}>Producto</th>
                        <th style={{ ...s.th, width: '100px', textAlign: 'center' }}>Cantidad</th>
                      </tr>
                    </thead>
                    <tbody>
                      {retiro.items.map((item, i) => (
                        <tr key={i}>
                          <td style={{ ...s.td, color: 'var(--ink-muted)', fontSize: '11px' }}>{item.codigo_tango || '—'}</td>
                          <td style={s.td}>{item.product_name}</td>
                          <td style={{ ...s.td, textAlign: 'center', fontWeight: '700', color: 'var(--info)' }}>
                            {item.quantity_shipped} {item.unit}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ))}
            </div>
          )}
        </main>
      )}
    </div>
  )
}

// ─── Estilos ──────────────────────────────────────────────────────────────────
const s = {
  page:         { minHeight: '100vh', display: 'flex', flexDirection: 'column', fontFamily: 'var(--font-ui)', transition: 'background .3s' },
  header:       { display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 24px', borderBottom: '1px solid var(--surface-3)', background: 'var(--surface)', flexShrink: 0, gap: '12px' },
  logoBlanco:   { color: 'var(--ink)', fontSize: '1rem', fontWeight: '700', letterSpacing: '.06em' },
  logoCyan:     { fontSize: '1rem', fontWeight: '700', letterSpacing: '.06em' },
  retiroBadge:  { background: 'var(--danger-bg)', color: 'var(--danger)', fontSize: '10px', fontWeight: '700', padding: '2px 8px', borderRadius: '4px', border: '1px solid var(--danger)' },
  userLabel:    { color: 'var(--ink-muted)', fontSize: '13px' },
  btnSalir:     { background: 'none', border: '1px solid var(--line)', borderRadius: '5px', color: 'var(--ink-muted)', fontSize: '12px', padding: '4px 10px', cursor: 'pointer' },
  btnBack:      { background: 'none', border: '1px solid var(--line)', borderRadius: '6px', color: 'var(--ink-2)', fontSize: '13px', padding: '5px 12px', cursor: 'pointer' },
  inputFecha:   { background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: '6px', color: 'var(--ink)', fontSize: '13px', padding: '5px 10px', cursor: 'pointer' },
  btnRecargar:  { background: 'none', border: '1px solid var(--line)', borderRadius: '6px', color: 'var(--ink-2)', fontSize: '14px', padding: '4px 8px', cursor: 'pointer' },
  main:         { flex: 1, padding: '1.5rem 2rem', maxWidth: '1200px', width: '100%', margin: '0 auto', display: 'flex', flexDirection: 'column' },
  titulo:       { color: 'var(--ink)', fontSize: '1.5rem', fontWeight: '700', textAlign: 'center' },
  subtitulo:    { color: 'var(--ink-2)', fontSize: '14px', textAlign: 'center', marginBottom: '1rem' },
  btnLanding:   { background: 'var(--surface)', border: '2px solid var(--surface-3)', borderRadius: '12px', color: 'var(--ink)', fontSize: '15px', fontWeight: '700', padding: '2rem 2.5rem', cursor: 'pointer', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px', minWidth: '220px' },
  btnSub:       { color: 'var(--ink-muted)', fontSize: '11px', fontWeight: '400' },

  listaSuc:     { display: 'flex', flexDirection: 'column', gap: '8px', width: '280px', flexShrink: 0, overflowY: 'auto', maxHeight: 'calc(100vh - 200px)' },
  sucBtn:       { display: 'flex', alignItems: 'center', gap: '10px', border: '1px solid', borderRadius: '10px', padding: '10px 14px', cursor: 'pointer', transition: 'all .15s' },
  sucBtnSigla:  { background: 'var(--surface-3)', color: 'var(--ink)', fontWeight: '900', fontSize: '14px', padding: '3px 8px', borderRadius: '5px', letterSpacing: '1px', flexShrink: 0 },

  detallePanel: { flex: 1, background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: '10px', display: 'flex', flexDirection: 'column', overflow: 'hidden' },
  detalleTitulo:{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '14px 16px', background: 'var(--bg)', borderBottom: '1px solid var(--line)', flexShrink: 0 },
  emitidosTitulo:{ color: 'var(--ink-muted)', fontSize: '11px', fontWeight: '700', letterSpacing: '.06em', textTransform: 'uppercase', marginTop: '14px', padding: '0 4px' },
  emitidoRow:   { display: 'flex', alignItems: 'center', gap: '8px', border: '1px solid var(--line-soft)', borderRadius: '8px', padding: '8px 10px', background: 'var(--surface-2)' },
  btnReimprimir:{ background: 'none', border: '1px solid var(--line)', borderRadius: '6px', fontSize: '14px', padding: '4px 8px', cursor: 'pointer' },
  remitoNumBadge:{ background: 'var(--ok-bg)', color: 'var(--ok)', fontSize: '11px', fontWeight: '700', padding: '3px 10px', borderRadius: '6px', border: '1px solid var(--ok)' },
  detalleAcciones:{ display: 'flex', gap: '10px', justifyContent: 'flex-end', padding: '12px 16px', borderTop: '1px solid var(--line)', flexShrink: 0 },

  btnAfip:      { background: 'none', border: '1px solid var(--ink-muted)', borderRadius: '7px', color: 'var(--ink-muted)', fontSize: '12px', padding: '8px 16px', cursor: 'not-allowed' },
  btnImprimir:  { background: 'none', border: '1px solid var(--line)', borderRadius: '7px', color: 'var(--ink-2)', fontSize: '13px', fontWeight: '600', padding: '8px 18px', cursor: 'pointer' },
  btnGenerar:   { background: 'var(--ink)', border: 'none', borderRadius: '7px', color: 'var(--on-solid)', fontSize: '13px', fontWeight: '700', padding: '8px 20px' },

  tabla:        { width: '100%', borderCollapse: 'collapse', fontSize: '13px' },
  th:           { background: 'var(--bg)', color: 'var(--ink-muted)', padding: '8px 12px', textAlign: 'left', fontSize: '11px', fontWeight: '700', letterSpacing: '.06em', textTransform: 'uppercase', borderBottom: '1px solid var(--line)' },
  td:           { color: 'var(--ink)', padding: '8px 12px', borderBottom: '1px solid var(--line-soft)' },

  sucCard:      { background: 'var(--surface)', border: '1px solid', borderRadius: '10px', overflow: 'hidden' },
  sucHeader:    { display: 'flex', alignItems: 'center', gap: '12px', padding: '12px 16px', borderBottom: '1px solid var(--line)' },
  sucSigla:     { color: 'var(--ink)', fontWeight: '900', fontSize: '18px', padding: '4px 10px', borderRadius: '6px', letterSpacing: '1px' },

  toast:        { position: 'fixed', bottom: '24px', right: '24px', border: '1px solid', borderRadius: '8px', color: 'var(--ink)', fontSize: '13px', fontWeight: '600', padding: '12px 20px', zIndex: 200 },
}
