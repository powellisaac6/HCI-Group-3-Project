// Section 1: calendar navigation and focus. Loaded before app.js.
(() => {
  const picker = document.getElementById("calendar-date");
  const view = document.getElementById("view");
  let touch = null;
  let suppressClickUntil = 0;

  function sync() {
    const selected = toKey(state.date);
    picker.value = selected;
    view.classList.toggle("nav-month-view", state.view === "month");
    view.querySelectorAll(".cell[data-date], .day-col[data-date]").forEach((day) => {
      day.classList.toggle("nav-selected-day", day.dataset.date === selected);
    });
  }

  // Leave some space above the event, even on a short mobile viewport.
  function focusTime(minutes, context = true) {
    const scroll = document.getElementById("week-scroll");
    if (!scroll || !Number.isFinite(minutes)) return;
    const lead = context ? Math.min(90, scroll.clientHeight / HOUR_HEIGHT * 15) : 0;
    scroll.scrollTop = Math.max(0, (minutes - lead) / 60 * HOUR_HEIGHT);
  }

  function focusWeek(start, end) {
    const first = toKey(start);
    const last = toKey(end);
    // Use the earliest time of day in the displayed week so earlier
    // commitments in any column are not hidden by the initial scroll.
    const times = state.events.filter((e) => e.date >= first && e.date <= last && !isDeadline(e))
      .map((e) => toMinutes(e.start)).filter(Number.isFinite);
    if (times.length) focusTime(Math.min(...times));
    else focusTime(8 * 60, false);
  }

  function focusShift(shift) {
    state.date = fromKey(shift.date);
    setView("week");
    focusTime(toMinutes(shift.start));
  }

  // The date picker jumps straight to the selected day's week.
  picker.addEventListener("change", () => {
    const date = picker.value;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || toKey(fromKey(date)) !== date) {
      picker.value = toKey(state.date);
      return;
    }
    state.date = fromKey(date);
    setView("week");
    const events = eventsOn(date).filter((e) => !isDeadline(e));
    if (events.length) focusTime(toMinutes(events[0].start));
  });

  // Horizontal swipes navigate months. Vertical scrolling and pinch zoom
  // still work; no desktop drag-and-drop handlers are changed.
  view.addEventListener("touchstart", (e) => {
    touch = null;
    if (state.view !== "month" || e.touches.length !== 1) return;
    const p = e.touches[0];
    touch = { x: p.clientX, y: p.clientY, id: p.identifier };
  }, { passive: true });
  view.addEventListener("touchmove", (e) => {
    if (e.touches.length !== 1) touch = null;
  }, { passive: true });
  view.addEventListener("touchcancel", () => { touch = null; });
  view.addEventListener("touchend", (e) => {
    if (!touch || state.view !== "month") return;
    const origin = touch;
    touch = null;
    const p = Array.from(e.changedTouches).find((t) => t.identifier === origin.id);
    if (!p || e.touches.length) return;
    const dx = p.clientX - origin.x;
    const dy = p.clientY - origin.y;
    if (Math.abs(dx) < 65 || Math.abs(dx) < 1.5 * Math.abs(dy)) return;
    if (e.cancelable) e.preventDefault();
    suppressClickUntil = Date.now() + 450;
    step(dx < 0 ? 1 : -1);
  }, { passive: false });
  view.addEventListener("click", (e) => {
    if (Date.now() < suppressClickUntil && e.detail !== 0) {
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  }, true);

  // Show the chosen day's real commitments next to the proposed shift.
  // This is a preview only; it never modifies the underlying events.
  function renderCommitments(shift, date, start) {
    const list = document.getElementById("resolution-commitments-list");
    const heading = document.getElementById("resolution-commitments-title");
    if (!list || !heading) return;
    list.replaceChildren();
    if (!shift || !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
        toKey(fromKey(date)) !== date) {
      heading.textContent = "Choose a date to see your commitments";
      return;
    }
    heading.textContent = `Commitments on ${formatLongDate(date)}`;
    const others = eventsOn(date).filter((e) => e.id !== shift.id);
    const length = toMinutes(shift.end) - toMinutes(shift.start);
    const proposedStart = start ? toMinutes(start) : NaN;
    const proposedEnd = proposedStart + length;
    const valid = Number.isFinite(proposedStart) && proposedStart >= 0 &&
      length > 0 && proposedEnd <= 1440;
    const rows = others.map((e) => ({ ...e, proposed: false }));
    if (valid) rows.push({ ...shift, title: "Proposed work shift", start,
      end: addMinutes(start, length), proposed: true });
    rows.sort((a, b) => toMinutes(a.start) - toMinutes(b.start));

    function timeLabel(t) { return t === "24:00" ? "midnight" : formatTime(t); }
    for (const row of rows) {
      const li = document.createElement("li");
      const name = document.createElement("strong");
      const detail = document.createElement("small");
      name.textContent = row.title;
      detail.textContent = !row.proposed && isDeadline(row) ? "Due date reminder" :
        `${timeLabel(row.start)} – ${timeLabel(row.end)}`;
      if (row.proposed) li.classList.add("nav-proposed");
      else if (!isDeadline(row) && valid && proposedStart < toMinutes(row.end) && proposedEnd > toMinutes(row.start)) {
        li.classList.add("nav-overlap");
        detail.textContent += " · overlaps proposed shift";
      }
      li.append(name, detail);
      list.append(li);
    }
    if (!others.length) {
      const li = document.createElement("li");
      li.textContent = "No other commitments on this day.";
      list.append(li);
    }
  }

  window.calendarNavigation = { sync, focusWeek, focusShift, renderCommitments };
})();
