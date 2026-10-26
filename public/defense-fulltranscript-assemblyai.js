/* TheSync Full Defense Transcript — AssemblyAI; no framework required.
 * Requires an authenticated completed-defense session and GET /defense/ai-report/:defenseRecordId.
 * Preserves parent page's group navigation, profile, and defense metadata logic.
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
  function sec(ms) {
    const n = Math.max(0, Math.floor(Number(ms || 0) / 1000));
    const h = Math.floor(n / 3600), m = Math.floor(n / 60) % 60, s = n % 60;
    return [h, m, s].map(x => String(x).padStart(2, '0')).join(':');
  }
  function setBadge(node, value, isBad) {
    if (!node) return;
    node.textContent = value;
    node.className = 'status-badge ' + (isBad ? 'status-danger' : 'status-neutral');
  }
  function msg(container, heading, text) {
    container.replaceChildren();
    const wrapper = el('div', 'ts-fulltranscript-state');
    wrapper.append(el('h3', '', heading), el('p', '', text));
    container.append(wrapper);
  }
  function downloadText(defenseId, data) {
    const rows = Array.isArray(data.utterances) ? data.utterances : [];
    const content = rows.length ? rows.map(r => {
      const speaker = r.speaker_label ? `Speaker ${r.speaker_label}` : 'Unknown speaker';
      return `[${sec(r.start_ms)}] ${speaker}: ${String(r.transcript_text || '')}`;
    }).join('\n\n') : String(data.transcript?.text || '');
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
    const utterances = Array.isArray(data.utterances) ? data.utterances : [];
    const transcriptText = String(data.transcript?.text || '').trim();
    const status = String(data.aiStatus || 'NONE').toUpperCase();
    const unique = new Set(utterances.map(x => x.speaker_label).filter(Boolean));
    const readableStatus = ({
      NONE: 'Not started', PENDING: 'Queued', TRANSCRIBING: 'Transcribing',
      TRANSCRIBED: 'Transcript ready', ANALYZING: 'Transcript ready',
      COMPLETED: 'Ready', FAILED: 'Processing failed'
    })[status] || status;
    setBadge(speakerBadge, `${unique.size} Speaker${unique.size === 1 ? '' : 's'}`, false);
    setBadge(statusBadge, readableStatus, status === 'FAILED');
    if (!utterances.length && !transcriptText) {
      msg(container,
        status === 'FAILED' ? 'Transcript processing failed' : 'Transcript not ready',
        status === 'FAILED'
          ? 'The defense remains completed, but speech processing needs attention.'
          : 'The Chairperson recording is processed after completion. This page will refresh automatically while transcription is pending.'
      );
      return;
    }
    container.replaceChildren();
    const root = el('section', 'ts-fulltranscript');
    const toolbar = el('div', 'ts-fulltranscript-toolbar');
    const search = el('input', 'ts-fulltranscript-search');
    search.type = 'search';
    search.placeholder = 'Search transcript or speaker…';
    search.setAttribute('aria-label', 'Search defense transcript');
    const counter = el('span', 'ts-fulltranscript-counter');
    const download = el('button', 'ts-fulltranscript-btn', 'Download TXT');
    download.type = 'button';
    download.addEventListener('click', () => downloadText(defenseRecordId, data));
    toolbar.append(search, counter, download);
    root.append(toolbar);

    let audio = null;
    const trustedUrl = `/defense/ai-recording/${Number(defenseRecordId)}`;
    if (data.recordingAvailable && data.recordingUrl === trustedUrl) {
      const audioBlock = el('section', 'ts-fulltranscript-player');
      audioBlock.append(el('strong', '', 'Official defense recording'));
      audio = document.createElement('audio');
      audio.controls = true;
      audio.preload = 'metadata';
      audio.src = trustedUrl;
      audioBlock.append(audio);
      root.append(audioBlock);
    }
    function timestampButton(ms) {
      const text = sec(ms);
      if (!audio) return el('span', 'ts-fulltranscript-time', text);
      const btn = el('button', 'ts-fulltranscript-seek', text + ' ▶');
      btn.type = 'button';
      btn.title = 'Play official recording at ' + text;
      btn.addEventListener('click', () => {
        const jump = () => {
          try { audio.currentTime = Math.max(0, Number(ms || 0) / 1000); } catch (_) {}
          audio.play().catch(() => {});
        };
        if (audio.readyState >= 1) jump();
        else audio.addEventListener('loadedmetadata', jump, { once: true });
      });
      return btn;
    }
    const list = el('div', 'ts-fulltranscript-list');
    const searchable = [];
    if (utterances.length) {
      for (let i = 0; i < utterances.length; i++) {
        const row = utterances[i];
        const card = el('article', 'ts-fulltranscript-entry');
        const header = el('div', 'ts-fulltranscript-entry-header');
        const speaker = `Speaker ${row.speaker_label || 'Unknown'}`;
        header.append(
          el('strong', '', speaker),
          timestampButton(row.start_ms),
          el('span', 'ts-fulltranscript-index', `#${i + 1}`)
        );
        card.append(header, el('p', 'ts-fulltranscript-content', row.transcript_text || ''));
        searchable.push({ card, query: `${speaker} ${row.transcript_text || ''}`.toLowerCase() });
        list.append(card);
      }
    } else {
      const card = el('article', 'ts-fulltranscript-entry');
      card.append(el('strong', '', 'Complete transcript (speaker segmentation unavailable)'),
        el('p', 'ts-fulltranscript-content', transcriptText));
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
    if (!current) {
      current = { timer: null, inFlight: false, lastStamp: '' };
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
      if (!response.ok || !data.success) throw new Error(data.message || 'Unable to load transcript.');
      const pending = ['NONE', 'PENDING', 'TRANSCRIBING'].includes(String(data.aiStatus).toUpperCase());
      // Keep search and audio position while waiting for unrelated LLM/NLP status updates.
      const stamp = JSON.stringify({
        transcript: Boolean(data.transcript),
        utterances: data.utterances?.length || 0,
        aiStatus: pending ? data.aiStatus : 'ready',
        recording: Boolean(data.recordingAvailable)
      });
      if (current.lastStamp !== stamp) {
        render(opts, data);
        current.lastStamp = stamp;
      }
      if (pending && !current.timer) {
        current.timer = setInterval(() => { void load(opts); }, POLL_MS);
      } else if (!pending && current.timer) {
        clearInterval(current.timer); current.timer = null;
      }
    } catch (error) {
      setBadge(speakerBadge, 'Unavailable', true);
      setBadge(statusBadge, 'Error', true);
      msg(container, 'Unable to load transcript', error.message || 'Please try again.');
      if (current.timer) { clearInterval(current.timer); current.timer = null; }
      current.lastStamp = '';
    } finally { current.inFlight = false; }
  }
  window.TheSyncFullTranscript = { load };
})();
