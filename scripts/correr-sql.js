// scripts/correr-sql.js
// Corre uno o más archivos .sql contra la base del .env (DATABASE_URL) y deja
// todo lo que devuelve (avisos, errores y el resultado de los SELECT) en un .txt.
//   node scripts/correr-sql.js salida.txt archivo1.sql [archivo2.sql ...]
require('dotenv').config()
const fs = require('fs')
const path = require('path')
const { Client } = require('pg')

const [salida, ...archivos] = process.argv.slice(2)
const lineas = []
const log = (s = '') => { lineas.push(s); console.log(s) }
const guardar = () => fs.writeFileSync(salida, lineas.join('\r\n'), 'utf8')

;(async () => {
  const url = process.env.DATABASE_URL
  if (!url) { log('ERROR: no hay DATABASE_URL en el .env'); guardar(); process.exit(1) }
  log(`Base: ${url.replace(/\/\/[^@]*@/, '//***@').replace(/\?.*$/, '')}`)
  log(`Fecha: ${new Date().toLocaleString('es-AR')}`)

  const client = new Client({ connectionString: url.replace(/\?schema=[^&]*/, '') })
  client.on('notice', n => log(`  AVISO: ${n.message}`))
  await client.connect()

  let ok = true
  for (const a of archivos) {
    log('')
    log(`==== ${path.basename(a)} ====`)
    try {
      const res = await client.query(fs.readFileSync(a, 'utf8'))
      const lista = Array.isArray(res) ? res : [res]
      for (const r of lista) {
        if (r.command === 'SELECT' && r.rows?.length) {
          for (const row of r.rows) log('  ' + Object.values(row).map(v => v == null ? '—' : String(v)).join(' | '))
        }
      }
      log('  OK')
    } catch (e) {
      ok = false
      log(`  ERROR: ${e.message}`)
      try { await client.query('ROLLBACK') } catch {}
      break
    }
  }
  await client.end()
  log('')
  log(ok ? 'TERMINADO SIN ERRORES' : 'TERMINÓ CON ERROR (no se aplicó lo del archivo que falló)')
  guardar()
  process.exit(ok ? 0 : 1)
})().catch(e => { log(`ERROR: ${e.message}`); guardar(); process.exit(1) })
