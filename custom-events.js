// Load after event-management.js to use the existing save and Undo flow.
(() => {
  const byId = (id) => document.getElementById(id);

  const categories = {
    personal: {
      label: "Personal",
      color: "#6388b5",
    },
    organization: {
      label: "Organization",
      color: "#b08064",
    },
    other: {
      label: "Other",
      color: "#75818a",
    },
  };

  let editingId = null;

  const addButton = document.createElement("button");
  addButton.type = "button";
  addButton.className = "btn";
  addButton.textContent = "+ Add event";
  addButton.id = "custom-add-event";

  document.querySelector(".uploads").append(addButton);

  document.body.insertAdjacentHTML(
    "beforeend",
    `
    <style>
      #custom-event-form select {
        width: 100%;
        padding: 9px 10px;
        border: 1px solid var(--line);
        border-radius: 9px;
        background: var(--panel);
        color: var(--text);
        font: inherit;
      }

      #custom-event-form select:focus-visible {
        outline: 2px solid var(--accent);
        outline-offset: 2px;
      }
    </style>

    <dialog
      id="custom-event-dialog"
      class="em-dialog"
      aria-labelledby="custom-event-heading"
    >
      <div class="dialog-body">
        <h2 id="custom-event-heading">Add event</h2>

        <form id="custom-event-form">
          <div class="em-fields">
            <label class="em-wide">
              Event name
              <input id="custom-title" required maxlength="120">
            </label>

            <label class="em-wide">
              Date
              <input id="custom-date" type="date" required>
            </label>

            <label>
              Start time
              <input id="custom-start" type="time" required>
            </label>

            <label>
              End time
              <input id="custom-end" type="time" required>
            </label>

            <label>
              Category
              <select id="custom-category">
                <option value="personal">Personal</option>
                <option value="organization">Organization</option>
                <option value="other">Other</option>
              </select>
            </label>

            <label>
              Priority
              <select id="custom-priority">
                <option value="high">High</option>
                <option value="medium" selected>Medium</option>
                <option value="low">Low</option>
              </select>
            </label>
          </div>

          <p class="em-hint">
            An end time of midnight means the end of the selected day.
          </p>

          <p
            id="custom-error"
            class="em-error"
            role="alert"
            hidden
          ></p>

          <p
            id="custom-warning"
            class="em-warning"
            role="status"
            hidden
          ></p>

          <div class="actions">
            <button class="btn" type="button" id="custom-cancel">
              Cancel
            </button>

            <button class="btn primary" type="submit" id="custom-save">
              Add event
            </button>
          </div>
        </form>
      </div>
    </dialog>
    `,
  );

  const dialog = byId("custom-event-dialog");
  const form = byId("custom-event-form");
  const error = byId("custom-error");
  const warning = byId("custom-warning");

  const detailsCategory = document.createElement("p");
  detailsCategory.id = "custom-event-category";
  detailsCategory.hidden = true;

  byId("e-priority").after(detailsCategory);

  // Add category colors to the existing calendar legend.
  const legend = document.querySelector(".legend");

  for (const category of Object.values(categories)) {
    const item = document.createElement("li");
    const dot = document.createElement("i");

    dot.style.setProperty("--c", category.color);
    item.append(dot, document.createTextNode(category.label));
    legend.append(item);
  }

  // Show the category when opening a custom event's details.
  const originalOpenEvent = openEvent;

  openEvent = function (id) {
    const event = state.events.find((item) => item.id === id);

    const category =
      event?.id.startsWith("custom-") && categories[event.category];

    detailsCategory.hidden = !category;
    detailsCategory.textContent = category
      ? `Category: ${category.label}`
      : "";

    originalOpenEvent(id);
  };

  function readEvent() {
    const title = byId("custom-title").value.trim();
    const date = byId("custom-date").value;
    const start = byId("custom-start").value;
    const rawEnd = byId("custom-end").value;

    const end = rawEnd === "00:00" ? "24:00" : rawEnd;
    const category = byId("custom-category").value;
    const priority = byId("custom-priority").value;

    if (!title || !date || !start || !end) {
      return {
        error: "Enter an event name, date, start time, and end time.",
      };
    }

    if (toKey(fromKey(date)) !== date) {
      return { error: "Enter a valid date." };
    }

    if (toMinutes(end) <= toMinutes(start)) {
      return { error: "End time must be after start time." };
    }

    return {
      event: {
        title,
        date,
        start,
        end,
        category,
        priority,
        color: categories[category].color,
      },
    };
  }

  function preview(showErrors = false) {
    const result = readEvent();

    error.textContent = showErrors ? result.error || "" : "";
    error.hidden = !error.textContent;

    const overlaps = result.event
      ? state.events.filter(
          (event) =>
            event.id !== editingId &&
            event.date === result.event.date &&
            !isDeadline(event) &&
            toMinutes(result.event.start) < toMinutes(event.end) &&
            toMinutes(result.event.end) > toMinutes(event.start),
        )
      : [];

    warning.textContent = overlaps.length
      ? `Overlaps ${overlaps
          .map(
            (event) =>
              `${event.title} (${formatTime(event.start)} – ${formatTime(event.end)})`,
          )
          .join(", ")}. You can adjust the time or save this commitment anyway.`
      : "";

    warning.hidden = !overlaps.length;

    return result;
  }

  function openForm(event = null) {
    editingId = event?.id || null;
    form.reset();

    byId("custom-title").value = event?.title || "";
    byId("custom-date").value = event?.date || toKey(state.date);
    byId("custom-start").value = event?.start || "";

    byId("custom-end").value =
      event?.end === "24:00" ? "00:00" : event?.end || "";

    byId("custom-category").value = event?.category || "personal";

    byId("custom-priority").value = event
      ? priorityOf(event)
      : "medium";

    byId("custom-event-heading").textContent = event
      ? "Edit event"
      : "Add event";

    byId("custom-save").textContent = event
      ? "Save changes"
      : "Add event";

    preview();
    dialog.showModal();
  }

  addButton.onclick = () => openForm();

  byId("custom-cancel").onclick = () => dialog.close();

  dialog.onclick = (event) => {
    if (event.target === dialog) {
      dialog.close();
    }
  };

  form.addEventListener("input", () => preview());

  // Use this form when editing custom events, including their category.
  byId("em-edit").addEventListener(
    "click",
    (click) => {
      const event = state.events.find(
        (item) => item.id === openEventId,
      );

      if (!event?.id.startsWith("custom-")) return;

      click.stopImmediatePropagation();
      byId("event-dialog").close();
      openForm(event);
    },
    true,
  );

  form.onsubmit = (submit) => {
    submit.preventDefault();

    const result = preview(true);

    if (result.error) return;

    const previous =
      editingId &&
      state.events.find((event) => event.id === editingId);

    if (editingId && !previous) {
      error.textContent =
        "This event no longer exists. Close the form and try again.";
      error.hidden = false;
      return;
    }

    const event = {
      ...previous,
      ...result.event,
      id: editingId || `custom-${crypto.randomUUID()}`,
    };

    state.events = editingId
      ? state.events.map((item) =>
          item.id === editingId ? event : item,
        )
      : state.events.concat(event);

    saveEvents(editingId ? "Event updated." : "Event added.");

    dialog.close();
    state.date = fromKey(event.date);
    render();

    const scroll = byId("week-scroll");

    if (scroll) {
      scroll.scrollTop = Math.max(
        0,
        (toMinutes(event.start) / 60 - 1.5) * HOUR_HEIGHT,
      );
    }
  };
})();