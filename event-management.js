// Section 5: event editing, change confirmation, drag-and-drop, and undo.
// Uses the existing calendar state and rendering functions from app.js.
(() => {
  const byId = (id) => document.getElementById(id);
  const clone = (events) => JSON.parse(JSON.stringify(events));
  const serialize = (events) => JSON.stringify(events);
  let saved = clone(state.events);
  let previous = null;
  let editingId = null;
  let drag = null;
  let highlighted = null;
  let resolveConfirmation = null;

  document.body.insertAdjacentHTML(
    "beforeend",
    `
    <dialog id="em-confirm" class="em-dialog" aria-labelledby="em-confirm-title">
      <div class="dialog-body">
        <h2 id="em-confirm-title"></h2>
        <p id="em-confirm-message" class="em-message"></p>
        <details id="em-confirm-details" hidden>
          <summary id="em-confirm-summary"></summary>
          <ul id="em-confirm-list" class="em-confirm-list"></ul>
        </details>
        <div class="actions">
          <button type="button" class="btn" id="em-confirm-cancel" autofocus>Cancel</button>
          <button type="button" class="btn primary" id="em-confirm-apply">Confirm</button>
        </div>
      </div>
    </dialog>
    <dialog id="em-editor" class="em-dialog" aria-labelledby="em-editor-title">
      <div class="dialog-body">
        <h2 id="em-editor-title">Edit event</h2>
        <form id="em-form">
                    <div class="em-fields">
            <label class="em-wide">Event name<input id="em-title" required maxlength="120"></label>
            <label class="em-wide">Date<input id="em-date" type="date" required></label>
            <label>Start time<input id="em-start" type="time" required></label>
            <label>End time<input id="em-end" type="time" required></label>
            <label class="em-wide">Priority
              <select id="em-priority">
                <option value="high">High</option>
                <option value="medium">Medium</option>
                <option value="low">Low</option>
              </select>
            </label>
          </div>
          <p class="em-hint">An end time of midnight means the end of the selected day.</p>
          <div class="em-preview" aria-label="Change preview">
            <h3>Review your changes</h3>
            <p><strong>Before</strong><span id="em-before"></span></p>
            <p><strong>After</strong><span id="em-after"></span></p>
          </div>
          <p id="em-warning" role="status" class="em-warning" hidden></p>
          <p id="em-error" role="alert" class="em-error" hidden></p>
          <div class="actions">
            <button class="btn" type="button" id="em-edit-cancel">Cancel</button>
            <button class="btn primary" type="submit" id="em-edit-save">Save changes</button>
          </div>
        </form>
      </div>
    </dialog>
    <div id="em-toast" class="em-toast" hidden>
      <span id="em-toast-message" role="status" aria-live="polite"></span>
      <button class="btn em-undo" type="button" id="em-undo">Undo</button>
      <button class="em-dismiss" type="button" id="em-dismiss" aria-label="Dismiss notification">×</button>
    </div>
  `,
  );

  const editor = byId("em-editor");
  const confirmDialog = byId("em-confirm");
  const toast = byId("em-toast");
  const details = byId("event-dialog");

  // Confirmations are modal; cancelling (including Escape) never mutates state.
  function confirm(
    title,
    message,
    button = "Confirm",
    destructive = false,
    affected = [],
  ) {
    if (confirmDialog.open) return Promise.resolve(false);
    byId("em-confirm-title").textContent = title;
    byId("em-confirm-message").textContent = message;
    const affectedDetails = byId("em-confirm-details");
    affectedDetails.hidden = !affected.length;
    affectedDetails.open = false;
    byId("em-confirm-summary").textContent =
      `Review ${affected.length} affected event(s)`;
    const list = byId("em-confirm-list");
    list.replaceChildren(
      ...[...affected]
        .sort(
          (a, b) =>
            a.date.localeCompare(b.date) || a.start.localeCompare(b.start),
        )
        .map((item) => {
          const row = document.createElement("li");
          row.textContent = describe(item);
          return row;
        }),
    );
    const apply = byId("em-confirm-apply");
    apply.textContent = button;
    apply.className = `btn ${destructive ? "danger" : "primary"}`;
    return new Promise((resolve) => {
      resolveConfirmation = resolve;
      confirmDialog.returnValue = "cancel";
      confirmDialog.showModal();
    });
  }
  byId("em-confirm-cancel").onclick = () => confirmDialog.close("cancel");
  byId("em-confirm-apply").onclick = () => confirmDialog.close("confirm");
  confirmDialog.addEventListener("close", () => {
    const resolve = resolveConfirmation;
    resolveConfirmation = null;
    if (resolve) resolve(confirmDialog.returnValue === "confirm");
  });

  function notify(message, canUndo) {
    toast.hidden = false;
    byId("em-toast-message").textContent = message;
    byId("em-undo").hidden = !canUndo;
    document.querySelectorAll(".em-inline-undo").forEach((button) => {
      button.hidden = !canUndo;
    });
  }

  // saveEvents calls this before writing localStorage. All calendar mutations
  // share one undo snapshot, including imports, checkpoint changes and shifts.
  function record(message = "Calendar updated.") {
    if (serialize(saved) === serialize(state.events)) return;
    previous = clone(saved);
    saved = clone(state.events);
    notify(message, true);
  }

  function undo() {
    if (previous === null) return;
    state.events = clone(previous);
    previous = null;
    saved = clone(state.events); // don't record undo as a new change
    document
      .querySelectorAll("dialog[open]")
      .forEach((dialog) => dialog.close());
    saveEvents();
    render();
    notify("Last change undone.", false);
  }

  byId("em-undo").onclick = undo;
  byId("em-dismiss").onclick = () => {
    toast.hidden = true;
  };

  // Modal dialogs block clicks on the floating toast, so expose Undo there too.
  for (const selector of [
    "#s-step3 .actions",
    "#resolution-success-dialog .actions",
  ]) {
    const actions = document.querySelector(selector);
    if (!actions) continue;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "btn em-inline-undo";
    button.textContent = "Undo last change";
    button.hidden = true;
    button.onclick = undo;
    actions.prepend(button);
  }

  // Keep a persistent undo control accessible even if the toast is dismissed.
  const undoButton = document.createElement("button");
  undoButton.type = "button";
  undoButton.id = "em-sidebar-undo";
  undoButton.className = "btn em-inline-undo";
  undoButton.textContent = "Undo last change";
  undoButton.hidden = true;
  undoButton.onclick = undo;
  byId("reset").before(undoButton);

  const eventActions = document.querySelector("#e-main-step > .actions");
  eventActions.insertAdjacentHTML(
    "afterbegin",
    `
    <button class="btn danger" type="button" id="em-delete">Delete event</button>
    <button class="btn" type="button" id="em-edit">Edit event</button>
  `,
  );

  const getEvent = (id) => state.events.find((event) => event.id === id);
  const describe = (event) =>
    `${event.title}\n${formatLongDate(event.date)} · ${formatTime(event.start)} – ${formatTime(event.end)}`;
  const isAfterDeadline = (mini, deadline) =>
    mini.date > deadline.date ||
    (mini.date === deadline.date && mini.end > deadline.start);
  const affectedMinis = (event) =>
    state.events.filter(
      (mini) => mini.parent === event.id && isAfterDeadline(mini, event),
    );

  function setError(message = "") {
    byId("em-error").textContent = message;
    byId("em-error").hidden = !message;
  }

  function proposedEvent() {
    const original = getEvent(editingId);
    if (!original) return null;
    const title = byId("em-title").value.trim();
    const date = byId("em-date").value;
    const start = byId("em-start").value;
    const rawEnd = byId("em-end").value;
    const end = rawEnd === "00:00" ? "24:00" : rawEnd;
    if (
      !title ||
      !date ||
      !start ||
      !end ||
      toKey(fromKey(date)) !== date ||
      toMinutes(start) >= toMinutes(end)
    )
      return null;
    return {
      ...original,
      title,
      date,
      start,
      end,
      priority: byId("em-priority").value,
    };
  }

  function updatePreview() {
    const original = getEvent(editingId);
    const next = proposedEvent();
    byId("em-after").textContent = next
      ? describe(next)
      : "Enter a valid name, date and time range.";
    byId("em-edit-save").disabled =
      !next || serialize(next) === serialize(original);
    setError();
    const warnings = [];
    if (next) {
      if (isWork(next))
        warnings.push(
          "This changes your personal calendar only. Confirm shift changes with your employer.",
        );
      const parent = next.parent && getEvent(next.parent);
      if (parent && isAfterDeadline(next, parent)) {
        warnings.push(
          "A checkpoint must finish before its assignment deadline.",
        );
        byId("em-edit-save").disabled = true;
      }
      const removed = affectedMinis(next);
      if (removed.length)
        warnings.push(
          `${removed.length} checkpoint(s) after the new deadline will be removed. Undo can restore them.`,
        );
      const updated = state.events
        .filter((e) => !removed.includes(e))
        .map((e) => (e.id === next.id ? next : e));
      const conflicts = findConflicts(updated).filter(
        (c) => c.school.id === next.id || c.work.id === next.id,
      );
      if (conflicts.length)
        warnings.push(
          `This event has ${conflicts.length} schedule conflict(s). You can review them on the calendar.`,
        );
    }
    byId("em-warning").textContent = warnings.join("\n");
    byId("em-warning").hidden = !warnings.length;
  }

  function openEditor(id, proposed = null) {
    const original = getEvent(id);
    if (!original) return;
    editingId = id;
    const event = proposed || original;
    byId("em-title").value = event.title;
    byId("em-date").value = event.date;
    byId("em-start").value = event.start;
    byId("em-end").value = event.end === "24:00" ? "00:00" : event.end;
    byId("em-priority").value = priorityOf(event);
    byId("em-before").textContent = describe(original);
    byId("em-editor-title").textContent = proposed
      ? "Review event move"
      : "Edit event";
    updatePreview();
    editor.showModal();
  }

  byId("em-edit").onclick = () => openEditor(openEventId);
  byId("em-edit-cancel").onclick = () => editor.close();
  byId("em-form").addEventListener("input", updatePreview);
  byId("em-form").onsubmit = (event) => {
    event.preventDefault();
    const next = proposedEvent();
    if (!next)
      return setError(
        "Enter a valid event and make sure its end is after its start.",
      );
    const parent = next.parent && getEvent(next.parent);
    if (parent && isAfterDeadline(next, parent))
      return setError("The checkpoint must finish before its deadline.");
    const removed = affectedMinis(next);
    state.events = state.events
      .filter((e) => !removed.includes(e))
      .map((e) => (e.id === next.id ? next : e));
    saveEvents("Event updated.");
    editor.close();
    if (details.open) details.close();
    // Show the edited event on its new date and focus its time in week view.
    state.date = fromKey(next.date);
    render();
    const scroll = byId("week-scroll");
    if (scroll)
      scroll.scrollTop = Math.max(
        0,
        (toMinutes(next.start) / 60 - 1.5) * HOUR_HEIGHT,
      );
  };

  byId("em-delete").onclick = async () => {
    const event = getEvent(openEventId);
    if (!event) return;
    const children = state.events.filter((e) => e.parent === event.id);
    const message =
      `Remove this event from your calendar?\n\n${describe(event)}` +
      (children.length
        ? `\n\nIts ${children.length} linked checkpoint(s) will also be removed.`
        : "");
    if (
      !(await confirm("Delete event?", message, "Delete event", true, [
        event,
        ...children,
      ]))
    )
      return;
    state.events = state.events.filter(
      (e) => e.id !== event.id && e.parent !== event.id,
    );
    saveEvents("Event deleted.");
    details.close();
    render();
  };

  // Native desktop drag-and-drop. Drop opens the same editor, so nothing is
  // committed until the user reviews and saves the proposed date/time.
  const view = byId("view");
  const dropTarget = (event) =>
    event.target.closest(".cell[data-date], .day-col[data-date]");
  function clearHighlight() {
    highlighted?.classList.remove("em-drop-target");
    highlighted = null;
  }
  view.addEventListener("dragstart", (event) => {
    const item = event.target.closest("[data-id][draggable=true]");
    const original = item && getEvent(item.dataset.id);
    if (!original) return;
    drag = {
      id: original.id,
      offset: item.classList.contains("week-event")
        ? event.clientY - item.getBoundingClientRect().top
        : 0,
    };
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", original.id);
    item.classList.add("em-dragging");
  });
  view.addEventListener("dragover", (event) => {
    const target = dropTarget(event);
    if (!drag || !target) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    if (target !== highlighted) {
      clearHighlight();
      highlighted = target;
      target.classList.add("em-drop-target");
    }
  });
  view.addEventListener("dragleave", (event) => {
    if (highlighted && !highlighted.contains(event.relatedTarget))
      clearHighlight();
  });
  view.addEventListener("dragend", () => {
    drag = null;
    clearHighlight();
    view
      .querySelectorAll(".em-dragging")
      .forEach((item) => item.classList.remove("em-dragging"));
  });
  view.addEventListener("drop", (event) => {
    const target = dropTarget(event);
    const original = drag && getEvent(drag.id);
    if (!target || !original) return;
    event.preventDefault();
    const next = { ...original, date: target.dataset.date };
    if (target.classList.contains("day-col")) {
      const length = toMinutes(original.end) - toMinutes(original.start);
      const y =
        event.clientY - target.getBoundingClientRect().top - drag.offset;
      const minute = Math.max(
        0,
        Math.min(1440 - length, Math.round((y / HOUR_HEIGHT) * 4) * 15),
      );
      next.start = addMinutes("00:00", minute);
      next.end = addMinutes(next.start, length);
    }
    clearHighlight();
    drag = null;
    view
      .querySelectorAll(".em-dragging")
      .forEach((item) => item.classList.remove("em-dragging"));
    openEditor(original.id, next);
  });
  // Keyboard access to event details; the editor is also a touch-friendly
  // alternative to native drag-and-drop.
  view.addEventListener("keydown", (event) => {
    const item = event.target.closest("[data-id][role=button]");
    if (item && (event.key === "Enter" || event.key === " ")) {
      event.preventDefault();
      openEvent(item.dataset.id);
    }
  });

  window.eventManagement = { record, confirm };
})();
