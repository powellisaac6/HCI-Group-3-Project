// Load last, after custom-events.js and the existing calendar modules.
(() => {
  const sidebar = document.querySelector("aside");
  const conflictAlert = document.getElementById("conflict-alert");
  const dueAlert = document.getElementById("due-alert");
  const upcoming = document.getElementById("upcoming");
  let previousConflicts = new Set();

  function makeSection(id, title) {
    const section = document.createElement("details");
    section.id = id;
    section.className = "sidebar-section";

    const summary = document.createElement("summary");
    const label = document.createElement("span");
    label.className = "sidebar-section-label";
    label.textContent = title;

    const badge = document.createElement("span");
    badge.className = "sidebar-section-count";

    const arrow = document.createElement("span");
    arrow.className = "sidebar-section-arrow";
    arrow.textContent = "⌄";
    arrow.setAttribute("aria-hidden", "true");

    const content = document.createElement("div");
    content.className = "sidebar-section-content";

    summary.append(label, badge, arrow);
    section.append(summary, content);
    return { section, summary, label, badge, content };
  }

  const conflicts = makeSection("sidebar-conflicts", "Conflicts");
  const deadlines = makeSection("sidebar-deadlines", "Upcoming deadlines");

  sidebar.insertBefore(conflicts.section, conflictAlert);
  sidebar.insertBefore(deadlines.section, dueAlert);
  conflicts.content.append(conflictAlert);
  deadlines.content.append(dueAlert, upcoming);

  const deadlineNote = document.createElement("p");
  deadlineNote.className = "sidebar-section-note";
  deadlineNote.setAttribute("role", "status");
  deadlines.content.append(deadlineNote);

  const announcement = document.createElement("p");
  announcement.className = "sidebar-screen-reader";
  announcement.setAttribute("role", "status");
  announcement.setAttribute("aria-live", "polite");
  sidebar.append(announcement);

  function syncSections() {
    const count = state.conflicts.length;
    const ready = state.events.some(isSchool) && state.events.some(isWork);
    const signatures = state.conflicts.map(
      (conflict) => `${conflict.id}:${conflict.date}:${conflict.start}:${conflict.end}`,
    );
    const hasNewConflict = signatures.some((id) => !previousConflicts.has(id));

    conflicts.section.classList.toggle("has-conflicts", count > 0);
    conflicts.label.textContent = count ? "⚠ Conflicts" : "Conflicts";
    conflicts.badge.textContent = ready ? String(count) : "Setup needed";
    conflicts.summary.setAttribute(
      "aria-label",
      ready ? `Conflicts, ${count} upcoming` : "Conflicts, upload both schedules",
    );

    // Open once when new conflicts appear. Later navigation preserves the
    // user's choice to collapse the section.
    if (hasNewConflict) {
      conflicts.section.open = true;
      announcement.textContent =
        `${count} upcoming schedule conflict${count === 1 ? "" : "s"}. Expand Conflicts to review or reschedule.`;
    } else if (!count && previousConflicts.size) {
      announcement.textContent = "No upcoming schedule conflicts.";
    }
    previousConflicts = new Set(signatures);

    const total = state.events.filter(
      (event) => isDeadline(event) && event.date >= todayKey(),
    ).length;
    const displayed = upcoming.querySelectorAll("[data-deadline]").length;
    deadlines.badge.textContent = String(total);
    deadlines.summary.setAttribute("aria-label", `Upcoming deadlines, ${total}`);
    deadlineNote.textContent = total
      ? displayed < total ? `Showing the next ${displayed} of ${total} deadlines.` : ""
      : "No upcoming deadlines. Upload a syllabus to add assignment due dates.";
    deadlineNote.hidden = !deadlineNote.textContent;
  }

  // Existing rendering and click handlers continue to update the same nodes.
  const originalRender = render;
  render = function () {
    originalRender();
    syncSections();
  };
  syncSections();
})();
