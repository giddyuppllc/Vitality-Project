import type { Metadata } from 'next'
import { TrackForm } from './track-form'

export const metadata: Metadata = {
  title: 'Track your order',
  description: 'Check the status and tracking of your order with your order number and email.',
}

export default async function TrackOrderPage({ searchParams }: { searchParams: Promise<{ order?: string }> }) {
  const sp = await searchParams
  return (
    <div className="max-w-2xl mx-auto px-4 sm:px-6 lg:px-8 py-16">
      <p className="text-brand-400 text-sm font-medium uppercase tracking-widest mb-3">Orders</p>
      <h1 className="text-4xl font-bold mb-3">Track your order</h1>
      <p className="text-white/50 mb-8">
        Enter the order number from your confirmation email and the email you checked out with. No account needed.
      </p>
      <TrackForm initialOrder={(sp.order ?? '').slice(0, 64)} />
    </div>
  )
}
