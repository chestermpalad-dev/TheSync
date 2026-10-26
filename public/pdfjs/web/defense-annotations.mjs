// ============================================================
// THESYNC DEFENSE ANNOTATIONS
// ============================================================

const params = new URLSearchParams(window.location.search);

const defenseRecordId = params.get("defenseRecordId");

const groupId = params.get("groupId");

const isDefenseSession = Boolean(defenseRecordId && groupId);

console.log("TheSync Defense Annotation Module Loaded");

console.log("Defense Record ID:", defenseRecordId);

console.log("Group ID:", groupId);

console.log("Defense Mode:", isDefenseSession);

let pendingDefenseAnnotations = [];

let restoredAnnotationKeys = new Set();

let restoreRequested = false;

let isRestoringAnnotations = false;

let isExportingAnnotatedPdf = false;

let restorationComplete = false;

let defenseUIManager = null;

// ============================================================
// THESYNC ANNOTATION AUTHORS
// ============================================================

let currentDefenseUser = null;

const annotationAuthorByUid = new Map();

let authorPopover = null;

let authorPopoverHideTimer = null;
let commentSearchClearTimer = null;

/* =========================================================
   THESYNC - COMPLETED DEFENSE READ-ONLY MODE
========================================================= */

const defenseViewerParams =
    new URLSearchParams(
        window.location.search
    );


const isDefenseReadOnly =
    defenseViewerParams.get(
        "defenseReadOnly"
    ) === "1";
let defenseSessionLocked =
  isDefenseReadOnly;


// ========================================================
// COMPLETED DEFENSE:
// KEEP COMMENT SIDEBAR BUTTON CLICKABLE
// ========================================================

function enableReadOnlyCommentButton() {
  if (!isDefenseReadOnly) {
    return;
  }

  const commentButton =
    document.getElementById(
      "editorCommentButton"
    );

  if (!commentButton) {
    return;
  }

  commentButton.disabled =
    false;

  commentButton.removeAttribute(
    "disabled"
  );

  commentButton.setAttribute(
    "aria-disabled",
    "false"
  );
}


function applyDefenseSessionLock(
  locked
) {
  const shouldLock =
    isDefenseReadOnly ||
    Boolean(locked);

  /*
   * Before locking, send the absolute
   * latest local annotation state once.
   *
   * Parent will wait for this save queue
   * before reporting SYNCED.
   */
  if (
    shouldLock &&
    !defenseSessionLocked &&
    defenseUIManager &&
    restorationComplete &&
    !isRestoringAnnotations &&
    !isExportingAnnotatedPdf
  ) {
    try {
      sendCurrentAnnotations();
    } catch (error) {
      console.error(
        "Unable to flush annotations before locking:",
        error
      );
    }
  }

  defenseSessionLocked =
    shouldLock;

  document.documentElement
    .classList.toggle(
      "thesync-defense-session-locked",
      shouldLock
    );

  // Exit the active annotation mode.
  if (
    shouldLock &&
    defenseUIManager &&
    typeof defenseUIManager
      .updateMode ===
      "function"
  ) {
    try {
      const result =
        defenseUIManager.updateMode(
          0
        );

      if (
        result &&
        typeof result.catch ===
          "function"
      ) {
        result.catch(
          error =>
            console.warn(
              "Unable to exit annotation mode:",
              error
            )
        );
      }
    } catch (error) {
      console.warn(
        "Unable to exit annotation mode:",
        error
      );
    }
  }

const buttons =
  document.querySelectorAll(
    [
      "#editorHighlightButton",
      "#editorFreeTextButton",
      "#editorInkButton",
      "#editorStampButton",
      "#editorSignatureButton",
    ].join(",")
  );

buttons.forEach(
  button => {
    button.disabled =
      shouldLock;

    button.setAttribute(
      "aria-disabled",
      String(shouldLock)
    );
  }
);

enableReadOnlyCommentButton();
}


if (
    isDefenseReadOnly
) {

    document.documentElement
        .classList.add(
            "defense-report-readonly"
        );

}
// ============================================================
// THESYNC GLOBAL ANNOTATION UID
// ============================================================

function createTheSyncAnnotationUid() {
  let randomPart;

  if (window.crypto && typeof window.crypto.randomUUID === "function") {
    randomPart = window.crypto.randomUUID();
  } else {
    randomPart = `${Date.now()}_${Math.random()
      .toString(36)
      .slice(2)}_${Math.random().toString(36).slice(2)}`;
  }

  const userPart = currentDefenseUser?.user_id || "unknown";

  return `thesync_` + `${defenseRecordId}_` + `${userPart}_` + `${randomPart}`;
}

// ============================================================
// GET EXISTING THESYNC UID
// ============================================================

function getTheSyncAnnotationUid(editor) {
  if (!editor) {
    return null;
  }

  if (editor.thesync_uid) {
    return String(editor.thesync_uid);
  }

  /*
   * If this is a restored database annotation,
   * recover its saved UID using annotation_id.
   */

  if (editor.annotation_id) {
    const savedAnnotation = pendingDefenseAnnotations.find(
      (annotation) =>
        String(annotation.annotation_id) === String(editor.annotation_id),
    );

    if (savedAnnotation && savedAnnotation.pdfjs_uid) {
      const uid = String(savedAnnotation.pdfjs_uid);

      editor.thesync_uid = uid;

      return uid;
    }
  }

  return null;
}

// ============================================================
// CREATE UID FOR A NEW LOCAL ANNOTATION
// ============================================================

function ensureTheSyncAnnotationUid(editor) {
  if (!editor) {
    return null;
  }

  const existingUid = getTheSyncAnnotationUid(editor);

  if (existingUid) {
    return existingUid;
  }

  const newUid = createTheSyncAnnotationUid();

  editor.thesync_uid = newUid;

  console.log("Created TheSync annotation UID:", {
    pdfjsInternalUid: editor.uid,

    thesyncUid: newUid,
  });

  return newUid;
}
// ============================================================
// DATABASE ANNOTATION STATE
// ============================================================

// UIDs that currently exist in the database
let savedAnnotationUids = new Set();

// Database annotation ID by PDF.js UID
let savedAnnotationIds = new Map();

// ============================================================
// SEND MESSAGE TO PARENT
// ============================================================

function sendToParent(message) {
  if (!window.parent || window.parent === window) {
    return;
  }

  window.parent.postMessage(message, window.location.origin);
}

// ============================================================
// EXPORT PDF WITH THESYNC AUTHOR NAMES
// ============================================================

async function exportPdfWithTheSyncAuthors() {
  if (!PDFViewerApplication || !PDFViewerApplication.pdfDocument) {
    throw new Error("PDF document is not ready.");
  }

  if (!defenseUIManager) {
    throw new Error("PDF annotation manager is not ready.");
  }

  const pdfViewer = PDFViewerApplication.pdfViewer;

  if (!pdfViewer) {
    throw new Error("PDF viewer is not ready.");
  }

  /*
   * These comments will be changed only
   * temporarily while generating the PDF.
   *
   * After saveDocument(), the normal
   * comments are restored.
   */

  const changedEditors = [];

  isExportingAnnotatedPdf = true;

  try {
    // ====================================================
    // GO THROUGH EVERY PDF.JS ANNOTATION
    // ====================================================

    for (let pageIndex = 0; pageIndex < pdfViewer.pagesCount; pageIndex++) {
      const editors = defenseUIManager.getEditors(pageIndex);

      if (!editors) {
        continue;
      }

      for (const editor of editors) {
        if (!editor) {
          continue;
        }

        // ============================================
        // GET COMMENT
        // ============================================

        const originalComment = getEditorCommentText(editor);

        /*
         * Highlight without a comment
         * does not need an author block.
         */

        if (!originalComment) {
          continue;
        }

        // ============================================
        // GET THESYNC UID
        // ============================================

        const uid = getTheSyncAnnotationUid(editor);

        if (!uid) {
          console.warn("Export: annotation has no TheSync UID.");

          continue;
        }

        // ============================================
        // GET THESYNC AUTHOR
        // ============================================

        let author = annotationAuthorByUid.get(String(uid));

        /*
         * New annotation created by the
         * currently logged-in user.
         */

        if (!author && currentDefenseUser) {
          author = currentDefenseUser;
        }

        if (!author || !author.name) {
          console.warn("Export: annotation author not found:", uid);

          continue;
        }

        // ============================================
        // CREATE AUTHOR INFORMATION
        // ============================================

        const authorDetails = [];

        if (author.role) {
          authorDetails.push(author.role);
        }

        if (author.department) {
          authorDetails.push(author.department);
        }

        let exportedComment = `${author.name}`;

        if (authorDetails.length > 0) {
          exportedComment += ` (${authorDetails.join(" • ")})`;
        }

        exportedComment += ` — ${originalComment}`;

        // ============================================
        // SAVE ORIGINAL VALUE FOR RESTORATION
        // ============================================

        changedEditors.push({
          editor: editor,

          originalComment: originalComment,
        });

        // ============================================
        // TEMPORARILY CHANGE PDF COMMENT
        // ============================================

        try {
          editor.comment = exportedComment;

          console.log("Export comment with author:", {
            uid: uid,

            author: author.name,

            comment: originalComment,
          });
        } catch (error) {
          console.warn("Unable to add author to exported comment:", error);
        }
      }
    }

    // ====================================================
    // GENERATE PHYSICAL ANNOTATED PDF
    // ====================================================

    const pdfBytes = await PDFViewerApplication.pdfDocument.saveDocument();

    return pdfBytes;
  } finally {
    // ====================================================
    // RESTORE ORIGINAL COMMENTS
    // ====================================================

    for (const saved of changedEditors) {
      try {
        saved.editor.comment = saved.originalComment;
      } catch (error) {
        console.warn("Unable to restore original PDF comment:", error);
      }
    }

    isExportingAnnotatedPdf = false;

    console.log("TheSync PDF export author injection finished.");
  }
}
// ============================================================
// RECEIVE MESSAGE FROM PARENT
// ============================================================

