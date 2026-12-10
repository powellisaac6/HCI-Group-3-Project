const STORAGE_KEY = "calendar-events";
// read from the css variable so the week view and the stylesheet stay in sync
const HOUR_HEIGHT = parseFloat(
  getComputedStyle(document.documentElement).getPropertyValue("--hour-height"),
);
const CLASS_COLOR = "#9181d1";
const DUE_COLOR = "#d9849c";
// hardcoded for now, the "upload" just loads this
const SYLLABUS = {
  file: "syllabus.pdf",
  title: "Review syllabus",
  info: "Tue & Thu, 11:30am - 12:45pm, ECSS 2.412",
  noClass: ["2026-11-24", "2026-11-26"],
  deadlines: [
    ["2026-08-30", "DP0 Due"],
    ["2026-09-13", "DP1 Due"],
    ["2026-09-27", "DP2 Due"],
    ["2026-10-18", "DP3 Due"],
    ["2026-11-03", "DP4 Progress Check"],
    ["2026-11-15", "DP4 Due"],
    ["2026-11-22", "DP5 Due"],
    ["2026-12-13", "DP6 Due"],
  ],
};
const WORK_COLOR = "#76a586";
// hardcoded like the syllabus; matches what's printed in work_schedule.pdf
const WORK = {
  file: "work_schedule.pdf",
  title: "Review work schedule",
  heading: "Campus Corner Café - Barista",
  // regular weekly shifts, by day of week (0 = Sun ... 6 = Sat)
  weekly: [
    { day: 1, start: "17:00", end: "21:00" },
    { day: 3, start: "16:00", end: "21:00" },
    { day: 6, start: "10:00", end: "16:00" },
  ],
  // one-off shifts picked up in November
  extra: [
    {
      date: "2026-11-03",
      start: "10:00",
      end: "13:00",
      note: "Covering for Jordan",
    },
    { date: "2026-11-12", start: "12:00", end: "16:00", note: "Inventory day" },
    { date: "2026-11-15", start: "19:00", end: "23:30", note: "Closing shift" },
    {
      date: "2026-11-19",
      start: "11:00",
      end: "15:00",
      note: "Catering event",
    },
  ],
};

// max file size to upload
const MAX_FILE_MB = 10;

// deadlines can be split into checkpoints ("mini-deadlines") that are
// placed in free time leading up to the due date so nothing collides
const MINI_COLOR = "#c8984a";

// priority levels shared by every event and checkpoint
const PRIORITIES = {
  high: { label: "High", rank: 0 },
  medium: { label: "Medium", rank: 1 },
  low: { label: "Low", rank: 2 },
};
const DEFAULT_PRIORITY = "medium";
const priorityOf = (e) =>
  e && PRIORITIES[e.priority] ? e.priority : DEFAULT_PRIORITY;

// checkpoints suggested for a deadline, in order; the first N are used
const MINI_LABELS = [
  "Outline",
  "Draft",
  "Review",
  "Polish",
  "Rehearse",
  "Final check",
];
const MINI_SPAN_DAYS = 7; // checkpoints are spread over at most this many days
const DEFAULT_CHECKPOINTS = 3;
const MAX_CHECKPOINTS = 6;

// the two upload flows share one dialog; each one fills in these pieces
const UPLOADS = {
  syllabus: {
    doc: () => SYLLABUS,
    heading: "CS 4352 - Foundations of HCI",
    prefix: "syl-",
    pickTitle: "Upload syllabus",
    rules:
      "Format: syllabus should contain the days/times of each class and due dates for each assignment.",
    help: "Review the document below. Note: The demo only loads a sample syllabus.",
    events: () => syllabusEvents(),
    info: (events) =>
      `${SYLLABUS.info} - ${events.filter((e) => e.id.startsWith("syl-class")).length} class sessions`,
    list: (events) => [
      {
        name: "All classes",
        events: events.filter((e) => e.id.startsWith("syl-class")),
        fields: ["start", "end"],
      },
      ...events
        .filter((e) => e.id.startsWith("syl-due"))
        .map((e) => ({
          name: "Deadline",
          events: [e],
          fields: ["title", "date"],
        })),
    ],
    done: (events) => {
      const classes = events.filter((e) => e.id.startsWith("syl-class")).length;
      return `${events.length} events added: ${classes} class sessions and ${events.length - classes} deadlines.`;
    },
  },
  work: {
    doc: () => WORK,
    heading: WORK.heading,
    prefix: "work-",
    pickTitle: "Upload work schedule",
    rules:
      "Format: work schedule should contain the days/dates of each shift, plus the start/end times.",
    help: "Review the document below. Note: The demo only loads a sample work schedule.",
    events: () => workEvents(),
    info: (events) =>
      `${events.length} shifts total: ${events.length - WORK.extra.length} regular shifts (${WORK.weekly.length} shifts per week over the period Aug 25 - Dec 10), and ${WORK.extra.length} one-time picked-up shifts`,
    list: (events) => [
      ...WORK.weekly.map((s) => ({
        name: `Every ${DAYS[s.day]} (${weeklyCount(s)} shifts)`,
        events: events
          .slice(0, -WORK.extra.length)
          .filter((e) => fromKey(e.date).getDay() === s.day),
        fields: ["start", "end"],
      })),
      ...events.slice(-WORK.extra.length).map((e, i) => ({
        name: WORK.extra[i].note,
        events: [e],
        fields: ["date", "start", "end"],
      })),
    ],
    done: (events) => `${events.length} work shifts added to your calendar.`,
  },
};

// counts the number of times one shift repeats in a semester
const weeklyCount = (s) =>
  workEvents().filter(
    (e) =>
      fromKey(e.date).getDay() === s.day &&
      e.start === s.start &&
      e.end === s.end,
  ).length;

// events from the upload dialog, only saved once the user hits "Add to calendar"
let pendingEvents = [];
// a row can contain more than one event (Ex: weekly shifts/classes)
let pendingRows = [];
let currentUpload = "syllabus";
// conflict currently open in the conflicts dialog
let openConflict = null;
// event currently open in the event dialog (the mini-deadline button needs it)
let openEventId = null;
let previewMiniEvents = []; // tracks proposed checkpoints before confirmation

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

