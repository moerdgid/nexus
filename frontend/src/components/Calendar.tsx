import HouseholdCalendar from './HouseholdCalendar'

type Props = {
  theme: 'dark' | 'light'
  householdId: string
  userName: string
}

export default function Calendar({ theme, householdId, userName }: Props) {
  return (
    <HouseholdCalendar
      theme={theme}
      householdId={householdId}
      userName={userName}
    />
  )
}