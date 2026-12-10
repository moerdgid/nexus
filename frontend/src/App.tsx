import './App.css'
import { useEffect, useState } from 'react'
import { Sun, Moon, ArrowUpRight, SlidersHorizontal, LogOut, Bookmark } from 'lucide-react'
import LinkCategory from './components/LinkCategory.tsx'
import Sidebar from './components/Sidebar.tsx'
import Login from './components/Login.tsx'
import BookmarkManager from './components/BookmarkManager.tsx'
import HouseholdTools from './components/HouseholdTools.tsx'
import HouseholdBoard from './components/HouseholdBoard.tsx'
import HouseholdInvitations, {usePendingInvitations} from './components/HouseholdInvitations.tsx'
import {HouseholdSettings,useHouseholds} from './components/HouseholdWorkspace.tsx'
import HouseholdCalendar from './components/HouseholdCalendar.tsx'
import HouseholdDashboard from './components/HouseholdDashboard.tsx'
import type { BookmarkCategory } from './types/bookmarks.ts'

type UserProfile = { id: string; email: string; displayName: string | null; isAdministrator: boolean; theme: 'light' | 'dark' }

// Approximate Grand Rapids daylight hours, deliberately switching to dark
// before sunset and back to light after sunrise. No location/API required.
function scheduledTheme(date: Date): 'light' | 'dark' {
  const start = new Date(date.getFullYear(), 0, 0)
  const day = Math.floor((date.getTime() - start.getTime()) / 86400000)
  const winter = Math.cos((2 * Math.PI * (day - 355)) / 365.25)
  const lightAt = 7.625 + 0.875 * winter  // 6:45 AM summer, 8:30 AM winter
  const darkAt = 18.375 - 2.125 * winter // 8:30 PM summer, 4:15 PM winter
  const hour = date.getHours() + date.getMinutes() / 60
  return hour >= lightAt && hour < darkAt ? 'light' : 'dark'
}

