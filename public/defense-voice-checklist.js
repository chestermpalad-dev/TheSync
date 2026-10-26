// TheSync - AI Voice Comment Checklist
// Plain JavaScript: no frontend framework required.

(() => {
  "use strict";

  const make = (tag, className = "", value) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (value !== undefined) {
      node.textContent = String(value);
    }
    return node;
  };

  function showMessage(root, message) {
    root.replaceChildren(
      make("p", "ts-voice-state", message)
    );
  }

  async function mount(root, defenseRecordId) {
    if (!root) return;

    const id = Number(defenseRecordId);
    if (!Number.isSafeInteger(id) || id < 1) return;

    const endpoint = `/defense/voice-comments/${id}`;

    showMessage(root, "Loading voice comments...");

    let busy = false;

    async function getLatest() {
      const response = await fetch(endpoint, {
        credentials: "include",
        cache: "no-store",
      });

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(data.message || "Unable to load comments.");
      }

      return data;
    }

    async function updateCheckbox(key, field, checked) {
      if (busy) return;

      busy = true;

      root.querySelectorAll("input[type=checkbox]").forEach(input => {
        input.disabled = true;
      });

      try {
        const response = await fetch(
          `${endpoint}/${encodeURIComponent(key)}`,
          {
            method: "PATCH",
            credentials: "include",
            headers: {
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              field,
              checked,
            }),
          }
        );

        const result = await response.json();

        if (!response.ok || !result.success) {
          throw new Error(result.message || "Unable to save checkbox.");
        }

        render(await getLatest());
      } catch (error) {
        try {
          render(await getLatest());
        } catch {
          // Keep the currently displayed state.
        }

        root.prepend(
          make(
            "p",
            "ts-voice-error",
            error.message || "Could not save checkbox."
          )
        );
      } finally {
        busy = false;
      }
    }

    function checkboxCell(
      item,
      role,
      canEdit,
      checked,
      allowed,
      status
    ) {
      const cell = make("td", "ts-voice-check-cell");
      const wrapper = make("label", "ts-voice-checkbox-label");

      const input = document.createElement("input");
      input.type = "checkbox";
      input.checked = Boolean(checked);
      input.disabled = !(canEdit && allowed);

      input.setAttribute(
        "aria-label",
        `${role} completion of ${item.comment}`
      );

      if (canEdit) {
        input.addEventListener("change", () => {
          const field = role === "Student"
            ? "student"
            : "verification";

          void updateCheckbox(item.key, field, input.checked);
        });
      }

      wrapper.append(
        input,
        make("span", "ts-voice-check-status", status)
      );

      cell.append(wrapper);
      return cell;
    }

    function render(data) {
      root.replaceChildren();

      const items = Array.isArray(data.items) ? data.items : [];

      if (!items.length) {
        showMessage(root, "No actionable voice comments were identified.");
        return;
      }

      root.append(
        make(
          "p",
          "ts-voice-guidance",
          "AI-generated suggestions must be reviewed. " +
          "Students mark revisions completed. " +
          "A Chairperson or Panelist verifies them."
        )
      );

      const wrapper = make("div", "ts-voice-table-wrap");
      const table = make("table", "ts-voice-table");
      const thead = document.createElement("thead");
      const heading = document.createElement("tr");

      [
        "Student",
        "Chairperson / Panelist",
        "Comment",
      ].forEach(label => {
        heading.append(make("th", "", label));
      });

      thead.append(heading);
      table.append(thead);

      const tbody = document.createElement("tbody");

      for (const item of items) {
        const row = document.createElement("tr");

        row.append(
          checkboxCell(
            item,
            "Student",
            data.canStudentCheck,
            item.studentDone,
            true,
            item.studentDone ? "Done" : "Pending"
          )
        );

        row.append(
          checkboxCell(
            item,
            "Chairperson / Panelist",
            data.canVerify,
            item.verifiedDone,
            Boolean(item.studentDone),
            item.verifiedDone
              ? "Verified"
              : item.studentDone
                ? "For review"
                : "Waiting"
          )
        );


const commentCell = make("td", "ts-voice-comment");

commentCell.append(
  make(
    "p",
    "ts-voice-comment-text",
    item.comment
  )
);


        const details = [];

        if (item.speaker) {
          details.push(`Speaker: ${item.speaker}`);
        }

        if (item.timestamp) {
          details.push(`Time: ${item.timestamp}`);
        }

        if (item.chapter) {
          details.push(`Chapter: ${item.chapter}`);
        }

        if (details.length) {
          commentCell.append(
            make(
              "p",
              "ts-voice-details",
              details.join(" · ")
            )
          );
        }

        if (item.evidence) {
          const evidence = make("details", "ts-voice-evidence");

          evidence.append(
            make("summary", "", "View transcript evidence"),
            make("p", "", item.evidence)
          );

          commentCell.append(evidence);
        }

        if (item.verifiedDone && item.verifiedRole) {
          commentCell.append(
            make(
              "p",
              "ts-voice-details",
              `Verified by ${item.verifiedRole} (user ID ${item.verifiedBy})`
            )
          );
        }

        row.append(commentCell);
        tbody.append(row);
      }

      table.append(tbody);
      wrapper.append(table);
      root.append(wrapper);

      const verified = items.filter(x => x.verifiedDone).length;

      root.append(
        make(
          "p",
          "ts-voice-foot",
          `${verified} of ${items.length} comments verified.`
        )
      );
    }

    try {
      render(await getLatest());
    } catch (error) {
      showMessage(
        root,
        error.message || "Unable to load voice checklist."
      );
    }
  }

  window.TheSyncVoiceChecklist = { mount };
})();