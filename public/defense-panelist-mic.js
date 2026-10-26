
(() => {
  "use strict";

  let defenseId = null;
  let userId = null;
  let sequence = 1;

  let active = false;
  let busy = false;
  let stream = null;
  let recorder = null;
  let timer = null;

  let localDB = null;
  let flushPromise = null;
  let finalized = false;

  const saving = new Set();

let button = document.getElementById("panelistMicBtn");
let label = document.getElementById("panelistMicStatus");

let apiBase = "/panelist/defense-recording";
let isChairpersonMic = false;
let defenseClosing = false;

  function status(message) {
    if (label) label.textContent = message;
  }

  function updateButton() {
    if (!button) return;

button.disabled =
  busy || finalized || defenseClosing || !defenseId;

if (isChairpersonMic) {
  const icon = document.getElementById("micIcon");
  const statusBox = document.getElementById("micStatus");

  if (icon) {
    icon.src = active ? "onmic.png" : "offmic.png";
  }

  button.classList.toggle("is-recording", active);
  statusBox?.classList.toggle("is-recording", active);

  button.title = active ? "Microphone On" : "Microphone Off";
} else {
  button.textContent = active
    ? "Stop Microphone"
    : "Start Microphone";
}

    button.setAttribute(
      "aria-pressed",
      String(active)
    );
  }

  // =========================================================
  // LOCAL PERSISTENT AUDIO QUEUE
  // =========================================================

  function openDB() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(
        "thesync-panelist-mic",
        1
      );

      request.onupgradeneeded = () => {
        if (
          !request.result.objectStoreNames
            .contains("chunks")
        ) {
          request.result.createObjectStore(
            "chunks",
            { keyPath: "uuid" }
          );
        }
      };

      request.onsuccess = () =>
        resolve(request.result);

      request.onerror = () =>
        reject(request.error);
    });
  }

  function store(mode, callback) {
    return new Promise((resolve, reject) => {
      const transaction = localDB.transaction(
        "chunks",
        mode
      );

      const request = callback(
        transaction.objectStore("chunks")
      );

      transaction.oncomplete = () =>
        resolve(request?.result);

      transaction.onerror = () =>
        reject(transaction.error);

      transaction.onabort = () =>
        reject(transaction.error);
    });
  }

  async function getQueue() {
    const all = await store(
      "readonly",
      objectStore => objectStore.getAll()
    );

    return all
      .filter(item =>
        item.defenseId === defenseId &&
        item.userId === userId
      )
      .sort(
        (a, b) => a.sequence - b.sequence
      );
  }

  // =========================================================
  // UPLOAD CHUNKS IN SEQUENCE
  // =========================================================

  async function flush() {
    if (flushPromise) return flushPromise;

    flushPromise = (async () => {
      const queue = await getQueue();

      for (const item of queue) {
        if (!navigator.onLine) {
          throw new Error(
            "Offline. Audio is saved locally."
          );
        }

        const formData = new FormData();

        formData.append(
          "audio",
          item.blob,
          `panel-${item.sequence}.webm`
        );

        formData.append(
          "sequence",
          String(item.sequence)
        );

        formData.append(
          "chunkUuid",
          item.uuid
        );

        formData.append(
          "chunkStartedAt",
          item.startedAt
        );

        formData.append(
          "isFinalChunk",
          item.final ? "true" : "false"
        );

        const response = await fetch(
          `${apiBase}/${defenseId}/chunk`,
          {
            method: "POST",
            credentials: "include",
            body: formData
          }
        );

const result = await response.json().catch(() => null);

if (!response.ok || result?.success !== true) {
  throw new Error(
    result?.message ||
    "Audio upload failed or your login session expired."
  );
}

        // Delete only after server acknowledgement.
        await store(
          "readwrite",
          objectStore =>
            objectStore.delete(item.uuid)
        );
      }
    })();

    try {
      await flushPromise;
    } finally {
      flushPromise = null;
    }
  }

  // =========================================================
  // RECORD AN INDEPENDENT WEBM CHUNK
  // =========================================================

  function nextChunk() {
    if (!active || !stream?.active) return;

    const thisSequence = sequence++;
    const startedAt = new Date().toISOString();
    const blobs = [];

    const currentRecorder = new MediaRecorder(
      stream,
      { mimeType: "audio/webm" }
    );

    recorder = currentRecorder;

    currentRecorder.ondataavailable = event => {
      if (event.data?.size) {
        blobs.push(event.data);
      }
    };

    currentRecorder.onstop = () => {
      clearTimeout(timer);

      const final = !active;

      if (blobs.length) {
        const task = (async () => {
          await store(
            "readwrite",
            objectStore =>
              objectStore.put({
                uuid: crypto.randomUUID(),

                blob: new Blob(
                  blobs,
                  { type: "audio/webm" }
                ),

                sequence: thisSequence,
                defenseId,
                userId,
                startedAt,
                final
              })
          );

          await flush();
        })();

        saving.add(task);

        task
          .catch(error => {
            console.warn(
              "Microphone upload queued for retry",
              error
            );

            status(
              "Audio saved locally; awaiting upload."
            );
          })
          .finally(() => {
            saving.delete(task);
          });
      }

      if (active) {
        nextChunk();
      }
    };

    currentRecorder.onerror = error => {
      status("Recording error. Stop and retry.");
      console.error(error);
    };

    currentRecorder.start();

    timer = setTimeout(() => {
      if (
        currentRecorder.state === "recording"
      ) {
        currentRecorder.stop();
      }
    }, 15000);
  }

  // =========================================================
  // START MICROPHONE
  // =========================================================

  async function start() {
   if (active || finalized || defenseClosing) return;

    if (
      !MediaRecorder.isTypeSupported(
        "audio/webm"
      )
    ) {
      throw new Error(
        "This browser does not support WebM microphone recording."
      );
    }

    stream =
      await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true
        }
      });

    active = true;

    status("Microphone recording");

    updateButton();
    nextChunk();
  }

  // =========================================================
  // STOP AND UPLOAD ALL CHUNKS
  // =========================================================

  async function stopAndUpload() {
    active = false;
    updateButton();

    clearTimeout(timer);

    const currentRecorder = recorder;

    if (
      currentRecorder &&
      currentRecorder.state === "recording"
    ) {
      await new Promise(resolve => {
        currentRecorder.addEventListener(
          "stop",
          resolve,
          { once: true }
        );

        currentRecorder.stop();
      });
    }

    if (stream) {
      stream.getTracks().forEach(track =>
        track.stop()
      );

      stream = null;
    }

    if (saving.size) {
      await Promise.allSettled([...saving]);
    }

    const started = Date.now();

    while (true) {
      await flush().catch(() => {});

      if (!(await getQueue()).length) {
        break;
      }

      if (
        Date.now() - started > 120000
      ) {
        throw new Error(
          "Audio is still pending. Reconnect before completing or leaving."
        );
      }

      await new Promise(resolve =>
        setTimeout(resolve, 1000)
      );
    }

    status("Microphone off. Audio uploaded.");
    updateButton();
  }

  // =========================================================
  // FINALIZE PANELIST AUDIO
  // =========================================================

  async function finish() {
    if (!defenseId || finalized) return;

    busy = true;
    updateButton();

    try {
      await stopAndUpload();

      const response = await fetch(
        `${apiBase}/${defenseId}/finalize`,
        {
          method: "POST",
          credentials: "include"
        }
      );

 const result = await response.json().catch(() => null);

if (!response.ok || result?.success !== true) {
  throw new Error(
    result?.message ||
    "Unable to finalize audio. Check your login session."
  );
}

      finalized = true;

      status("Recording safely finalized.");
    } finally {
      busy = false;
      updateButton();
    }
  }

  // =========================================================
  // INITIALIZE AFTER PANELIST JOINS THE DEFENSE
  // =========================================================

