// Load after app.js. Changes only the calendar, not employer's schedule.
(() => {
  const $ = (id) => document.getElementById(id);
  const showButton = $("c-show");
  if (!showButton) return;

  showButton.classList.remove("primary");
  showButton.insertAdjacentHTML(
    "afterend",
    '<button class="btn primary" id="c-reschedule">Reschedule shift</button>',
  );

  document.body.insertAdjacentHTML("beforeend", `
    <dialog id="resolution-dialog">
      <div class="dialog-body">
        <h2>Reschedule work shift</h2>
        <p>Choose a new date or start time. The shift length stays the same.</p>
        <form id="resolution-form">
          <label>New date <input id="resolution-date" type="date" required></label>
          <label>New start time <input id="resolution-start" type="time" required></label>
          <button class="btn" id="resolution-suggest" type="button">Find available time</button>
          <p id="resolution-suggestion" role="status"></p>
          <p id="resolution-preview" aria-live="polite"></p>
          <section class="resolution-commitments" aria-labelledby="resolution-commitments-title">
            <h3 id="resolution-commitments-title">Daily commitments</h3>
            <ul id="resolution-commitments-list"></ul>
          </section>
          <p id="resolution-error" role="alert" hidden></p>
          <p class="resolution-note">This only updates your calendar. Confirm changes with your employer.</p>
          <div class="actions">
            <button class="btn" id="resolution-cancel" type="button">Cancel</button>
            <button class="btn primary" type="submit">Save new shift</button>
          </div>
        </form>
      </div>
    </dialog>
    <dialog id="resolution-success-dialog">
      <div class="dialog-body resolution-success-content">
        <div class="resolution-success-icon" aria-hidden="true">✓</div>
        <h2>Conflict resolved!</h2>
        <p id="resolution-success-message" role="status"></p>
        <p class="resolution-note">Confirm the new shift with your employer.</p>
        <div class="actions">
          <button class="btn" id="resolution-other">Other conflicts</button>
          <button class="btn primary" id="resolution-calendar">View calendar</button>
        </div>
      </div>
    </dialog>
  `);

  const dialog = $("resolution-dialog");
  const success = $("resolution-success-dialog");
  let shiftId;
  let movedShift;
  const getShift = () => state.events.find((e) => e.id === shiftId);
  const duration = (e) => toMinutes(e.end) - toMinutes(e.start);

  function showError(message = "") {
    $("resolution-error").textContent = message;
    $("resolution-error").hidden = !message;
  }

  function updatePreview() {
    const shift = getShift();
    const start = $("resolution-start").value;
    const date = $("resolution-date").value;
    window.calendarNavigation.renderCommitments(shift, date, start);
    const error = shiftTimeError(shift, date, start);
    showError(error);
    $("resolution-form").querySelector("[type=submit]").disabled = Boolean(error);
    if (!shift || !start || !date) {
      $("resolution-preview").textContent = "";
      return;
    }
    const length = duration(shift);
    const end = toMinutes(start) + length;
    $("resolution-preview").textContent =
      end > 1440 || length <= 0
        ? "This shift would run past midnight. Try an earlier time."
        : `Shift: ${formatTime(start)} – ${formatTime(addMinutes(start, length))} ` +
          `(${Math.floor(length / 60)} hr${length % 60 ? ` ${length % 60} min` : ""})`;
  }

  function suggestTime(firstDate, dayCount = 8) {
    const shift = getShift();
    if (!shift) return;
    const slot = suggestShiftTime(shift, state.events, firstDate, dayCount);
    if (slot) {
      $("resolution-date").value = slot.date;
      $("resolution-start").value = slot.start;
    }
    $("resolution-suggestion").textContent = slot
      ? "Suggested available time. Review it before saving. Suggestions run between 9 AM and 10 PM."
      : "No daytime slot found in this search. Choose another date or enter a free time manually.";
    updatePreview();
  }

  function openResolution(id) {
    const shift = state.events.find((e) => e.id === id && isWork(e));
    if (!shift) return;
    shiftId = shift.id;
    $("resolution-date").value = shift.date;
    $("resolution-start").value = shift.start;
    suggestTime(shift.date < todayKey() ? todayKey() : shift.date);
    dialog.showModal();
  }
  window.shiftResolution = { open: openResolution };
  $("c-reschedule").onclick = () => {
    if (openConflict) openResolution(openConflict.work.id);
  };
  $("resolution-suggest").onclick = () => {
    const date = $("resolution-date").value;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || toKey(fromKey(date)) !== date) return;
    suggestTime(date);
  };

  for (const id of ["resolution-date", "resolution-start"]) {
    $(id).oninput = () => {
      $("resolution-suggestion").textContent = "";
      updatePreview();
    };
  }
  $("resolution-cancel").onclick = () => dialog.close();

  $("resolution-form").onsubmit = async (event) => {
    event.preventDefault();
    const shift = getShift();
    if (!shift) return showError("Shift not found. Reopen the conflict and try again.");

    const date = $("resolution-date").value;
    const start = $("resolution-start").value;
    const error = shiftTimeError(shift, date, start);
    if (error) return showError(error);
    const length = duration(shift);

    const end = addMinutes(start, length);
    if (!await window.eventManagement.confirm(
      "Confirm shift change?",
      `Before: ${formatLongDate(shift.date)}, ${formatTime(shift.start)} – ${formatTime(shift.end)}\n\nAfter: ${formatLongDate(date)}, ${formatTime(start)} – ${formatTime(end)}\n\nThis changes only your personal calendar. Confirm with your employer.`,
      "Apply shift change",
    )) return;
    movedShift = { ...shift, date, start, end };
    state.events = state.events.map((e) => e.id === shift.id ? movedShift : e);
    saveEvents("Shift rescheduled.");
    window.calendarNavigation.focusShift(movedShift);

    $("resolution-success-message").textContent =
      `Your shift was moved to ${formatLongDate(date)}, ` +
      `${formatTime(start)} – ${formatTime(movedShift.end)}. The overlap is gone.`;
    dialog.close();
    if ($("conflicts-dialog").open) $("conflicts-dialog").close();
    success.showModal();
  };

  $("resolution-other").onclick = () => {
    success.close();
    openConflicts();
  };
  $("resolution-calendar").onclick = () => {
    if (!movedShift) return;
    success.close();
    window.calendarNavigation.focusShift(movedShift);
  };
  for (const box of [dialog, success]) {
    box.onclick = (e) => { if (e.target === box) box.close(); };
  }
})();