// date is whatever day/week/month we're looking at, not necessarily today
const state = {
  view: "week",
  date: startOfDay(new Date()),
  events: loadEvents(),
  conflicts: [],
  dueWarnings: [],
};

const $ = (selector) => document.querySelector(selector);

// bad or missing JSON just means an empty calendar
function loadEvents() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
  } catch {
    return [];
  }
}

// localStorage can throw (private mode, full quota), not worth crashing over
function saveEvents(message) {
  window.eventManagement?.record(message);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state.events));
  } catch {}
}

const pad = (n) => String(n).padStart(2, "0");

function startOfDay(d) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

function addDays(d, n) {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}

// weeks start on Sunday
const startOfWeek = (d) => addDays(d, -d.getDay());

// "2026-11-02" style keys, used to match events to days
const toKey = (d) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

// parse by hand, new Date("2026-11-02") would shift a day in US timezones
function fromKey(key) {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, m - 1, d);
}

// "now" helpers used to keep past items out of the way
const todayKey = () => toKey(new Date());
const isPastKey = (key) => key < todayKey();
const daysUntil = (key) =>
  Math.round((fromKey(key) - startOfDay(new Date())) / 86400000);

// "13:30" -> minutes since midnight
const toMinutes = (t) => {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
};

// "13:30" + 60 -> "14:30"
const addMinutes = (t, mins) => {
  const total = toMinutes(t) + mins;
  return `${pad(Math.floor(total / 60))}:${pad(total % 60)}`;
};

// "13:30" -> "1:30pm", drops the minutes when it's on the hour
function formatTime(t) {
  const [h, m] = t.split(":").map(Number);
  return `${h % 12 || 12}${m ? ":" + pad(m) : ""}${h % 24 < 12 ? "am" : "pm"}`;
}

// titles go into innerHTML below, so escape them
function escapeHtml(s) {
  return s.replace(
    /[&<>"]/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c],
  );
}

function eventsOn(key) {
  return state.events
    .filter((e) => e.date === key)
    .sort((a, b) => a.start.localeCompare(b.start));
}

// Shared by import previews and the shift editor. Suggestions prefer daytime
// hours, but users can enter any valid free time manually.
function shiftTimeError(shift, date, start, events = state.events) {
  if (!shift) return "Shift not found. Reopen the conflict and try again.";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      !/^([01]\d|2[0-3]):[0-5]\d$/.test(start) || toKey(fromKey(date)) !== date)
    return "Enter a valid date and start time.";
  const length = toMinutes(shift.end) - toMinutes(shift.start);
  const first = toMinutes(start);
  const last = first + length;
  if (length <= 0 || last > 1440) return "The full shift must fit within one day.";
  const overlap = events.find((e) => e.id !== shift.id && e.date === date &&
    !isDeadline(e) && first < toMinutes(e.end) && last > toMinutes(e.start));
  return overlap
    ? `That time overlaps ${overlap.title} (${formatTime(overlap.start)} – ${formatTime(overlap.end)}).`
    : "";
}

function suggestShiftTime(shift, events = state.events, firstDate = shift.date, dayCount = 8) {
  const length = toMinutes(shift.end) - toMinutes(shift.start);
  // Look forward from the existing start on the first day, then from 9 AM.
  for (let day = 0; day < dayCount; day++) {
    const date = toKey(addDays(fromKey(firstDate), day));
    const first = day === 0 && date === shift.date
      ? Math.max(540, Math.ceil(toMinutes(shift.start) / 15) * 15) : 540;
    for (let minute = first; minute + length <= 1320 && length > 0; minute += 15) {
      const start = addMinutes("00:00", minute);
      if (!shiftTimeError(shift, date, start, events)) return { date, start };
    }
  }
  return null;
}

// ---- conflict detection ----

const isWork = (e) => e.id.startsWith("work-");
// mini-deadlines belong to a deadline, so they count as school work too
const isMini = (e) => Boolean(e.parent);
// due dates are point-in-time reminders, not blocks of time
const isDeadline = (e) => Boolean(e.due) || e.id.startsWith("syl-due-");
const isSchool = (e) =>
  (e.id.startsWith("syl-") || isMini(e)) && !isDeadline(e);

// a conflict is a school event and a work shift on the same day whose times overlap
function findConflicts(events) {
  const conflicts = [];
  const school = events.filter(isSchool);
  const work = events.filter(isWork);

  school.forEach((s) => {
    work.forEach((w) => {
      if (s.date !== w.date) return;
      // two time ranges overlap when each one starts before the other ends
      const start = Math.max(toMinutes(s.start), toMinutes(w.start));
      const end = Math.min(toMinutes(s.end), toMinutes(w.end));
      if (start < end)
        conflicts.push({
          id: `${s.id}|${w.id}`,
          date: s.date,
          school: s,
          work: w,
          start,
          end,
        });
    });
  });

  // past conflicts are no longer actionable, so they are hidden
  return conflicts
    .filter((c) => c.date >= todayKey())
    .sort((a, b) => a.date.localeCompare(b.date) || a.start - b.start);
}

// soft warnings: a deadline landing on a day that already has a work shift
function findDueWarnings(events) {
  const warnings = [];
  const today = todayKey();
  const work = events.filter(isWork);
  events.filter(isDeadline).forEach((d) => {
    work.forEach((w) => {
      if (w.date !== d.date || d.date < today) return;
      warnings.push({
        id: `${d.id}|${w.id}`,
        date: d.date,
        deadline: d,
        work: w,
      });
    });
  });
  return warnings.sort((a, b) => a.date.localeCompare(b.date));
}

const conflictsOn = (key) => state.conflicts.filter((c) => c.date === key);
const conflictsFor = (id) =>
  state.conflicts.filter((c) => c.school.id === id || c.work.id === id);

// minutes since midnight -> "1:30pm"
const minutesToTime = (m) =>
  formatTime(`${pad(Math.floor(m / 60))}:${pad(m % 60)}`);

function formatLongDate(key) {
  return fromKey(key).toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
  });
}

