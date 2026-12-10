import type { CSSProperties } from "react";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Expand,
  Shrink,
  Settings2,
  RefreshCw,
  CalendarDays,
  Clock3,
  X,
} from "lucide-react";
import "./HomeDisplay.css";

type Owner = "gideon" | "maggie";
type Event = {
  id: string;
  title: string;
  start: string;
  end: string;
  allDay: boolean;
  calendarId: string;
  owner: Owner;
  shared?: boolean;
};
type CalendarInfo = { id: string; name: string; owner: Owner };
type Connection = { connected: boolean; email?: string | null };
const pad = (n: number) => String(n).padStart(2, "0");
const key = (d: Date) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const dateFor = (e: Event) =>
  e.allDay ? e.start.slice(0, 10) : key(new Date(e.start));
const eventTime = (e: Event) =>
  e.allDay
    ? "All day"
    : new Date(e.start).toLocaleTimeString("en-US", {
        hour: "numeric",
        minute: "2-digit",
      });
const daysOfWeek = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];
const ownerName = (o: Owner) => (o === "gideon" ? "Gideon" : "Maggie");
const todayKey = () => key(new Date());
const addDays = (d: Date, n: number) =>
  new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const START_HOUR = 6;
const END_HOUR = 23;
const TOTAL_MINUTES = (END_HOUR - START_HOUR) * 60;
const timeMinutes = (d: Date) => d.getHours() * 60 + d.getMinutes();
// Merge identical entries from the two owners, while retaining separate events at different times.
function mergeSharedEvents(events: Event[]): Event[] {
  const merged = new Map<string, Event>();
  for (const event of events) {
    const normalizedTitle = event.title
      .trim()
      .replace(/\s+/g, " ")
      .toLocaleLowerCase();
    const start = event.allDay
      ? event.start.slice(0, 10)
      : String(new Date(event.start).getTime());
    const end = event.allDay
      ? event.end.slice(0, 10)
      : String(new Date(event.end).getTime());
    const identity = JSON.stringify([
      normalizedTitle,
      start,
      end,
      event.allDay,
    ]);
    const existing = merged.get(identity);
    if (!existing) {
      merged.set(identity, { ...event });
      continue;
    }
    if (existing.owner !== event.owner) existing.shared = true;
    // Repeated items within one owner's calendars are also visually collapsed.
  }
  return [...merged.values()];
}

