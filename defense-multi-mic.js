
"use strict";

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const multer = require("multer");
const { execFile } = require("child_process");
const { promisify } = require("util");

const execFileAsync = promisify(execFile);

module.exports = function installPanelistMic({
  app,
  db,
  isLoggedIn,
  requireDefenseSessionParticipantAccess
}) {
  const root = path.resolve(
    __dirname, "uploads", "defense-recordings"
  );
  const chunkRoot = path.resolve(
    __dirname, "uploads", "audio"
  );

  fs.mkdirSync(root, { recursive: true });
  fs.mkdirSync(chunkRoot, { recursive: true });

  const upload = multer({
    storage: multer.diskStorage({
      destination: (_req, _file, cb) => cb(null, chunkRoot),
      filename: (_req, _file, cb) =>
        cb(null, `panel-${crypto.randomUUID()}.webm`)
    }),
    limits: { fileSize: 10 * 1024 * 1024 },
    fileFilter: (_req, file, cb) =>
      cb(null, ["audio/webm", "video/webm"].includes(file.mimetype))
  }).single("audio");

  const runUpload = (req, res, next) =>
    upload(req, res, err =>
      err
        ? res.status(400).json({
            success: false,
            message: err.message
          })
        : next()
    );

const apiPrefixes = [
  "/panelist/defense-recording/:defenseRecordId",
  "/chairperson/participant-recording/:defenseRecordId"
];

const apiPaths = action =>
  apiPrefixes.map(prefix => `${prefix}/${action}`);

async function authorizeParticipantTrack(req, res, next) {
  try {
    const user = req.session?.user;

    const additionalChairperson = req.path.startsWith(
      "/chairperson/participant-recording/"
    );

    const requiredRole = additionalChairperson
      ? "Chairperson"
      : "Panelist";

    if (!user || user.role !== requiredRole) {
      return res.status(403).json({
        success: false,
        message: "Recording role not authorized."
      });
    }

    if (additionalChairperson) {
      const [rows] = await db.promise().query(
        `SELECT lead_chairperson_id
         FROM defense_records
         WHERE defense_record_id = ?
         LIMIT 1`,
        [req.authorizedDefenseRecordId]
      );

      if (
        !rows.length ||
        !rows[0].lead_chairperson_id ||
        Number(rows[0].lead_chairperson_id) === Number(user.id)
      ) {
        return res.status(403).json({
          success: false,
          message:
            "Only an additional authorized Chairperson can use this audio track."
        });
      }
    }

    req.participantAudioAuthorized = true;
    next();

  } catch (error) {
    console.error("PARTICIPANT AUDIO PERMISSION ERROR:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to authorize recording."
    });
  }
}

