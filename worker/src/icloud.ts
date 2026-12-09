// Read-only iCloud CalDAV client. No calendar write methods are used.
export type ICloudEvent = { id: string; title: string; start: string; end: string; allDay: boolean; calendar: 'personal' }
const ROOT = 'https://caldav.icloud.com/'
const DAV = 'application/xml; charset=utf-8'
const decode = (value: string) => value.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')
const tag = (xml: string, name: string) => decode((xml.match(new RegExp(`<(?:(?:[\\w-]+):)?${name}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/(?:(?:[\\w-]+):)?${name}>`, 'i')) || [])[1] || '')
const hrefs = (xml: string) => [...xml.matchAll(/<(?:[\w-]+:)?href\b[^>]*>([\s\S]*?)<\/(?:[\w-]+:)?href>/gi)].map(m => decode(m[1].trim()))
const blocks = (xml: string) => [...xml.matchAll(/<(?:[\w-]+:)?response\b[^>]*>([\s\S]*?)<\/(?:[\w-]+:)?response>/gi)].map(m => m[1])
const absolute = (base: string, path: string) => { const u = new URL(path, base); if (u.protocol !== 'https:' || !u.hostname.endsWith('.icloud.com')) throw new Error('Unexpected CalDAV host'); return u.toString() }

async function dav(url: string, method: 'PROPFIND' | 'REPORT', body: string, authorization: string, depth: string) {
  const response = await fetch(url, { method, headers: { Authorization: authorization, 'Content-Type': DAV, Depth: depth, Accept: 'application/xml' }, body, redirect: 'follow' })
  if (!response.ok && response.status !== 207) throw new Error(`iCloud CalDAV returned HTTP ${response.status}`)
  return { xml: await response.text(), url: response.url, status: response.status }
}
const propfind = (props: string) => `<?xml version="1.0" encoding="utf-8"?><d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:prop>${props}</d:prop></d:propfind>`
const unfolded = (ics: string) => ics.replace(/\r?\n[ \t]/g, '').split(/\r?\n/)
function dateValue(value: string, allDay: boolean): string | null {
  const match = value.match(/^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d)?(Z)?)?$/)
  if (!match) return null
  const [, y, m, d, hh, mm, ss, z] = match
  if (allDay || !hh) return `${y}-${m}-${d}`
  const local = `${y}-${m}-${d}T${hh}:${mm}:${ss || '00'}`
  return z ? `${local}Z` : local // TZID floating time: rendered in browser's local zone.
}
function parseEvents(ics: string, calendarUrl: string): ICloudEvent[] {
  const events: ICloudEvent[] = []
  const parts = ics.split('BEGIN:VEVENT').slice(1)
  for (const part of parts) {
    const lines = unfolded(part.split('END:VEVENT')[0])
    const field = (name: string) => lines.find(line => line.toUpperCase().split(':', 1)[0].split(';')[0] === name)
    const startLine = field('DTSTART'); if (!startLine) continue
    const endLine = field('DTEND')
    const startRaw = startLine.slice(startLine.indexOf(':') + 1)
    const allDay = /;VALUE=DATE(?:;|:)/i.test(startLine) || /^\d{8}$/.test(startRaw)
    const start = dateValue(startRaw, allDay)
    const end = endLine ? dateValue(endLine.slice(endLine.indexOf(':') + 1), allDay) : start
    if (!start || !end) continue
    const uidLine = field('UID')
    const summary = field('SUMMARY')
    const title = (summary?.slice(summary.indexOf(':') + 1) || 'Untitled').replace(/\\n/gi, ' ').replace(/\\,/g, ',').replace(/\\;/g, ';').replace(/\\\\/g, '\\')
    const recurrenceId = field('RECURRENCE-ID')
    const id = `${calendarUrl}:${uidLine?.slice(uidLine.indexOf(':') + 1) || start}:${recurrenceId || ''}`
    if (field('STATUS')?.toUpperCase().includes('CANCELLED')) continue
    events.push({ id, title, start, end, allDay, calendar: 'personal' })
  }
  return events
}
export async function getICloudEvents(email: string, password: string, from: Date, to: Date): Promise<ICloudEvent[]> {
  const authorization = `Basic ${btoa(`${email}:${password}`)}`
  const principal = await dav(ROOT, 'PROPFIND', propfind('<d:current-user-principal/>'), authorization, '0')
  // The first href in a multistatus response identifies the queried resource,
  // not necessarily the authenticated user's principal.
  const principalProperty = tag(principal.xml, 'current-user-principal')
  const principalPath = hrefs(principalProperty)[0]
  if (!principalPath) throw new Error(`iCloud principal discovery failed (current-user-principal missing; HTTP ${principal.status})`)
  const principalUrl = absolute(principal.url, principalPath)
  const homeResponse = await dav(principalUrl, 'PROPFIND', propfind('<c:calendar-home-set/>'), authorization, '0')
  const homeProperty = tag(homeResponse.xml, 'calendar-home-set')
  const homePath = hrefs(homeProperty)[0]
  if (!homePath) throw new Error(`iCloud calendar home discovery failed (calendar-home-set missing; HTTP ${homeResponse.status}; principal host ${new URL(principalUrl).hostname})`)
  const homeUrl = absolute(homeResponse.url, homePath)
  const listing = await dav(homeUrl, 'PROPFIND', propfind('<d:resourcetype/><d:displayname/>'), authorization, '1')
  // Apple may include namespace declarations or other attributes on <calendar />.
  // Inspect the resource-type element itself rather than requiring an exact tag shape.
  const responses = blocks(listing.xml)
  const resourceType = (block: string) => {
    const match = block.match(/<(?:[\w-]+:)?resourcetype\b[^>]*>([\s\S]*?)<\/(?:[\w-]+:)?resourcetype\s*>/i)
    return match?.[1] ?? ''
  }
  const isCalendar = (block: string) => /<(?:[\w-]+:)?calendar(?=[\s/>])[^>]*\/?>/i.test(resourceType(block))
  const calendars = responses.filter(isCalendar).map(b => hrefs(b)[0]).filter((s): s is string => !!s)
  console.info(`[iCloud] Resource types present: ${responses.filter(b => !!resourceType(b)).length}; calendar tags: ${responses.filter(b => /<(?:[\w-]+:)?calendar(?=[\s/>])/i.test(b)).length}`)
  console.info(`[iCloud] Calendar discovery: ${blocks(listing.xml).length} DAV responses, ${calendars.length} calendar collections`);
  if (!calendars.length) throw new Error('iCloud discovery returned zero calendar collections; check calendar collection parsing');
  const fmt = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')
  const query = `<?xml version="1.0" encoding="utf-8"?><c:calendar-query xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:prop><c:calendar-data><c:expand start="${fmt(from)}" end="${fmt(to)}"/></c:calendar-data></d:prop><c:filter><c:comp-filter name="VCALENDAR"><c:comp-filter name="VEVENT"><c:time-range start="${fmt(from)}" end="${fmt(to)}"/></c:comp-filter></c:comp-filter></c:filter></c:calendar-query>`
  const results = await Promise.all(calendars.map(async path => {
    const url = absolute(listing.url, path)
    const response = await dav(url, 'REPORT', query, authorization, '1')
    const responseBlocks = blocks(response.xml);
    const icsCount = responseBlocks.filter(b => !!tag(b, 'calendar-data')).length;
    console.info(`[iCloud] Calendar REPORT: ${responseBlocks.length} DAV responses, ${icsCount} calendar-data entries`);
    return responseBlocks.flatMap(b => {
      const data = tag(b, 'calendar-data')
      return data ? parseEvents(data.replace(/^<!\[CDATA\[|\]\]>$/g, ''), url) : []
    })
  }))
  const events = [...new Map(results.flat().map(e => [e.id, e])).values()];
  console.info(`[iCloud] Parsed ${events.length} events across ${calendars.length} calendars`);
  return events
}