window.addEventListener("message", async function (event) {
  // ========================================================
  // SECURITY: ONLY ACCEPT SAME-ORIGIN MESSAGES
  // ========================================================

  if (event.origin !== window.location.origin) {
    return;
  }

  // ========================================================
  // GET MESSAGE FIRST
  // ========================================================

  const message = event.data;

  if (!message || !message.type) {
    return;
  }
if (
  message.type ===
  "SET_DEFENSE_READONLY"
) {
  applyDefenseSessionLock(
    Boolean(
      message.readonly
    )
  );

  sendToParent({
    type:
      "PDFJS_DEFENSE_READONLY_CHANGED",

    readonly:
      defenseSessionLocked,
  });

  return;
}
  // ========================================================
  // EXPORT PDF WITH PDF.JS ANNOTATIONS
  // ========================================================

  if (message.type === "EXPORT_ANNOTATED_PDF") {
    try {
      if (!PDFViewerApplication || !PDFViewerApplication.pdfDocument) {
        throw new Error("PDF document is not ready.");
      }

      console.log("Generating annotated PDF...");

      const pdfBytes = await exportPdfWithTheSyncAuthors();

      const uint8Array =
        pdfBytes instanceof Uint8Array ? pdfBytes : new Uint8Array(pdfBytes);

      let binary = "";

      const chunkSize = 0x8000;

      for (let i = 0; i < uint8Array.length; i += chunkSize) {
        const chunk = uint8Array.subarray(
          i,
          Math.min(i + chunkSize, uint8Array.length),
        );

        binary += String.fromCharCode(...chunk);
      }

      const base64 = btoa(binary);

      sendToParent({
        type: "ANNOTATED_PDF_EXPORTED",

        pdf: `data:application/pdf;base64,${base64}`,
      });

      console.log("Annotated PDF generated successfully.");
    } catch (error) {
      console.error("Annotated PDF export failed:", error);

      sendToParent({
        type: "ANNOTATED_PDF_EXPORT_ERROR",

        message: error.message || "Failed to generate annotated PDF.",
      });
    }

    return;
  }
  // ========================================================
  // JUMP TO NLP COMMENT PDF PAGE
  // ========================================================

  if (message.type === "NAVIGATE_TO_PDF_PAGE") {
    const pageNumber = Number(message.page_number);

    const viewer = PDFViewerApplication.pdfViewer;

    if (!viewer || !viewer.pdfDocument) {
      console.warn("PDF viewer is not ready.");

      return;
    }

    if (
      !Number.isInteger(pageNumber) ||
      pageNumber < 1 ||
      pageNumber > viewer.pagesCount
    ) {
      console.warn("Invalid PDF page:", pageNumber);

      return;
    }

    console.log("Opening NLP comment PDF page:", pageNumber);

    viewer.currentPageNumber = pageNumber;

    return;
  }

// ========================================================
// OPEN COMMENT LOCATION + HIGHLIGHT CONCEPT
// ========================================================

if (
  message.type ===
  "NAVIGATE_TO_PDF_COMMENT"
) {
  const pageNumber =
    Number(message.page_number);

  const searchText =
    String(
      message.search_text || ""
    ).trim();

  const viewer =
    PDFViewerApplication.pdfViewer;

  if (
    !viewer ||
    !viewer.pdfDocument
  ) {
    console.warn(
      "PDF viewer is not ready."
    );

    return;
  }

  // ======================================================
  // VALIDATE PAGE
  // ======================================================

  if (
    !Number.isInteger(pageNumber) ||
    pageNumber < 1 ||
    pageNumber > viewer.pagesCount
  ) {
    console.warn(
      "Invalid PDF page:",
      pageNumber
    );

    return;
  }

  console.log(
    "Opening defense comment:",
    {
      pageNumber,
      searchText,
    }
  );

  // ======================================================
  // GO TO THE COMMENT'S PAGE
  // ======================================================

  viewer.currentPageNumber =
    pageNumber;

  // No searchable concept.
  if (!searchText) {
    console.log(
      "No search text available."
    );

    return;
  }

  // ======================================================
  // GET PDF.JS EVENT BUS
  // ======================================================

  const eventBus =
    viewer.eventBus ||
    PDFViewerApplication.eventBus;

  if (
    !eventBus ||
    typeof eventBus.dispatch !==
      "function"
  ) {
    console.warn(
      "PDF.js event bus unavailable."
    );

    return;
  }

  // ======================================================
  // CANCEL PREVIOUS CLEAR TIMER
  // ======================================================

  if (commentSearchClearTimer) {
    clearTimeout(
      commentSearchClearTimer
    );

    commentSearchClearTimer =
      null;
  }

  /*
   * Wait briefly after changing page.
   *
   * PDF.js search itself handles text extraction,
   * so we don't need executeCommand().
   */
  setTimeout(() => {
    try {
      console.log(
        "Searching PDF for:",
        searchText
      );

      // ================================================
      // CORRECT PDF.JS SEARCH METHOD
      // ================================================

      eventBus.dispatch(
        "find",
        {
          source:
            window,

          type:
            "",

          query:
            searchText,

          phraseSearch:
            true,

          caseSensitive:
            false,

          entireWord:
            false,

          highlightAll:
            true,

          findPrevious:
            false,

          matchDiacritics:
            false,
        }
      );

      // ================================================
      // TEMPORARILY KEEP SEARCH HIGHLIGHT
      // ================================================

      commentSearchClearTimer =
        setTimeout(() => {
          try {
            eventBus.dispatch(
              "findbarclose",
              {
                source:
                  window,
              }
            );

            console.log(
              "Temporary PDF highlight cleared."
            );

          } catch (error) {
            console.warn(
              "Unable to clear PDF search:",
              error
            );
          }

          commentSearchClearTimer =
            null;

        }, 6000);

    } catch (error) {
      console.error(
        "PDF comment search failed:",
        error
      );
    }

  }, 400);

  return;
}

// ========================================================
// FULL REMOTE SYNCHRONIZATION
// ========================================================

if (
  message.type ===
  "SYNC_PDFJS_ANNOTATIONS"
) {
  const incomingAnnotations =
    Array.isArray(message.data)
      ? message.data
      : [];

  const requestId =
    message.request_id || null;

  // ====================================================
  // FINAL EXPORT SYNC MUST WAIT UNTIL PDF.JS IS READY
  // ====================================================

  if (requestId) {
    const startedAt =
      Date.now();

    while (
      !defenseUIManager ||
      isRestoringAnnotations
    ) {
      if (
        Date.now() - startedAt >
        10000
      ) {
        sendToParent({
          type:
            "PDFJS_ANNOTATIONS_SYNC_ERROR",

          request_id:
            requestId,

          message:
            "PDF.js was not ready to synchronize annotations.",
        });

        return;
      }

      await new Promise(
        resolve =>
          setTimeout(
            resolve,
            100
          )
      );
    }
  } else {
    /*
     * Normal 3-second live polling does
     * not need to wait.
     */
    if (
      !defenseUIManager ||
      isRestoringAnnotations
    ) {
      return;
    }
  }

    // ====================================================
    // DATABASE ANNOTATION IDS
    // ====================================================

    const incomingIds = new Set();

    const incomingById = new Map();

    for (const annotation of incomingAnnotations) {
      if (!annotation || !annotation.annotation_id) {
        continue;
      }

      const id = String(annotation.annotation_id);

      incomingIds.add(id);

      incomingById.set(id, annotation);
    }
// ====================================================
// REMOVE DELETED DATABASE ANNOTATIONS
// FROM LOCAL RESTORE CACHE
// ====================================================

const stalePendingAnnotations =
  pendingDefenseAnnotations.filter(
    annotation => {
      if (
        !annotation ||
        !annotation.annotation_id
      ) {
        return false;
      }

      return !incomingIds.has(
        String(
          annotation.annotation_id
        )
      );
    }
  );


// Remove stale tracking information.
for (
  const annotation
  of stalePendingAnnotations
) {
  const staleId =
    annotation.annotation_id
      ? String(
          annotation.annotation_id
        )
      : null;

  const staleUid =
    annotation.pdfjs_uid
      ? String(
          annotation.pdfjs_uid
        )
      : null;


  if (staleId) {
    restoredAnnotationKeys.delete(
      `db-${staleId}`
    );
  }


  if (staleUid) {
    savedAnnotationUids.delete(
      staleUid
    );

    savedAnnotationIds.delete(
      staleUid
    );

    annotationAuthorByUid.delete(
      staleUid
    );
  }
}


// Keep:
// - annotations that still exist in DB
// - local annotations that do not have DB ID yet
pendingDefenseAnnotations =
  pendingDefenseAnnotations.filter(
    annotation => {
      if (!annotation) {
        return false;
      }

      if (!annotation.annotation_id) {
        return true;
      }

      return incomingIds.has(
        String(
          annotation.annotation_id
        )
      );
    }
  );
    // ====================================================
    // REMOVE ANNOTATIONS DELETED ON ANOTHER DEVICE
    // ====================================================

    const pdfViewer = PDFViewerApplication.pdfViewer;

    for (let pageIndex = 0; pageIndex < pdfViewer.pagesCount; pageIndex++) {
      const editors = defenseUIManager.getEditors(pageIndex);

      if (!editors) {
        continue;
      }

      for (const editor of [...editors]) {
        if (!editor || !editor.annotation_id) {
          continue;
        }

        const id = String(editor.annotation_id);

        if (incomingIds.has(id)) {
          continue;
        }

        console.log("Removing remotely deleted annotation:", id);

        try {
          if (typeof editor.remove === "function") {
            editor.remove();
          } else {
            const layer = defenseUIManager.getLayer(pageIndex);

            if (layer && typeof layer.remove === "function") {
              layer.remove(editor);
            }
          }
        } catch (error) {
          console.warn("Unable to remove remote annotation:", error);
        }

        const uid = getTheSyncAnnotationUid(editor);

        if (uid) {
          savedAnnotationUids.delete(uid);

          savedAnnotationIds.delete(uid);

          annotationAuthorByUid.delete(uid);
        }
      }
    }

    // ====================================================
    // UPDATE EXISTING ANNOTATION COMMENTS/AUTHORS
    // ====================================================

    for (let pageIndex = 0; pageIndex < pdfViewer.pagesCount; pageIndex++) {
      const editors = defenseUIManager.getEditors(pageIndex);

      if (!editors) {
        continue;
      }

      for (const editor of editors) {
        if (!editor || !editor.annotation_id) {
          continue;
        }

        const databaseAnnotation = incomingById.get(
          String(editor.annotation_id),
        );

        if (!databaseAnnotation) {
          continue;
        }

        // ============================================
        // COMMENT
        // ============================================

        const databaseComment =
          typeof databaseAnnotation.comment_text === "string"
            ? databaseAnnotation.comment_text.trim()
            : "";

        const currentComment = getEditorCommentText(editor) || "";

        if (databaseComment !== currentComment) {
          try {
            editor.comment = databaseComment;
          } catch (error) {
            console.warn("Unable to update remote comment:", error);
          }
        }

        // ============================================
        // AUTHOR
        // ============================================

        const uid = getTheSyncAnnotationUid(editor);

        if (uid && databaseAnnotation.author) {
          annotationAuthorByUid.set(uid, databaseAnnotation.author);
        }
      }
    }
    // ====================================================
    // ADD NEW DATABASE ANNOTATIONS
    // ====================================================

const knownIds = new Set();

const knownUids = new Set();

// ========================================================
// GET ALL ANNOTATIONS CURRENTLY DISPLAYED IN PDF.JS
// ========================================================

for (
  let pageIndex = 0;
  pageIndex < pdfViewer.pagesCount;
  pageIndex++
) {
  const editors =
    defenseUIManager.getEditors(
      pageIndex
    );

  if (!editors) {
    continue;
  }

  for (const editor of editors) {
    if (!editor) {
      continue;
    }

    // Database ID
    if (editor.annotation_id) {
      knownIds.add(
        String(editor.annotation_id)
      );
    }

    // TheSync global UID
    const uid =
      getTheSyncAnnotationUid(
        editor
      );

    if (uid) {
      knownUids.add(
        String(uid)
      );
    }
  }
}

// ========================================================
// ONLY RESTORE ANNOTATIONS THAT REALLY DO NOT EXIST
// ========================================================

const newAnnotations =
  incomingAnnotations.filter(
    (annotation) => {
      if (!annotation) {
        return false;
      }

      const annotationId =
        annotation.annotation_id
          ? String(
              annotation.annotation_id
            )
          : null;

      const annotationUid =
        annotation.pdfjs_uid
          ? String(
              annotation.pdfjs_uid
            )
          : null;

      // Already displayed using DB ID.
      if (
        annotationId &&
        knownIds.has(annotationId)
      ) {
        return false;
      }

      // Already displayed using TheSync UID.
      if (
        annotationUid &&
        knownUids.has(annotationUid)
      ) {
        return false;
      }

      return Boolean(
        annotationId ||
        annotationUid
      );
    }
  );

for (
  const annotation
  of newAnnotations
) {
  const annotationId =
    annotation.annotation_id
      ? String(
          annotation.annotation_id
        )
      : null;

  const annotationUid =
    annotation.pdfjs_uid
      ? String(
          annotation.pdfjs_uid
        )
      : null;

  // ========================================================
  // CHECK PENDING LIST TOO
  // ========================================================

  const alreadyPending =
    pendingDefenseAnnotations.some(
      (existing) => {
        if (!existing) {
          return false;
        }

        const existingId =
          existing.annotation_id
            ? String(
                existing.annotation_id
              )
            : null;

        const existingUid =
          existing.pdfjs_uid
            ? String(
                existing.pdfjs_uid
              )
            : null;

        return (
          (
            annotationId &&
            existingId === annotationId
          ) ||
          (
            annotationUid &&
            existingUid === annotationUid
          )
        );
      }
    );

  if (!alreadyPending) {
    pendingDefenseAnnotations.push(
      annotation
    );
  }

  // ========================================================
  // SAVE TRACKING
  // ========================================================

  if (annotationUid) {
    savedAnnotationUids.add(
      annotationUid
    );

    if (annotation.annotation_id) {
      savedAnnotationIds.set(
        annotationUid,
        annotation.annotation_id
      );
    }

    if (annotation.author) {
      annotationAuthorByUid.set(
        annotationUid,
        annotation.author
      );
    }
  }
}

    // ====================================================
    // RESTORE NEW ITEMS
    // ====================================================

    if (newAnnotations.length > 0) {
      const affectedPages = new Set();

      for (const annotation of newAnnotations) {
        let pageIndex = Number(annotation.page_number) - 1;

        if (annotation.pdfjs_data) {
          const data = annotation.pdfjs_data;

          if (data.pageIndex !== undefined) {
            pageIndex = Number(data.pageIndex);
          }
        }

        if (Number.isInteger(pageIndex) && pageIndex >= 0) {
          affectedPages.add(pageIndex);
        }
      }

      isRestoringAnnotations = true;

      try {
        for (const pageIndex of affectedPages) {
          await restorePageAnnotations(pageIndex);
        }
      } finally {
        isRestoringAnnotations = false;

        restorationComplete = true;
      }
    }
if (requestId) {
  sendToParent({
    type:
      "PDFJS_ANNOTATIONS_SYNCED",

    request_id:
      requestId,
  });
}
    return;
  }

  // ========================================================
  // REMOVE PDF ANNOTATION FROM VIEWER
  // ========================================================

  if (message.type === "REMOVE_PDFJS_ANNOTATION") {
    const annotationId = message.annotation_id
      ? String(message.annotation_id)
      : null;

    const uid = message.pdfjs_uid ? String(message.pdfjs_uid) : null;

    if (!defenseUIManager) {
      return;
    }

    const pdfViewer = PDFViewerApplication.pdfViewer;

    for (let pageIndex = 0; pageIndex < pdfViewer.pagesCount; pageIndex++) {
      const editors = defenseUIManager.getEditors(pageIndex);

      if (!editors) {
        continue;
      }

      for (const editor of [...editors]) {
        if (!editor) {
          continue;
        }

        const editorId = editor.annotation_id
          ? String(editor.annotation_id)
          : null;

        const editorUid = getTheSyncAnnotationUid(editor);

        const matchesId = annotationId && editorId === annotationId;

        const matchesUid = uid && editorUid === uid;

        if (!matchesId && !matchesUid) {
          continue;
        }

        try {
          if (typeof editor.remove === "function") {
            editor.remove();
          } else {
            const layer = defenseUIManager.getLayer(pageIndex);

            if (layer && typeof layer.remove === "function") {
              layer.remove(editor);
            }
          }
        } catch (error) {
          console.error("Unable to remove PDF annotation:", error);
        }
      }
    }

if (uid) {
  savedAnnotationUids.delete(
    uid
  );

  savedAnnotationIds.delete(
    uid
  );

  annotationAuthorByUid.delete(
    uid
  );
}


// ========================================================
// REMOVE FROM LOCAL RESTORE CACHE
// ========================================================

pendingDefenseAnnotations =
  pendingDefenseAnnotations.filter(
    annotation => {
      if (!annotation) {
        return false;
      }

      const savedId =
        annotation.annotation_id
          ? String(
              annotation.annotation_id
            )
          : null;

      const savedUid =
        annotation.pdfjs_uid
          ? String(
              annotation.pdfjs_uid
            )
          : null;


      const matchesId =
        annotationId &&
        savedId === annotationId;


      const matchesUid =
        uid &&
        savedUid === uid;


      return !(
        matchesId ||
        matchesUid
      );
    }
  );


// ========================================================
// REMOVE RESTORATION CACHE KEY
// ========================================================

if (annotationId) {
  restoredAnnotationKeys.delete(
    `db-${annotationId}`
  );
}


console.log(
  "Annotation completely removed from local cache:",
  {
    annotationId,
    uid
  }
);

return;
  }
  // ========================================================
  // RECEIVE NEW REMOTE PDF.JS ANNOTATIONS
  // ========================================================

  if (message.type === "RESTORE_NEW_PDFJS_ANNOTATIONS") {
    const incomingAnnotations = Array.isArray(message.data) ? message.data : [];

    if (!incomingAnnotations.length) {
      return;
    }

    console.log("Received new remote annotations:", incomingAnnotations);

    for (const annotation of incomingAnnotations) {
      if (!annotation) {
        continue;
      }

      // ====================================================
      // DO NOT ADD SAME DB ANNOTATION TWICE
      // ====================================================

      const alreadyExists = pendingDefenseAnnotations.some(
        (existing) =>
          String(existing.annotation_id) === String(annotation.annotation_id),
      );

      if (!alreadyExists) {
        pendingDefenseAnnotations.push(annotation);
      }

      // ====================================================
      // SAVE PDF.JS UID + DATABASE ID + AUTHOR
      // ====================================================

      if (annotation.pdfjs_uid) {
        const uid = String(annotation.pdfjs_uid);

        savedAnnotationUids.add(uid);

        if (annotation.annotation_id) {
          savedAnnotationIds.set(uid, annotation.annotation_id);
        }

        if (annotation.author) {
          annotationAuthorByUid.set(uid, annotation.author);
        }
      }
    }

    restoreRequested = true;

    // ======================================================
    // WAIT UNTIL INITIAL RESTORATION FINISHES
    // ======================================================

    const restoreRemoteAnnotations = async function () {
      if (!defenseUIManager || isRestoringAnnotations || !restorationComplete) {
        setTimeout(restoreRemoteAnnotations, 300);

        return;
      }

      isRestoringAnnotations = true;

      try {
        const affectedPages = new Set();

        for (const annotation of incomingAnnotations) {
          let pageIndex = Number(annotation.page_number) - 1;

          if (annotation.pdfjs_data) {
            try {
              const data =
                typeof annotation.pdfjs_data === "string"
                  ? JSON.parse(annotation.pdfjs_data)
                  : annotation.pdfjs_data;

              if (data && data.pageIndex !== undefined) {
                pageIndex = Number(data.pageIndex);
              }
            } catch (error) {
              console.warn("Unable to read remote annotation page:", error);
            }
          }

          if (Number.isInteger(pageIndex) && pageIndex >= 0) {
            affectedPages.add(pageIndex);
          }
        }

        // ==================================================
        // RESTORE ONLY PAGES WITH NEW ANNOTATIONS
        // ==================================================

        for (const pageIndex of affectedPages) {
          await restorePageAnnotations(pageIndex);
        }

        // ==================================================
        // ATTACH AUTHOR POPUPS
        // ==================================================

        bindAuthorsToAllEditors(false);
      } catch (error) {
        console.error("Remote annotation restoration failed:", error);
      } finally {
        setTimeout(() => {
          isRestoringAnnotations = false;

          restorationComplete = true;
        }, 300);
      }
    };

    restoreRemoteAnnotations();

    return;
  }

  // ========================================================
  // RECEIVE DATABASE ANNOTATION ID AFTER SAVE
  // ========================================================

 if (message.type === "ANNOTATION_DATABASE_SAVED") {
  const uid = message.pdfjs_uid
    ? String(message.pdfjs_uid)
    : null;

  const annotationId =
    message.annotation_id || null;

  if (!uid || !annotationId) {
    return;
  }

  // ========================================================
  // SAVE DATABASE TRACKING
  // ========================================================

  savedAnnotationUids.add(uid);

  savedAnnotationIds.set(
    uid,
    annotationId
  );

  // ========================================================
  // IMPORTANT:
  // ATTACH DATABASE ID TO THE EXISTING LOCAL PDF.JS EDITOR
  // ========================================================

  const pdfViewer =
    PDFViewerApplication.pdfViewer;

  if (pdfViewer && defenseUIManager) {
    for (
      let pageIndex = 0;
      pageIndex < pdfViewer.pagesCount;
      pageIndex++
    ) {
      const editors =
        defenseUIManager.getEditors(
          pageIndex
        );

      if (!editors) {
        continue;
      }

      for (const editor of editors) {
        if (!editor) {
          continue;
        }

        const editorUid =
          getTheSyncAnnotationUid(editor);

        if (
          editorUid &&
          String(editorUid) === uid
        ) {
          editor.annotation_id =
            annotationId;

          console.log(
            "Attached database ID to local editor:",
            {
              pdfjs_uid: uid,
              annotation_id:
                annotationId,
              page:
                pageIndex + 1,
            }
          );

          break;
        }
      }
    }
  }

  // ========================================================
  // ALSO UPDATE PENDING DATA IF PRESENT
  // ========================================================

  for (
    const annotation
    of pendingDefenseAnnotations
  ) {
    if (
      annotation?.pdfjs_uid &&
      String(annotation.pdfjs_uid) === uid
    ) {
      annotation.annotation_id =
        annotationId;
    }
  }

  console.log(
    "Database annotation ID synchronized:",
    {
      uid,
      annotationId,
    }
  );

  return;
}

  // ========================================================
  // RESTORE SAVED ANNOTATIONS
  // ========================================================

  if (message.type === "RESTORE_PDFJS_DATA") {
    console.log("========================================");

    console.log("PDF.js received saved annotations:");

    console.log(message.data);

    console.log("========================================");

    pendingDefenseAnnotations = Array.isArray(message.data) ? message.data : [];

    currentDefenseUser = message.currentUser || currentDefenseUser;

    // ======================================================
    // BUILD AUTHOR MAP
    // ======================================================

    annotationAuthorByUid.clear();

    for (const annotation of pendingDefenseAnnotations) {
      if (!annotation || !annotation.pdfjs_uid) {
        continue;
      }

      if (annotation.author) {
        annotationAuthorByUid.set(
          String(annotation.pdfjs_uid),

          annotation.author,
        );
      }
    }

    console.log("Annotation authors:", [...annotationAuthorByUid.entries()]);

    console.log("Current PDF.js user:", currentDefenseUser);

    restoredAnnotationKeys.clear();

    restorationComplete = false;

    isRestoringAnnotations = true;

    // ======================================================
    // BUILD DATABASE ANNOTATION MAP
    // ======================================================

    savedAnnotationUids.clear();

    savedAnnotationIds.clear();

    for (const annotation of pendingDefenseAnnotations) {
      if (!annotation) {
        continue;
      }

      if (annotation.pdfjs_uid) {
        const uid = String(annotation.pdfjs_uid);

        savedAnnotationUids.add(uid);

        if (annotation.annotation_id) {
          savedAnnotationIds.set(
            uid,

            annotation.annotation_id,
          );
        }
      }
    }

    console.log("Saved annotation UIDs:", [...savedAnnotationUids]);

    console.log("Saved annotation IDs:", [...savedAnnotationIds.entries()]);

    restoreRequested = true;

    console.log(
      "Received",
      pendingDefenseAnnotations.length,
      "saved annotations.",
    );

    // Give PDF.js time to create
    // its editor layers.

    setTimeout(() => {
      retryRestoreAllAnnotations();
    }, 300);

    return;
  }
});