function formatShortDate(key) {
  return fromKey(key).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

// no framework, just rebuild the whole view whenever something changes
function render() {
  $("#view-month").setAttribute("aria-pressed", state.view === "month");
  $("#view-week").setAttribute("aria-pressed", state.view === "week");

  // recompute every render so conflicts always match what's on the calendar
  state.conflicts = findConflicts(state.events);
  state.dueWarnings = findDueWarnings(state.events);

  if (state.view === "month") renderMonth();
  else renderWeek();
  renderMini();
  renderConflictAlert();
  renderDueAlert();
  renderUpcoming();
  window.calendarNavigation.sync();
}

// sidebar card: tells the user whether anything overlaps, and how to see it
function renderConflictAlert() {
  const alert = $("#conflict-alert");
  const hasSchool = state.events.some(isSchool);
  const hasWork = state.events.some(isWork);
  const count = state.conflicts.length;

  if (!hasSchool || !hasWork) {
    alert.className = "conflict-alert hint";
    alert.innerHTML =
      `<strong>Check for conflicts</strong>` +
      `<span>Upload your ${!hasSchool ? "syllabus" : ""}${!hasSchool && !hasWork ? " and " : ""}` +
      `${!hasWork ? "work schedule" : ""} to see where school and work overlap.</span>`;
  } else if (count === 0) {
    alert.className = "conflict-alert ok";
    alert.innerHTML = `<strong>✓ No conflicts found</strong><span>Your classes and shifts don't overlap.</span>`;
  } else {
    const next = state.conflicts[0];
    alert.className = "conflict-alert danger";
    alert.innerHTML =
      `<strong>⚠ ${count} schedule conflict${count === 1 ? "" : "s"}</strong>` +
      `<span>First: ${formatShortDate(next.date)}, ${escapeHtml(next.school.title)}</span>` +
      `<button class="btn danger" id="view-conflicts">View conflicts</button>` +
      `<button class="btn" id="resolve-next-conflict">Reschedule first conflict</button>`;
  }
}

// sidebar card: due dates that share a day with a shift (soft warning only)
function renderDueAlert() {
  const box = $("#due-alert");
  const list = state.dueWarnings;
  if (!list.length) {
    box.hidden = true;
    box.innerHTML = "";
    return;
  }
  box.hidden = false;
  box.className = "conflict-alert warn";
  const shown = list.slice(0, 3);
  box.innerHTML =
    `<strong>⚠ ${list.length} deadline${list.length === 1 ? "" : "s"} on work days</strong>` +
    shown
      .map(
        (w) =>
          `<span>${escapeHtml(w.deadline.title)} — ${formatShortDate(w.date)}, shift ${formatTime(w.work.start)} - ${formatTime(w.work.end)}</span>`,
      )
      .join("") +
    (list.length > shown.length
      ? `<span>…and ${list.length - shown.length} more. Plan checkpoints early.</span>`
      : "");
}

// sidebar card: surfaces the next deadlines and the checkpoint feature
function renderUpcoming() {
  const box = $("#upcoming");
  const today = todayKey();
  const deadlines = state.events
    .filter((e) => isDeadline(e) && e.date >= today)
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, 3);

  if (!deadlines.length) {
    box.hidden = true;
    box.innerHTML = "";
    return;
  }

  box.hidden = false;
  box.innerHTML =
    `<h2>Upcoming deadlines</h2>` +
    deadlines
      .map((d) => {
        const minis = state.events.filter((e) => e.parent === d.id).length;
        const days = daysUntil(d.date);
        const when =
          days === 0 ? "today" : days === 1 ? "tomorrow" : `in ${days} days`;
        const prio = priorityOf(d);
        return (
          `<button class="up-item" data-deadline="${d.id}">` +
          `<span class="up-top"><b>${escapeHtml(d.title)}</b>` +
          `<i class="prio-pill ${prio}">${PRIORITIES[prio].label}</i></span>` +
          `<small>${formatShortDate(d.date)} · ${when}</small>` +
          `<span class="up-mini">${minis ? `${minis} checkpoint${minis === 1 ? "" : "s"} planned` : "Plan checkpoints →"}</span>` +
          `</button>`
        );
      })
      .join("");
}

function renderMonth() {
  const year = state.date.getFullYear();
  const month = state.date.getMonth();
  const today = toKey(new Date());
  // always 6 rows (42 days) so the grid doesn't change height between months
  const gridStart = startOfWeek(new Date(year, month, 1));

  $("#title").textContent = `${MONTHS[month]} ${year}`;

  let html = `<div class="weekdays">${DAYS.map((d) => `<div>${d}</div>`).join("")}</div>`;
  html += '<div class="month-grid">';

  for (let i = 0; i < 42; i++) {
    const day = addDays(gridStart, i);
    const key = toKey(day);
    const list = eventsOn(key);
    const outside = day.getMonth() !== month ? " outside" : "";
    const label = `${DAYS[day.getDay()]} ${MONTHS[day.getMonth()]} ${day.getDate()}`;

    const dayConflicts = conflictsOn(key).length;
    const conflictClass = dayConflicts ? " has-conflict" : "";

    html += `<div class="cell${outside}${conflictClass}" data-date="${key}" aria-label="${label}${dayConflicts ? ", has a conflict" : ""}">`;
    html += `<span class="day-num${key === today ? " today" : ""}">${day.getDate()}</span>`;
    // red badge on days with an overlap; clicking it opens that conflict
    if (dayConflicts)
      html += `<span class="conflict-badge" data-conflict-day="${key}" title="Schedule conflict">⚠</span>`;
    // cells are small, so only show 3 and link the rest to the week view
    html += list.slice(0, 3).map(chipHtml).join("");
    if (list.length > 3)
      html += `<div class="more" data-week="${key}">${list.length - 3} more</div>`;
    html += "</div>";
  }

  $("#view").innerHTML = html + "</div>";
}

function chipHtml(e) {
  const conflict = conflictsFor(e.id).length > 0;
  const label = isDeadline(e)
    ? `Due · ${escapeHtml(e.title)}`
    : `${formatTime(e.start)} ${escapeHtml(e.title)}`;
  return (
    `<div class="chip${conflict ? " conflict" : ""}" data-id="${e.id}" draggable="true" role="button" tabindex="0" ` +
    `data-priority="${priorityOf(e)}" style="--c:${e.color}">` +
    `<i></i>${conflict ? "⚠ " : ""}${label}</div>`
  );
}