const guards = [
  isLoggedIn,
  requireDefenseSessionParticipantAccess,
  authorizeParticipantTrack
];

  // =========================================================
  // GET THE CURRENT PANELIST RECORDING STATE
  // =========================================================

  app.get(apiPaths("state"), ...guards, async (req, res) => {
    try {
if (!req.participantAudioAuthorized) {
  return res.sendStatus(403);
}

      const id = req.authorizedDefenseRecordId;

      const [rows] = await db.promise().query(
        `
        SELECT
          pr.participant_recording_id,
          pr.status,
          COALESCE(MAX(ch.sequence_no), 0) AS last_seq
        FROM defense_participant_recordings pr
        LEFT JOIN defense_participant_recording_chunks ch
          ON ch.participant_recording_id =
             pr.participant_recording_id
        WHERE pr.defense_record_id = ?
          AND pr.recorded_by = ?
        GROUP BY
          pr.participant_recording_id,
          pr.status
        `,
        [id, req.session.user.id]
      );

      return res.json({
        success: true,
        userId: req.session.user.id,
        defenseRecordId: id,
        groupId: req.authorizedDefenseGroupId,
status: rows[0]?.status || "NONE",
defenseStatus: req.authorizedDefenseStatus,
nextSequence: Number(rows[0]?.last_seq || 0) + 1
      });
    } catch (error) {
      console.error("Panelist recording state:", error);
      return res.status(500).json({
        message: "Recording state unavailable."
      });
    }
  });

  // =========================================================
  // UPLOAD A PANELIST RECORDING CHUNK
  // =========================================================

  app.post(
   apiPaths("chunk"),
    ...guards,
    runUpload,
    async (req, res) => {
      let file = req.file?.path;

      try {
        const user = req.session.user;

if (
  user.role !== "Panelist" &&
  user.role !== "Chairperson"
) {
  return res.sendStatus(403);
}

        if (
          !["ONGOING", "FINALIZING"].includes(
            req.authorizedDefenseStatus
          )
        ) {
          return res.sendStatus(409);
        }

        if (!file) {
          return res.status(400).json({
            message: "WebM audio is required."
          });
        }

        const defenseId = req.authorizedDefenseRecordId;
        const groupId = req.authorizedDefenseGroupId;
        const sequence = Number(req.body.sequence);
        const uuid = String(req.body.chunkUuid || "");
        const startedAt = new Date(req.body.chunkStartedAt);

        if (
          !Number.isSafeInteger(sequence) ||
          sequence < 1 ||
          !/^[a-f0-9-]{36}$/i.test(uuid) ||
          Number.isNaN(startedAt.getTime())
        ) {
          return res.status(400).json({
            message: "Invalid chunk metadata."
          });
        }

        // Participant must currently be in the session.
        const [members] = await db.promise().query(
          `
          SELECT sync_state
          FROM defense_session_participants
          WHERE defense_record_id = ?
            AND user_id = ?
          LIMIT 1
          `,
          [defenseId, user.id]
        );

        if (
          !members.length ||
          !["ACTIVE", "FLUSHING"].includes(
            members[0].sync_state
          )
        ) {
          return res.sendStatus(409);
        }

        // Create one recording per participant/defense.
        await db.promise().query(
          `
          INSERT INTO defense_participant_recordings
          (
            defense_record_id,
            group_id,
            recorded_by,
            status,
            started_at
          )
          VALUES (?, ?, ?, 'RECORDING', ?)
          ON DUPLICATE KEY UPDATE
            participant_recording_id =
              LAST_INSERT_ID(participant_recording_id)
          `,
          [defenseId, groupId, user.id, startedAt]
        );

        const [recordings] = await db.promise().query(
          `
          SELECT participant_recording_id, status
          FROM defense_participant_recordings
          WHERE defense_record_id = ?
            AND recorded_by = ?
          LIMIT 1
          `,
          [defenseId, user.id]
        );

        const recording = recordings[0];

        if (recording.status !== "RECORDING") {
          return res.status(409).json({
            message: "Participant recording already finalized."
          });
        }

        // Retry-safe: do not duplicate the same chunk.
        const [duplicates] = await db.promise().query(
          `
          SELECT participant_recording_id
          FROM defense_participant_recording_chunks
          WHERE chunk_uuid = ?
          LIMIT 1
          `,
          [uuid]
        );

        if (duplicates.length) {
          if (
            Number(duplicates[0].participant_recording_id) !==
            Number(recording.participant_recording_id)
          ) {
            return res.sendStatus(409);
          }

          return res.json({
            success: true,
            duplicate: true
          });
        }

        const relativePath = path
          .relative(__dirname, file)
          .replace(/\\/g, "/");

        await db.promise().query(
          `
          INSERT INTO defense_participant_recording_chunks
          (
            participant_recording_id,
            chunk_uuid,
            sequence_no,
            file_name,
            file_path,
            is_final_chunk,
            started_at
          )
          VALUES (?, ?, ?, ?, ?, ?, ?)
          `,
          [
            recording.participant_recording_id,
            uuid,
            sequence,
            path.basename(file),
            relativePath,
            req.body.isFinalChunk === "true" ? 1 : 0,
            startedAt
          ]
        );

        // File is now referenced in MySQL.
        file = null;

        return res.json({
          success: true,
          stored: true
        });
      } catch (error) {
        console.error("Panelist recording upload:", error);

        return res.status(500).json({
          message: "Audio chunk could not be saved.",
          detail:
            error.code === "ER_DUP_ENTRY"
              ? "Sequence already uploaded."
              : undefined
        });
      } finally {
        if (file) {
          await fs.promises.unlink(file).catch(() => {});
        }
      }
    }
  );

  // =========================================================
  // FINALIZE ONE PANELIST RECORDING
  // =========================================================

  async function finalizeTrack(defenseId, userId) {
    const [records] = await db.promise().query(
      `
      SELECT *
      FROM defense_participant_recordings
      WHERE defense_record_id = ?
        AND recorded_by = ?
      LIMIT 1
      `,
      [defenseId, userId]
    );

    if (!records.length) {
      return { success: true, noRecording: true };
    }

    const recording = records[0];

    if (recording.status === "READY") {
      return { success: true, alreadyFinalized: true };
    }

    if (recording.status !== "RECORDING") {
      throw new Error(
        "Recording finalization already underway."
      );
    }

    const [chunks] = await db.promise().query(
      `
      SELECT sequence_no, file_path, started_at, is_final_chunk
      FROM defense_participant_recording_chunks
      WHERE participant_recording_id = ?
        AND status = 'STORED'
      ORDER BY sequence_no
      `,
      [recording.participant_recording_id]
    );

    if (!chunks.length) {
      throw new Error("No audio chunks have been uploaded.");
    }

    // Every sequence number must be present.
    for (let i = 0; i < chunks.length; i++) {
      if (Number(chunks[i].sequence_no) !== i + 1) {
        throw new Error(
          "Audio chunks missing; reconnect and retry."
        );
      }
    }
const lastChunk = chunks[chunks.length - 1];

if (Number(lastChunk.is_final_chunk) !== 1) {
  throw new Error(
    "The final microphone chunk has not been uploaded. " +
    "Please finish recording and retry."
  );
}
    const [claim] = await db.promise().query(
      `
      UPDATE defense_participant_recordings
      SET status = 'FINALIZING'
      WHERE participant_recording_id = ?
        AND status = 'RECORDING'
      `,
      [recording.participant_recording_id]
    );

    if (!claim.affectedRows) {
      throw new Error(
        "Another finalization is in progress."
      );
    }

    const temporaryDirectory =
      await fs.promises.mkdtemp(
        path.join(root, "tmp-")
      );

    const target = path.join(
      root,
      `participant-${recording.participant_recording_id}.wav`
    );

    try {
      const sources = chunks.map(chunk =>
        path.resolve(__dirname, chunk.file_path)
      );

      for (const source of sources) {
        if (
          !source.startsWith(chunkRoot + path.sep) ||
          !fs.existsSync(source)
        ) {
          throw new Error("Audio chunk file missing.");
        }
      }

     
const output = path.join(
  temporaryDirectory,
  "track.wav"
);

const pcmPath = path.join(
  temporaryDirectory,
  "timeline.pcm"
);

const sampleRate = 16000;
const bytesPerSample = 2;
const bytesPerSecond = sampleRate * bytesPerSample;

// Use the first chunk as the start of this participant's track.
const firstStartedAt = new Date(
  chunks[0].started_at
).getTime();

if (!Number.isFinite(firstStartedAt)) {
  throw new Error("Invalid first audio chunk timestamp.");
}

await fs.promises.writeFile(pcmPath, Buffer.alloc(0));

let writtenSamples = 0;

const silenceBuffer = Buffer.alloc(bytesPerSecond);

// Add silence without loading the entire recording into memory.
async function appendSilence(sampleCount) {
  let bytesLeft = sampleCount * bytesPerSample;

  while (bytesLeft > 0) {
    const size = Math.min(
      bytesLeft,
      silenceBuffer.length
    );

    await fs.promises.appendFile(
      pcmPath,
      silenceBuffer.subarray(0, size)
    );

    bytesLeft -= size;
  }
}

for (let i = 0; i < chunks.length; i++) {
  const chunk = chunks[i];

  const source = sources[i];

  const startedAt = new Date(
    chunk.started_at
  ).getTime();

  if (!Number.isFinite(startedAt)) {
    throw new Error(
      `Invalid timestamp for audio chunk ${i + 1}.`
    );
  }

  const offsetMs = startedAt - firstStartedAt;

  if (
    offsetMs < -1000 ||
    offsetMs > 4 * 60 * 60 * 1000
  ) {
    throw new Error(
      `Invalid timeline position for chunk ${i + 1}.`
    );
  }

  const segmentPath = path.join(
    temporaryDirectory,
    `chunk-${i + 1}.pcm`
  );

  // Decode this independently recorded WebM chunk.
  await execFileAsync(
    "ffmpeg",
    [
      "-nostdin",
      "-y",
      "-v", "error",
      "-i", source,
      "-map", "0:a:0",
      "-vn",
      "-ac", "1",
      "-ar", String(sampleRate),
      "-c:a", "pcm_s16le",
      "-f", "s16le",
      segmentPath
    ],
    { timeout: 60000 }
  );

  const audio = await fs.promises.readFile(segmentPath);

  if (!audio.length || audio.length % bytesPerSample !== 0) {
    throw new Error(
      `Invalid audio data in chunk ${i + 1}.`
    );
  }

  const targetSample = Math.max(
    0,
    Math.round(offsetMs * sampleRate / 1000)
  );

  // Mic was OFF: preserve the actual time gap.
  if (targetSample > writtenSamples) {
    const missingSamples = targetSample - writtenSamples;

    await appendSilence(missingSamples);

    writtenSamples += missingSamples;
  }

  // Handle minor timestamp overlaps without duplicating audio.
  const overlapSamples = Math.max(
    0,
    writtenSamples - targetSample
  );

  const skipBytes = overlapSamples * bytesPerSample;

  if (skipBytes < audio.length) {
    const remaining = audio.subarray(skipBytes);

    await fs.promises.appendFile(
      pcmPath,
      remaining
    );

    writtenSamples += remaining.length / bytesPerSample;
  }

  await fs.promises.unlink(segmentPath);
}

if (writtenSamples === 0) {
  throw new Error("The participant audio track is empty.");
}

// Convert the correctly timed raw audio into a WAV file.
await execFileAsync(
  "ffmpeg",
  [
    "-nostdin",
    "-y",
    "-v", "error",
    "-f", "s16le",
    "-ar", String(sampleRate),
    "-ac", "1",
    "-i", pcmPath,
    "-c:a", "pcm_s16le",
    output
  ],
  { timeout: 180000 }
);

await fs.promises.rename(output, target);


      await db.promise().query(
        `
        UPDATE defense_participant_recordings
        SET
          status = 'READY',
          final_file_name = ?,
          final_file_path = ?,
          ended_at = NOW(3)
        WHERE participant_recording_id = ?
        `,
        [
          path.basename(target),
          path.relative(__dirname, target)
            .replace(/\\/g, "/"),
          recording.participant_recording_id
        ]
      );

      return {
        success: true,
        recordingId: recording.participant_recording_id
      };
    } catch (error) {
      await db.promise().query(
        `
        UPDATE defense_participant_recordings
        SET status = 'RECORDING'
        WHERE participant_recording_id = ?
          AND status = 'FINALIZING'
        `,
        [recording.participant_recording_id]
      ).catch(() => {});

      throw error;
    } finally {
      await fs.promises.rm(
        temporaryDirectory,
        { recursive: true, force: true }
      ).catch(() => {});
    }
  }

  // =========================================================
  // PANELIST RECORDING FINALIZATION ENDPOINT
  // =========================================================

  app.post(
    apiPaths("finalize"),
    ...guards,
    async (req, res) => {
      try {
if (
  req.session.user.role !== "Panelist" &&
  req.session.user.role !== "Chairperson"
) {
  return res.sendStatus(403);
}

        if (
          !["ONGOING", "FINALIZING"].includes(
            req.authorizedDefenseStatus
          )
        ) {
          return res.sendStatus(409);
        }

        return res.json(
          await finalizeTrack(
            req.authorizedDefenseRecordId,
            req.session.user.id
          )
        );
      } catch (error) {
        console.error("Panelist finalize:", error);
        return res.status(409).json({
          message: error.message
        });
      }
    }
  );

  // =========================================================
  // DO NOT MARK A PANELIST SYNCED WITH UNFINISHED AUDIO
  // =========================================================

  async function ensureSynced(defenseId, userId) {
    const [rows] = await db.promise().query(
      `
      SELECT status
      FROM defense_participant_recordings
      WHERE defense_record_id = ?
        AND recorded_by = ?
      `,
      [defenseId, userId]
    );

    if (
      rows.length &&
      rows[0].status !== "READY"
    ) {
throw new Error(
  "Participant recording must be finalized before synchronization."
);
    }
  }

  // =========================================================
  // COMBINE READY RECORDINGS INTO THE OFFICIAL AUDIO
  // =========================================================

  async function mixIntoOfficial(defenseId) {
    // =========================================================
// DO NOT IGNORE UNFINISHED PANELIST RECORDINGS
// =========================================================

const [unfinishedRecordings] = await db.promise().query(
  `
    SELECT recorded_by, status
    FROM defense_participant_recordings
    WHERE defense_record_id = ?
      AND status <> 'READY'
    LIMIT 1
  `,
  [defenseId]
);

if (unfinishedRecordings.length > 0) {
  throw new Error(
    "A participant recording is not yet ready. " +
    "Complete its upload and finalization before " +
    "finishing the defense."
  );
}
    const [officials] = await db.promise().query(
      `
      SELECT recording_id, final_file_path
      FROM defense_recordings
      WHERE defense_record_id = ?
        AND status = 'READY'
      LIMIT 1
      `,
      [defenseId]
    );

    if (!officials.length) {
      throw new Error(
        "Official Chairperson recording is not ready."
      );
    }

    const official = officials[0];

    // Avoid mixing an already combined file again.
    if (
      path.basename(official.final_file_path)
        .startsWith(`combined-${defenseId}-`)
    ) {
      return;
    }

    const [panelists] = await db.promise().query(
      `
      SELECT
        participant_recording_id,
        recorded_by,
        final_file_path
      FROM defense_participant_recordings
      WHERE defense_record_id = ?
        AND status = 'READY'
      ORDER BY recorded_by
      `,
      [defenseId]
    );

    if (!panelists.length) return;

    const [originRows] = await db.promise().query(
      `
      SELECT MIN(started_at) AS started_at
      FROM defense_recording_chunks
      WHERE recording_id = ?
      `,
      [official.recording_id]
    );

    if (!originRows[0]?.started_at) {
      throw new Error(
        "Official recording start is unavailable."
      );
    }

    const tracks = [{
      path: official.final_file_path,
      started_at: originRows[0].started_at
    }];

    for (const panelist of panelists) {
      const [rows] = await db.promise().query(
        `
        SELECT MIN(started_at) AS started_at
        FROM defense_participant_recording_chunks
        WHERE participant_recording_id = ?
        `,
        [panelist.participant_recording_id]
      );

      if (rows[0]?.started_at) {
        tracks.push({
          path: panelist.final_file_path,
          started_at: rows[0].started_at
        });
      }
    }

    const toTime = value =>
      new Date(value).getTime();

    const baseTime = Math.min(
      ...tracks.map(track => toTime(track.started_at))
    );

    const args = ["-nostdin", "-y"];

    for (const track of tracks) {
      const absolute = path.resolve(
        __dirname,
        track.path
      );

      if (
        !absolute.startsWith(
          path.resolve(__dirname, "uploads") + path.sep
        ) ||
        !fs.existsSync(absolute)
      ) {
        throw new Error("A recording file is missing.");
      }

      args.push("-i", absolute);
    }

    const filters = tracks.map((track, index) => {
      const delay = Math.max(
        0,
        toTime(track.started_at) - baseTime
      );

      if (
        !Number.isFinite(delay) ||
        delay > 4 * 60 * 60 * 1000
      ) {
        throw new Error(
          "Recording clocks differ by over four hours."
        );
      }

      return (
        `[${index}:a]adelay=${delay}:all=1[a${index}]`
      );
    });

    filters.push(
      tracks.map((_, index) => `[a${index}]`).join("") +
      `amix=inputs=${tracks.length}:duration=longest:` +
      `normalize=1,alimiter=limit=0.95[out]`
    );

    const name =
      `combined-${defenseId}-${official.recording_id}.wav`;

    const temporaryPath = path.join(
      root,
      `${name}.working`
    );

    const finalPath = path.join(root, name);

    args.push(
      "-filter_complex", filters.join(";"),
      "-map", "[out]",
      "-vn",
      "-ac", "1",
      "-ar", "16000",
      "-c:a", "pcm_s16le",
      "-f", "wav",
      temporaryPath
    );

    try {
      await execFileAsync(
        "ffmpeg",
        args,
        { timeout: 300000 }
      );

      await fs.promises.rename(
        temporaryPath,
        finalPath
      );

      // Keep original chunks and individual recordings.
      // Only update the official recording's playback path.
      await db.promise().query(
        `
        UPDATE defense_recordings
        SET
          final_file_name = ?,
          final_file_path = ?
        WHERE recording_id = ?
          AND status = 'READY'
        `,
        [
          name,
          path.relative(__dirname, finalPath)
            .replace(/\\/g, "/"),
          official.recording_id
        ]
      );
    } finally {
      await fs.promises.unlink(
        temporaryPath
      ).catch(() => {});
    }
  }

return {
  ensureSynced,
  mixIntoOfficial
};
};