// Place overlapping events in lanes. Prefer Gideon on the left and Maggie
// on the right, but let isolated events use the full width.
function eventPlacement(event: Event, dayEvents: Event[]) {
  const windowStart = START_HOUR * 60;
  const windowEnd = END_HOUR * 60;
  const intervals = dayEvents
    .map((e) => {
      const start = timeMinutes(new Date(e.start));
      const end = Math.max(start + 15, timeMinutes(new Date(e.end)));
      return {
        event: e,
        start: Math.max(windowStart, start),
        end: Math.min(windowEnd, end),
      };
    })
    .filter((e) => e.end > e.start);
  const target = intervals.find((i) => i.event === event);
  if (!target) return null;
  const overlaps = (a: typeof target, b: typeof target) =>
    a.start < b.end && b.start < a.end;
  const groups: (typeof intervals)[] = [];
  const ordered = [...intervals].sort(
    (a, b) =>
      a.start - b.start ||
      b.end - a.end ||
      a.event.id.localeCompare(b.event.id),
  );
  let group: typeof intervals = [];
  let groupEnd = -1;
  for (const item of ordered) {
    if (group.length && item.start >= groupEnd) {
      groups.push(group);
      group = [];
      groupEnd = -1;
    }
    group.push(item);
    groupEnd = Math.max(groupEnd, item.end);
  }
  if (group.length) groups.push(group);
  const containing = groups.find((g) => g.some((i) => i.event === event))!;
  const laneById = new Map<Event, number>();
  const laneEnds: number[] = [];
  // If the two owners overlap, reserve a consistent side for each. Shared
  // events instead follow chronological order relative to their conflicts.
  const hasCrossOwnerOverlap = containing.some(
    (a) =>
      !a.event.shared &&
      containing.some(
        (b) =>
          !b.event.shared && a.event.owner !== b.event.owner && overlaps(a, b),
      ),
  );
  const orderedGroup = [...containing].sort(
    (a, b) =>
      a.start - b.start ||
      (a.event.shared === b.event.shared ? 0 : a.event.shared ? -1 : 1) ||
      (a.event.owner === "gideon" ? 0 : 1) -
        (b.event.owner === "gideon" ? 0 : 1) ||
      a.event.id.localeCompare(b.event.id),
  );
  for (const item of orderedGroup) {
    const free = (lane: number) =>
      laneEnds[lane] === undefined || laneEnds[lane] <= item.start;
    let lane: number;
    if (hasCrossOwnerOverlap && !item.event.shared) {
      const preferred = item.event.owner === "gideon" ? 0 : 1;
      lane = free(preferred) ? preferred : -1;
    } else lane = -1;
    if (lane < 0) {
      lane = laneEnds.findIndex((_, i) => free(i));
      if (lane < 0) lane = laneEnds.length;
    }
    laneEnds[lane] = item.end;
    laneById.set(item.event, lane);
  }
  const lane = laneById.get(event)!;
  const count = laneEnds.length;
  // Grow an event into adjacent free lanes when nothing overlaps it there.
  // This lets a solo appointment fill the day even in a busy overlap group.
  let span = 1;
  for (let next = lane + 1; next < count; next++) {
    const blocked = containing.some(
      (i) =>
        i.event !== event &&
        laneById.get(i.event) === next &&
        overlaps(i, target),
    );
    if (blocked) break;
    span++;
  }
  return {
    top: `${((target.start - windowStart) / TOTAL_MINUTES) * 100}%`,
    height: `${((target.end - target.start) / TOTAL_MINUTES) * 100}%`,
    left: `calc(${lane} * (100% / ${count}) + 2px)`,
    width: `calc(${span} * (100% / ${count}) - 4px)`,
    zIndex: 2,
  };
}
const eventOwnerLabel = (event: Event) =>
  event.shared ? "Gideon & Maggie" : ownerName(event.owner);
const eventClass = (event: Event) => (event.shared ? "shared" : event.owner);

