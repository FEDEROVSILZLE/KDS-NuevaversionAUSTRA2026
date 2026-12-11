import NextAuth from 'next-auth'
import CredentialsProvider from 'next-auth/providers/credentials'
import bcrypt from 'bcryptjs'
import { prisma } from '@/lib/prisma'

export const authOptions = {
  providers: [
    CredentialsProvider({
      name: 'Sector',
      credentials: {
        sector_code: { label: 'Sector', type: 'text' },
        password: { label: 'Clave', type: 'password' }
      },
      async authorize(credentials) {
        const code = String(credentials?.sector_code || '').trim().toUpperCase()
        const password = String(credentials?.password || '')
        if (!code || !password) return null

        const users = await prisma.$queryRaw`
          SELECT id, sector_code, sector_name, password_hash
          FROM public.sector_users
          WHERE sector_code = ${code}
            AND is_active = true
          LIMIT 1
        `
        if (!users || users.length === 0) return null

        const isValid = await bcrypt.compare(password, users[0].password_hash)
        if (!isValid) {
          console.warn(`[auth] clave incorrecta para ${code}`)
          return null
        }

        return {
          id: users[0].id.toString(),
          name: users[0].sector_name,
          sector: users[0].sector_code,
        }
      }
    })
  ],
  callbacks: {
    async jwt({ token, user }) {
      if (user) token.sector = user.sector
      return token
    },
    async session({ session, token }) {
      session.user.sector = token.sector
      return session
    }
  },
  pages: {
    signIn: '/',
  },
  session: {
    strategy: 'jwt',
  },
  secret: process.env.NEXTAUTH_SECRET,
}

const handler = NextAuth(authOptions)
export { handler as GET, handler as POST }