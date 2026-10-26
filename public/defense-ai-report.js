// TheSync: post-defense AI documentation for existing report/details pages.
// No framework or changes to PDF.js/manual comment logic.
(() => {
  "use strict";
  const defenseRecordId = Number(
    new URLSearchParams(window.location.search).get("defenseRecordId"),
  );
  if (!Number.isSafeInteger(defenseRecordId) || defenseRecordId < 1) return;
  const root = document.querySelector(".content-wrapper");
  if (!root) return;

  const target = document.createElement("section");
  target.id = "thesyncAiReport";
  target.className = "thesync-ai";
  // The separate Voice-Assisted Summary page already has its own page heading.
  // Do not render a second "Post-defense documentation" header or status banner there.
  const isVoiceSummaryPage = document.body.classList.contains("ts-voice-page");
  target.innerHTML = `${isVoiceSummaryPage ? "" : `<div class="thesync-ai-head"><div>
    <p class="thesync-ai-eyebrow">POST-DEFENSE DOCUMENTATION</p>
    <h2>Voice-Assisted Defense Analysis</h2>
    <p class="thesync-ai-intro">The transcript and generated results are available after audio processing. AI-generated suggestions must be reviewed against the recorded defense.</p>
  </div><span class="thesync-ai-status" id="thesyncAiStatus">Checking...</span></div>
  <p id="thesyncAiMessage" class="thesync-ai-message" role="status">Loading defense analysis...</p>`}
  <div id="thesyncAiContents"></div>`;

  // Styling for the separate Voice-Assisted Summary page only.
  // Keep the same TheSync color system and leave all other report pages unchanged.
  if (isVoiceSummaryPage && !document.getElementById("thesyncVoiceReportStyle")) {
    const voiceStyle = document.createElement("style");
    voiceStyle.id = "thesyncVoiceReportStyle";
    voiceStyle.textContent = `
      .ts-voice-page #thesyncAiReport {
        margin: 8px 0 24px !important;
        min-width: 0;
      }
      .ts-voice-page #thesyncAiReport .thesync-ai-layout {
        display: flex !important;
        flex-direction: column !important;
        gap: 16px !important;
      }
      .ts-voice-page #thesyncAiReport .thesync-ai-layout > .thesync-ai-panel {
        order: 0 !important; /* source order: Voice Record, Summary, Comments */
        width: 100% !important;
        min-width: 0 !important;
        margin: 0 !important;
        padding: 22px 24px !important;
        box-sizing: border-box;
        border: 1px solid #dee7e0 !important;
        border-radius: 14px !important;
        background: #fff !important;
        box-shadow: 0 3px 14px rgba(28, 62, 40, 0.045) !important;
      }
      .ts-voice-page #thesyncAiReport .thesync-ai-layout > .thesync-ai-recording {
        border-color: #cfe2d4 !important;
      }
      .ts-voice-page #thesyncAiReport .thesync-ai-panel > h3 {
        margin: 0 0 12px !important;
        color: #1f3327 !important;
        font-size: 16px !important;
        font-weight: 750 !important;
        letter-spacing: -0.01em;
        line-height: 1.35;
      }
      .ts-voice-page #thesyncAiReport .thesync-ai-recording .thesync-ai-intro {
        margin: 0 0 16px !important;
        color: #65766b !important;
        font-size: 13px !important;
        line-height: 1.65 !important;
      }
      .ts-voice-page #thesyncAiReport .thesync-ai-audio-shell {
        padding: 12px 14px;
        border: 1px solid #e2ebe5;
        border-radius: 12px;
        background: #f7faf8;
      }
      .ts-voice-page #thesyncAiReport .thesync-ai-recording audio {
        display: block;
        width: 100% !important;
        max-width: none !important;
      }
      .ts-voice-page #thesyncAiReport .thesync-ai-summary > p {
        margin: 0 !important;
        color: #35463b;
        font-size: 13px;
        line-height: 1.85 !important;
        white-space: pre-line;
      }
      .ts-voice-page #thesyncAiReport .thesync-ai-checklist-panel {
        overflow-x: auto;
      }
      @media (max-width: 760px) {
        .ts-voice-page #thesyncAiReport .thesync-ai-layout > .thesync-ai-panel {
          padding: 16px !important;
        }
        .ts-voice-page #thesyncAiReport .thesync-ai-audio-shell {
          padding: 10px;
        }
      }
    `;
    document.head.appendChild(voiceStyle);
  }
// =========================================================
// THESYNC - AI REPORT POSITION
// Works for Chairperson, Panelist, and Student
// =========================================================

const footerActions = root.querySelector(
  ".completed-defense-footer-actions, " +
  ".student-completed-defense-footer-actions"
);

if (footerActions) {

  // Show AI analysis before the buttons.
  // Buttons remain at the very bottom.
  footerActions.insertAdjacentElement(
    "beforebegin",
    target
  );

} else {

  // Full Details pages have no footer buttons.
  root.appendChild(target);

}

  const statusEl = target.querySelector("#thesyncAiStatus");
  const messageEl = target.querySelector("#thesyncAiMessage");
  const contentEl = target.querySelector("#thesyncAiContents");
  let refreshTimer = null;
  let lastLoadedStatus = null;
  let inFlight = false;

  function esc(input) {
    return String(input == null ? "" : input).replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[c],
    );
  }
  function time(ms) {
    const sec = Math.max(0, Math.floor(Number(ms) / 1000 || 0));
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    return h > 0
      ? [h, m, s].map((n) => String(n).padStart(2, "0")).join(":")
      : [m, s].map((n) => String(n).padStart(2, "0")).join(":");
  }
  function parseTime(value) {
    if (!value) return null;
    const m = String(value)
      .trim()
      .match(/^\[?(?:(\d{1,2}):)?(\d{1,2}):(\d{2})\]?$/);
    if (!m) return null;
    return (Number(m[1] || 0) * 60 + Number(m[2])) * 60 + Number(m[3]);
  }
  function empty(note) {
    return `<p class="thesync-ai-empty">${esc(note)}</p>`;
  }
  function evidenceHtml(item) {
    const hasText = String(item.evidence || "").trim();
    const timestamp = String(item.timestamp || "").trim();
    const speaker = String(item.speaker || "").trim();
    const seconds = parseTime(timestamp);
    return `<div class="thesync-ai-evidence">
      ${hasText ? `<p><strong>Transcript excerpt:</strong> “${esc(hasText)}”</p>` : ""}
      ${
        speaker || timestamp
          ? `<p><span>${speaker ? esc(speaker) : "Speaker not specified"}</span>
      ${timestamp ? (seconds !== null ? `<button class="thesync-ai-seek" type="button" data-seconds="${seconds}">${esc(timestamp)} ↗</button>` : `<span>${esc(timestamp)}</span>`) : ""}</p>`
          : ""
      }
    </div>`;
  }
  function listHtml(items, title, prop) {
    const arr = Array.isArray(items) ? items : [];
    return `<section class="thesync-ai-panel"><h3>${esc(title)} <small>${arr.length}</small></h3>
      ${
        arr.length
          ? `<ol class="thesync-ai-items">${arr
              .map((item) => {
                const label =
                  (prop === "description" ? item.title : item[prop]) ||
                  item.title ||
                  "";
                const description =
                  prop === "description" ? item.description : item.description;
                return `<li><strong>${esc(label)}</strong>
           ${description ? `<p>${esc(description)}</p>` : ""}
           ${item.category || item.chapter ? `<p class="thesync-ai-meta">${item.category ? esc(item.category) : ""}${item.chapter ? ` · Chapter ${esc(item.chapter)}` : ""}</p>` : ""}
           ${evidenceHtml(item)}
         </li>`;
              })
              .join("")}</ol>`
          : empty("No items were identified in the transcript.")
      }</section>`;
  }
  function conceptsHtml(concepts) {
    const arr = Array.isArray(concepts) ? concepts : [];
    return `<section class="thesync-ai-panel"><h3>Normalized Key Concepts <small>${arr.length}</small></h3>
      ${
        arr.length
          ? `<div class="thesync-ai-concepts">${arr
              .map(
                (c) => `
        <details class="thesync-ai-concept"><summary>${esc(c.normalized_concept || c.concept)}
          <span>${Number(c.mention_count) || 0} mention(s)</span></summary>
          ${
            Array.isArray(c.mentions) && c.mentions.length
              ? `<ul>${c.mentions
                  .map(
                    (m) => `
            <li>${Number.isFinite(Number(m.timestamp_ms)) && m.timestamp_ms !== null ? `<button class="thesync-ai-seek" type="button" data-seconds="${Math.max(0, Math.floor(Number(m.timestamp_ms) / 1000))}">${time(m.timestamp_ms)} ↗</button>` : ""}
            <span>${esc(m.source_text || "Evidence text unavailable")}</span></li>`,
                  )
                  .join("")}</ul>`
              : empty("No linked evidence was saved.")
          }
         </details>`,
              )
              .join("")}</div>`
          : empty("Key concepts are not available yet.")
      }</section>`;
  }
  function transcriptHtml(data) {
    const rows = Array.isArray(data.utterances) ? data.utterances : [];
    return `<section class="thesync-ai-panel thesync-ai-transcript">
      <h3>Full Defense Transcript <small>${rows.length} utterances</small></h3>
      <p class="thesync-ai-intro">Speaker labels are automatic and may not identify the actual panelists. Click a timestamp to play that part of the recording.</p>
      <details><summary class="thesync-ai-expand">Show transcript</summary>
        ${
          rows.length
            ? `<div class="thesync-ai-utterances">${rows
                .map(
                  (row) => `
          <article><button type="button" class="thesync-ai-seek" data-seconds="${Math.max(0, Math.floor(Number(row.start_ms || 0) / 1000))}">${time(row.start_ms)} ↗</button>
          <strong>Speaker ${esc(row.speaker_label || "Unknown")}</strong><p>${esc(row.transcript_text)}</p></article>`,
                )
                .join("")}</div>`
            : `<pre class="thesync-ai-fallback">${esc(data.transcript?.text || "")}</pre>`
        }
      </details></section>`;
  }
  function render(data) {
    const state = String(data.aiStatus || "NONE").toUpperCase();
    lastLoadedStatus = state;
    if (statusEl) {
      statusEl.textContent = state.replace(/_/g, " ");
      statusEl.dataset.state = state;
    }
    const messages = {
      NONE: "Audio processing has not started.",
      PENDING: "Recording queued for transcription.",
      TRANSCRIBING: "AssemblyAI is preparing the defense transcript.",
      TRANSCRIBED: "Transcript ready; analyzing discussion and key concepts.",
      ANALYZING: "Generating AI report and normalized key concepts.",
      COMPLETED:
        "Voice-assisted analysis completed. Review the evidence before approving revisions.",
      FAILED:
        "AI processing encountered an error. The completed defense and manual annotations remain saved.",
    };
    if (messageEl) {
      messageEl.textContent =
        messages[state] || "Processing status is being updated.";
    }
    const ai = data.analysis || {};

    // Put the recording FIRST. The instruction sits above the native audio player.
    // Follow with Overall Summary, then the persistent revision checklist.
    const html = `
  <div class="thesync-ai-layout">

    <!-- 1. VOICE RECORD -->
    <section class="thesync-ai-panel thesync-ai-recording">
      <h3>Voice Record</h3>
      <p class="thesync-ai-intro">
        Official defense recording. Review the audio when checking the AI-generated comments.
      </p>
      ${
        data.recordingAvailable && data.recordingUrl
          ? `<div class="thesync-ai-audio-shell">
              <audio controls preload="metadata" id="thesyncAiAudio"
                src="${esc(data.recordingUrl)}"></audio>
             </div>`
          : empty("The finalized recording is not available yet.")
      }
    </section>

    <!-- 2. OVERALL SUMMARY -->
    <section class="thesync-ai-panel thesync-ai-summary">
      <h3>Overall Summary</h3>
      ${
        ai.overallSummary
          ? `<p>${esc(ai.overallSummary)}</p>`
          : empty("Summary will appear when analysis is complete.")
      }
    </section>

    <!-- 3. SUMMARY OF COMMENTS / REVISION CHECKLIST -->
    <section class="thesync-ai-panel thesync-ai-checklist-panel">
      <h3>Summary of Comments</h3>
      <div id="thesyncVoiceChecklistMount">Loading voice comments...</div>
    </section>

  </div>
`;

    contentEl.innerHTML = html;

    // Load persistent AI voice comment checklist.
    if (state === "COMPLETED" && window.TheSyncVoiceChecklist) {
      window.TheSyncVoiceChecklist.mount(
        target.querySelector("#thesyncVoiceChecklistMount"),
        defenseRecordId,
      );
    }
    target.querySelectorAll(".thesync-ai-seek").forEach((btn) => {
      btn.addEventListener("click", () => {
        const audio = target.querySelector("#thesyncAiAudio");
        if (!audio) return;
        const sec = Number(btn.dataset.seconds);
        if (!Number.isFinite(sec)) return;
        const jump = () => {
          audio.currentTime = sec;
          audio.play().catch(() => {});
        };
        if (audio.readyState >= 1) jump();
        else audio.addEventListener("loadedmetadata", jump, { once: true });
      });
    });
    if (
      ["NONE", "PENDING", "TRANSCRIBING", "TRANSCRIBED", "ANALYZING"].includes(
        state,
      )
    ) {
      if (!refreshTimer) refreshTimer = setInterval(load, 10000);
    } else if (refreshTimer) {
      clearInterval(refreshTimer);
      refreshTimer = null;
    }
  }
  async function load() {
    if (inFlight) return;
    inFlight = true;
    try {
      const resp = await fetch(
        `/defense/ai-report/${encodeURIComponent(defenseRecordId)}`,
        { credentials: "include", cache: "no-store" },
      );
      const data = await resp.json();
      if (!resp.ok || !data.success)
        throw new Error(data.message || "Unable to retrieve the AI report.");
      // Avoid interrupting an audio clip or open transcript while a status remains unchanged.
      if (lastLoadedStatus !== data.aiStatus || !contentEl.firstElementChild)
        render(data);
      else if (["TRANSCRIBED", "ANALYZING"].includes(data.aiStatus))
        render(data);
    } catch (error) {
      const errorText = error.message || "Could not load the defense analysis.";
      if (statusEl) statusEl.textContent = "Unavailable";
      if (messageEl) messageEl.textContent = errorText;
      // Without the duplicate banner, keep errors visible on standalone summary pages.
      if (isVoiceSummaryPage) {
        contentEl.innerHTML = `<p class="thesync-ai-message" role="alert">${esc(errorText)}</p>`;
      }
      if (refreshTimer) {
        clearInterval(refreshTimer);
        refreshTimer = null;
      }
    } finally {
      inFlight = false;
    }
  }
  load();
})();