function renderWeek() {
  const weekStart = startOfWeek(state.date);
  const weekEnd = addDays(weekStart, 6);
  const today = toKey(new Date());

  $("#title").textContent = weekTitle(weekStart, weekEnd);

  let html = '<div class="weekdays week-head"><div></div>';
  for (let i = 0; i < 7; i++) {
    const day = addDays(weekStart, i);
    html += `<div class="${toKey(day) === today ? "today" : ""}">${DAYS[i]}<b>${day.getDate()}</b></div>`;
  }
  html += "</div>";

  html += '<div class="week-scroll" id="week-scroll"><div class="hours">';
  for (let h = 0; h < 24; h++) {
    html += `<div>${h ? `${h % 12 || 12} ${h < 12 ? "AM" : "PM"}` : ""}</div>`;
  }
  html += "</div>";

  for (let i = 0; i < 7; i++) {
    const key = toKey(addDays(weekStart, i));
    html += `<div class="day-col" data-date="${key}">${dayColumnHtml(key, key === today)}</div>`;
  }

  $("#view").innerHTML = html + "</div>";
  window.calendarNavigation.focusWeek(weekStart, weekEnd);
}

// Show the actual week range, including weeks spanning months or years.
function weekTitle(start, end) {
  const month = (d) => MONTHS[d.getMonth()].slice(0, 3);
  if (start.getFullYear() !== end.getFullYear())
    return `${month(start)} ${start.getDate()}, ${start.getFullYear()} – ${month(end)} ${end.getDate()}, ${end.getFullYear()}`;
  if (start.getMonth() === end.getMonth())
    return `${month(start)} ${start.getDate()}–${end.getDate()}, ${end.getFullYear()}`;
  return `${month(start)} ${start.getDate()} – ${month(end)} ${end.getDate()}, ${end.getFullYear()}`;
}

function dayColumnHtml(key, isToday) {
  const all = eventsOn(key);
  // due dates are all-day reminders, so they sit above the timed grid
  const dueList = all.filter(isDeadline);
  const list = all.filter((e) => !isDeadline(e));

  // overlapping events: put each in the first column that's free, then split the width
  const laneEnds = [];
  const lanes = list.map((e) => {
    let lane = laneEnds.findIndex((end) => end <= toMinutes(e.start));
    if (lane < 0) lane = laneEnds.length;
    laneEnds[lane] = Math.max(toMinutes(e.end), toMinutes(e.start) + 30);
    return lane;
  });
  const width = 100 / Math.max(laneEnds.length, 1);

  // red striped band behind the events showing exactly when they overlap
  let html = conflictsOn(key)
    .map((c) => {
      const top = (c.start / 60) * HOUR_HEIGHT;
      const height = Math.max(16, ((c.end - c.start) / 60) * HOUR_HEIGHT);
      return `<div class="overlap-band" style="top:${top}px;height:${height}px"></div>`;
    })
    .join("");

  // all-day reminder strip at the top of the column
  html += dueList
    .map(
      (e, i) =>
        `<div class="week-event due" data-id="${e.id}" draggable="true" role="button" tabindex="0" data-priority="${priorityOf(e)}" ` +
        `style="--c:${e.color};top:${i * 22}px;height:18px;left:0;width:100%">Due · ${escapeHtml(e.title)}</div>`,
    )
    .join("");

  html += list
    .map((e, i) => {
      // position is just minutes converted to pixels; 22px minimum so short events stay clickable
      const top = (toMinutes(e.start) / 60) * HOUR_HEIGHT;
      const height = Math.max(
        22,
        ((toMinutes(e.end) - toMinutes(e.start)) / 60) * HOUR_HEIGHT - 2,
      );
      const conflict = conflictsFor(e.id).length > 0;
      return (
        `<div class="week-event${conflict ? " conflict" : ""}" data-id="${e.id}" draggable="true" role="button" tabindex="0" ` +
        `data-priority="${priorityOf(e)}" ` +
        `style="--c:${e.color};top:${top}px;height:${height}px;left:${lanes[i] * width}%;width:${width}%">` +
        `${conflict ? "⚠ " : ""}${escapeHtml(e.title)}<small>${formatTime(e.start)} - ${formatTime(e.end)}</small></div>`
      );
    })
    .join("");

  // pink line for the current time, only on today's column
  if (isToday) {
    const now = new Date();
    const top = ((now.getHours() * 60 + now.getMinutes()) / 60) * HOUR_HEIGHT;
    html += `<div class="now-line" style="top:${top}px"></div>`;
  }
  return html;
}

function renderMini() {
  const year = state.date.getFullYear();
  const month = state.date.getMonth();
  const today = toKey(new Date());
  const selected = toKey(state.date);
  const gridStart = startOfWeek(new Date(year, month, 1));

  let html = `<h2>${MONTHS[month]} ${year}</h2><div class="mini-grid">`;
  html += DAYS.map((d) => `<span>${d[0]}</span>`).join("");

  for (let i = 0; i < 42; i++) {
    const day = addDays(gridStart, i);
    const key = toKey(day);
    const classes = [
      day.getMonth() !== month && "outside",
      key === selected && "selected",
      key === today && "today",
    ]
      .filter(Boolean)
      .join(" ");
    html += `<button data-date="${key}" class="${classes}">${day.getDate()}</button>`;
  }

  $("#mini").innerHTML = html + "</div>";
}

// turns the syllabus into calendar events: every Tue/Thu class plus the due dates
function syllabusEvents() {
  const events = [];
  // semester runs roughly Aug 25 - Dec 10 (months are 0-indexed, so 7 = Aug, 11 = Dec)
  for (
    let d = new Date(2026, 7, 25);
    d <= new Date(2026, 11, 10);
    d = addDays(d, 1)
  ) {
    const key = toKey(d);
    if (
      (d.getDay() === 2 || d.getDay() === 4) &&
      !SYLLABUS.noClass.includes(key)
    ) {
      events.push({
        id: "syl-class-" + key,
        title: "CS 4352 Class",
        date: key,
        start: "11:30",
        end: "12:45",
        color: CLASS_COLOR,
        priority: "medium",
      });
    }
  }
  SYLLABUS.deadlines.forEach(([date, title]) => {
    // due dates get a late-night slot since the syllabus only gives a day
    events.push({
      id: "syl-due-" + date,
      title,
      date,
      start: "23:00",
      end: "23:59",
      color: DUE_COLOR,
      due: true,
      priority: "high",
    });
  });
  return events;
}

