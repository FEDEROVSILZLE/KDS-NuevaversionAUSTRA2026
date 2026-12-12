'use client'
import { SessionProvider } from 'next-auth/react'
import { DialogoHost } from '@/components/Dialogo'

export default function Providers({ children }: { children: React.ReactNode }) {
  return (
    <SessionProvider>
      {children}
      <DialogoHost />
    </SessionProvider>
  )
}