// ============================================================
// CREATE AUTHOR POPOVER
// ============================================================

function ensureAuthorPopover() {
  if (authorPopover) {
    return authorPopover;
  }

  authorPopover = document.createElement("div");

  authorPopover.className = "thesync-annotation-author-popover";

  authorPopover.innerHTML = `

    <div
      class="
        thesync-annotation-author-header
      "
    >

      <img
        class="
          thesync-annotation-author-avatar
        "
        src="/user-avatar.png"
        alt="Comment author"
      >


      <div
        class="
          thesync-annotation-author-info
        "
      >

        <div
          class="
            thesync-annotation-author-name
          "
        >
        </div>


        <div
          class="
            thesync-annotation-author-role
          "
        >
        </div>

      </div>

    </div>


    <div
      class="
        thesync-annotation-author-comment
      "
    >
    </div>

  `;

  document.body.appendChild(authorPopover);

  return authorPopover;
}
// ============================================================
// GET COMMENT TEXT FROM PDF.JS EDITOR
// ============================================================

function getEditorCommentText(editor) {
  if (!editor) {
    return null;
  }

  if (typeof editor.comment === "string") {
    return editor.comment.trim() || null;
  }

  if (editor.comment && typeof editor.comment.text === "string") {
    return editor.comment.text.trim() || null;
  }

  if (typeof editor._comment === "string") {
    return editor._comment.trim() || null;
  }

  if (editor._comment && typeof editor._comment.text === "string") {
    return editor._comment.text.trim() || null;
  }

  if (typeof editor.getComment === "function") {
    try {
      const value = editor.getComment();

      if (typeof value === "string") {
        return value.trim() || null;
      }
    } catch (error) {
      console.warn("getComment() failed:", error);
    }
  }

  return null;
}
// ============================================================
// SHOW AUTHOR
// ============================================================

