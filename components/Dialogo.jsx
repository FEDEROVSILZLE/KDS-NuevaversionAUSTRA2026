'use client'
// Diálogos propios de la app (reemplazan confirm() y prompt() del navegador).
//
//   import { pedirConfirmacion, pedirValor } from '@/components/Dialogo'
//
//   if (!(await pedirConfirmacion({ titulo, mensaje, detalle, textoConfirmar, peligro }))) return
//   const minutos = await pedirValor({ titulo, mensaje, valor, placeholder, tipo: 'number' })  // null = cancelado
//
// <DialogoHost /> se monta una sola vez en app/providers.tsx.
import { useEffect, useRef, useState } from 'react'
import { WarningCircle } from '@phosphor-icons/react'

let abrir = null

function normalizar(opciones) {
  return typeof opciones === 'string' ? { mensaje: opciones } : (opciones || {})
}

export function pedirConfirmacion(opciones) {
  const o = normalizar(opciones)
  if (!abrir) return Promise.resolve(window.confirm(o.mensaje || o.titulo || '¿Confirmar?'))
  return new Promise(resolver => abrir({ tipo: 'confirmar', ...o, resolver }))
}

export function pedirValor(opciones) {
  const o = normalizar(opciones)
  if (!abrir) return Promise.resolve(window.prompt(o.mensaje || o.titulo || '', o.valor ?? ''))
  return new Promise(resolver => abrir({ tipo: 'valor', ...o, resolver }))
}

export function DialogoHost() {
  const [d, setD]         = useState(null)
  const [valor, setValor] = useState('')
  const actual   = useRef(null)
  const previo   = useRef(null)
  const btnRef   = useRef(null)
  const inputRef = useRef(null)

  useEffect(() => {
    abrir = (o) => {
      // Si había otro abierto, se cancela ese
      if (actual.current) actual.current.resolver(actual.current.tipo === 'valor' ? null : false)
      actual.current = o
      previo.current = document.activeElement
      setValor(o.valor == null ? '' : String(o.valor))
      setD(o)
    }
    return () => { abrir = null }
  }, [])

  useEffect(() => {
    if (!d) return
    const t = setTimeout(() => {
      if (d.tipo === 'valor') inputRef.current?.select()
      else btnRef.current?.focus()
    }, 0)
    return () => clearTimeout(t)
  }, [d])

  if (!d) return null

  function cerrar(resultado) {
    const o = actual.current
    actual.current = null
    setD(null)
    try { previo.current?.focus?.() } catch {}
    o?.resolver(resultado)
  }
  const aceptar  = () => cerrar(d.tipo === 'valor' ? valor : true)
  const cancelar = () => cerrar(d.tipo === 'valor' ? null : false)

  const colorBoton = d.peligro ? 'var(--danger)' : 'var(--ink)'

  return (
    <div
      style={st.overlay}
      onMouseDown={e => { if (e.target === e.currentTarget) cancelar() }}
      onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); cancelar() } }}
    >
      <form
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="dialogo-titulo"
        aria-describedby="dialogo-mensaje"
        style={st.panel}
        onSubmit={e => { e.preventDefault(); aceptar() }}
      >
        <div style={st.cabecera}>
          {d.peligro && <WarningCircle size={26} weight="bold" color="var(--danger)" aria-hidden="true" />}
          <h2 id="dialogo-titulo" style={st.titulo}>{d.titulo || 'Confirmar'}</h2>
        </div>

        {d.mensaje && <p id="dialogo-mensaje" style={st.mensaje}>{d.mensaje}</p>}

        {Array.isArray(d.detalle) && d.detalle.length > 0 && (
          <ul style={st.detalle}>
            {d.detalle.map((linea, i) => (
              <li key={i} style={st.detalleFila}>
                {Array.isArray(linea)
                  ? <><span>{linea[0]}</span><span style={st.detalleNum}>{linea[1]}</span></>
                  : <span>{linea}</span>}
              </li>
            ))}
          </ul>
        )}

        {d.tipo === 'valor' && (
          <input
            ref={inputRef}
            type={d.tipoInput || 'text'}
            inputMode={d.tipoInput === 'number' ? 'decimal' : undefined}
            min={d.tipoInput === 'number' ? 0 : undefined}
            value={valor}
            placeholder={d.placeholder || ''}
            aria-label={d.titulo || 'Valor'}
            onChange={e => setValor(e.target.value)}
            style={st.input}
          />
        )}

        <div style={st.botones}>
          <button type="button" onClick={cancelar} style={st.btnCancelar}>
            {d.textoCancelar || 'Cancelar'}
          </button>
          <button type="submit" ref={btnRef} style={{ ...st.btnConfirmar, background: colorBoton }}>
            {d.textoConfirmar || (d.tipo === 'valor' ? 'Guardar' : 'Confirmar')}
          </button>
        </div>
      </form>
    </div>
  )
}

const st = {
  overlay:      { position: 'fixed', inset: 0, zIndex: 1000, background: 'rgba(28,28,26,.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' },
  panel:        { width: '100%', maxWidth: '460px', maxHeight: '90vh', overflowY: 'auto', boxSizing: 'border-box', background: 'var(--surface)', border: '2px solid var(--ink)', borderRadius: 'var(--radius)', padding: '20px 22px', display: 'flex', flexDirection: 'column', gap: '14px', fontFamily: 'var(--font-ui)', color: 'var(--ink)', boxShadow: '0 10px 30px rgba(28,28,26,.25)' },
  cabecera:     { display: 'flex', alignItems: 'center', gap: '10px' },
  titulo:       { fontFamily: 'var(--font-cond)', fontSize: '24px', fontWeight: 700, lineHeight: 1.1, margin: 0 },
  mensaje:      { fontSize: '16px', lineHeight: 1.45, color: 'var(--ink-2)', margin: 0, whiteSpace: 'pre-line' },
  detalle:      { listStyle: 'none', margin: 0, padding: '8px 12px', background: 'var(--surface-2)', border: '1px solid var(--line)', borderRadius: 'var(--radius)', display: 'flex', flexDirection: 'column', gap: '4px', maxHeight: '40vh', overflowY: 'auto' },
  detalleFila:  { display: 'flex', justifyContent: 'space-between', gap: '12px', fontSize: '15px' },
  detalleNum:   { fontFamily: 'var(--font-num)', fontWeight: 700, whiteSpace: 'nowrap' },
  input:        { height: '48px', boxSizing: 'border-box', border: '2px solid var(--ink)', borderRadius: 'var(--radius)', padding: '0 12px', fontFamily: 'var(--font-num)', fontSize: '20px', fontWeight: 700, color: 'var(--ink)', background: 'var(--surface)', outline: 'none' },
  botones:      { display: 'flex', justifyContent: 'flex-end', gap: '10px', flexWrap: 'wrap', marginTop: '4px' },
  btnCancelar:  { minHeight: '48px', padding: '0 20px', background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 'var(--radius)', color: 'var(--ink)', fontSize: '16px', fontWeight: 500, cursor: 'pointer' },
  btnConfirmar: { minHeight: '48px', padding: '0 24px', border: 'none', borderRadius: 'var(--radius)', color: 'var(--on-solid)', fontSize: '16px', fontWeight: 600, cursor: 'pointer' },
}