// turns the work schedule into calendar events: the weekly shifts all semester plus the extra ones
function workEvents() {
  const events = [];
  for (
    let d = new Date(2026, 7, 25);
    d <= new Date(2026, 11, 10);
    d = addDays(d, 1)
  ) {
    const key = toKey(d);
    WORK.weekly
      .filter((s) => s.day === d.getDay())
      .forEach((s) => {
        events.push({
          id: `work-${key}-${s.start}`,
          title: "Work shift",
          date: key,
          start: s.start,
          end: s.end,
          color: WORK_COLOR,
          priority: "low",
        });
      });
  }
  WORK.extra.forEach((s) => {
    events.push({
      id: `work-${s.date}-${s.start}`,
      title: "Work shift",
      date: s.date,
      start: s.start,
      end: s.end,
      color: WORK_COLOR,
      priority: "low",
    });
  });
  return events;
}

// ---- mini-deadlines ----

// spreads N checkpoints over the days leading up to the deadline
function checkpointPlan(deadline, count) {
  const daysToDeadline = Math.max(
    1,
    Math.round((fromKey(deadline.date) - startOfDay(new Date())) / 86400000),
  );
  const span = Math.max(1, Math.min(MINI_SPAN_DAYS, daysToDeadline));
  return Array.from({ length: count }, (_, i) => ({
    label: MINI_LABELS[i] || `Checkpoint ${i + 1}`,
    daysBefore: Math.max(0, Math.round((span * (count - i)) / count)),
  }));
}

// first free one-hour block on the day, or on one of the few days before it.
// Never returns a slot in the past.
function findFreeSlot(key, parentId, placed = [], baseEvents = state.events) {
  const today = startOfDay(new Date());
  let day = fromKey(key);

  for (let attempt = 0; attempt < 4; attempt++) {
    const dayKey = toKey(day);
    if (day < today) break; // never schedule something that already happened

    const busy = baseEvents
      .filter(
        (e) => e.date === dayKey && e.parent !== parentId && !isDeadline(e),
      )
      .concat(placed.filter((e) => e.date === dayKey))
      .map((e) => [toMinutes(e.start), toMinutes(e.end)]);

    // on today, don't suggest hours that already passed
    let startMinute = 9 * 60;
    if (dayKey === todayKey()) {
      const now = new Date();
      startMinute = Math.max(
        startMinute,
        Math.ceil((now.getHours() * 60 + now.getMinutes()) / 60) * 60,
      );
    }

    for (let m = startMinute; m + 60 <= 22 * 60; m += 60) {
      if (!busy.some(([start, end]) => m < end && m + 60 > start)) {
        return {
          date: dayKey,
          start: `${pad(Math.floor(m / 60))}:${pad(m % 60)}`,
        };
      }
    }
    day = addDays(day, -1);
  }
  return null;
}

// N checkpoints leading up to the deadline, each in free time
function miniEventsFor(
  deadline,
  count = DEFAULT_CHECKPOINTS,
  baseEvents = state.events,
) {
  const base = deadline.title.replace(/ Due$/, "");
  const plan = checkpointPlan(deadline, count);
  const placed = [];

  plan.forEach((step, i) => {
    const slot = findFreeSlot(
      toKey(addDays(fromKey(deadline.date), -step.daysBefore)),
      deadline.id,
      placed,
      baseEvents,
    );
    if (!slot) return;
    placed.push({
      id: `mini-${deadline.id}-${i}`,
      parent: deadline.id,
      title: `${base}: ${step.label}`,
      date: slot.date,
      start: slot.start,
      end: addMinutes(slot.start, 60),
      color: MINI_COLOR,
      priority: priorityOf(deadline),
    });
  });
  return placed;
}

// kind is "syllabus" or "work"; both use the same three-step dialog
function openUpload(kind) {
  currentUpload = kind;
  const upload = UPLOADS[kind];
  pendingEvents = upload.events();
  // always start on the file step, even if the dialog was last closed on a later one
  showStep(0);
  $("#s-pick-title").textContent = upload.pickTitle;
  // view document above events
  $("#s-compare").src = upload.doc().file;
  $("#s-help").textContent = upload.help;
  $("#s-rules").textContent =
    `Accepted: PDF (.pdf) only, up to ${MAX_FILE_MB} MB. ${upload.rules}`;
  // clear last file picked
  $("#s-input").value = "";
  checkFile();
  $("#s-heading").textContent = upload.heading;
  $("#s-info").textContent = upload.info(pendingEvents);
  pendingRows = upload.list(pendingEvents);
  $("#s-list").innerHTML = pendingRows.map(rowHtml).join("");
  $("#s-error").textContent = "";
  $("#s-study-toggle").checked = true;
  renderStudySuggestions();
  $("#syllabus-dialog").showModal();
}

// checks file to ensure valid size and file type
// file uploads but is never actually read, program uses hardcoded data only
function checkFile() {
  const file = $("#s-input").files[0];
  let error = "";
  if (file && !/\.pdf$/i.test(file.name))
    error = "Invalid file type. Choose a .pdf file.";
  else if (file && file.size === 0) error = "Empty file. Choose another PDF.";
  else if (file && file.size > MAX_FILE_MB * 1024 * 1024)
    error = `File exceeds ${MAX_FILE_MB} MB. Choose a smaller PDF.`;

  const status = $("#s-status");
  status.className = error ? "file-error" : "";
  status.textContent =
    error ||
    (file
      ? `Selected: ${file.name}. Demo note: sample data is used instead of this file.`
      : "");
  $("#s-upload").disabled = !file || Boolean(error);
}

// the upload dialog is three panels in one <dialog>, only the current one is visible
function showStep(n) {
  [0, 2, 3].forEach((i) => {
    $("#s-step" + i).hidden = i !== n;
  });
}