function showAnnotationAuthor(editor, author) {
  if (!editor || !author) {
    return;
  }

  const editorElement = editor.div;

  if (!editorElement) {
    return;
  }

  clearTimeout(authorPopoverHideTimer);

  const popup = ensureAuthorPopover();

  const avatar = popup.querySelector(".thesync-annotation-author-avatar");

  const name = popup.querySelector(".thesync-annotation-author-name");

  const role = popup.querySelector(".thesync-annotation-author-role");
  const commentElement = popup.querySelector(
    ".thesync-annotation-author-comment",
  );
  avatar.src = author.profile_pic || "/defaultavatar.png";

  avatar.onerror = function () {
    this.onerror = null;

    this.src = "/user-avatar.png";
  };

  name.textContent = author.name || "Unknown User";

  const roleParts = [];

  if (author.role) {
    roleParts.push(author.role);
  }

  if (author.department) {
    roleParts.push(author.department);
  }

  role.textContent = roleParts.join(" • ");
  const commentText = getEditorCommentText(editor);

  if (commentText && commentElement) {
    commentElement.textContent = commentText;

    commentElement.style.display = "block";
  } else if (commentElement) {
    commentElement.textContent = "";

    commentElement.style.display = "none";
  }
  popup.style.display = "flex";

  const targetRect = editorElement.getBoundingClientRect();

  const popupRect = popup.getBoundingClientRect();

  let left = targetRect.left;

  let top = targetRect.top - popupRect.height - 10;

  if (left + popupRect.width > window.innerWidth - 10) {
    left = window.innerWidth - popupRect.width - 10;
  }

  if (left < 10) {
    left = 10;
  }

  if (top < 10) {
    top = targetRect.bottom + 10;
  }

  popup.style.left = `${left}px`;

  popup.style.top = `${top}px`;
}

