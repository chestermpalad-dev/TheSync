/* TheSync Full Defense Transcript — AssemblyAI, grouped by speaker.
 * Requires authenticated GET /defense/ai-report/:defenseRecordId.
 * Shared by the completed-defense transcript pages.
 */
(() => {
  'use strict';

  const POLL_MS = 15000;
  const state = new WeakMap();

  function el(tag, className, text) {
    const item = document.createElement(tag);
    if (className) item.className = className;
    if (text !== undefined) item.textContent = String(text);
    return item;
  }

  // Group all utterances by the original AssemblyAI speaker label.
  // Keep the chronological order of each speaker's statements.
  // If timestamps are incomplete, retain the API's original row order.
  function groupBySpeaker(utterances) {
    const rows = Array.isArray(utterances) ? utterances.filter(row => row && typeof row === 'object') : [];
    const ordered = rows.every(row => row.start_ms != null && String(row.start_ms).trim() !== '' && Number.isFinite(Number(row.start_ms)))
      ? [...rows].sort((a, b) => Number(a.start_ms) - Number(b.start_ms))
      : rows;
    const groups = new Map();
    for (const row of ordered) {
      const label = String(row.speaker_label ?? '').trim();
      const key = label || null;
      const text = String(row.transcript_text ?? '').trim();
      if (!text) continue;
      if (!groups.has(key)) {
        groups.set(key, { speaker: label ? `Speaker ${label}` : 'Unknown speaker', parts: [] });
      }
      groups.get(key).parts.push(text);
    }
    return Array.from(groups.values(), group => ({
      speaker: group.speaker,
      text: group.parts.join(' ')
    }));
  }

  function setBadge(node, value, isBad) {
    if (!node) return;
    node.textContent = value;
    node.className = 'status-badge ' + (isBad ? 'status-danger' : 'status-neutral');
  }

  function getFooter(container) {
    return container.closest('.full-transcript-card, .student-full-transcript-card')
      ?.querySelector('#transcriptDownloadFooter') || null;
  }

  function clearFooter(container) {
    const footer = getFooter(container);
    if (!footer) return;
    footer.replaceChildren();
    footer.hidden = true;
  }

  function msg(container, heading, text) {
    clearFooter(container);
    container.replaceChildren();
    const wrapper = el('div', 'ts-fulltranscript-state');
    wrapper.append(el('h3', '', heading), el('p', '', text));
    container.append(wrapper);
  }

  function formatDownload(groups, transcriptText) {
    return groups.length
      ? groups.map(group => `${group.speaker}:\n${group.text}`).join('\n\n')
      : transcriptText;
  }

  function downloadText(defenseId, groups, transcriptText) {
    const content = formatDownload(groups, transcriptText);
    if (!content.trim()) return;
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `thesync-defense-${defenseId}-transcript.txt`;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  function render({ defenseRecordId, container, speakerBadge, statusBadge }, data) {
    const groups = groupBySpeaker(data.utterances);
    const transcriptText = String(data.transcript?.text || '').trim();
    const status = String(data.aiStatus || 'NONE').toUpperCase();
    const readableStatus = ({
      NONE: 'Not started', PENDING: 'Queued', TRANSCRIBING: 'Transcribing',
      TRANSCRIBED: 'Transcript ready', ANALYZING: 'Transcript ready',
      COMPLETED: 'Ready', FAILED: 'Processing failed'
    })[status] || status;
    const speakerCount = new Set((Array.isArray(data.utterances) ? data.utterances : [])
      .map(row => String(row?.speaker_label ?? '').trim()).filter(Boolean)).size;
    setBadge(speakerBadge, `${speakerCount} Speaker${speakerCount === 1 ? '' : 's'}`, false);
    setBadge(statusBadge, readableStatus, status === 'FAILED');

    if (!groups.length && !transcriptText) {
      msg(container,
        status === 'FAILED' ? 'Transcript processing failed' : 'Transcript not ready',
        status === 'FAILED'
          ? 'The defense remains completed, but speech processing needs attention.'
          : 'The Chairperson recording is processed after completion. This page will refresh automatically while transcription is pending.'
      );
      return;
    }

    clearFooter(container);
    container.replaceChildren();
    const root = el('section', 'ts-fulltranscript');
    const toolbar = el('div', 'ts-fulltranscript-toolbar');
    const search = el('input', 'ts-fulltranscript-search');
    search.type = 'search';
    search.placeholder = 'Search transcript or speaker…';
    search.setAttribute('aria-label', 'Search defense transcript');
    const counter = el('span', 'ts-fulltranscript-counter');
    toolbar.append(search, counter);
    root.append(toolbar);

    // Retain the official recording, without per-utterance seek buttons.
    const trustedUrl = `/defense/ai-recording/${Number(defenseRecordId)}`;
    if (data.recordingAvailable && data.recordingUrl === trustedUrl) {
      const audioBlock = el('section', 'ts-fulltranscript-player');
      audioBlock.append(el('strong', '', 'Official defense recording'));
      const audio = document.createElement('audio');
      audio.controls = true;
      audio.preload = 'metadata';
      audio.src = trustedUrl;
      audioBlock.append(audio);
      root.append(audioBlock);
    }

    const list = el('div', 'ts-fulltranscript-list');
    const searchable = [];

    // Exactly one card per speaker, with all their statements combined.
    if (groups.length) {
      for (const group of groups) {
        const card = el('article', 'ts-fulltranscript-entry');
        const header = el('div', 'ts-fulltranscript-entry-header');
        header.append(el('strong', '', group.speaker));
        card.append(header, el('p', 'ts-fulltranscript-content', group.text));
        searchable.push({ card, query: `${group.speaker} ${group.text}`.toLowerCase() });
        list.append(card);
      }
    } else {
      const card = el('article', 'ts-fulltranscript-entry');
      const header = el('div', 'ts-fulltranscript-entry-header');
      header.append(el('strong', '', 'Complete transcript (speaker segmentation unavailable)'));
      card.append(header, el('p', 'ts-fulltranscript-content', transcriptText));
      searchable.push({ card, query: transcriptText.toLowerCase() });
      list.append(card);
    }
    root.append(list);
    const noMatches = el('p', 'ts-fulltranscript-no-matches', 'No matching transcript entries.');
    noMatches.hidden = true;
    root.append(noMatches);

    function filter() {
      const q = search.value.trim().toLowerCase();
      let shown = 0;
      for (const entry of searchable) {
        const visible = entry.query.includes(q);
        entry.card.hidden = !visible;
        if (visible) shown++;
      }
      counter.textContent = `${shown} of ${searchable.length} entries`;
      noMatches.hidden = shown > 0;
    }
    search.addEventListener('input', filter);
    filter();

    const download = el('button', 'ts-fulltranscript-btn', 'Download TXT');
    download.type = 'button';
    download.addEventListener('click', () => downloadText(defenseRecordId, groups, transcriptText));
    const footer = getFooter(container);
    if (footer) {
      // Use the existing page footer; the page's control observer remains compatible.
      toolbar.hidden = true;
      footer.replaceChildren(download);
      footer.hidden = false;
    } else {
      const downloadRow = el('div', 'ts-fulltranscript-download-row');
      downloadRow.append(download);
      root.append(downloadRow);
    }
    container.append(root);
  }

  async function load(opts) {
    const { defenseRecordId, container, speakerBadge, statusBadge } = opts;
    if (!container) return;
    const id = Number(defenseRecordId);
    if (!Number.isSafeInteger(id) || id <= 0) {
      msg(container, 'Invalid defense', 'Select a completed defense from Defense History.');
      return;
    }
    let current = state.get(container);
    if (current && current.id !== id) {
      if (current.timer) clearInterval(current.timer);
      current = null;
    }
    if (!current) {
      current = { id, timer: null, inFlight: false, lastStamp: '' };
      state.set(container, current);
    }
    if (current.inFlight) return;
    current.inFlight = true;
    if (!current.lastStamp) {
      msg(container, 'Loading transcript', 'Retrieving the completed defense transcript...');
      setBadge(speakerBadge, 'Loading', false);
      setBadge(statusBadge, 'Loading', false);
    }
    try {
      const response = await fetch(`/defense/ai-report/${id}`, { credentials: 'include', cache: 'no-store' });
      const data = await response.json();
      if (state.get(container) !== current) return;
      if (!response.ok || !data.success) throw new Error(data.message || 'Unable to load transcript.');
      const status = String(data.aiStatus || 'NONE').toUpperCase();
      const pending = ['NONE', 'PENDING', 'TRANSCRIBING'].includes(status);
      // Detect transcript changes, including edits that don't change the row count.
      const stamp = JSON.stringify({
        transcript: data.transcript?.text || '',
        utterances: data.utterances || [],
        aiStatus: status,
        recording: Boolean(data.recordingAvailable),
        recordingUrl: data.recordingUrl || ''
      });
      if (current.lastStamp !== stamp) {
        render(opts, data);
        current.lastStamp = stamp;
      }
      if (pending && !current.timer) {
        current.timer = setInterval(() => { void load(opts); }, POLL_MS);
      } else if (!pending && current.timer) {
        clearInterval(current.timer);
        current.timer = null;
      }
    } catch (error) {
      if (state.get(container) !== current) return;
      setBadge(speakerBadge, 'Unavailable', true);
      setBadge(statusBadge, 'Error', true);
      msg(container, 'Unable to load transcript', error.message || 'Please try again.');
      if (current.timer) { clearInterval(current.timer); current.timer = null; }
      current.lastStamp = '';
    } finally {
      current.inFlight = false;
    }
  }

  window.TheSyncFullTranscript = { load };
})();
