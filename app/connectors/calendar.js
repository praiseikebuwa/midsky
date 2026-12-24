const { randomUUID } = require("node:crypto");

function parseIcsDate(raw = "") {
  const s = String(raw).trim();
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/.exec(s);
  if (!m) {
    const parsed = Date.parse(s);
    return Number.isFinite(parsed) ? parsed : NaN;
  }
  const [, y, mo, d, h = "00", mi = "00", sec = "00", z] = m;
  const iso = `${y}-${mo}-${d}T${h}:${mi}:${sec}${z ? "Z" : ""}`;
  return Date.parse(iso);
}

function parseIcsEvents(icsText = "") {
  const unfolded = String(icsText || "").replace(/\r?\n[ \t]/g, "");
  const blocks = unfolded.split("BEGIN:VEVENT").slice(1);
  const events = [];
  for (const block of blocks) {
    const body = block.split("END:VEVENT")[0] || "";
    const lines = body.split(/\r?\n/);
    const ev = {};
    for (const line of lines) {
      const idx = line.indexOf(":");
      if (idx === -1) continue;
      const key = line.slice(0, idx).split(";")[0].toUpperCase();
      const val = line.slice(idx + 1).trim();
      if (key === "UID") ev.id = val;
      if (key === "SUMMARY") ev.title = val;
      if (key === "DTSTART") ev.startMs = parseIcsDate(val);
      if (key === "DTEND") ev.endMs = parseIcsDate(val);
    }
    if (Number.isFinite(ev.startMs) && Number.isFinite(ev.endMs)) {
      events.push({
        id: ev.id || randomUUID().slice(0, 8),
        title: ev.title || "Event",
        startMs: ev.startMs,
        endMs: ev.endMs,
      });
    }
  }
  return events;
}

class CalDavAdapter {
  constructor({ fetchImpl = fetch, baseUrl, getAuthHeader } = {}) {
    this.fetch = fetchImpl;
    this.baseUrl = String(baseUrl || "").replace(/\/$/, "");
    this.getAuthHeader = getAuthHeader;
  }

  async list() {
    if (!this.baseUrl) throw Error("CalDAV baseUrl is required.");
    const auth = await this.getAuthHeader?.();
    const res = await this.fetch(this.baseUrl, {
      method: "REPORT",
      headers: {
        ...(auth ? { Authorization: auth } : {}),
        Depth: "1",
        "Content-Type": "application/xml; charset=utf-8",
      },
      body: `<?xml version="1.0" encoding="utf-8" ?>
<C:calendar-query xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav">
  <D:prop><D:getetag/><C:calendar-data/></D:prop>
  <C:filter><C:comp-filter name="VCALENDAR"><C:comp-filter name="VEVENT"/></C:comp-filter></C:filter>
</C:calendar-query>`,
    });
    if (!res.ok) throw Error(`CalDAV REPORT failed (${res.status})`);
    const text = await res.text();
    return parseIcsEvents(text);
  }

  async create(ev) {
    const auth = await this.getAuthHeader?.();
    const fmt = (ms) =>
      new Date(ms)
        .toISOString()
        .replace(/[-:]/g, "")
        .replace(/\.\d+Z$/, "Z");
    const ics = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "BEGIN:VEVENT",
      `UID:${ev.id}`,
      `SUMMARY:${ev.title}`,
      `DTSTART:${fmt(ev.startMs)}`,
      `DTEND:${fmt(ev.endMs)}`,
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");
    const res = await this.fetch(
      `${this.baseUrl}/${encodeURIComponent(ev.id)}.ics`,
      {
        method: "PUT",
        headers: {
          ...(auth ? { Authorization: auth } : {}),
          "Content-Type": "text/calendar; charset=utf-8",
        },
        body: ics,
      },
    );
    if (!res.ok) throw Error(`CalDAV PUT failed (${res.status})`);
  }
}

class OAuthCalendarAdapter {
  constructor({ fetchImpl = fetch, provider = "google", getToken } = {}) {
    this.fetch = fetchImpl;
    this.provider = provider;
    this.getToken = getToken;
  }