// ============================================================
// HIDE AUTHOR
// ============================================================

function hideAnnotationAuthor() {
  if (!authorPopover) {
    return;
  }

  authorPopoverHideTimer = setTimeout(() => {
    authorPopover.style.display = "none";
  }, 100);
}

// ============================================================
// BIND THESYNC AUTHOR TO PDF.JS EDITOR
// ============================================================

function bindAuthorToEditor(editor, allowCurrentUser = false) {
  if (!editor) {
    return;
  }

  let uid = getTheSyncAnnotationUid(editor);

  /*
   * New annotation created on this device.
   */

  if (!uid && allowCurrentUser) {
    uid = ensureTheSyncAnnotationUid(editor);
  }

  if (!uid) {
    return;
  }

  let author = annotationAuthorByUid.get(uid);

  if (!author && allowCurrentUser && currentDefenseUser) {
    author = currentDefenseUser;

    annotationAuthorByUid.set(uid, author);
  }

  if (!author) {
    return;
  }

  const element = editor.div;

  if (!element) {
    return;
  }

  // Already bound.

  if (element.dataset.thesyncAuthorBound === "true") {
    return;
  }

  element.dataset.thesyncAuthorBound = "true";

  element.dataset.thesyncAuthorUid = uid;

 element.addEventListener("mouseenter", () => {
    showAnnotationAuthor(editor, author);
});

element.addEventListener("mouseleave", () => {
    hideAnnotationAuthor();
});

/*
 * When the annotation is clicked,
 * hide the TheSync author popup and allow PDF.js
 * to open its normal Comment/Edit/Delete controls.
 */
element.addEventListener("click", () => {
    if (authorPopover) {
        clearTimeout(authorPopoverHideTimer);
        authorPopover.style.display = "none";
    }
});

  console.log("TheSync annotation author bound:", {
    uid,
    author,
  });
}
// ============================================================
// BIND AUTHORS TO ALL CURRENT EDITORS
// ============================================================

function bindAuthorsToAllEditors(allowCurrentUser = false) {
  if (!defenseUIManager) {
    return;
  }

  const pdfViewer = PDFViewerApplication.pdfViewer;

  if (!pdfViewer) {
    return;
  }

  for (let pageIndex = 0; pageIndex < pdfViewer.pagesCount; pageIndex++) {
    const editors = defenseUIManager.getEditors(pageIndex);

    if (!editors) {
      continue;
    }

    for (const editor of editors) {
      if (!editor) {
        continue;
      }

      const uid = getTheSyncAnnotationUid(editor);

      /*
       * Only assign current user to an
       * annotation that did not come from DB.
       */

      const isSavedAnnotation = uid ? savedAnnotationUids.has(uid) : false;

      bindAuthorToEditor(
        editor,

        allowCurrentUser && !isSavedAnnotation && restorationComplete,
      );
    }
  }
}
// ============================================================
// RESTORE ALL ANNOTATIONS
// ============================================================

async function restoreDefenseAnnotations() {
  if (!isDefenseSession) {
    return;
  }

  if (!defenseUIManager) {
    console.log("Waiting for Annotation UI Manager...");
    return;
  }

  const pdfViewer = PDFViewerApplication.pdfViewer;

  if (!pdfViewer || !pdfViewer.pdfDocument) {
    console.log("Waiting for PDF document...");
    return;
  }

  if (!pendingDefenseAnnotations.length) {
  console.log(
    "No saved annotations to restore."
  );

  isRestoringAnnotations =
    false;

  restorationComplete =
    true;

  // Completed Defense:
  // keep Comments button clickable.
  enableReadOnlyCommentButton();

  console.log(
    "Annotation restoration complete."
  );

  return;
}

  isRestoringAnnotations = true;

  console.log(
    "Starting full annotation restoration:",
    pendingDefenseAnnotations.length,
  );

  try {
    for (let pageIndex = 0; pageIndex < pdfViewer.pagesCount; pageIndex++) {
      await restorePageAnnotations(pageIndex);
    }
  } catch (error) {
    console.error("Full annotation restoration failed:", error);
} finally {
  setTimeout(() => {
    isRestoringAnnotations =
      false;

    restorationComplete =
      true;

    bindAuthorsToAllEditors(
      false
    );

    // Completed Defense:
    // PDF.js may change toolbar state
    // during annotation restoration.
    // Re-enable Comments afterward.
    enableReadOnlyCommentButton();

    console.log(
      "Full annotation restoration finished."
    );
  }, 1500);
}
}

// ============================================================
// RESTORE WHEN A PAGE'S EDITOR LAYER IS READY
// ============================================================

