import HomeDisplay from './HomeDisplay'

// Both calendar screens share the same layout and event positioning.
// The personal calendar uses the authenticated user’s iCloud connection only.
export default function Calendar({ theme }: { theme: 'light' | 'dark' }) {
  return <HomeDisplay theme={theme} mode="personal" />
}
