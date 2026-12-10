import './App.css'
import { useEffect, useState } from 'react'
import { Sun, Moon, ArrowUpRight, SlidersHorizontal, LogOut, Bookmark } from 'lucide-react'
import LinkCategory from './components/LinkCategory.tsx'
import Sidebar from './components/Sidebar.tsx'
import Login from './components/Login.tsx'
import BookmarkManager from './components/BookmarkManager.tsx'
import Calendar from './components/Calendar.tsx'
import HomeDisplay from './components/HomeDisplay.tsx'
import type { BookmarkCategory } from './types/bookmarks.ts'

type UserProfile = { id: string; email: string; displayName: string | null; isAdministrator: boolean }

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
  const [theme, setTheme] = useState<'light' | 'dark'>(() => scheduledTheme(new Date()))
  const [manualTheme, setManualTheme] = useState<'light' | 'dark' | null>(null)
  const routes: Record<string, string> = { '/': 'Home', '/calendar': 'Calendar', '/home-display': 'Home Display', '/projects': 'Projects', '/services': 'Services', '/fulcrum': 'Fulcrum', '/bookmarks': 'Bookmarks' }
  const paths: Record<string, string> = Object.fromEntries(Object.entries(routes).map(([path, name]) => [name, path]))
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
  const [authLoading, setAuthLoading] = useState(true)
  const [bookmarkCategories, setBookmarkCategories] = useState<BookmarkCategory[]>([])
  const [bookmarkError, setBookmarkError] = useState('')

  // Schedule the next actual theme change rather than polling every 30 seconds.
  useEffect(() => {
    let timer: number | undefined
    const schedule = () => {
      if (timer !== undefined) window.clearTimeout(timer)
      const current = new Date()
      const automatic = scheduledTheme(current)
      const previous = localStorage.getItem('nexus-scheduled-theme')
      if (previous !== automatic) {
        localStorage.setItem('nexus-scheduled-theme', automatic)
        setManualTheme(null)
        setTheme(automatic)
      }
      // Find the next minute at which the estimated daylight state changes.
      // One calculation per transition, not repeated network calls or polling.
      const next = new Date(current)
      next.setSeconds(0, 0)
      next.setMinutes(next.getMinutes() + 1)
      while (scheduledTheme(next) === automatic) next.setMinutes(next.getMinutes() + 1)
      timer = window.setTimeout(schedule, Math.max(1000, next.getTime() - Date.now() + 250))
    }
    const onReturn = () => { if (!document.hidden) schedule() }
    schedule()
    document.addEventListener('visibilitychange', onReturn)
    window.addEventListener('focus', schedule)
    return () => {
      if (timer !== undefined) window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', onReturn)
      window.removeEventListener('focus', schedule)
    }
  }, [])
  useEffect(() => { localStorage.setItem('theme', theme) }, [theme])
  const toggleTheme = () => {
    const next = theme === 'dark' ? 'light' : 'dark'
    setManualTheme(next)
    setTheme(next)
  }


  async function refreshUser() {
    const response = await fetch('/api/me', { credentials: 'include' })
    if (!response.ok) { setUser(null); throw new Error('Unable to load profile') }
    const profile: UserProfile = await response.json()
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
    setBookmarkCategories([])
  }

  useEffect(() => {
    refreshUser().catch(() => setUser(null)).finally(() => setAuthLoading(false))
  }, [])

  useEffect(() => {
    if (user) loadBookmarks().catch(() => setBookmarkError('Unable to load bookmarks. Please refresh.'))
    else { setBookmarkCategories([]); setBookmarkError('') }
  }, [user?.id])

  if (authLoading) return <div data-theme={theme} className="app loading-screen"><span className="eyebrow">Nexus</span><div className="loading-pulse" />Loading your bookmarks</div>
  if (!user) return <div data-theme={theme} className="app"><Login onLogin={refreshUser} theme={theme} /></div>

  const linkCount = bookmarkCategories.reduce((total, category) => total + category.links.length, 0)
  const isManaging = activePage === 'Bookmarks'
  const pageTitle = isManaging ? 'Manage bookmarks' : activePage === 'Home' ? 'Nexus' : activePage
  const pageDescription = isManaging
    ? 'Add, edit, and organize your links.'
    : activePage === 'Home'
      ? 'A simple home for the sites and tools you use every day.'
      : 'This section is still in progress.'

  return (
    <div data-theme={theme} className="app">
      <div className="app-frame">
        <header className="site-header">
          <button className="logo-button" onClick={() => navigate('Home')} aria-label="Go to Home">
            <img src={theme === 'dark' ? '/nexus-header-dark.svg' : '/nexus-header-light.svg'} alt="Nexus" className="header-logo" />
          </button>
          <span className="header-identity">A Fulcrum project</span>
          <div className="header-actions">
            <span className="header-user">{user.displayName || user.email}</span>
            <button className="icon-button" onClick={toggleTheme} aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`} title={manualTheme ? "Manual theme until next sunrise/sunset" : "Toggle appearance (automatic sunrise/sunset)"}>
              {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
            </button>
            <button onClick={() => logout().catch(console.error)} className="icon-button" title="Sign out" aria-label="Sign out"><LogOut size={18} /></button>
          </div>
        </header>
        <div className="app-body">
          <Sidebar activePage={activePage} onPageChange={navigate} />
          <main className="main-content">
            {!['Calendar', 'Home Display'].includes(activePage) && <section className="hero" aria-labelledby="page-title">
              <div className="hero-copy">
                <div className="eyebrow">YOUR WORKSPACE</div>
                <h1 id="page-title">{pageTitle}</h1>
                <p>{pageDescription}</p>
                <div className="hero-actions">
                  <button className="primary-action" onClick={() => navigate(isManaging ? 'Home' : 'Bookmarks')}>
                    <SlidersHorizontal size={16} />{isManaging ? 'Return to dashboard' : 'Manage bookmarks'}<ArrowUpRight size={15} />
                  </button>
                </div>
              </div>
              <div className="hero-summary" aria-label="Bookmark summary">
                <span className="summary-label">AT A GLANCE</span>
                <div className="summary-stat"><strong>{bookmarkCategories.length}</strong><span>{bookmarkCategories.length === 1 ? 'Category' : 'Categories'}</span></div>
                <div className="summary-stat"><strong>{linkCount}</strong><span>{linkCount === 1 ? 'Saved link' : 'Saved links'}</span></div>
              </div>
            </section>}
            {!['Calendar', 'Home Display'].includes(activePage) && <div className="section-bar">
              <div className="section-bar-title"><span>{isManaging ? 'Edit your bookmarks' : activePage === 'Home' ? 'Saved bookmarks' : activePage}</span></div>
              <span className="section-meta">{bookmarkCategories.length} categories <span className="meta-separator">·</span> {linkCount} links</span>
            </div>}
            {activePage === 'Calendar' ? <Calendar theme={theme} displayName={user.displayName} /> : activePage === 'Home Display' ? <HomeDisplay theme={theme} /> : isManaging ? <BookmarkManager categories={bookmarkCategories} onChanged={loadBookmarks} /> : activePage === 'Home' ? <>
              {bookmarkError && <p className="inline-error" role="alert">{bookmarkError}</p>}
              {bookmarkCategories.length ? <div className="category-grid">{bookmarkCategories.map((category, index) => <LinkCategory key={category.id} title={category.name} links={category.links} index={index + 1} />)}</div> : <div className="empty-state"><Bookmark size={34} strokeWidth={1.5} /><h2>Start your collection</h2><p>Build your directory by adding a category and a few favorite links.</p><button className="text-action" onClick={() => navigate('Bookmarks')}>Create your first category <ArrowUpRight size={16} /></button></div>}
            </> : <div className="empty-state"><Bookmark size={34} strokeWidth={1.5} /><h2>Coming soon</h2><p>This part of Nexus is reserved for a future update. Your bookmarks are waiting on Home.</p><button className="text-action" onClick={() => navigate('Home')}>Back to Home <ArrowUpRight size={16} /></button></div>}
            <footer className="site-footer"><span>Nexus · A Fulcrum project</span><span>Made for the everyday</span></footer>
          </main>
        </div>
      </div>
    </div>
  )
}
export default App