async function restorePageAnnotations(pageIndex) {
  if (!defenseUIManager) {
    console.log("Annotation UI Manager not ready.");
    return;
  }

  if (!restoreRequested) {
    return;
  }

  const pdfViewer = PDFViewerApplication.pdfViewer;

  if (!pdfViewer || !pdfViewer.pdfDocument) {
    console.log("PDF document not ready.");
    return;
  }

  const layer = defenseUIManager.getLayer(pageIndex);

  if (!layer) {
    console.log("Annotation editor layer not ready:", pageIndex + 1);
    return;
  }

  console.log("Restoring annotations for page:", pageIndex + 1);

  const pageAnnotations = pendingDefenseAnnotations.filter((annotation) => {
    if (!annotation || !annotation.pdfjs_data) {
      return false;
    }

    let data = annotation.pdfjs_data;

    try {
      if (typeof data === "string") {
        data = JSON.parse(data);
      }
    } catch (error) {
      console.error("Failed to parse pdfjs_data:", error);

      return false;
    }

    if (!data) {
      return false;
    }

    const annotationPage = Number(
      data.pageIndex ?? Number(annotation.page_number) - 1,
    );

    return annotationPage === pageIndex;
  });

  if (!pageAnnotations.length) {
    return;
  }

  console.log(
    "Found",
    pageAnnotations.length,
    "annotations for page",
    pageIndex + 1,
  );

  for (const annotation of pageAnnotations) {
    let data = annotation.pdfjs_data;

    try {
      if (typeof data === "string") {
        data = JSON.parse(data);
      }
    } catch (error) {
      console.error("Invalid annotation JSON:", error);

      continue;
    }

    if (!data) {
      continue;
    }

    const restoreKey = annotation.annotation_id
      ? `db-${annotation.annotation_id}`
      : `${pageIndex}-${JSON.stringify(data.rect || [])}`;

// ========================================================
// CHECK IF ANNOTATION IS REALLY ALREADY DISPLAYED
// Do not trust restoredAnnotationKeys alone because
// PDF.js can rebuild annotation editor layers.
// ========================================================

const currentEditors =
  defenseUIManager.getEditors(
    pageIndex
  );

let annotationAlreadyVisible =
  false;

if (currentEditors) {
  for (const existingEditor of currentEditors) {

    if (!existingEditor) {
      continue;
    }

    const existingId =
      existingEditor.annotation_id
        ? String(
            existingEditor.annotation_id
          )
        : null;

    const existingUid =
      getTheSyncAnnotationUid(
        existingEditor
      );

    const sameDatabaseId =
      annotation.annotation_id &&
      existingId ===
        String(
          annotation.annotation_id
        );

    const samePdfJsUid =
      annotation.pdfjs_uid &&
      existingUid &&
      String(existingUid) ===
        String(
          annotation.pdfjs_uid
        );

    if (
      sameDatabaseId ||
      samePdfJsUid
    ) {
      annotationAlreadyVisible =
        true;

      break;
    }
  }
}

if (annotationAlreadyVisible) {

  restoredAnnotationKeys.add(
    restoreKey
  );

  continue;
}

// The cache may say it was restored previously,
// but the editor no longer exists on this page.
restoredAnnotationKeys.delete(
  restoreKey
);

    console.log("Deserializing annotation:", {
      annotationId: annotation.annotation_id,

      pdfjsUid: annotation.pdfjs_uid,

      page: pageIndex + 1,

      data: data,
    });

    try {
      const editor = await layer.deserialize(data);
      console.log("DESERIALIZED EDITOR", {
        editor,
        uid: editor?.uid,
        editorType: editor?.editorType,
        pageIndex: editor?.pageIndex,
        serialize:
          typeof editor?.serialize === "function" ? editor.serialize() : null,
      });
      if (!editor) {
        console.error("PDF.js returned no editor.");

        continue;
      }

      // ============================================================
      // RESTORE THESYNC GLOBAL UID
      // ============================================================

      if (annotation.pdfjs_uid) {
        editor.thesync_uid = String(annotation.pdfjs_uid);
      }

      // ============================================================
      // PRESERVE DATABASE ANNOTATION ID
      // ============================================================

      if (annotation.annotation_id) {
        try {
          editor.annotation_id = annotation.annotation_id;
        } catch (error) {
          console.warn("Could not attach database annotation ID:", error);
        }
      }

    /*
 * FIRST:
 * Put the restored editor back into the
 * PDF.js annotation editor layer.
 */

layer.addOrRebuild(editor);

/*
 * SECOND:
 * Restore the comment only AFTER the editor
 * has a parent / annotation layer.
 */

if (
  annotation.comment_text &&
  typeof annotation.comment_text === "string"
) {
  const comment =
    annotation.comment_text.trim();
if (comment) {
  requestAnimationFrame(() => {
    try {
      editor.comment =
        comment;
    } catch (error) {
      console.warn(
        "Could not restore comment:",
        error
      );
    }
  });
}
}
      if (annotation.pdfjs_uid && annotation.author) {
        annotationAuthorByUid.set(
          String(annotation.pdfjs_uid),

          annotation.author,
        );
      }

      bindAuthorToEditor(editor, false);
      console.log("EDITOR AFTER ADD:", {
        pdfjsInternalUid: editor.uid,

        thesyncUid: editor.thesync_uid,

        annotation_id: editor.annotation_id,

        serialized: editor.serialize(),
      });
      /*
       * Mark as restored only after the editor
       * has successfully been added.
       */

      restoredAnnotationKeys.add(restoreKey);

      console.log("Annotation restored successfully:", {
        annotationId: annotation.annotation_id,

        uid: annotation.pdfjs_uid,

        page: pageIndex + 1,
      });
    } catch (error) {
      console.error("Failed to restore annotation:", error);

      console.error("Annotation:", annotation);

      console.error("Serialized data:", data);
    }
  }
}

// ============================================================
// RETRY RESTORATION UNTIL PDF.JS LAYER IS READY
// ============================================================

function retryRestoreAllAnnotations() {
  if (!restoreRequested) {
    return;
  }

  if (!defenseUIManager) {
    console.log("Waiting for PDF.js Annotation UI Manager...");

    setTimeout(retryRestoreAllAnnotations, 300);

    return;
  }

  const pdfViewer = PDFViewerApplication.pdfViewer;

  if (!pdfViewer || !pdfViewer.pdfDocument) {
    console.log("Waiting for PDF document...");

    setTimeout(retryRestoreAllAnnotations, 300);

    return;
  }

  console.log("Retrying annotation restoration...");

  restoreDefenseAnnotations();
}
// ============================================================
// COLLECT CURRENT ANNOTATIONS
// ============================================================

function collectDefenseAnnotations() {
  if (!isDefenseSession) {
    return [];
  }

  if (!defenseUIManager) {
    return [];
  }

  const pdfViewer = PDFViewerApplication.pdfViewer;

  if (!pdfViewer) {
    return [];
  }

  const annotations = [];

  for (let pageIndex = 0; pageIndex < pdfViewer.pagesCount; pageIndex++) {
    const editors = defenseUIManager.getEditors(pageIndex);

    if (!editors) {
      continue;
    }

    for (const editor of editors) {
      if (!editor) {
        continue;
      }

      if (typeof editor.serialize !== "function") {
        continue;
      }

      try {
        let data = editor.serialize();

        if (!data) {
          continue;
        }

        // ====================================================
        // NORMALIZE PDF.JS DATA
        // ====================================================

        if (
          data.quadPoints &&
          !Array.isArray(data.quadPoints) &&
          typeof data.quadPoints === "object"
        ) {
          data.quadPoints = Object.values(data.quadPoints).map(Number);
        }

        if (data.outlines && Array.isArray(data.outlines)) {
          data.outlines = data.outlines.map((outline) =>
            Array.isArray(outline) ? outline.map(Number) : outline,
          );
        }

        // ====================================================
        // GET COMMENT
        // ====================================================

        let commentText = null;

        /*
         * Try to get the comment from all known locations.
         */

        if (typeof editor.comment === "string") {
          commentText = editor.comment.trim() || null;
        } else if (editor.comment && typeof editor.comment.text === "string") {
          commentText = editor.comment.text.trim() || null;
        } else if (typeof editor._comment === "string") {
          commentText = editor._comment.trim() || null;
        } else if (
          editor._comment &&
          typeof editor._comment.text === "string"
        ) {
          commentText = editor._comment.text.trim() || null;
        } else if (typeof editor.getComment === "function") {
          try {
            const value = editor.getComment();

            if (typeof value === "string") {
              commentText = value.trim() || null;
            }
          } catch (error) {
            console.warn("getComment() failed:", error);
          }
        }

        // ====================================================
        // DEBUG
        // ====================================================

        console.log("========== DEFENSE ANNOTATION ==========");

        console.log("Editor:", editor);

        console.log("Editor keys:", Object.keys(editor));

        console.log(
          "Editor own properties:",
          Object.getOwnPropertyNames(editor),
        );

        console.log(
          "Editor prototype:",
          Object.getOwnPropertyNames(Object.getPrototypeOf(editor)),
        );

        const serialized = editor.serialize();

        console.log("========== FULL SERIALIZED DATA ==========");

        console.log(JSON.stringify(serialized, null, 2));

        console.log("===========================================");

        console.log("Serialized:", data);

        console.log("Comment detected:", commentText);

        console.log("========================================");

        const thesyncUid = ensureTheSyncAnnotationUid(editor);
        annotations.push({
          annotation_id: editor.annotation_id || null,

          pdfjs_uid: thesyncUid,

          annotation_type: editor.editorType || "highlight",

          page_number: pageIndex + 1,

          selected_text: editor.text || null,

          comment_text: commentText,

          color: editor.color || null,

          pdfjs_data: data,
        });
      } catch (error) {
        console.error("Failed to serialize editor:", error);
      }
    }
  }

  return annotations;
}

