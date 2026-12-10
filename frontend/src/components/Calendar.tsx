import HouseholdCalendar from './HouseholdCalendar'

export default function Calendar({
  theme,
}: {
  theme: 'light' | 'dark'
}) {
  return <HouseholdCalendar theme={theme} />
}