// make the checkbox and editable fields into one line
function rowHtml(row) {
  const types = { title: "text", date: "date", start: "time", end: "time" };
  const inputs = row.fields
    .map(
      (f) =>
        `<input type="${types[f]}" name="${f}" value="${escapeHtml(row.events[0][f])}" aria-label="${row.name} ${f}">`,
    )
    .join("");
  return `<li><label><input type="checkbox" checked> ${row.name}</label><div>${inputs}</div></li>`;
}

// gathers the checked rows and any edits without validating them
function collectRows() {
  const events = [];
  let error = "";
  [...$("#s-list").children].forEach((li, i) => {
    if (!li.querySelector("[type=checkbox]").checked) return;
    const row = pendingRows[i];
    if (!row) return;
    const changes = {};
    li.querySelectorAll("input[name]").forEach((input) => {
      changes[input.name] = input.value.trim();
    });
    const edited = row.events.map((e) => ({ ...e, ...changes }));
    if (Object.values(changes).includes(""))
      error ||= `${row.name}: every field must be filled.`;
    else if (edited[0].end <= edited[0].start)
      error ||= `${row.name}: start time must be before end time.`;
    events.push(...edited);
  });
  return { events, error };
}

// gets events that were checked and applies edits
function selectedEvents() {
  const { events, error } = collectRows();
  const message =
    error || (!events.length ? "At least one row must be checked to add." : "");
  $("#s-error").textContent = message;
  return message ? null : events;
}

// base calendar used when suggesting study time (syllabus events are being replaced)
function baseForStudy(events) {
  return state.events
    .filter(
      (e) =>
        !e.id.startsWith("syl-") &&
        !(e.parent && e.parent.startsWith("syl-due-")),
    )
    .concat(events);
}

// one plan per deadline, so checkpoints don't land on top of each other
function studyPlanFor(deadlines, base, count = DEFAULT_CHECKPOINTS) {
  const placed = [];
  deadlines.forEach((d) => {
    placed.push(...miniEventsFor(d, count, base.concat(placed)));
  });
  return placed;
}

function projectUpload(events) {
  const prefix = UPLOADS[currentUpload].prefix;
  const replaced = state.events.filter((e) => e.id.startsWith(prefix) ||
    (currentUpload === "syllabus" && e.parent?.startsWith("syl-due-")));
  const base = state.events.filter((e) => !replaced.includes(e)).concat(events);
  const study = currentUpload === "syllabus" && $("#s-study-toggle").checked
    ? studyPlanFor(events.filter(isDeadline), base) : [];
  return { replaced, added: events.concat(study), events: base.concat(study) };
}

function renderImportConflicts() {
  const box = $("#s-conflict-preview");
  const { events, error } = collectRows();
  box.replaceChildren();
  if (error || !events.length) {
    box.textContent = error || "Select events to preview schedule conflicts.";
    return;
  }
  const projected = projectUpload(events).events;
  if (!projected.some(isSchool) || !projected.some(isWork)) {
    box.textContent = "Add both a syllabus and work schedule to preview school/work conflicts.";
    return;
  }
  const conflicts = findConflicts(projected);
  const heading = document.createElement("strong");
  heading.textContent = conflicts.length
    ? `${conflicts.length} upcoming conflict(s) if you add this schedule`
    : "No upcoming school/work conflicts in this preview.";
  box.append(heading);
  const list = document.createElement("ul");
  const shifts = new Set();
  for (const conflict of conflicts) {
    const row = document.createElement("li");
    row.textContent = `${formatLongDate(conflict.date)}: ${conflict.school.title} and ${conflict.work.title}, ` +
      `${minutesToTime(conflict.start)} – ${minutesToTime(conflict.end)} (${conflict.end - conflict.start} min overlap).`;
    if (!shifts.has(conflict.work.id)) {
      shifts.add(conflict.work.id);
      const slot = suggestShiftTime(conflict.work, projected);
      const suggestion = document.createElement("p");
      suggestion.textContent = slot
        ? `Suggested shift start: ${formatLongDate(slot.date)}, ${formatTime(slot.start)}. Add the schedule, then use Reschedule first conflict to review and apply a change.`
        : "No daytime slot found in the next 8 days. After importing, choose a date/time in Reschedule shift.";
      row.append(suggestion);
    }
    list.append(row);
  }
  box.append(list);
}

// review-step preview of the study time the calendar would add
function renderStudySuggestions() {
  renderImportConflicts();
  const box = $("#s-study");
  if (currentUpload !== "syllabus") {
    box.hidden = true;
    return;
  }
  box.hidden = false;

  const { events } = collectRows();
  const plan = studyPlanFor(events.filter(isDeadline), baseForStudy(events));

  $("#s-study-list").innerHTML = plan.length
    ? plan
        .map(
          (m) =>
            `<li><b>${escapeHtml(m.title)}</b><small>${formatShortDate(m.date)} · ${formatTime(m.start)} – ${formatTime(m.end)}</small></li>`,
        )
        .join("")
    : `<li class="preview-empty">No free study time found before these deadlines.</li>`;
}

async function confirmUpload() {
  const upload = UPLOADS[currentUpload];
  const events = selectedEvents();
  if (!events) return;

  const { replaced, added } = projectUpload(events);

  if (
    replaced.length &&
    !(await window.eventManagement.confirm(
      "Replace existing schedule?",
      `${replaced.length} existing event(s), including any affected checkpoints, will be replaced or removed. ${added.length} reviewed event(s) will be added.\n\nOther events will stay on your calendar. You can undo this change.`,
      "Replace schedule",
      true,
      replaced,
    ))
  )
    return;

  state.events = state.events
    .filter((e) => !replaced.includes(e))
    .concat(added);
  saveEvents(replaced.length ? "Schedule replaced." : "Schedule added.");
  render();

  // don't close yet, step 3 tells the user it worked (and whether it caused conflicts)
  const count = state.conflicts.length;
  const conflictNote =
    state.events.some(isSchool) && state.events.some(isWork)
      ? count
        ? ` ⚠ ${count} conflict${count === 1 ? "" : "s"} found with your other schedule.`
        : " No conflicts found."
      : "";
  $("#s-done").textContent = upload.done(events) + conflictNote;
  $("#s-view-conflicts").hidden = count === 0;
  showStep(3);
}