function App() {
  const [theme, setTheme] = useState<'light' | 'dark'>('light')
    const routes: Record<string, string> = { '/': 'Home', '/quicklinks': 'Quicklinks', '/calendar': 'Calendar', '/home-display': 'Calendar', '/tasks': 'To-do List', '/meals': 'Meals', '/projects': 'Projects', '/services': 'Services', '/fulcrum': 'Fulcrum', '/bookmarks': 'Bookmarks', '/household': 'Household', '/household-invite': 'Household' }
  const paths: Record<string, string> = { ...Object.fromEntries(Object.entries(routes).map(([path, name]) => [name, path])), 'Calendar': '/calendar' }
  const [activePage, setActivePage] = useState(() => routes[window.location.pathname.replace(/\/$/, '') || '/'] || 'Home')
  const navigate = (page: string) => {
    window.history.pushState({}, '', (paths[page] || '/'))
    setActivePage(page)
  }
  useEffect(() => {
    const onPop = () => {
      setActivePage(routes[window.location.pathname.replace(/\/$/, '') || '/'] || 'Home')
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])
  const [user, setUser] = useState<UserProfile | null>(null)
  const household = useHouseholds(user?.id ?? null)
  const pending = usePendingInvitations(!!user)
  const [authLoading, setAuthLoading] = useState(true)
  const [bookmarkCategories, setBookmarkCategories] = useState<BookmarkCategory[]>([])
  const [bookmarkError, setBookmarkError] = useState('')

  // Only fullscreen Calendar follows estimated daylight. All other pages
  // retain the user's saved theme, including after a browser refresh.
  const [homeFullscreen, setHomeFullscreen] = useState(false)
  const [daylightTheme, setDaylightTheme] = useState<'light' | 'dark'>(() => scheduledTheme(new Date()))
  useEffect(() => {
    let timer: number | undefined
    const sync = () => {
      const active = !!document.fullscreenElement && activePage === 'Calendar'
      setHomeFullscreen(active)
      if (timer !== undefined) window.clearInterval(timer)
      if (active) {
        setDaylightTheme(scheduledTheme(new Date()))
        timer = window.setInterval(() => setDaylightTheme(scheduledTheme(new Date())), 60_000)
      }
    }
    sync()
    document.addEventListener('fullscreenchange', sync)
    return () => {
      if (timer !== undefined) window.clearInterval(timer)
      document.removeEventListener('fullscreenchange', sync)
    }
  }, [activePage])
  const toggleTheme = () => {
    if (!user) return
    const next = theme === 'dark' ? 'light' : 'dark'
    setTheme(next)
    void fetch('/api/me/preferences', {method:'PUT',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({theme:next})}).then(response=>{if(!response.ok)throw new Error('Unable to save theme')}).catch(()=>setTheme(theme))
  }
  const effectiveTheme = homeFullscreen ? daylightTheme : theme

  async function refreshUser() {
    const response = await fetch('/api/me', { credentials: 'include' })
    if (!response.ok) { setUser(null); throw new Error('Unable to load profile') }
    const profile: UserProfile = await response.json()
    setTheme(profile.theme)
    setUser(profile)
  }

  async function loadBookmarks() {
    const response = await fetch('/api/links', { credentials: 'include' })
    if (!response.ok) throw new Error('Unable to load bookmarks')
    const data: BookmarkCategory[] = await response.json()
    setBookmarkCategories(data)
    setBookmarkError('')
  }

  async function logout() {
    const response = await fetch('/api/auth/sign-out', { method: 'POST', credentials: 'include' })
    if (!response.ok) throw new Error('Unable to sign out')
    setUser(null)
    setTheme('light')
    setBookmarkCategories([])
  }

  useEffect(() => {
    refreshUser().catch(() => setUser(null)).finally(() => setAuthLoading(false))
  }, [])

  useEffect(() => {
    if (user) loadBookmarks().catch(() => setBookmarkError('Unable to load bookmarks. Please refresh.'))
    else { setBookmarkCategories([]); setBookmarkError('') }
  }, [user?.id])

  if (authLoading) return <div data-theme={effectiveTheme} className="app loading-screen"><span className="eyebrow">Nexus</span><div className="loading-pulse" />Loading your bookmarks</div>
  if (!user) return <div data-theme={effectiveTheme} className="app"><Login onLogin={refreshUser} theme={theme} /></div>

  const linkCount = bookmarkCategories.reduce((total, category) => total + category.links.length, 0)
  const isManaging = activePage === 'Bookmarks'
  const isQuicklinks = activePage === 'Quicklinks'
  const pageTitle = isManaging ? 'Manage bookmarks' : isQuicklinks ? 'Quicklinks' : activePage === 'Home' ? 'Nexus' : activePage
  const pageDescription = isManaging
    ? 'Add, edit, and organize your links.'
    : isQuicklinks
      ? 'Your saved links, all in one place.'
      : activePage === 'Home'
      ? 'Your household at a glance.'
      : 'This section is still in progress.'

  return (
    <div data-theme={effectiveTheme} className="app">
      <div className="app-frame">
        <header className="site-header">
          <button className="logo-button" onClick={() => navigate('Home')} aria-label="Go to Home">
            <img src={theme === 'dark' ? '/nexus-header-dark.svg' : '/nexus-header-light.svg'} alt="Nexus" className="header-logo" />
          </button>
          <span className="header-identity"></span>
          <div className="header-actions">
            <span className="header-user">{user.displayName || user.email}</span>
            <button className="icon-button" onClick={toggleTheme} aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`} title="Toggle appearance">
              {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
            </button>
            <button onClick={() => logout().catch(console.error)} className="icon-button" title="Sign out" aria-label="Sign out"><LogOut size={18} /></button>
          </div>
        </header>
        <div className="app-body">
          <Sidebar activePage={activePage} onPageChange={navigate} invitationCount={pending.invitations.length} />
          <main className="main-content">
            <HouseholdInvitations invitations={pending.invitations} refresh={pending.refresh} onAccepted={household.refresh} />
            {!['Calendar', 'To-do List', 'Meals', 'Household', 'Home'].includes(activePage) && <section className="hero" aria-labelledby="page-title">
              <div className="hero-copy">
                <div className="eyebrow">YOUR WORKSPACE</div>
                <h1 id="page-title">{pageTitle}</h1>
                <p>{pageDescription}</p>
                <div className="hero-actions">
                  <button className="primary-action" onClick={() => navigate(isManaging ? 'Quicklinks' : 'Bookmarks')}>
                    <SlidersHorizontal size={16} />{isManaging ? 'Back to quicklinks' : 'Manage bookmarks'}<ArrowUpRight size={15} />
                  </button>
                </div>
              </div>
              <div className="hero-summary" aria-label="Bookmark summary">
                <span className="summary-label">AT A GLANCE</span>
                <div className="summary-stat"><strong>{bookmarkCategories.length}</strong><span>{bookmarkCategories.length === 1 ? 'Category' : 'Categories'}</span></div>
                <div className="summary-stat"><strong>{linkCount}</strong><span>{linkCount === 1 ? 'Saved link' : 'Saved links'}</span></div>
              </div>
            </section>}
            {!['Calendar', 'To-do List', 'Meals', 'Household', 'Home'].includes(activePage) && <div className="section-bar">
              <div className="section-bar-title"><span>{isManaging ? 'Edit your bookmarks' : isQuicklinks ? 'Saved bookmarks' : activePage}</span></div>
              <span className="section-meta">{bookmarkCategories.length} categories <span className="meta-separator">·</span> {linkCount} links</span>
            </div>}
            {activePage === 'Calendar' ? <HouseholdCalendar key={user?.id || "signed-out"} theme={effectiveTheme} householdId={household.selectedId} householdName={household.households.find(h=>h.id===household.selectedId)?.name} userName={user?.displayName || user?.email || "My calendar"} /> : activePage === 'To-do List' ? (household.selectedId ? <HouseholdBoard householdId={household.selectedId} /> : <section className="empty-state"><h2>Create a household to use shared tasks</h2><button onClick={()=>navigate('Household')}>Set up household</button></section>) : activePage === 'Meals' ? <HouseholdTools mode="meals" /> : activePage === 'Household' ? <HouseholdSettings households={household.households} selectedId={household.selectedId} select={household.select} refresh={household.refresh}/> : isManaging ? <BookmarkManager categories={bookmarkCategories} onChanged={loadBookmarks} /> : activePage === 'Home' ? <HouseholdDashboard key={user.id} householdId={household.selectedId} userId={user.id} userName={user.displayName || user.email} onNavigate={navigate} /> : isQuicklinks ? <>
              {bookmarkError && <p className="inline-error" role="alert">{bookmarkError}</p>}
              {bookmarkCategories.length ? <div className="category-grid">{bookmarkCategories.map((category, index) => <LinkCategory key={category.id} title={category.name} links={category.links} index={index + 1} />)}</div> : <div className="empty-state"><Bookmark size={34} strokeWidth={1.5} /><h2>Start your collection</h2><p>Build your directory by adding a category and a few favorite links.</p><button className="text-action" onClick={() => navigate('Bookmarks')}>Create your first category <ArrowUpRight size={16} /></button></div>}
            </> : <div className="empty-state"><Bookmark size={34} strokeWidth={1.5} /><h2>Coming soon</h2><p>This part of Nexus is reserved for a future update. Your bookmarks are waiting on Home.</p><button className="text-action" onClick={() => navigate('Quicklinks')}>Back to Quicklinks <ArrowUpRight size={16} /></button></div>}
            <footer className="site-footer"><span></span><span>Nexus</span></footer>
          </main>
        </div>
      </div>
    </div>
  )
}
export default App
