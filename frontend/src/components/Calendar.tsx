import HomeDisplay from './HomeDisplay'

// Personal calendar data is scoped to the authenticated user's session.
export default function Calendar({ theme, displayName }: { theme: 'light' | 'dark'; displayName: string | null }) {
  const name = displayName?.trim() || 'User'
  // Match the household's established palette for its two members.
  const personalOwner = /^maggie(?:\s|$)/i.test(name) ? 'maggie' : 'gideon'
  return <HomeDisplay theme={theme} mode="personal" personalOwner={personalOwner} personalName={name} />
}