function openEvent(id) {
  const e = state.events.find((ev) => ev.id === id);
  if (!e) return;
  openEventId = id;
  const dialog = $("#event-dialog");
  dialog.style.setProperty("--c", e.color);
  $("#e-title").textContent = e.title;
  $("#e-date").textContent = fromKey(e.date).toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
  });
  $("#e-time").textContent = isDeadline(e)
    ? "All-day reminder"
    : `${formatTime(e.start)} - ${formatTime(e.end)}`;
  $("#e-priority").innerHTML =
    `<i class="prio-pill ${priorityOf(e)}">${PRIORITIES[priorityOf(e)].label} priority</i>`;
  // if this event overlaps something, say what and offer a shortcut to the details
  const conflict = conflictsFor(id)[0];
  $("#e-conflict").hidden = !conflict;
  if (conflict) {
    const other = conflict.school.id === id ? conflict.work : conflict.school;
    $("#e-conflict-text").textContent =
      `⚠ Overlaps with ${other.title} (${formatTime(other.start)} - ${formatTime(other.end)})`;
    $("#e-conflict-view").onclick = () => {
      dialog.close();
      openConflicts(conflict.id);
    };
  }

  // deadlines can be split into checkpoints; show what already exists
  const deadline = isDeadline(e);
  const minis = state.events
    .filter((ev) => ev.parent === e.id)
    .sort(
      (a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start),
    );
  $("#e-mini").hidden = !deadline;
  if (deadline) {
    $("#e-mini-text").textContent = minis.length
      ? "Checkpoints leading up to this deadline:"
      : "Split this deadline into checkpoints placed in your free time.";
    $("#e-mini-list").innerHTML = minis
      .map(
        (m) =>
          `<li><b>${escapeHtml(m.title)}</b><small>${formatShortDate(m.date)} · ${formatTime(m.start)} - ${formatTime(m.end)}</small></li>`,
      )
      .join("");
    $("#e-mini-toggle").textContent = minis.length
      ? "Remove mini-deadlines"
      : "Break into mini-deadlines";
  }

  $("#e-main-step").hidden = false;
  $("#e-preview-step").hidden = true;
  dialog.showModal();
}

// ---- conflicts dialog ----

// with an id it jumps straight to that conflict's details, otherwise shows the list
function openConflicts(id) {
  renderConflictList();
  const conflict = id && state.conflicts.find((c) => c.id === id);
  if (conflict) showConflict(conflict);
  else showConflictStep("list");
  $("#conflicts-dialog").showModal();
}

function showConflictStep(step) {
  $("#c-list-step").hidden = step !== "list";
  $("#c-detail-step").hidden = step !== "detail";
}

function renderConflictList() {
  const count = state.conflicts.length;
  $("#c-summary").textContent = count
    ? `${count} time${count === 1 ? "" : "s"} where school and work overlap. Select one to see the details.`
    : "No overlaps between your classes and work shifts.";

  $("#c-list").innerHTML = count
    ? state.conflicts
        .map(
          (c) =>
            `<li><button class="c-item" data-conflict="${c.id}">` +
            `<span class="c-date">${formatShortDate(c.date)}</span>` +
            `<span class="c-names">${escapeHtml(c.school.title)} <em>and</em> ${escapeHtml(c.work.title)}</span>` +
            `<span class="c-time">Overlap ${minutesToTime(c.start)} - ${minutesToTime(c.end)}</span>` +
            `<span class="c-arrow" aria-hidden="true">›</span></button></li>`,
        )
        .join("")
    : `<li class="c-empty">✓ You're all clear.</li>`;
}

function eventCardHtml(e, label) {
  return (
    `<div class="c-card" style="--c:${e.color}">` +
    `<small>${label}</small><b>${escapeHtml(e.title)}</b>` +
    `<span>${formatTime(e.start)} - ${formatTime(e.end)}</span></div>`
  );
}

function showConflict(c) {
  openConflict = c;
  $("#c-banner-date").textContent = formatLongDate(c.date);
  const minutes = c.end - c.start;
  const length =
    minutes >= 60
      ? `${Math.floor(minutes / 60)} hr ${minutes % 60 ? (minutes % 60) + " min" : ""}`
      : `${minutes} min`;
  $("#c-cards").innerHTML =
    eventCardHtml(c.school, "School") +
    eventCardHtml(c.work, "Work") +
    `<div class="c-card overlap"><small>Overlap</small><b>${minutesToTime(c.start)} - ${minutesToTime(c.end)}</b>` +
    `<span>${length.trim()} of double-booked time</span></div>`;
  showConflictStep("detail");
}

// closes the dialog and opens the week containing the conflict
function showConflictInCalendar() {
  if (!openConflict) return;
  state.date = fromKey(openConflict.date);
  $("#conflicts-dialog").close();
  setView("week");
  // scroll so the overlap is in view instead of the default 7:30am
  $("#week-scroll").scrollTop = Math.max(
    0,
    (openConflict.start / 60 - 1.5) * HOUR_HEIGHT,
  );
}

async function resetCalendar() {
  if (!state.events.length) return;
  if (
    !(await window.eventManagement.confirm(
      "Clear calendar?",
      `All ${state.events.length} events will be removed, including classes, shifts, deadlines and checkpoints. You can undo this change.`,
      "Clear calendar",
      true,
      state.events,
    ))
  )
    return;
  state.events = [];
  saveEvents("Calendar cleared.");
  render();
}

function goToday() {
  state.date = startOfDay(new Date());
  render();
}

function step(direction) {
  state.date =
    state.view === "month"
      ? new Date(state.date.getFullYear(), state.date.getMonth() + direction, 1)
      : addDays(state.date, 7 * direction);
  render();
}

function setView(view) {
  state.view = view;
  render();
}

// event wiring
$("#today").onclick = goToday;
$("#prev").onclick = () => step(-1);
$("#next").onclick = () => step(1);
$("#view-month").onclick = () => setView("month");
$("#view-week").onclick = () => setView("week");

$("#upload-syllabus").onclick = () => openUpload("syllabus");
$("#upload-work").onclick = () => openUpload("work");
$("#s-input").onchange = checkFile;
$("#s-list").addEventListener("input", renderStudySuggestions);
$("#s-study-toggle").addEventListener("change", renderImportConflicts);
$("#s-upload").onclick = () => showStep(2);
$("#upcoming").onclick = (e) => {
  const btn = e.target.closest("[data-deadline]");
  if (btn) openEvent(btn.dataset.deadline);
};

