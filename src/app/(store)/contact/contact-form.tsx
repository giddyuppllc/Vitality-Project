'use client'

import { useState } from 'react'
import { Mail, CheckCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

/** The contact form; its words come from Page copy → Info pages → Contact (page.tsx). */
export function ContactForm({ copy }: { copy: { title: string; intro: string; button: string; sentHeading: string; sentBody: string } }) {
  const [form, setForm] = useState({
    name: '',
    email: '',
    subject: '',
    message: '',
  })
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [sent, setSent] = useState(false)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true)
    setError('')
    try {
      const res = await fetch('/api/support', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      })
      const data = await res.json()
      if (!res.ok) {
        setError(
          typeof data.error === 'string' ? data.error : 'Failed to send',
        )
      } else {
        setSent(true)
      }
    } finally {
      setLoading(false)
    }
  }

  if (sent) {
    return (
      <div className="max-w-xl mx-auto px-4 sm:px-6 lg:px-8 py-24">
        <div className="glass rounded-2xl p-10 text-center">
          <CheckCircle className="w-14 h-14 text-emerald-400 mx-auto mb-4" />
          <h1 className="text-2xl font-bold mb-3">{copy.sentHeading}</h1>
          <p className="text-white/60 mb-6 whitespace-pre-line">{copy.sentBody}</p>
        </div>
      </div>
    )
  }

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-16">
      <div className="text-center mb-10">
        <Mail className="w-12 h-12 text-brand-400 mx-auto mb-4" />
        <h1 className="text-4xl font-bold mb-2">{copy.title}</h1>
        {copy.intro && <p className="text-white/50 whitespace-pre-line">{copy.intro}</p>}
      </div>

      <form onSubmit={submit} className="glass rounded-2xl p-8 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Input
            label="Name *"
            required
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
          />
          <Input
            label="Email *"
            type="email"
            required
            value={form.email}
            onChange={(e) => setForm({ ...form, email: e.target.value })}
          />
        </div>
        <Input
          label="Subject *"
          required
          value={form.subject}
          onChange={(e) => setForm({ ...form, subject: e.target.value })}
        />
        <div>
          <label htmlFor="contact-textarea-1" className="text-sm font-medium text-white/70 mb-1.5 block">
            Message *
          </label>
          <textarea
              id="contact-textarea-1"
            required
            rows={7}
            value={form.message}
            onChange={(e) => setForm({ ...form, message: e.target.value })}
            className="w-full px-4 py-2.5 rounded-xl bg-dark-700 border border-white/10 text-white placeholder:text-white/30 focus:outline-none focus:ring-2 focus:ring-brand-500 resize-none"
          />
        </div>

        {error && <p className="text-red-400 text-sm px-1">{error}</p>}

        <Button type="submit" loading={loading} size="lg" className="w-full">
          {copy.button}
        </Button>
      </form>
    </div>
  )
}