// ============================================================
// SEND CURRENT ANNOTATIONS + DETECT DELETED ANNOTATIONS
// ============================================================

// ============================================================
// SEND CURRENT ANNOTATIONS + DETECT DELETED ANNOTATIONS
// ============================================================

function sendCurrentAnnotations() {
  const annotations = collectDefenseAnnotations();

  console.log("Current PDF.js annotations:", annotations);

  // ========================================================
  // CURRENT PDF.JS UIDS
  // ========================================================

  const currentAnnotationUids = new Set();

  for (const annotation of annotations) {
    if (!annotation.pdfjs_uid) {
      continue;
    }

    currentAnnotationUids.add(String(annotation.pdfjs_uid));
  }

  // ========================================================
  // FIND DATABASE ANNOTATIONS THAT NO LONGER EXIST
  // ========================================================

 const deletedAnnotations = [];

const currentUserId =
  Number(
    currentDefenseUser?.user_id
  );

for (
  const savedUid
  of savedAnnotationUids
) {

  // Annotation still exists locally.
  if (
    currentAnnotationUids.has(
      savedUid
    )
  ) {
    continue;
  }

  // ==========================================
  // GET ORIGINAL DATABASE ANNOTATION
  // ==========================================

  const savedAnnotation =
    pendingDefenseAnnotations.find(
      annotation =>
        annotation?.pdfjs_uid &&
        String(
          annotation.pdfjs_uid
        ) ===
        String(savedUid)
    );

  if (!savedAnnotation) {
    continue;
  }

  // ==========================================
  // ONLY DELETE CURRENT USER'S ANNOTATION
  //
  // A Chairperson/Panelist must never infer
  // another user's annotation was deleted.
  // ==========================================

const annotationOwnerId =
  Number(
    savedAnnotation.user_id ||
    savedAnnotation.author?.user_id
  );

const currentUserRole =
  String(
    currentDefenseUser?.role || ""
  ).trim();

const isOwner =
  currentUserId &&
  annotationOwnerId &&
  annotationOwnerId ===
    currentUserId;

const isChairperson =
  currentUserRole ===
    "Chairperson";


// Panelists can delete only their own.
// Chairpersons may request deletion;
// server performs the final department authorization.

if (
  !isOwner &&
  !isChairperson
) {
  continue;
}

  // ==========================================
  // ONLY CHECK A PAGE THAT PDF.JS HAS RENDERED
  //
  // Missing editor on an unrendered page does
  // NOT mean the annotation was deleted.
  // ==========================================

  const pageNumber =
    Number(
      savedAnnotation.page_number
    );

  if (
    !Number.isInteger(
      pageNumber
    ) ||
    pageNumber < 1
  ) {
    continue;
  }

  const pageIndex =
    pageNumber - 1;

  const layer =
    defenseUIManager.getLayer(
      pageIndex
    );

  const editors =
    defenseUIManager.getEditors(
      pageIndex
    );

  if (
    !layer ||
    !editors
  ) {
    console.log(
      "Skipping delete detection for unrendered page:",
      pageNumber
    );

    continue;
  }

  // ==========================================
  // NOW IT IS SAFE TO TREAT IT AS DELETED
  // ==========================================

  deletedAnnotations.push({
    pdfjs_uid:
      savedUid,

    annotation_id:
      savedAnnotationIds.get(
        savedUid
      ) || null,
  });
}

  console.log("Deleted annotations detected:", deletedAnnotations);
// ========================================================
// REMOVE LOCALLY DELETED ANNOTATIONS FROM RESTORE CACHE
// ========================================================

if (
  deletedAnnotations.length > 0
) {

  const deletedUids =
    new Set(
      deletedAnnotations
        .filter(
          item =>
            item?.pdfjs_uid
        )
        .map(
          item =>
            String(
              item.pdfjs_uid
            )
        )
    );


  const deletedIds =
    new Set(
      deletedAnnotations
        .filter(
          item =>
            item?.annotation_id
        )
        .map(
          item =>
            String(
              item.annotation_id
            )
        )
    );


  pendingDefenseAnnotations =
    pendingDefenseAnnotations.filter(
      annotation => {

        if (!annotation) {
          return false;
        }


        const uid =
          annotation.pdfjs_uid
            ? String(
                annotation.pdfjs_uid
              )
            : null;


        const id =
          annotation.annotation_id
            ? String(
                annotation.annotation_id
              )
            : null;


        if (
          uid &&
          deletedUids.has(uid)
        ) {
          return false;
        }


        if (
          id &&
          deletedIds.has(id)
        ) {
          return false;
        }


        return true;
      }
    );


  for (
    const item
    of deletedAnnotations
  ) {

    const uid =
      item.pdfjs_uid
        ? String(
            item.pdfjs_uid
          )
        : null;


    const id =
      item.annotation_id
        ? String(
            item.annotation_id
          )
        : null;


    if (uid) {

      savedAnnotationUids.delete(
        uid
      );

      savedAnnotationIds.delete(
        uid
      );

      annotationAuthorByUid.delete(
        uid
      );
    }


    if (id) {

      restoredAnnotationKeys.delete(
        `db-${id}`
      );
    }
  }


  console.log(
    "Locally deleted annotations removed from restore cache:",
    deletedAnnotations
  );
}
  // ========================================================
  // SEND ONE MESSAGE ONLY
  // ========================================================

  sendToParent({
    type: "PDFJS_ANNOTATIONS_CHANGED",

    annotations: annotations,

    deletedAnnotations: deletedAnnotations,
  });
}

// ============================================================
// INITIALIZE PDF.JS EVENTS
// ============================================================