$("#s-back").onclick = () => showStep(0);
$("#s-confirm").onclick = confirmUpload;
$("#s-finish").onclick = () => $("#syllabus-dialog").close();
$("#s-cancel").onclick = () => $("#syllabus-dialog").close();
$("#s-view-conflicts").onclick = () => {
  $("#syllabus-dialog").close();
  openConflicts();
};

$("#reset").onclick = resetCalendar;

// the alert is rebuilt on every render, so listen on the container
$("#conflict-alert").onclick = (e) => {
  if (e.target.closest("#view-conflicts")) openConflicts();
  if (e.target.closest("#resolve-next-conflict") && state.conflicts.length)
    window.shiftResolution.open(state.conflicts[0].work.id);
};

$("#c-list").onclick = (e) => {
  const item = e.target.closest("[data-conflict]");
  if (item)
    showConflict(state.conflicts.find((c) => c.id === item.dataset.conflict));
};
$("#c-back").onclick = () => showConflictStep("list");
$("#c-show").onclick = showConflictInCalendar;
$("#c-close").onclick = () => $("#conflicts-dialog").close();
$("#c-detail-close").onclick = () => $("#conflicts-dialog").close();
$("#conflicts-dialog").onclick = (e) => {
  if (e.target === e.currentTarget) e.currentTarget.close();
};

$("#mini").onclick = (e) => {
  const button = e.target.closest("[data-date]");
  if (!button) return;
  state.date = fromKey(button.dataset.date);
  render();
};

// one listener for the whole view since the contents get rebuilt on every render
$("#view").onclick = (e) => {
  const badge = e.target.closest("[data-conflict-day]");
  if (badge) return openConflicts(conflictsOn(badge.dataset.conflictDay)[0].id);

  const event = e.target.closest("[data-id]");
  if (event) return openEvent(event.dataset.id);

  const more = e.target.closest("[data-week]");
  if (!more) return;
  state.date = fromKey(more.dataset.week);
  setView("week");
};

$("#e-close").onclick = () => $("#event-dialog").close();

function renderMiniPreview(list) {
  $("#e-preview-list").innerHTML = list
    .map(
      (m, i) =>
        `<li data-idx="${i}">
          <input class="mini-title" value="${escapeHtml(m.title)}" aria-label="Checkpoint title">
          <div class="mini-fields">
            <input class="mini-date" type="date" value="${m.date}" aria-label="Checkpoint date">
            <input class="mini-start" type="time" value="${m.start}" aria-label="Checkpoint start">
            <input class="mini-end" type="time" value="${m.end}" aria-label="Checkpoint end">
            <select class="mini-priority" aria-label="Checkpoint priority">
              <option value="high"${m.priority === "high" ? " selected" : ""}>High</option>
              <option value="medium"${m.priority === "medium" ? " selected" : ""}>Medium</option>
              <option value="low"${m.priority === "low" ? " selected" : ""}>Low</option>
            </select>
          </div>
        </li>`,
    )
    .join("");
}

function readMiniPreview() {
  const list = [];
  [...$("#e-preview-list").children].forEach((li, i) => {
    const base = previewMiniEvents[i];
    if (!base) return;
    list.push({
      ...base,
      title: li.querySelector(".mini-title").value.trim(),
      date: li.querySelector(".mini-date").value,
      start: li.querySelector(".mini-start").value,
      end: li.querySelector(".mini-end").value,
      priority: li.querySelector(".mini-priority").value,
    });
  });
  return list;
}

function suggestCheckpoints() {
  const e = state.events.find((ev) => ev.id === openEventId);
  if (!e) return;
  const count = Math.min(
    MAX_CHECKPOINTS,
    Math.max(1, Number($("#e-mini-count").value) || DEFAULT_CHECKPOINTS),
  );
  $("#e-mini-count").value = count;
  previewMiniEvents = miniEventsFor(e, count);
  if (!previewMiniEvents.length) {
    alert("No free time found for checkpoints!");
    return;
  }
  renderMiniPreview(previewMiniEvents);
}

$("#e-mini-toggle").onclick = async () => {
  const e = state.events.find((ev) => ev.id === openEventId);
  if (!e) return;

  const existingMinis = state.events.filter((ev) => ev.parent === e.id);

  if (existingMinis.length) {
    if (
      !(await window.eventManagement.confirm(
        "Remove checkpoints?",
        `Remove ${existingMinis.length} checkpoint(s) for ${e.title}? The assignment itself will stay on the calendar.`,
        "Remove checkpoints",
        true,
        existingMinis,
      ))
    )
      return;
    state.events = state.events.filter((ev) => ev.parent !== e.id);
    saveEvents("Checkpoints removed.");
    $("#event-dialog").close();
    render();
  } else {
    suggestCheckpoints();
    if (!previewMiniEvents.length) return;
    $("#e-main-step").hidden = true;
    $("#e-preview-step").hidden = false;
  }
};

$("#e-regenerate").onclick = suggestCheckpoints;

$("#e-mini-count").oninput = () => {
  const v = Number($("#e-mini-count").value);
  if (v > MAX_CHECKPOINTS) $("#e-mini-count").value = MAX_CHECKPOINTS;
  if (v < 1) $("#e-mini-count").value = 1;
};

// Preview step buttons
$("#e-preview-cancel").onclick = () => {
  $("#e-preview-step").hidden = true;
  $("#e-main-step").hidden = false;
};

$("#e-preview-confirm").onclick = () => {
  const items = readMiniPreview();
  if (!items.length) return;
  const bad = items.find(
    (m) =>
      !m.title ||
      !m.date ||
      !m.start ||
      !m.end ||
      toMinutes(m.end) <= toMinutes(m.start),
  );
  if (bad) {
    alert(
      "Every checkpoint needs a title, a date, and an end time after the start time.",
    );
    return;
  }
  state.events = state.events.concat(items);
  previewMiniEvents = [];
  saveEvents("Checkpoints added.");
  $("#event-dialog").close();
  render();
};

// clicking the dark backdrop closes it too
$("#event-dialog").onclick = (e) => {
  if (e.target === e.currentTarget) e.currentTarget.close();
};

render();