  async list({ now = Date.now(), horizonMs = 7 * 24 * 60 * 60 * 1000 } = {}) {
    const token = await this.getToken?.();
    if (!token) throw Error("Calendar OAuth token missing.");
    const headers = { Authorization: `Bearer ${token}` };
    const startIso = new Date(now).toISOString();
    const endIso = new Date(now + horizonMs).toISOString();
    if (this.provider === "outlook") {
      const url = `https://graph.microsoft.com/v1.0/me/calendarView?startDateTime=${encodeURIComponent(startIso)}&endDateTime=${encodeURIComponent(endIso)}`;
      const res = await this.fetch(url, { headers });
      if (!res.ok) throw Error(`Outlook Calendar failed (${res.status})`);
      const data = await res.json();
      return (data.value || []).map((e) => ({
        id: e.id,
        title: e.subject || "Event",
        startMs: Date.parse(e.start?.dateTime || ""),
        endMs: Date.parse(e.end?.dateTime || ""),
      }));
    }
    const url = `https://www.googleapis.com/calendar/v3/calendars/primary/events?timeMin=${encodeURIComponent(startIso)}&timeMax=${encodeURIComponent(endIso)}&singleEvents=true`;
    const res = await this.fetch(url, { headers });
    if (!res.ok) throw Error(`Google Calendar failed (${res.status})`);
    const data = await res.json();
    return (data.items || []).map((e) => ({
      id: e.id,
      title: e.summary || "Event",
      startMs: Date.parse(e.start?.dateTime || e.start?.date || ""),
      endMs: Date.parse(e.end?.dateTime || e.end?.date || ""),
    }));
  }
}

class CalendarAssistant {
  constructor({ adapter = null } = {}) {
    this.adapter = adapter;
    this.events = [];
    this.draftInvitations = new Map();
  }

  searchMeetings(query = "") {
    const q = String(query || "")
      .trim()
      .toLowerCase();
    if (!q) return this.upcoming();
    return this.events.filter((e) => e.title.toLowerCase().includes(q));
  }

  summarizeUpcoming(options = {}) {
    const list = this.upcoming(options);
    if (!list.length) return "No upcoming meetings.";
    return `${list.length} upcoming meeting(s): ${list.map((e) => e.title).join(", ")}`;
  }

  prepareMeetingBrief(eventId, { relatedNotes = [] } = {}) {
    const ev = this.events.find((e) => e.id === eventId);
    if (!ev) throw Error(`Event ${eventId} not found.`);
    return {
      eventId: ev.id,
      title: ev.title,
      startMs: ev.startMs,
      endMs: ev.endMs,
      notes: relatedNotes,
      summary: `Brief for "${ev.title}" with ${relatedNotes.length} related note(s).`,
    };
  }

  draftInvitation({ title, attendees = [], startMs, endMs }) {
    if (
      !title ||
      !Number.isFinite(startMs) ||
      !Number.isFinite(endMs) ||
      endMs <= startMs
    )
      throw Error("Valid title, startMs, and endMs are required.");
    const draft = {
      id: randomUUID().slice(0, 8),
      action: "send_invitation",
      title: String(title).trim(),
      attendees: [...attendees],
      startMs,
      endMs,
      status: "draft",
    };
    this.draftInvitations.set(draft.id, draft);
    return draft;
  }

  sendInvitation(draftId, { approved = false } = {}) {
    if (approved !== true)
      throw Error("Sending a calendar invitation requires explicit approval.");
    const draft = this.draftInvitations.get(draftId);
    if (!draft) throw Error(`Invitation draft ${draftId} not found.`);
    draft.status = "sent";
    return this.createMeeting({
      title: draft.title,
      startMs: draft.startMs,
      endMs: draft.endMs,
      approved: true,
    });
  }

  deleteEvent(id, { approved = false } = {}) {
    if (approved !== true)
      throw Error("Deleting a calendar event requires explicit approval.");
    const before = this.events.length;
    this.events = this.events.filter((e) => e.id !== id);
    return this.events.length < before;
  }