function initializeDefenseAnnotations() {
  if (!isDefenseSession) {
    return;
  }

  const pdfViewer = PDFViewerApplication.pdfViewer;

  if (!pdfViewer) {
    console.error("PDFViewerApplication.pdfViewer unavailable.");

    return;
  }

  const eventBus = pdfViewer.eventBus;

  if (!eventBus) {
    console.error("PDF.js eventBus unavailable.");

    return;
  }

  // ========================================================
  // UI MANAGER
  // ========================================================

  eventBus.on("annotationeditoruimanager", ({ uiManager }) => {
    console.log("PDF.js Annotation UI Manager connected.");

    defenseUIManager = uiManager;
applyDefenseSessionLock(
  defenseSessionLocked
);
    // -----------------------------------------------
    // Tell parent that PDF.js is ready
    // -----------------------------------------------

    sendToParent({
      type: "PDFJS_READY",
    });

    // -----------------------------------------------
    // Restore annotations that arrived earlier
    // -----------------------------------------------

    if (pendingDefenseAnnotations.length) {
      setTimeout(() => {
        restoreDefenseAnnotations();
      }, 500);
    }
  });

  // ========================================================
  // PAGE EDITORS RENDERED
  // ========================================================

// ========================================================
// ANNOTATION EDITOR LAYER RENDERED
// Restore saved/remote annotations whenever
// a PDF.js page annotation layer becomes ready.
// ========================================================

eventBus.on(
  "annotationeditorlayerrendered",
  async ({ pageNumber, error }) => {

    if (error) {
      console.error(
        "PDF.js annotation editor layer render error:",
        error
      );

      return;
    }

    console.log(
      "PDF.js annotation editor layer rendered:",
      pageNumber
    );

// ========================================================
// DON'T RESTORE OLD STATE WHILE A LOCAL CHANGE
// IS WAITING TO BE SAVED
// ========================================================

if (
  saveTimer ||
  maxSaveTimer
) {

  console.log(
    "Skipping annotation restore because a local change is pending."
  );

} else if (
  restoreRequested
) {

  const pageIndex =
    Number(pageNumber) - 1;


  if (
    Number.isInteger(
      pageIndex
    ) &&
    pageIndex >= 0
  ) {

    await restorePageAnnotations(
      pageIndex
    );
  }
}

    setTimeout(() => {
      bindAuthorsToAllEditors(false);
    }, 100);
  }
);

  eventBus.on("pagesloaded", async () => {
    console.log("PDF.js pages loaded.");

    if (!restoreRequested) {
      return;
    }

    console.log("Pages loaded. Starting annotation restoration...");

    await restoreDefenseAnnotations();
  });
  // ========================================================
  // SAVE CHANGES
  // ========================================================

  let saveTimer = null;
let maxSaveTimer = null;
if (
  defenseSessionLocked ||
  isDefenseReadOnly
) {
  clearTimeout(
    saveTimer
  );

  clearTimeout(
    maxSaveTimer
  );

  saveTimer =
    null;

  maxSaveTimer =
    null;

  return;
}
function flushAnnotationSave() {
  // ========================================================
  // DON'T DISCARD A PENDING SAVE WHILE RESTORING
  // ========================================================

  if (
    isRestoringAnnotations ||
    isExportingAnnotatedPdf ||
    !restorationComplete
  ) {
    clearTimeout(saveTimer);

    saveTimer = setTimeout(() => {
      flushAnnotationSave();
    }, 300);

    return;
  }

  // ========================================================
  // WE ARE ACTUALLY SAVING NOW
  // ========================================================

  clearTimeout(saveTimer);
  clearTimeout(maxSaveTimer);

  saveTimer = null;
  maxSaveTimer = null;

  console.log(
    "Saving current annotations..."
  );

  bindAuthorsToAllEditors(true);

  sendCurrentAnnotations();
}
// ========================================================
// SCHEDULE SAVE AFTER ANY PDF.JS ANNOTATION CHANGE
// ========================================================

function scheduleAnnotationSave() {

  if (
    defenseSessionLocked ||
    isDefenseReadOnly ||
    isRestoringAnnotations ||
    isExportingAnnotatedPdf ||
    !restorationComplete
  ) {
    return;
  }


  clearTimeout(
    saveTimer
  );


  // Save quickly so DELETE reaches the parent/server
  // before the next remote synchronization.
  saveTimer =
    setTimeout(
      () => {
        flushAnnotationSave();
      },
      50
    );


  // Failsafe during continuous editing.
  if (!maxSaveTimer) {

    maxSaveTimer =
      setTimeout(
        () => {
          flushAnnotationSave();
        },
        1000
      );
  }
}
// ========================================================
// DIRECT PDF.JS DELETE DETECTION
//
// PDF.js does not guarantee a custom EventBus event
// whenever an annotation is removed.
//
// Detect the actual Remove annotation button instead.
// ========================================================

document.addEventListener(
  "click",
  event => {

    const removeButton =
      event.target.closest(
        [
          '[data-l10n-id="pdfjs-editor-remove-highlight-button"]',
          '[data-l10n-id="pdfjs-editor-remove-freetext-button"]',
          '[data-l10n-id="pdfjs-editor-remove-ink-button"]',
          '[data-l10n-id="pdfjs-editor-remove-stamp-button"]',
          '[data-l10n-id="pdfjs-editor-remove-signature-button"]'
        ].join(",")
      );


    if (!removeButton) {
      return;
    }


    console.log(
      "PDF.js annotation remove button clicked."
    );


    /*
     * Let PDF.js remove the editor first.
     * Then collect the new absolute annotation state.
     */
    setTimeout(
      () => {
        scheduleAnnotationSave();
      },
      0
    );
  },
  true
);
// ========================================================
// KEYBOARD DELETE DETECTION
// ========================================================

document.addEventListener(
  "keydown",
  event => {

    if (
      event.key !== "Delete" &&
      event.key !== "Backspace"
    ) {
      return;
    }


    /*
     * Do not treat normal text editing as
     * annotation deletion.
     */
    const target =
      event.target;


    if (
      target instanceof HTMLInputElement ||
      target instanceof HTMLTextAreaElement ||
      target?.isContentEditable
    ) {
      return;
    }


    setTimeout(
      () => {
        scheduleAnnotationSave();
      },
      0
    );
  },
  true
);

// ========================================================
// EDITING STATE CHANGED
// ========================================================

eventBus.on(
  "editingstateschanged",
  () => {

    console.log(
      "PDF.js editingstateschanged"
    );

    scheduleAnnotationSave();
  }
);


// ========================================================
// EDITING ACTION
// Includes actions such as delete depending on PDF.js.
// ========================================================

eventBus.on(
  "editingaction",
  event => {

    console.log(
      "PDF.js editingaction:",
      event
    );

    scheduleAnnotationSave();
  }
);


// ========================================================
// ANNOTATION EDITOR CHANGED
// ========================================================

eventBus.on(
  "annotationeditorchanged",
  event => {

    console.log(
      "PDF.js annotationeditorchanged:",
      event
    );

    scheduleAnnotationSave();
  }
);


console.log(
  "TheSync Defense Annotation System initialized."
);
}

// ============================================================
// START AFTER PDF.JS INITIALIZES
// ============================================================

if (
  typeof PDFViewerApplication !== "undefined" &&
  PDFViewerApplication.initializedPromise
) {
  PDFViewerApplication.initializedPromise.then(() => {
    console.log("PDFViewerApplication initialized.");

    initializeDefenseAnnotations();
  });
}
/* =========================================================
   THESYNC - KEEP PDF.JS COMMENT POPUP FULLY VISIBLE
========================================================= */

function keepPdfJsCommentPopupVisible() {
  const popup = document.getElementById("commentPopup");
  const viewerContainer = document.getElementById("viewerContainer");

  if (
    !popup ||
    !viewerContainer ||
    popup.classList.contains("hidden")
  ) {
    return;
  }

  const popupRect = popup.getBoundingClientRect();
  const viewerRect = viewerContainer.getBoundingClientRect();

  const margin = 10;

  let moveX = 0;
  let moveY = 0;

  /* =============================================
     TOP
     Make sure Date/Edit/Delete are visible
  ============================================= */

  if (popupRect.top < viewerRect.top + margin) {
    moveY =
      viewerRect.top +
      margin -
      popupRect.top;
  }

  /* =============================================
     BOTTOM
  ============================================= */

  if (
    popupRect.bottom + moveY >
    viewerRect.bottom - margin
  ) {
    moveY +=
      viewerRect.bottom -
      margin -
      (popupRect.bottom + moveY);
  }

  /* =============================================
     LEFT
  ============================================= */

  if (popupRect.left < viewerRect.left + margin) {
    moveX =
      viewerRect.left +
      margin -
      popupRect.left;
  }

  /* =============================================
     RIGHT
  ============================================= */

  if (
    popupRect.right + moveX >
    viewerRect.right - margin
  ) {
    moveX +=
      viewerRect.right -
      margin -
      (popupRect.right + moveX);
  }

  if (moveX === 0 && moveY === 0) {
    return;
  }

  const parent = popup.offsetParent;

  if (!parent) {
    return;
  }

  const parentRect = parent.getBoundingClientRect();

  if (
    parentRect.width <= 0 ||
    parentRect.height <= 0
  ) {
    return;
  }

  /*
   * PDF.js stores left/top as percentages.
   * Convert the required pixel correction back to %.
   */

  const currentLeft =
    parseFloat(popup.style.left) || 0;

  const currentTop =
    parseFloat(popup.style.top) || 0;

  const correctedLeft =
    currentLeft +
    (moveX / parentRect.width) * 100;

  const correctedTop =
    currentTop +
    (moveY / parentRect.height) * 100;

  popup.style.left = `${correctedLeft}%`;
  popup.style.top = `${correctedTop}%`;
}


/* =========================================================
   RUN AFTER PDF.JS OPENS/SELECTS A COMMENT
========================================================= */

function schedulePdfJsCommentPopupCorrection() {
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      keepPdfJsCommentPopupVisible();
    });
  });
}


/*
 * PDF.js opens the popup during the annotation click.
 * Capture the event, then correct it after PDF.js finishes.
 */

document.addEventListener(
  "click",
  () => {
    schedulePdfJsCommentPopupCorrection();
  },
  true,
);


/*
 * Also correct after pointer interaction / dragging.
 */

document.addEventListener(
  "pointerup",
  () => {
    schedulePdfJsCommentPopupCorrection();
  },
  true,
);


/*
 * Correct when the viewer size changes.
 */

window.addEventListener(
  "resize",
  () => {
    schedulePdfJsCommentPopupCorrection();
  },
);


/*
 * Correct after scrolling the PDF.
 */

const thesyncViewerContainer =
  document.getElementById("viewerContainer");

if (thesyncViewerContainer) {
  thesyncViewerContainer.addEventListener(
    "scroll",
    () => {
      schedulePdfJsCommentPopupCorrection();
    },
    {
      passive: true,
    },
  );
}