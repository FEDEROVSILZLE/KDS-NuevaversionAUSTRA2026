import { withAuth } from 'next-auth/middleware'
import { NextResponse } from 'next/server'
import { areaForPath, canAccess, homeFor } from '@/lib/access'

// Sin sesión → login. Con sesión de otro sector → a su propia página.
// ADMIN pasa a todas (ver lib/access.js).
export default withAuth(
  function middleware(req) {
    const sector = req.nextauth.token?.sector
    const area = areaForPath(req.nextUrl.pathname)
    if (area && !canAccess(sector, area)) {
      return NextResponse.redirect(new URL(homeFor(sector), req.url))
    }
    return NextResponse.next()
  },
  {
    callbacks: { authorized: ({ token }) => !!token },
    pages: { signIn: '/' },
  }
)

export const config = {
  matcher: [
    '/cocina/:path*',
    '/armado/:path*',
    '/deposito/:path*',
    '/remitos/:path*',
    '/sucursales/:path*',
    '/fabrica/:path*',
    '/fraccionado/:path*',
    '/stock/:path*',
    '/admin/:path*',
  ]
}
