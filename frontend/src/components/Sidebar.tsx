import { House, CalendarDays, ListTodo, UtensilsCrossed, Plug, Server, Users } from 'lucide-react'

const pages = [
  { name: 'Home', icon: House },
  { name: 'Calendar', icon: CalendarDays },
  { name: 'To-do List', icon: ListTodo },
  { name: 'Household', icon: Users },
  { name: 'Meals', icon: UtensilsCrossed },
  { name: 'Projects', icon: ListTodo },
  { name: 'Services', icon: Plug },
  { name: 'Fulcrum', icon: Server },
]

export default function Sidebar({ activePage, onPageChange, invitationCount = 0 }: { activePage: string; onPageChange: (page: string) => void; invitationCount?: number }) {
  return <nav className="sidebar" aria-label="Main navigation">
    <div className="sidebar-heading">Explore</div>
    <div className="sidebar-links">{pages.map(({ name, icon: Icon }) => <button key={name} className={activePage === name ? 'active' : ''} onClick={() => onPageChange(name)} aria-current={activePage === name ? 'page' : undefined}><Icon size={17} strokeWidth={1.7} /><span className="nav-label">{name}</span>{name==='Household'&&invitationCount>0&&<span className="invite-badge" aria-label={`${invitationCount} pending invitations`}>{invitationCount}</span>}</button>)}</div>
    <div className="sidebar-bottom">Nexus <span> / Fulcrum</span></div>
  </nav>
}
