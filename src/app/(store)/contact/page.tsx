import { getContent } from '@/lib/site-content'
import { str } from '@/lib/site-content-defs'
import { ContactForm } from './contact-form'

export default async function ContactPage() {
  const c = await getContent('page.contact')
  return (
    <ContactForm
      copy={{ title: str(c, 'title'), intro: str(c, 'intro'), button: str(c, 'button'), sentHeading: str(c, 'sentHeading'), sentBody: str(c, 'sentBody') }}
    />
  )
}
