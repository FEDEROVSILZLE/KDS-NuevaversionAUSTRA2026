/* eslint-disable @typescript-eslint/no-require-imports */
// scripts/set-sector-password.js
// Alta o cambio de clave de un sector o sucursal en public.sector_users.
//
//   node scripts/set-sector-password.js --list
//   node scripts/set-sector-password.js COCINA "claveNueva"
//   node scripts/set-sector-password.js KM8 "claveNueva" "Km 8"      (alta con nombre)
//   node scripts/set-sector-password.js FABRICA --disable            (bloquea el acceso)
//
// Usa DATABASE_URL del .env. La clave se guarda solo como hash bcrypt.

require('dotenv').config({ quiet: true })
const bcrypt = require('bcryptjs')
const { Client } = require('pg')

const MIN_LEN = 6

async function main() {
  const [codeArg, pass, name] = process.argv.slice(2)
  if (!codeArg) {
    console.log('Uso: node scripts/set-sector-password.js <SECTOR|--list> [clave|--disable] [nombre]')
    process.exit(1)
  }

  const client = new Client({ connectionString: process.env.DATABASE_URL })
  await client.connect()
  try {
    if (codeArg === '--list') {
      const { rows } = await client.query(
        'SELECT sector_code, sector_name, is_active FROM public.sector_users ORDER BY sector_code'
      )
      console.table(rows)
      return
    }

    const code = codeArg.trim().toUpperCase()

    if (pass === '--disable') {
      const r = await client.query(
        'UPDATE public.sector_users SET is_active = false WHERE sector_code = $1', [code]
      )
      console.log(r.rowCount ? `OK: ${code} deshabilitado` : `No existe ${code}`)
      return
    }

    if (!pass || pass.length < MIN_LEN) {
      console.error(`La clave tiene que tener al menos ${MIN_LEN} caracteres.`)
      process.exitCode = 1
      return
    }

    const hash = await bcrypt.hash(pass, 10)
    const existe = await client.query('SELECT 1 FROM public.sector_users WHERE sector_code = $1', [code])

    if (existe.rowCount) {
      await client.query(
        `UPDATE public.sector_users
            SET password_hash = $2, is_active = true, sector_name = COALESCE($3, sector_name)
          WHERE sector_code = $1`,
        [code, hash, name || null]
      )
      console.log(`OK: clave de ${code} actualizada`)
    } else {
      await client.query(
        `INSERT INTO public.sector_users (sector_code, sector_name, password_hash, is_active)
         VALUES ($1, $2, $3, true)`,
        [code, name || code, hash]
      )
      console.log(`OK: ${code} creado`)
    }
  } catch (err) {
    console.error('ERROR:', err.message)
    process.exitCode = 1
  } finally {
    await client.end()
  }
}

main()
