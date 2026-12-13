'use client'
// components/RemitosEnTransito.jsx
// Botón + modal "Remitos en tránsito" para la pantalla de Sucursales (paso 22, A2).
// La sucursal acepta el remito cuando llega el camión: carga lo recibido bien y lo dañado.
// Lo recibido bien suma al stock de la sucursal (trigger de la base).
import { useState, useEffect, useCallback } from 'react'
import { pedirConfirmacion } from '@/components/Dialogo'

function horaFecha(str) {
  if (!str) return ''
  return new Intl.DateTimeFormat('es-AR', {
    timeZone: 'America/Argentina/Buenos_Aires',
    day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
  }).format(new Date(str))
}

export default function RemitosEnTransito({ esAdmin, branchAdmin, mostrarToast, s }) {
  const [abierto, setAbierto]   = useState(false)
  const [datos, setDatos]       = useState({ en_transito: [], recibidos: [] })
  const [cargando, setCargando] = useState(false)
  const [activo, setActivo]     = useState(null)       // remito que se está recibiendo
  const [valores, setValores]   = useState({})         // { [itemId]: { recibido, danado } }
  const [enviando, setEnviando] = useState(false)

  const url = esAdmin ? `/api/sucursales/remitos?branch=${encodeURIComponent(branchAdmin)}` : '/api/sucursales/remitos'
  const puedeConsultar = !esAdmin || !!branchAdmin

  const cargar = useCallback(async () => {
    if (!puedeConsultar) { setDatos({ en_transito: [], recibidos: [] }); return }
    setCargando(true)
    try {
      const res = await fetch(url)
      if (!res.ok) throw new Error()
      setDatos(await res.json())
    } catch {
      // en el contador no molestamos; en el modal se ve vacío
    } finally {
      setCargando(false)
    }
  }, [url, puedeConsultar])

  // Contador: al entrar y cada 2 minutos
  useEffect(() => {
    cargar()
    const t = setInterval(cargar, 120000)
    return () => clearInterval(t)
  }, [cargar])

  const abrir = () => {
    if (!puedeConsultar) { mostrarToast('Elegí la sucursal arriba a la derecha.', 'err'); return }
    setAbierto(true); setActivo(null); cargar()
  }

  const empezar = (r) => {
    const v = {}
    r.items.forEach(i => { v[i.id] = { recibido: i.quantity_shipped, danado: 0 } })
    setValores(v); setActivo(r)
  }

  const setValor = (id, campo, val) =>
    setValores(prev => ({ ...prev, [id]: { ...prev[id], [campo]: Math.max(0, parseFloat(val) || 0) } }))

  const aceptar = async () => {
    const difs = activo.items.filter(i => {
      const v = valores[i.id] || {}
      return Number(v.recibido) !== i.quantity_shipped || Number(v.danado) > 0
    })
    const ok = await pedirConfirmacion({
      titulo: `Recibir ${activo.shipment_number}`,
      mensaje: difs.length
        ? `Hay ${difs.length} diferencia${difs.length > 1 ? 's' : ''} con lo enviado. Lo recibido bien suma al stock de la sucursal.`
        : 'Llegó todo como se envió. Se suma al stock de la sucursal.',
      detalle: difs.length ? difs.map(i => {
        const v = valores[i.id]
        return [i.product_name, `enviado ${i.quantity_shipped} · bien ${v.recibido}${Number(v.danado) ? ` · dañado ${v.danado}` : ''}`]
      }) : undefined,
      textoConfirmar: 'Recibir remito',
    })
    if (!ok) return
    setEnviando(true)
    try {
      const res = await fetch('/api/sucursales/remitos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          shipment_id: activo.id,
          branch_code: esAdmin ? branchAdmin : undefined,
          items: activo.items.map(i => ({ id: i.id, recibido: Number(valores[i.id]?.recibido), danado: Number(valores[i.id]?.danado) })),
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) { mostrarToast(data.error || 'Error al recibir el remito', 'err'); cargar(); setActivo(null); return }
      mostrarToast(`Remito ${activo.shipment_number} recibido ✓`)
      setActivo(null)
      cargar()
    } catch {
      mostrarToast('Error al recibir el remito', 'err')
    } finally {
      setEnviando(false)
    }
  }

  const n = datos.en_transito.length
  const input = { width: '70px', textAlign: 'center', fontSize: '14px', fontWeight: '600', padding: '4px 6px', border: '1px solid var(--line)', borderRadius: '5px', background: 'var(--bg)', color: 'var(--ink)' }

  return (
    <>
      <button
        style={{ ...s.btnSecundario, display: 'flex', alignItems: 'center', gap: '8px', ...(n ? { borderColor: 'var(--ok)', color: 'var(--ok)' } : {}) }}
        onClick={abrir}
      >
        🚚 Remitos en tránsito
        {n > 0 && <span style={{ ...s.badge, background: 'var(--ok)', color: 'var(--on-solid)' }}>{n}</span>}
      </button>

      {abierto && (
        <div style={s.overlay} onClick={() => !enviando && setAbierto(false)}>
          <div style={{ ...s.modal, maxWidth: '760px' }} onClick={e => e.stopPropagation()}>
            <div style={s.modalHeader}>
              <div>
                <h2 style={s.modalTitulo}>
                  {activo ? `🚚 Recibir ${activo.shipment_number}` : '🚚 Remitos en tránsito'}
                </h2>
                <p style={{ color: 'var(--ink-muted)', fontSize: '12px', margin: '4px 0 0' }}>
                  {activo
                    ? 'Cargá lo que llegó bien y lo que llegó dañado. Lo bueno suma a tu stock.'
                    : 'Cuando llegue el camión, abrí el remito y controlalo.'}
                </p>
              </div>
              <button style={s.btnClose} onClick={() => !enviando && setAbierto(false)}>✕</button>
            </div>

            <div style={{ overflowY: 'auto', maxHeight: '60vh' }}>
              {activo ? (
                <table style={s.tabla}>
                  <thead>
                    <tr>
                      <th style={s.th}>Producto</th>
                      <th style={{ ...s.th, width: '90px', textAlign: 'center' }}>Enviado</th>
                      <th style={{ ...s.th, width: '100px', textAlign: 'center' }}>Llegó bien</th>
                      <th style={{ ...s.th, width: '100px', textAlign: 'center' }}>Dañado</th>
                    </tr>
                  </thead>
                  <tbody>
                    {activo.items.map(i => {
                      const v = valores[i.id] || {}
                      const dif = Number(v.recibido) !== i.quantity_shipped || Number(v.danado) > 0
                      return (
                        <tr key={i.id} style={{ background: dif ? 'var(--warn-bg)' : 'transparent' }}>
                          <td style={s.td}>{i.product_name}</td>
                          <td style={{ ...s.td, textAlign: 'center', fontWeight: '700', color: 'var(--info)' }}>{i.quantity_shipped} {i.unit}</td>
                          <td style={{ ...s.td, textAlign: 'center' }}>
                            <input type="number" min="0" value={v.recibido ?? ''} onClick={e => e.target.select()}
                              onChange={e => setValor(i.id, 'recibido', e.target.value)} style={input} />
                          </td>
                          <td style={{ ...s.td, textAlign: 'center' }}>
                            <input type="number" min="0" value={v.danado ?? ''} onClick={e => e.target.select()}
                              onChange={e => setValor(i.id, 'danado', e.target.value)} style={{ ...input, borderColor: Number(v.danado) > 0 ? 'var(--danger)' : 'var(--line)' }} />
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              ) : cargando && !n ? (
                <div style={{ padding: '2rem', textAlign: 'center', color: 'var(--ink-muted)' }}>Cargando...</div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', padding: '1rem 1.25rem' }}>
                  {n === 0 && <div style={{ color: 'var(--ink-muted)', textAlign: 'center', padding: '1rem' }}>No hay remitos en camino</div>}
                  {datos.en_transito.map(r => (
                    <button key={r.id} onClick={() => empezar(r)}
                      style={{ display: 'flex', alignItems: 'center', gap: '12px', textAlign: 'left', background: 'var(--surface)', border: '1px solid var(--ok)', borderRadius: '8px', padding: '10px 14px', cursor: 'pointer' }}>
                      <div style={{ flex: 1 }}>
                        <div style={{ color: 'var(--ink)', fontWeight: '700', fontFamily: 'var(--font-num)' }}>{r.shipment_number}</div>
                        <div style={{ color: 'var(--ink-muted)', fontSize: '12px' }}>Salió {horaFecha(r.dispatched_at)} · {r.items.length} ítem{r.items.length !== 1 ? 's' : ''}</div>
                      </div>
                      <span style={{ color: 'var(--ok)', fontWeight: '700', fontSize: '13px' }}>Recibir →</span>
                    </button>
                  ))}

                  {datos.recibidos.length > 0 && (
                    <>
                      <div style={{ color: 'var(--ink-muted)', fontSize: '11px', fontWeight: '700', letterSpacing: '.06em', textTransform: 'uppercase', marginTop: '12px' }}>Recibidos últimos 7 días</div>
                      {datos.recibidos.map(r => {
                        const conDif = r.items.filter(i => i.quantity_received !== i.quantity_shipped || i.damaged_quantity > 0).length
                        return (
                          <div key={r.id} style={{ display: 'flex', gap: '12px', alignItems: 'center', border: '1px solid var(--line-soft)', borderRadius: '8px', padding: '8px 14px', background: 'var(--surface-2)' }}>
                            <div style={{ flex: 1 }}>
                              <div style={{ color: 'var(--ink-2)', fontWeight: '600', fontFamily: 'var(--font-num)', fontSize: '13px' }}>{r.shipment_number}</div>
                              <div style={{ color: 'var(--ink-muted)', fontSize: '11px' }}>Recibido {horaFecha(r.delivered_at)} · {r.items.length} ítem{r.items.length !== 1 ? 's' : ''}</div>
                            </div>
                            <span style={{ fontSize: '12px', color: conDif ? 'var(--warn-ink)' : 'var(--ok)', fontWeight: '600' }}>
                              {conDif ? `${conDif} con diferencia` : 'completo'}
                            </span>
                          </div>
                        )
                      })}
                    </>
                  )}
                </div>
              )}
            </div>

            {activo && (
              <div style={s.modalFooter}>
                <button style={s.btnSecundario} onClick={() => setActivo(null)} disabled={enviando}>← Volver</button>
                <button style={{ ...s.btnPrimario, background: 'var(--ok)', opacity: enviando ? 0.6 : 1 }} onClick={aceptar} disabled={enviando}>
                  {enviando ? 'Recibiendo...' : '✓ Recibir remito'}
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  )
}
