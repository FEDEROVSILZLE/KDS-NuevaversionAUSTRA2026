// app/api/cocina/produccion/route.js
import { getProduccionDiaria, postProduccionDiaria } from '@/lib/produccionDiaria'

export async function GET(request)  { return getProduccionDiaria(request, 'COCINA') }
export async function POST(request) { return postProduccionDiaria(request, 'COCINA') }