async function init(id, options = {}) {
  if (defenseId) return;

  isChairpersonMic = options.role === "Chairperson";

  apiBase = isChairpersonMic
    ? "/chairperson/participant-recording"
    : "/panelist/defense-recording";

  button = document.getElementById(
    options.buttonId || "panelistMicBtn"
  );

  label = document.getElementById(
    options.statusId || "panelistMicStatus"
  );

  if (!button) {
    throw new Error("Microphone button not found.");
  }

  button.addEventListener("click", toggleMicrophone);

    defenseId = Number(id);

    if (
      !Number.isSafeInteger(defenseId) ||
      defenseId < 1
    ) {
      throw new Error(
        "Defense record unavailable."
      );
    }

    const response = await fetch(
     `${apiBase}/${defenseId}/state`,
      { credentials: "include" }
    );

    if (!response.ok) {
      throw new Error(
        "Unable to prepare Panelist microphone."
      );
    }

    const state = await response.json();

    userId = Number(state.userId);
    sequence = Number(state.nextSequence);

finalized = state.status === "READY";
defenseClosing = state.defenseStatus !== "ONGOING";

    localDB = await openDB();

    // Preserve sequence after a refresh/offline upload.
    const existing = await getQueue();

    if (existing.length) {
      sequence = Math.max(
        sequence,
        ...existing.map(
          item => item.sequence + 1
        )
      );
    }

    try {
      await flush();
    } catch (error) {
      status(
        "Pending recording uploads; reconnect to retry."
      );
    }

    status(
      finalized
        ? "Recording already finalized."
        : "Microphone ready."
    );

    updateButton();

    window.addEventListener(
      "online",
      () => void flush().catch(console.warn)
    );

    setInterval(() => {
      if (localDB && !finalized) {
        void flush().catch(() => {});
      }
    }, 5000);
  }

  // =========================================================
  // MIC BUTTON
  // =========================================================

 async function toggleMicrophone() {
    if (busy) return;

    busy = true;
    updateButton();

    try {
if (active) {
  // Turn microphone OFF without finalizing the defense recording.
  await stopAndUpload();
} else {
  // Turn microphone ON again.
  await start();
}
    } catch (error) {
      status(error.message);
      console.error(error);
    } finally {
      busy = false;
      updateButton();
    }
  }

  window.addEventListener("beforeunload", event => {
    if (active) {
      event.preventDefault();
      event.returnValue = "";
    }
  });

  // Used by the existing defense-session page.
  window.TheSyncPanelistAudio = {
    init,
    finish
  };
})();