export default function HomeDisplay({ theme, mode = "household", personalOwner = "gideon", personalName = "Gideon" }: {
  theme: "light" | "dark";
  mode?: "personal" | "household";
  personalOwner?: Owner;
  personalName?: string;
}) {
  const personal = mode === "personal";
  const otherOwner: Owner = personalOwner === "gideon" ? "maggie" : "gideon";
  const [now, setNow] = useState(new Date());
  const [cursor, setCursor] = useState(new Date());
  const [selected, setSelected] = useState(todayKey);
  const [followToday, setFollowToday] = useState(true);
  const [view, setView] = useState<"month" | "week">(() =>
    localStorage.getItem(personal ? "nexus-calendar-view" : "nexus-home-view") === "month" ? "month" : "week",
  );
  const [owners, setOwners] = useState<Owner[]>(["gideon", "maggie"]);
  const [hidden, setHidden] = useState<string[]>([]);
  const [events, setEvents] = useState<Event[]>([]);
  const [calendars, setCalendars] = useState<CalendarInfo[]>([]);
  const [connections, setConnections] = useState<Record<Owner, Connection>>({
    gideon: { connected: false },
    maggie: { connected: false },
  });
  const [settings, setSettings] = useState(false);
  const [detail, setDetail] = useState<Event | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [loading, setLoading] = useState(false);
  const [lastSync, setLastSync] = useState<Date | null>(null);
  const [fullscreen, setFullscreen] = useState(!!document.fullscreenElement);
  const [revision, setRevision] = useState(0);
  // The clock and remaining-events agenda only need minute-level updates.
  useEffect(() => {
    let clockTimer: number | undefined;
    const tick = () => {
      setNow(new Date());
      const delay = 60_000 - (Date.now() % 60_000) + 50;
      clockTimer = window.setTimeout(tick, delay);
    };
    tick();
    return () => {
      if (clockTimer !== undefined) window.clearTimeout(clockTimer);
    };
  }, []);
  useEffect(() => {
    const refreshId = window.setInterval(
      () => setRevision((x) => x + 1),
      15 * 60 * 1000,
    );
    const refreshOnReturn = () => {
      if (!document.hidden) {
        setNow(new Date());
        setRevision((x) => x + 1);
      }
    };
    const refreshOnline = () => {
      setNow(new Date());
      setRevision((x) => x + 1);
    };
    const sync = () => setFullscreen(!!document.fullscreenElement);
    document.addEventListener("visibilitychange", refreshOnReturn);
    window.addEventListener("online", refreshOnline);
    document.addEventListener("fullscreenchange", sync);
    return () => {
      clearInterval(refreshId);
      document.removeEventListener("visibilitychange", refreshOnReturn);
      window.removeEventListener("online", refreshOnline);
      document.removeEventListener("fullscreenchange", sync);
    };
  }, []);
  useEffect(() => {
    localStorage.setItem(personal ? "nexus-calendar-view" : "nexus-home-view", view);
  }, [view]);
  useEffect(() => {
    try {
      setHidden(JSON.parse(localStorage.getItem(personal ? "nexus-calendar-hidden" : "nexus-home-hidden") || "[]"));
    } catch {
      setHidden([]);
    }
  }, []);
  const range = useMemo(() => {
    const start = new Date(cursor.getFullYear(), cursor.getMonth(), -6);
    const end = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 15);
    return { from: start.toISOString(), to: end.toISOString() };
  }, [cursor.getFullYear(), cursor.getMonth()]);
  const refresh = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      try {
        const response = await fetch(
          `${personal ? "/api/calendar/events" : "/api/home-calendar/events"}?from=${encodeURIComponent(range.from)}&to=${encodeURIComponent(range.to)}`,
          { credentials: "include", signal },
        );
        if (!response.ok) throw new Error("Unable to load calendars");
        const data = (await response.json()) as {
          events: (Event & { calendar?: string })[];
          calendars: CalendarInfo[];
          errors?: Owner[];
          connected?: Record<Owner, boolean>;
        };
        if (signal?.aborted) return;
        setEvents(personal ? data.events.map(e => ({ ...e, owner: personalOwner })) : data.events);
        setCalendars(personal ? data.calendars.map(c => ({ ...c, owner: personalOwner })) : data.calendars);
        setConnections((prev) => ({
          gideon: { ...prev.gideon, connected: data.connected?.gideon ?? prev.gideon.connected },
          maggie: { ...prev.maggie, connected: data.connected?.maggie ?? prev.maggie.connected },
        }));
        setStatus(
          (data.errors?.length ?? 0)
            ? `Could not refresh ${(data.errors || []).map(ownerName).join(" and ")}'s calendar.`
            : "",
        );
        setLastSync(new Date());
      } catch (e) {
        if (!signal?.aborted)
          setStatus(e instanceof Error ? e.message : "Calendar sync failed");
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [range.from, range.to, personal, personalOwner],
  );
  useEffect(() => {
    const controller = new AbortController();
    void refresh(controller.signal);
    return () => controller.abort();
  }, [refresh, revision]);
  useEffect(() => {
    if (!settings) return;
    Promise.all(
      (["gideon", "maggie"] as Owner[]).map(async (owner) => {
        const response = await fetch(
          owner === personalOwner
            ? "/api/calendar/connection"
            : "/api/home-calendar/connection",
          { credentials: "include" },
        );
        return [
          owner,
          response.ok ? await response.json() : { connected: false },
        ] as const;
      }),
    )
      .then((items) =>
        setConnections(Object.fromEntries(items) as Record<Owner, Connection>),
      )
      .catch(() => {});
  }, [settings, revision, personalOwner]);
  const toggleOwner = (owner: Owner) =>
    setOwners((old) =>
      old.includes(owner) ? old.filter((x) => x !== owner) : [...old, owner],
    );
  const toggleCalendar = (id: string) =>
    setHidden((old) => {
      const next = old.includes(id)
        ? old.filter((x) => x !== id)
        : [...old, id];
      localStorage.setItem(personal ? "nexus-calendar-hidden" : "nexus-home-hidden", JSON.stringify(next));
      return next;
    });
  const visible = useMemo(
    () =>
      mergeSharedEvents(
        events.filter(
          (e) => (personal || owners.includes(e.owner)) && !hidden.includes(e.calendarId),
        ),
      ).sort(
        (a, b) =>
          Number(b.allDay) - Number(a.allDay) || a.start.localeCompare(b.start),
      ),
    [events, owners, hidden, personal],
  );
  const byDay = useMemo(() => {
    const result = new Map<string, Event[]>();
    for (const event of visible) {
      const k = dateFor(event);
      result.set(k, [...(result.get(k) || []), event]);
    }
    return result;
  }, [visible]);
  // Keep an unattended display on the current day after midnight.
  useEffect(() => {
    if (followToday && selected !== key(now)) {
      setSelected(key(now));
      setCursor(now);
    }
  }, [followToday, now, selected]);
  const selectedDate = new Date(`${selected}T12:00:00`);
  const isTodaySelected = selected === key(now);
  const selectedEvents = (byDay.get(selected) || []).filter((event) => {
    if (!isTodaySelected || event.allDay) return true;
    const end = new Date(event.end).getTime();
    return Number.isFinite(end) && end > now.getTime();
  });
  const eventInProgress = (event: Event) =>
    !event.allDay &&
    new Date(event.start).getTime() <= now.getTime() &&
    new Date(event.end).getTime() > now.getTime();
  const monthStart = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
  const gridStart = addDays(monthStart, -monthStart.getDay());
  const weekStart = addDays(selectedDate, -selectedDate.getDay());
  const days = Array.from({ length: view === "month" ? 42 : 7 }, (_, i) =>
    addDays(view === "month" ? gridStart : weekStart, i),
  );
  const monthTitle = cursor.toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
  });
  const change = (dir: number) => {
    if (view === "month")
      setCursor((d) => new Date(d.getFullYear(), d.getMonth() + dir, 1));
    else {
      const next = addDays(selectedDate, 7 * dir);
      setFollowToday(false);
      setSelected(key(next));
      setCursor(next);
    }
  };
  const jumpToday = () => {
    const d = new Date();
    setCursor(d);
    setSelected(key(d));
    setFollowToday(true);
  };
  const setDay = (d: Date) => {
    setFollowToday(key(d) === todayKey());
    setSelected(key(d));
    setCursor(d);
  };
  const enterFullscreen = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.querySelector(".home-display")?.requestFullscreen();
    } catch {
      setStatus("Fullscreen was blocked by the browser. Try F11.");
    }
  };
  const saveMaggie = async () => {
    setBusy(true);
    setStatus("");
    try {
      const response = await fetch(personal ? "/api/calendar/connection" : "/api/home-calendar/connection", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const body = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(body.error || "Could not connect");
      setEmail("");
      setPassword("");
      setRevision((x) => x + 1);
    } catch (e) {
      setStatus(e instanceof Error ? e.message : "Could not connect");
    } finally {
      setBusy(false);
    }
  };
  const disconnectMaggie = async () => {
    if (
      !window.confirm(
        "Disconnect second calendar’s iCloud calendar from this Nexus account?",
      )
    )
      return;
    setBusy(true);
    try {
      const r = await fetch("/api/home-calendar/connection", {
        method: "DELETE",
        credentials: "include",
      });
      if (!r.ok) throw new Error("Disconnect failed");
      setRevision((x) => x + 1);
    } catch (e) {
      setStatus(String(e));
    } finally {
      setBusy(false);
    }
  };
  const timeLabel = now.toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
  });
  return (
    <div className="home-display" data-theme={theme}>
      <header className="hd-header">
        <div className="hd-brand">
          <span className="hd-kicker">{personal ? "NEXUS / CALENDAR" : "NEXUS / AT HOME"}</span>
          <h1>
            {personal ? "Your calendar" : "Our calendar"}<span className="hd-accent">.</span>
          </h1>
          <p>
            {now.toLocaleDateString("en-US", {
              weekday: "long",
              month: "long",
              day: "numeric",
              year: "numeric",
            })}
          </p>
        </div>
        <div className="hd-header-actions">
          <div className="hd-clock">
            <strong>{timeLabel}</strong>
            <small>
              {lastSync
                ? `Updated ${lastSync.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}`
                : "Connecting…"}
            </small>
          </div>
          <button
            onClick={() => void refresh()}
            title="Refresh calendars"
            aria-label="Refresh calendars"
          >
            <RefreshCw size={19} className={loading ? "hd-spin" : ""} />
          </button>
          <button
            onClick={() => setSettings(!settings)}
            title="Calendar settings"
            aria-label="Calendar settings"
          >
            <Settings2 size={19} />
          </button>

          <button
            onClick={() => void enterFullscreen()}
            title={fullscreen ? "Exit fullscreen" : "Fullscreen"}
            aria-label="Toggle fullscreen"
          >
            {fullscreen ? <Shrink size={19} /> : <Expand size={19} />}
          </button>
        </div>
      </header>
      {status && (
        <div className="hd-error" role="alert">
          {status}
        </div>
      )}
      <div className="hd-controls">
        <div className="hd-period">
          <button onClick={() => change(-1)} aria-label="Previous">
            <ChevronLeft />
          </button>
          <button className="hd-today" onClick={jumpToday}>
            Today
          </button>
          <button onClick={() => change(1)} aria-label="Next">
            <ChevronRight />
          </button>
          <h2>
            {view === "month"
              ? monthTitle
              : `Week of ${weekStart.toLocaleDateString("en-US", { month: "short", day: "numeric" })}`}
          </h2>
        </div>
        <div className="hd-options">
          {!personal && <div className="hd-people">
            {(["gideon", "maggie"] as Owner[]).map((owner) => (
              <button
                key={owner}
                className={`hd-person ${owner} ${owners.includes(owner) ? "on" : ""}`}
                onClick={() => toggleOwner(owner)}
                aria-pressed={owners.includes(owner)}
              >
                <span className="hd-person-dot" />
                {ownerName(owner)}
              </button>
            ))}
          </div>}
          <div className="hd-switch">
            <button
              className={view === "month" ? "active" : ""}
              onClick={() => setView("month")}
            >
              Month
            </button>
            <button
              className={view === "week" ? "active" : ""}
              onClick={() => setView("week")}
            >
              Week
            </button>
          </div>
        </div>
      </div>
      <div className="hd-layout">
        <section className="hd-calendar" aria-label="Household calendar">
          {view === "week" ? (
            <div className="hd-time-scroll">
              <div className="hd-time-grid">
                <div className="hd-time-heading">
                  <span className="hd-time-corner" />
                  {days.map((day) => (
                    <button
                      key={key(day)}
                      className={`hd-time-dayhead ${key(day) === selected ? "selected" : ""}`}
                      onClick={() => setDay(day)}
                    >
                      <span>{daysOfWeek[day.getDay()]}</span>
                      <strong>{day.getDate()}</strong>
                    </button>
                  ))}
                </div>
                <div className="hd-time-body">
                  <div className="hd-hour-labels">
                    {Array.from({ length: END_HOUR - START_HOUR }, (_, i) => (
                      <div key={i} className="hd-hour-label">
                        {(START_HOUR + i) % 12 || 12}{" "}
                        {START_HOUR + i < 12 ? "AM" : "PM"}
                      </div>
                    ))}
                  </div>
                  {days.map((day) => {
                    const dayKey = key(day);
                    const timed = (byDay.get(dayKey) || []).filter(
                      (event) => !event.allDay,
                    );
                    const allDay = (byDay.get(dayKey) || []).filter(
                      (event) => event.allDay,
                    );
                    return (
                      <div
                        key={dayKey}
                        className={`hd-time-column ${dayKey === todayKey() ? "is-today" : ""}`}
                        onClick={() => setDay(day)}
                      >
                        {allDay.length > 0 && (
                          <div className="hd-all-day-events">
                            {allDay.map((event) => (
                              <div
                                key={event.id}
                                className={`hd-all-day-event ${eventClass(event)}`}
                                title={event.title}
                                role="button" tabIndex={0}
                                onClick={(e) => { e.stopPropagation(); setDetail(event); }}
                                onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setDetail(event); } }}
                              >
                                {event.title}
                              </div>
                            ))}
                          </div>
                        )}
                        {timed.map((event) => {
                          const placement = eventPlacement(event, timed);
                          return (
                            placement && (
                              <div
                                key={event.id}
                                className={`hd-time-event ${eventClass(event)}`}
                                role="button" tabIndex={0}
                                onClick={(e) => { e.stopPropagation(); setDetail(event); }}
                                onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setDetail(event); } }}
                                style={{
                                  ...placement,
                                  ...(new Date(event.end).getTime() -
                                    new Date(event.start).getTime() <=
                                  45 * 60 * 1000
                                    ? { padding: "1px 3px", overflow: "hidden" }
                                    : {}),
                                }}
                                title={`${eventOwnerLabel(event)} · ${event.title} · ${eventTime(event)}`}
                              >
                                <strong
                                  style={
                                    new Date(event.end).getTime() -
                                      new Date(event.start).getTime() <=
                                    45 * 60 * 1000
                                      ? {
                                          display: "block",
                                          fontSize: "10px",
                                          lineHeight: "13px",
                                          overflow: "hidden",
                                          textOverflow: "ellipsis",
                                        }
                                      : undefined
                                  }
                                >
                                  {event.title}
                                </strong>
                                {new Date(event.end).getTime() -
                                  new Date(event.start).getTime() >
                                  45 * 60 * 1000 && (
                                  <span>{eventTime(event)}</span>
                                )}
                              </div>
                            )
                          );
                        })}
                        {dayKey === todayKey() &&
                          now.getHours() >= START_HOUR &&
                          now.getHours() < END_HOUR && (
                            <div
                              className="hd-now-line"
                              style={{
                                top: `${((timeMinutes(now) - START_HOUR * 60) / TOTAL_MINUTES) * 100}%`,
                              }}
                            />
                          )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          ) : (
            <>
              <div className="hd-weekdays">
                {daysOfWeek.map((day) => (
                  <span key={day}>{day}</span>
                ))}
              </div>
              <div className={`hd-days ${view}`}>
                {days.map((day) => {
                  const dayKey = key(day),
                    items = byDay.get(dayKey) || [];
                  return (
                    <button
                      key={dayKey}
                      onClick={() => setDay(day)}
                      className={`hd-day ${day.getMonth() !== cursor.getMonth() ? "outside" : ""} ${dayKey === todayKey() ? "today" : ""} ${dayKey === selected ? "selected" : ""}`}
                      aria-label={day.toDateString()}
                      aria-pressed={dayKey === selected}
                    >
                      <span className="hd-date">{day.getDate()}</span>
                      <div className="hd-event-list">
                        {items.slice(0,2)
                          .map((event) => (
                            <span
                              key={event.id}
                              className={`hd-event ${eventClass(event)}`}
                              title={`${eventOwnerLabel(event)} · ${event.title} · ${eventTime(event)}`}
                            >
                              <i />
                              {!event.allDay && <em>{eventTime(event)}</em>}
                              <span>{event.title}</span>
                            </span>
                          ))}
                        {items.length>2 && (
                          <small className="hd-more">
                            +{items.length-2} more
                          </small>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </section>
        <aside className="hd-agenda">
          <div className="hd-agenda-heading">
            <span className="hd-kicker">
              {isTodaySelected ? "REST OF TODAY" : "DAY AT A GLANCE"}
            </span>
            <h2>
              {selectedDate.toLocaleDateString("en-US", { weekday: "long" })}
            </h2>
            <p>
              {selectedDate.toLocaleDateString("en-US", {
                month: "long",
                day: "numeric",
              })}
            </p>
          </div>
          <div className={`hd-agenda-list ${selectedEvents.length > 12 ? "hd-agenda-dense" : selectedEvents.length > 7 ? "hd-agenda-compact" : ""}`} style={{"--hd-agenda-count": Math.max(1, selectedEvents.length)} as CSSProperties}>
            {selectedEvents.length ? (
              selectedEvents.map((event) => (
                <article
                  className={`hd-agenda-event ${eventClass(event)}`}
                  key={event.id}
                  role="button" tabIndex={0}
                  onClick={() => setDetail(event)}
                  onKeyDown={(e) => { if (e.key === "Enter") setDetail(event); }}
                >
                  <div className="hd-agenda-time">
                    <Clock3 size={13} />
                    {eventInProgress(event)
                      ? `In progress · ${eventTime(event)}`
                      : eventTime(event)}
                  </div>
                  <h3>{event.title}</h3>
                </article>
              ))
            ) : (
              <div className="hd-empty">
                <CalendarDays size={28} />
                <p>
                  {isTodaySelected
                    ? "All caught up for today."
                    : "Nothing on the calendar."}
                </p>
                <small>
                  {isTodaySelected
                    ? "No more scheduled events."
                    : "Enjoy the breathing room."}
                </small>
              </div>
            )}
          </div>
          <div className="hd-agenda-bottom">
            <span className={`hd-person-dot ${personal ? personalOwner : "gideon"}`} /> {personal ? personalName : ownerName(personalOwner)}
            {!personal && <><span className={`hd-person-dot ${otherOwner}`} /> {ownerName(otherOwner)}</>}
          </div>
        </aside>
      </div>
      {detail && <div className="hd-detail-backdrop" onClick={() => setDetail(null)}>
        <section className={`hd-detail ${eventClass(detail)}`} role="dialog" aria-modal="true" aria-label="Event details" onClick={e => e.stopPropagation()}>
          <button className="hd-detail-close" onClick={() => setDetail(null)} aria-label="Close event details"><X size={19}/></button>
          <span className="hd-kicker">{eventOwnerLabel(detail)}</span>
          <h2>{detail.title}</h2>
          <p>{detail.allDay ? "All day" : `${new Date(detail.start).toLocaleString('en-US', { weekday:'long', month:'long', day:'numeric', hour:'numeric', minute:'2-digit' })} – ${new Date(detail.end).toLocaleTimeString('en-US', {hour:'numeric', minute:'2-digit'})}`}</p>
          <small>Read-only calendar event</small>
        </section>
      </div>}
      {settings && (
        <div className="hd-settings">
          <div className="hd-settings-top">
            <h2>Display settings</h2>
            <button
              onClick={() => setSettings(false)}
              aria-label="Close settings"
            >
              Close
            </button>
          </div>
          <p>
            {personal ? "Your personal iCloud calendars are read-only." : "This display uses your iCloud connection and any second calendar connected to your account. Both are read-only."}
          </p>
          <div className="hd-connection">
            <strong>{personalName}</strong>
            <span>
              {connections[personalOwner].connected
                ? `Connected · ${connections[personalOwner].email || "iCloud"}`
                : "Not connected · Set up under Calendar"}
            </span>
          </div>
          {!personal && <div className="hd-connection">
            <strong>{ownerName(otherOwner)}</strong>
            <span>
              {connections[otherOwner].connected
                ? `Connected · ${connections[otherOwner].email || "iCloud"}`
                : "Not connected"}
            </span>
          </div>}
          {!personal && (!connections[otherOwner].connected ? (
            <div className="hd-connect-form">
              <label>
                Apple Account email
                <input
                  type="email"
                  autoComplete="username"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={`${ownerName(otherOwner)}’s Apple Account`}
                />
              </label>
              <label>
                App-specific password
                <input
                  type="password"
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="App-specific password"
                />
              </label>
              <button
                disabled={busy || !email || !password}
                onClick={() => void saveMaggie()}
              >
                {busy ? "Connecting…" : "Connect second calendar"}
              </button>
            </div>
          ) : (
            <button
              className="hd-disconnect"
              disabled={busy}
              onClick={() => void disconnectMaggie()}
            >
              Disconnect second calendar
            </button>
          ))}
          {personal && !connections[personalOwner].connected && <div className="hd-connect-form">
            <label>Apple Account email<input type="email" autoComplete="username" value={email} onChange={e => setEmail(e.target.value)} /></label>
            <label>App-specific password<input type="password" autoComplete="new-password" value={password} onChange={e => setPassword(e.target.value)} /></label>
            <button disabled={busy || !email || !password} onClick={() => void saveMaggie()}>{busy ? "Connecting…" : "Connect my iCloud"}</button>
          </div>}
          <h3>Individual calendars</h3>
          {calendars.length ? (
            calendars.map((calendar) => (
              <label key={calendar.id} className="hd-calendar-filter">
                <input
                  type="checkbox"
                  checked={!hidden.includes(calendar.id)}
                  onChange={() => toggleCalendar(calendar.id)}
                />
                <span className={`hd-person-dot ${calendar.owner}`} />
                {personal ? personalName : ownerName(calendar.owner)} · {calendar.name}
              </label>
            ))
          ) : (
            <p>No calendars connected yet.</p>
          )}
          <p className="hd-settings-note">
            Calendars refresh every 15 minutes and when the screen becomes
            active or reconnects. Keep this device signed in only if you trust
            everyone who can access it. Fullscreen hides the Nexus navigation,
            not your browser's security controls.
          </p>
        </div>
      )}
    </div>
  );
}