  async sync(options = {}) {
    if (!this.adapter?.list) return this.events;
    const remote = await this.adapter.list(options);
    for (const ev of remote) {
      if (!this.events.some((e) => e.id === ev.id)) {
        this.addExistingEvent(ev);
      }
    }
    return this.events;
  }

  addExistingEvent(event) {
    this.events.push({
      id: event.id || randomUUID().slice(0, 8),
      title: String(event.title || "Event"),
      startMs: Number(event.startMs),
      endMs: Number(event.endMs),
      reminded: false,
    });
  }

  upcoming({ now = Date.now(), horizonMs = 7 * 24 * 60 * 60 * 1000 } = {}) {
    return this.events
      .filter((e) => e.endMs >= now && e.startMs <= now + horizonMs)
      .sort((a, b) => a.startMs - b.startMs);
  }

  findFreeSlots({ dayStartMs, dayEndMs, durationMs = 30 * 60 * 1000 }) {
    const busy = this.events
      .filter((e) => e.endMs > dayStartMs && e.startMs < dayEndMs)
      .sort((a, b) => a.startMs - b.startMs);
    const free = [];
    let cursor = dayStartMs;
    for (const ev of busy) {
      if (ev.startMs - cursor >= durationMs) {
        free.push({ startMs: cursor, endMs: ev.startMs });
      }
      cursor = Math.max(cursor, ev.endMs);
    }
    if (dayEndMs - cursor >= durationMs) {
      free.push({ startMs: cursor, endMs: dayEndMs });
    }
    return free;
  }

  findConflicts({ startMs, endMs, excludeId = null } = {}) {
    return this.events.filter(
      (e) => e.id !== excludeId && e.endMs > startMs && e.startMs < endMs,
    );
  }

  createMeeting({ title, startMs, endMs, approved = false }) {
    if (approved !== true)
      throw Error(
        "Creating a calendar meeting requires explicit user approval.",
      );
    if (
      !title ||
      !Number.isFinite(startMs) ||
      !Number.isFinite(endMs) ||
      endMs <= startMs
    )
      throw Error("Valid meeting title, startMs, and endMs are required.");
    const conflicts = this.findConflicts({ startMs, endMs });
    const ev = {
      id: randomUUID().slice(0, 8),
      title: String(title).trim(),
      startMs,
      endMs,
      reminded: false,
      ...(conflicts.length
        ? {
            conflictWarning: `Conflicts with ${conflicts.map((c) => c.title).join(", ")}`,
            conflicts,
          }
        : {}),
    };
    this.events.push(ev);
    if (this.adapter?.create)
      void Promise.resolve(this.adapter.create(ev)).catch(() => {});
    return ev;
  }

  rescheduleMeeting(id, { startMs, endMs, approved = false }) {
    if (approved !== true)
      throw Error("Rescheduling a meeting requires explicit user approval.");
    const ev = this.events.find((e) => e.id === id);
    if (!ev) throw Error(`Event ${id} not found.`);
    if (
      !Number.isFinite(startMs) ||
      !Number.isFinite(endMs) ||
      endMs <= startMs
    )
      throw Error("Valid startMs and endMs are required.");
    ev.startMs = startMs;
    ev.endMs = endMs;
    ev.reminded = false;
    if (this.adapter?.update)
      void Promise.resolve(this.adapter.update(ev)).catch(() => {});
    return ev;
  }

  dueReminders({ now = Date.now(), leadMs = 10 * 60 * 1000 } = {}) {
    const due = [];
    for (const ev of this.events) {
      if (!ev.reminded && ev.startMs > now && ev.startMs - now <= leadMs) {
        ev.reminded = true;
        due.push({
          id: ev.id,
          title: ev.title,
          startsInMin: Math.ceil((ev.startMs - now) / 60000),
        });
      }
    }
    return due;
  }
}

module.exports = {
  CalendarAssistant,
  CalDavAdapter,
  OAuthCalendarAdapter,
  parseIcsEvents,
};
