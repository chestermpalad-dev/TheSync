from fastapi import FastAPI, UploadFile, File, Form

import os
import re
import json
import shutil
import sys
import tempfile
import threading
import time
import traceback

import spacy
import whisperx
import pymupdf

from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics.pairwise import cosine_similarity

app = FastAPI()

# =========================================================
# THESYNC POST-DEFENSE FULL-TRANSCRIPT NLP ENDPOINT
# AssemblyAI handles transcription; this FastAPI router
# processes the completed transcript. Existing WhisperX,
# PDF matching, and manual-comment functionality is kept.
# =========================================================
from thesync_full_transcript_nlp import router as full_transcript_router
app.include_router(full_transcript_router)



# =========================================================
# ENVIRONMENT CHECK
# =========================================================

FFMPEG_PATH = shutil.which("ffmpeg")


print("=" * 60)

print("Python Executable:", sys.executable)

print("WhisperX Location:", whisperx.__file__)

print("FFmpeg Found:", FFMPEG_PATH)

print("=" * 60)


if not FFMPEG_PATH:

    raise RuntimeError(
        "FFmpeg was not found. "
        "Install FFmpeg and make sure "
        "it is available in PATH."
    )


# =========================================================
# WHISPERX INITIAL PROMPT
# =========================================================
#
# This is NOT a fixed transcript.
#
# It gives Whisper vocabulary/context that commonly appears
# during CSTC research defenses.
#
# This can help reduce mistakes involving terms such as:
#
# respondents
# conceptual framework
# research design
# sampling technique
# methodology
# general objective

WHISPER_INITIAL_PROMPT = (
    "Research defense discussion in English, Tagalog, or Taglish. "
    "Common research terms include introduction, general objective, "
    "specific objectives, statement of the problem, research questions, "
    "conceptual framework, theoretical framework, research methodology, "
    "research design, sampling technique, sampling procedure, sample size, "
    "population of the study, respondents, participants, research instrument, "
    "questionnaire, data gathering procedure, data collection, data analysis, "
    "statistical treatment, results and findings, conclusion, recommendations, "
    "review of related literature, scope and limitations, significance of "
    "the study, references, first person, third person, active voice, "
    "and passive voice."
)


# =========================================================
# WHISPERX
# =========================================================

model = whisperx.load_model(
    "medium",
    device="cpu",
    compute_type="int8",
    task="translate",
    asr_options={"initial_prompt": WHISPER_INITIAL_PROMPT},
)


# Only one request should use the Whisper model
# at exactly the same time.
#
# IMPORTANT:
#
# Run only ONE uvicorn worker.

MODEL_LOCK = threading.Lock()


# =========================================================
# SPACY
# =========================================================

nlp = spacy.load("en_core_web_sm")


# =========================================================
# SENTENCE CONTEXT
# =========================================================

CONTEXT_LOCK = threading.Lock()


# Key:
#
# (
#     defense_record_id,
#     speaker_id
# )
#
# Value:
#
# unfinished English sentence

PENDING_SENTENCES = {}


PENDING_SENTENCE_TIMES = {}


MAX_PENDING_CHARS = 1500


# Unfinished 15-second sentence context should expire fairly quickly.
PENDING_SENTENCE_TTL_SECONDS = 120


# A speaker's last valid language can safely be remembered longer.
SPEAKER_LANGUAGE_TTL_SECONDS = 60 * 60


# =========================================================
# RECENT KEY CONCEPT PER SPEAKER
# =========================================================
#
# Key:
#
# (
#     defense_record_id,
#     speaker_id
# )
#
# This lets the NLP resolve short follow-up statements.
#
# Example:
#
# "Your general objective is too broad."
#
# then:
#
# "Revise this."
#
# "this" can reuse:
#
# General Objective
# =========================================================

RECENT_CONCEPTS = {}


RECENT_CONCEPT_TIMES = {}


RECENT_CONCEPT_TTL_SECONDS = 180


# =========================================================
# COMMENT REDUNDANCY SETTINGS
# =========================================================
#
# Existing comments are sent by Node.js for the current
# defense. Python compares a new statement with the
# existing comment for the same normalized concept.
#
# Same concept + same meaning:
#
# action = "support"
#
# Same concept + new useful information:
#
# action = "merge"
#
# New concept:
#
# action = "insert"
# =========================================================

COMMENT_SIMILARITY_THRESHOLD = 0.62


# =========================================================
# SPEAKER LANGUAGE CONTEXT
# =========================================================
#
# Whisper language detection can become unstable when each
# recording is only around 15 seconds.
#
# TheSync mainly expects:
#
# en = English
# tl = Tagalog / Taglish
#
# If Whisper suddenly detects:
#
# id = Indonesian
# nn = Norwegian Nynorsk
# etc.
#
# that language will NOT be used.

ALLOWED_SOURCE_LANGUAGES = {"en", "tl"}


DEFAULT_SOURCE_LANGUAGE = "tl"


# Key:
#
# (
#     defense_record_id,
#     speaker_id
# )
#
# Value:
#
# last valid language code

SPEAKER_LANGUAGES = {}


SPEAKER_LANGUAGE_TIMES = {}


# =========================================================
# COMMON WHISPER SILENCE HALLUCINATIONS
# =========================================================
#
# These are removed ONLY when the entire transcript
# matches the phrase.
#
# Example:
#
# "Thank you."
#
# is removed.
#
# But:
#
# "Thank you. Please revise the methodology."
#
# is NOT removed.

HALLUCINATION_PHRASES = {
    "thank you",
    "thank you very much",
    "thank you so much",
    "thanks",
    "thanks a lot",
    "thank you for watching",
    "thanks for watching",
    "thank you thank you",
    "thank you, thank you",
    "bye",
    "goodbye",
    "see you",
    "see you next time",
}


# =========================================================
# NON-FEEDBACK / SOCIAL PHRASES
# =========================================================
#
# These phrases may be valid spoken transcript text,
# but they should NOT become defense comments.
#
# Example:
#
# "Thank you for listening."
#
# stays in the transcript but is ignored by NLP comments.
# =========================================================

NON_FEEDBACK_PHRASES = {
    "thank you",
    "thank you very much",
    "thank you so much",
    "thanks",
    "thanks a lot",
    "thank you for listening",
    "thanks for listening",
    "thank you for watching",
    "thanks for watching",
    "good morning",
    "good afternoon",
    "good evening",
    "good luck",
    "welcome",
    "you're welcome",
    "you are welcome",
    "bye",
    "goodbye",
    "see you",
    "see you next time",
}


# =========================================================
# WORDS THAT STRONGLY INDICATE
# AN UNFINISHED SENTENCE
# =========================================================

DANGLING_WORDS = {
    "a",
    "an",
    "the",
    "and",
    "because",
    "but",
    "for",
    "if",
    "or",
    "our",
    "your",
    "their",
    "since",
    "so",
    "that",
    "then",
    "though",
    "to",
    "unless",
    "until",
    "how",
    "what",
    "when",
    "where",
    "which",
    "while",
    "who",
    "why",
    "with",
}


DANGLING_PHRASES = {
    "according to",
    "as well as",
    "because of",
    "for example",
    "in order to",
    "such as",
}


# =========================================================
# NLP ACTION WORDS
# =========================================================

ACTION_WORDS = {
    "add",
    "adjust",
    "align",
    "change",
    "check",
    "cite",
    "clarify",
    "correct",
    "define",
    "delete",
    "discuss",
    "elaborate",
    "enhance",
    "explain",
    "fix",
    "identify",
    "improve",
    "include",
    "justify",
    "modify",
    "provide",
    "reconsider",
    "remove",
    "reorganize",
    "replace",
    "rephrase",
    "revise",
    "rework",
    "rewrite",
    "simplify",
    "specify",
    "strengthen",
    "support",
    "update",
    "verify",
}


# =========================================================
# NON-CORRECTIVE ACTIONS
# =========================================================
#
# These can look like imperative/root verbs, but they are
# normally conversational rather than defense corrections.
# =========================================================

NON_CORRECTIVE_ACTIONS = {
    "thank",
    "welcome",
    "listen",
    "hear",
    "watch",
    "say",
    "tell",
    "talk",
    "speak",
    "greet",
    "applaud",
}


# =========================================================
# CORRECTIVE FEEDBACK WORDS
# =========================================================

FEEDBACK_WORDS = {
    "ambiguous",
    "confusing",
    "inaccurate",
    "inappropriate",
    "incomplete",
    "inconsistent",
    "incorrect",
    "insufficient",
    "invalid",
    "irrelevant",
    "lack",
    "lacking",
    "misaligned",
    "missing",
    "outdated",
    "redundant",
    "repetitive",
    "unclear",
    "unsupported",
    "unnecessary",
    "vague",
    "weak",
    "wrong",
}


# =========================================================
# CORRECTIVE FEEDBACK PHRASES
# =========================================================

FEEDBACK_PHRASES = {
    "does not align",
    "does not match",
    "do not align",
    "do not match",
    "has to be revised",
    "must be revised",
    "need clarification",
    "need improvement",
    "need revision",
    "needs clarification",
    "needs improvement",
    "needs revision",
    "not aligned",
    "not appropriate",
    "not clear",
    "not enough",
    "not supported",
    "should be clarified",
    "should be improved",
    "should be revised",
    "too broad",
    "too narrow",
    "too general",
    "not specific",
    "not measurable",
    "not connected",
    "not consistent",
    "not justified",
    "needs explanation",
    "needs justification",
    "needs citation",
    "needs support",
}


# =========================================================
# GENERIC / USELESS CONCEPTS
# =========================================================

GENERIC_CONCEPTS = {
    "anything",
    "everything",
    "i",
    "me",
    "my",
    "mine",
    "we",
    "us",
    "our",
    "ours",
    "you",
    "your",
    "yours",
    "he",
    "him",
    "his",
    "she",
    "her",
    "hers",
    "they",
    "them",
    "their",
    "theirs",
    "it",
    "its",
    "this",
    "that",
    "these",
    "those",
    "something",
    "thing",
    "things",
    "part",
    "parts",
    "section",
}


GENERIC_TARGETS = GENERIC_CONCEPTS | {
    "content",
    "detail",
    "details",
    "explanation",
    "information",
    "wording",
    "part",
    "parts",
    "some part",
    "some parts",
    "area",
    "areas",
    "portion",
    "portions",
}


# =========================================================
# RESEARCH / WRITING CONCEPT NORMALIZATION
# =========================================================

CONCEPT_NORMALIZATION = {
    # =====================================================
    # OBJECTIVES
    # =====================================================
    "general objectives": "General Objective",
    "general objective": "General Objective",
    "specific objectives": "Specific Objectives",
    "specific objective": "Specific Objectives",
    "research objectives": "Research Objectives",
    "research objective": "Research Objectives",
    "objectives": "Research Objectives",
    # =====================================================
    # PROBLEM / QUESTIONS
    # =====================================================
    "statement of the problem": "Statement of the Problem",
    "research questions": "Research Questions",
    "research question": "Research Questions",
    # =====================================================
    # FRAMEWORK
    # =====================================================
    "conceptual framework": "Conceptual Framework",
    "theoretical framework": "Theoretical Framework",
    # =====================================================
    # METHODOLOGY
    # =====================================================
    "research methodology": "Research Methodology",
    "methodology": "Research Methodology",
    "research design": "Research Design",
    "sampling technique": "Sampling Technique",
    "sampling method": "Sampling Technique",
    "sampling procedure": "Sampling Technique",
    "population of the study": "Population of the Study",
    "sample size": "Sample Size",
    "research locale": "Research Locale",
    "research setting": "Research Locale",
    "research hypothesis": "Research Hypothesis",
    "hypothesis": "Research Hypothesis",
    "definition of terms": "Definition of Terms",
    "ethical considerations": "Ethical Considerations",
    "ethics": "Ethical Considerations",
    "respondents": "Respondents",
    "participants": "Participants",
    "research instrument": "Research Instrument",
    "questionnaire": "Research Instrument",
    "data gathering procedure": "Data Gathering Procedure",
    "data collection": "Data Gathering Procedure",
    "data analysis": "Data Analysis",
    "statistical treatment": "Statistical Treatment",
    # =====================================================
    # RESULTS
    # =====================================================
    "discussion of results": "Discussion of Results",
    "results and findings": "Results and Findings",
    "findings": "Results and Findings",
    "results": "Results and Findings",
    # =====================================================
    # FINAL SECTIONS
    # =====================================================
    "conclusion": "Conclusion",
    "recommendations": "Recommendations",
    "recommendation": "Recommendations",
    "references": "References",
    "bibliography": "References",
    # =====================================================
    # COMMON MANUSCRIPT AREAS
    # =====================================================
    "review of related literature": "Review of Related Literature",
    "related literature": "Review of Related Literature",
    "literature review": "Review of Related Literature",
    "abstract": "Abstract",
    "introduction": "Introduction",
    "scope and limitations": "Scope and Limitations",
    "scope and limitation": "Scope and Limitations",
    "significance of the study": "Significance of the Study",
    # =====================================================
    # COMMON IT / SOFTWARE SYSTEM CONCEPTS
    # =====================================================
    "system architecture": "System Architecture",
    "system requirements": "System Requirements",
    "requirements specification": "Requirements Specification",
    "functional requirements": "Functional Requirements",
    "functional requirement": "Functional Requirements",
    "non-functional requirements": "Non-Functional Requirements",
    "non-functional requirement": "Non-Functional Requirements",
    "database": "Database",
    "database design": "Database Design",
    "entity relationship diagram": "Entity Relationship Diagram",
    "entity relationship diagrams": "Entity Relationship Diagram",
    "erd": "Entity Relationship Diagram",
    "data flow diagram": "Data Flow Diagram",
    "data flow diagrams": "Data Flow Diagram",
    "dfd": "Data Flow Diagram",
    "use case diagram": "Use Case Diagram",
    "use case diagrams": "Use Case Diagram",
    "use case": "Use Case Diagram",
    "class diagram": "Class Diagram",
    "class diagrams": "Class Diagram",
    "activity diagram": "Activity Diagram",
    "activity diagrams": "Activity Diagram",
    "user interface": "User Interface",
    "ui": "User Interface",
    "user experience": "User Experience",
    "ux": "User Experience",
    "system testing": "System Testing",
    "testing": "System Testing",
    "test case document": "Test Case Document",
    "test case documents": "Test Case Document",
    "test case": "Test Case",
    "test cases": "Test Case",
    "deployment plan": "Deployment Plan",
    "deployment": "Deployment",
    "system security": "System Security",
    "security": "System Security",
    "authentication": "Authentication",
    "authorization": "Authorization",
    "role-based access control": "Role-Based Access Control",
    "access control": "Role-Based Access Control",
    # =====================================================
    # WRITING / LANGUAGE
    # =====================================================
    "first person": "Point of View",
    "first-person": "Point of View",
    "third person": "Point of View",
    "third-person": "Point of View",
    "point of view": "Point of View",
    "passive voice": "Writing Style",
    "active voice": "Writing Style",
}

# =========================================================
# PDF MANUSCRIPT LOCATION SEARCH
# =========================================================

PDF_INDEX_LOCK = threading.Lock()

PDF_INDEX_CACHE = {}


# =========================================================
# CHAPTER NUMBER HELPERS
# =========================================================

CHAPTER_WORD_NUMBERS = {
    "one": 1,
    "two": 2,
    "three": 3,
    "four": 4,
    "five": 5,
    "six": 6,
    "seven": 7,
    "eight": 8,
    "nine": 9,
    "ten": 10,
}


ROMAN_VALUES = {"I": 1, "V": 5, "X": 10, "L": 50, "C": 100}


CHAPTER_PATTERN = re.compile(
    r"\bCHAPTER\s+"
    r"(ONE|TWO|THREE|FOUR|FIVE|SIX|SEVEN|EIGHT|NINE|TEN|"
    r"[IVXLC]+|\d+)\b",
    flags=re.IGNORECASE,
)


# =========================================================
# ROMAN TO INTEGER
# =========================================================


def roman_to_integer(value):

    if not value:

        return None

    text = str(value).strip().upper()

    if not text:

        return None

    total = 0

    previous = 0

    for character in reversed(text):

        number = ROMAN_VALUES.get(character)

        if number is None:

            return None

        if number < previous:

            total -= number

        else:

            total += number

            previous = number

    return total if total > 0 else None


# =========================================================
# NORMALIZE CHAPTER TOKEN
# =========================================================


def normalize_chapter_token(token):

    if not token:

        return None

    cleaned = str(token).strip()

    if not cleaned:

        return None

    # Arabic number.

    if cleaned.isdigit():

        number = int(cleaned)

        if number > 0:

            return f"Chapter {number}"

    lower = cleaned.lower()

    # Word number.

    if lower in CHAPTER_WORD_NUMBERS:

        return f"Chapter " f"{CHAPTER_WORD_NUMBERS[lower]}"

    # Roman numeral.

    roman_number = roman_to_integer(cleaned)

    if roman_number:

        return f"Chapter {roman_number}"

    return None


# =========================================================
# DETECT CHAPTER HEADING
# =========================================================


def detect_chapter_heading(lines):

    if not lines:

        return None

    # Only inspect text near the top of the page.
    #
    # This reduces false detections from normal
    # paragraphs mentioning another chapter.

    for line in lines[:20]:

        cleaned = re.sub(r"\s+", " ", str(line)).strip()

        if not cleaned or len(cleaned) > 120:

            continue

        match = CHAPTER_PATTERN.search(cleaned)

        if not match:

            continue

        return normalize_chapter_token(match.group(1))

    return None


# =========================================================
# TABLE OF CONTENTS CHECK
# =========================================================


def looks_like_table_of_contents(text, lines):

    cleaned = str(text or "").lower()

    if "table of contents" in cleaned[:2000]:

        return True

    dotted_lines = 0

    for line in lines[:80]:

        if re.search(r"\.{3,}\s*\d+\s*$", str(line)):

            dotted_lines += 1

    return dotted_lines >= 3


# =========================================================
# SAFE PDF PATH
# =========================================================


def get_safe_pdf_path(pdf_path):

    if not pdf_path:

        return None

    try:

        absolute_path = os.path.abspath(str(pdf_path))

    except Exception:

        return None

    if not absolute_path.lower().endswith(".pdf"):

        return None

    if not os.path.isfile(absolute_path):

        return None

    return absolute_path


# =========================================================
# BUILD PDF TEXT INDEX
# =========================================================


def build_pdf_index(pdf_path):

    safe_path = get_safe_pdf_path(pdf_path)

    if not safe_path:

        print("PDF SEARCH: invalid path:", pdf_path)

        return []

    modified_time = os.path.getmtime(safe_path)

    cache_key = (safe_path, modified_time)

    with PDF_INDEX_LOCK:

        cached = PDF_INDEX_CACHE.get(cache_key)

        if cached is not None:

            return cached

        print("Building PDF manuscript index:", safe_path)

        document = pymupdf.open(safe_path)

        pages = []

        current_chapter = None

        try:

            for page_index in range(document.page_count):

                page = document.load_page(page_index)

                raw_text = page.get_text("text") or ""

                lines = [
                    re.sub(r"\s+", " ", line).strip()
                    for line in raw_text.splitlines()
                    if line.strip()
                ]

                page_text = re.sub(r"\s+", " ", raw_text).strip()

                is_toc = looks_like_table_of_contents(page_text, lines)

                detected_chapter = None

                if not is_toc:

                    detected_chapter = detect_chapter_heading(lines)

                if detected_chapter:

                    current_chapter = detected_chapter

                # =========================================================
                # SPLIT PDF INTO TEXT BLOCKS BEFORE SENTENCE SEGMENTATION
                #
                # This prevents a printed page number, section heading,
                # subheading, and paragraph from being flattened into one
                # giant sentence before spaCy processes it.
                # =========================================================

                page_sentences = []

                try:

                    text_blocks = page.get_text(
                        "blocks",
                        sort=True,
                    )

                    for block in text_blocks:

                        if not block or len(block) < 5:

                            continue

                        block_text = str(block[4] or "")

                        # Remove invisible characters that can appear
                        # in extracted PDF text.
                        block_text = block_text.replace("\u200b", " ").replace(
                            "\ufeff", " "
                        )

                        block_text = re.sub(
                            r"\s+",
                            " ",
                            block_text,
                        ).strip()

                        if not block_text:

                            continue

                        # Ignore blocks that are only the printed page number.
                        if re.fullmatch(
                            r"\d+",
                            block_text,
                        ):

                            continue

                        block_doc = nlp(block_text)

                        for sentence in block_doc.sents:

                            sentence_text = re.sub(
                                r"\s+",
                                " ",
                                sentence.text,
                            ).strip()

                            if not sentence_text:

                                continue

                            page_sentences.append(sentence_text)

                except Exception as error:

                    print(
                        "PDF SENTENCE SPLIT ERROR:",
                        error,
                    )

                    # Fallback to useful PDF lines.
                    page_sentences = [line for line in lines if len(line.split()) >= 4]

                pages.append(
                    {
                        # Actual 1-based PDF.js page number.
                        "page_number": page_index + 1,
                        "text": page_text,
                        "text_lower": page_text.lower(),
                        "lines": lines,
                        # Exact manuscript sentences for semantic matching.
                        "sentences": page_sentences,
                        "chapter": current_chapter,
                        "is_toc": is_toc,
                    }
                )

        finally:

            document.close()

        # Remove old cached version
        # of the same file.

        stale_keys = [
            key for key in PDF_INDEX_CACHE if (key[0] == safe_path and key != cache_key)
        ]

        for stale_key in stale_keys:

            PDF_INDEX_CACHE.pop(stale_key, None)

        PDF_INDEX_CACHE[cache_key] = pages

        print("PDF manuscript pages indexed:", len(pages))

        return pages


# =========================================================
# SEARCH TERMS FOR NORMALIZED CONCEPT
# =========================================================


def get_concept_search_terms(concept):

    if not concept:

        return []

    terms = {str(concept).strip()}

    concept_lower = str(concept).strip().lower()

    # Example:
    #
    # concept =
    # Specific Objectives
    #
    # Adds:
    #
    # specific objective
    # specific objectives

    for phrase, normalized in CONCEPT_NORMALIZATION.items():

        if str(normalized).strip().lower() == concept_lower:

            terms.add(phrase)

    return sorted((term for term in terms if term), key=len, reverse=True)


# =========================================================
# DETECT EXPLICIT SPOKEN PAGE / CHAPTER
# =========================================================


def extract_spoken_location(text):

    if not text:

        return (None, None)

    cleaned = re.sub(r"\s+", " ", str(text)).strip()

    spoken_page = None

    spoken_chapter = None

    page_match = re.search(
        r"\bpage" r"(?:\s+(?:number|no\.?))?" r"\s+(\d+)\b",
        cleaned,
        flags=re.IGNORECASE,
    )

    if page_match:

        try:

            value = int(page_match.group(1))

            if value > 0:

                spoken_page = value

        except ValueError:

            spoken_page = None

    chapter_match = CHAPTER_PATTERN.search(cleaned)

    if chapter_match:

        spoken_chapter = normalize_chapter_token(chapter_match.group(1))

    return (spoken_chapter, spoken_page)


# =========================================================
# FIND CONCEPT IN PDF
# =========================================================


def find_concept_in_pdf(pdf_pages, concept, preferred_chapter=None):

    if not pdf_pages or not concept:

        return None

    search_terms = get_concept_search_terms(concept)

    if not search_terms:

        return None

    candidates = []

    # =====================================================
    # EXACT / HEADING SEARCH
    # =====================================================

    for page in pdf_pages:

        if (
            preferred_chapter
            and page.get("chapter")
            and page.get("chapter").lower() != preferred_chapter.lower()
        ):

            continue

        page_text = page.get("text_lower", "")

        score = 0

        matched = False

        for term in search_terms:

            term_lower = term.lower()

            occurrence_count = page_text.count(term_lower)

            if occurrence_count <= 0:

                continue

            matched = True

            # Basic occurrence.

            score += 20 + min(occurrence_count, 5)

            first_position = page_text.find(term_lower)

            # Concept occurs near top.

            if first_position >= 0 and first_position < 1200:

                score += 25

            # Strongly prefer a heading-like match.

            for line_index, line in enumerate(page.get("lines", [])[:30]):

                normalized_line = re.sub(r"\s+", " ", line).strip().lower()

                if normalized_line == term_lower:

                    score += 150 - line_index

                elif (
                    normalized_line.startswith(term_lower)
                    and len(normalized_line) <= len(term_lower) + 60
                ):

                    score += 100 - line_index

        if not matched:

            continue

        # Strongly penalize TOC matches.

        if page.get("is_toc"):

            score -= 200

        candidates.append(
            {
                "score": score,
                "page_number": page["page_number"],
                "chapter": page.get("chapter"),
                "is_toc": page.get("is_toc", False),
            }
        )

    if candidates:

        # =============================================
        # PREFER REAL MANUSCRIPT CONTENT OVER TOC
        # =============================================

        non_toc_candidates = [
            candidate for candidate in candidates if not candidate.get("is_toc")
        ]

        if non_toc_candidates:

            candidates = non_toc_candidates

        candidates.sort(key=lambda item: (-item["score"], item["page_number"]))

        winner = candidates[0]

        print("PDF concept match:", concept, winner)

        return winner

    # =====================================================
    # TOKEN FALLBACK
    # =====================================================

    concept_words = [
        word.lower()
        for word in re.findall(r"[A-Za-z0-9]+", concept)
        if (len(word) >= 4)
    ]

    if not concept_words:

        return None

    fallback_candidates = []

    for page in pdf_pages:

        if page.get("is_toc"):

            continue

        if (
            preferred_chapter
            and page.get("chapter")
            and page.get("chapter").lower() != preferred_chapter.lower()
        ):

            continue

        page_text = page.get("text_lower", "")

        matched_words = sum(1 for word in concept_words if word in page_text)

        if matched_words == len(concept_words):

            fallback_candidates.append(
                {
                    "score": matched_words,
                    "page_number": page["page_number"],
                    "chapter": page.get("chapter"),
                    "is_toc": False,
                }
            )

    if fallback_candidates:

        return fallback_candidates[0]

    return None


# =========================================================
# FIND BEST MANUSCRIPT SENTENCE USING PANELIST SENTENCE
# =========================================================


def find_best_sentence_in_pdf(
    pdf_pages,
    spoken_sentence,
    concept=None,
    preferred_chapter=None,
):

    if not pdf_pages or not spoken_sentence:

        return None

    spoken_sentence = re.sub(
        r"\s+",
        " ",
        str(spoken_sentence),
    ).strip()

    if not spoken_sentence:

        return None

    # =====================================================
    # CONCEPT TERMS ARE SUPPORTING CONTEXT ONLY
    # =====================================================

    concept_terms = []

    if concept:

        concept_terms = [
            str(term).strip().lower()
            for term in get_concept_search_terms(concept)
            if str(term).strip()
        ]

    # =====================================================
    # COLLECT MANUSCRIPT SENTENCE CANDIDATES
    # =====================================================

    candidates = []

    for page in pdf_pages:

        # Never match the Table of Contents.
        if page.get("is_toc"):

            continue

        if (
            preferred_chapter
            and page.get("chapter")
            and str(page.get("chapter")).lower() != str(preferred_chapter).lower()
        ):

            continue

        for manuscript_sentence in page.get("sentences") or []:

            manuscript_sentence = re.sub(
                r"\s+",
                " ",
                str(manuscript_sentence),
            ).strip()

            if not manuscript_sentence:

                continue

            sentence_lower = manuscript_sentence.lower()

            contains_concept = bool(concept_terms) and any(
                term in sentence_lower for term in concept_terms
            )

            # =====================================================
            # IGNORE SHORT SECTION HEADINGS
            #
            # Examples:
            #
            # "General Objectives"
            # "Specific Objectives"
            # "Research Methodology"
            #
            # These are useful for concept/page detection, but they
            # should NOT become the sentence highlighted in PDF.js.
            # =====================================================

            sentence_words = re.findall(
                r"[A-Za-z0-9]+",
                manuscript_sentence,
            )

            normalized_sentence = re.sub(
                r"[^a-z0-9\s]",
                "",
                manuscript_sentence.lower(),
            ).strip()

            normalized_concept_terms = {
                re.sub(
                    r"[^a-z0-9\s]",
                    "",
                    str(term).lower(),
                ).strip()
                for term in concept_terms
            }

            if (
                len(sentence_words) <= 5
                and normalized_sentence in normalized_concept_terms
            ):

                continue

            # Other very short PDF fragments are not useful
            # as full-sentence highlight targets.
            if len(sentence_words) < 4:

                continue

            candidates.append(
                {
                    "page_number": page.get("page_number"),
                    "chapter": page.get("chapter"),
                    "sentence": manuscript_sentence,
                    "contains_concept": contains_concept,
                }
            )

    if not candidates:

        return None

    # =====================================================
    # FULL SENTENCE TF-IDF COMPARISON
    #
    # Document 0:
    #     Full panelist sentence
    #
    # Remaining documents:
    #     Actual manuscript sentences
    # =====================================================

    documents = [spoken_sentence] + [candidate["sentence"] for candidate in candidates]

    try:

        vectorizer = TfidfVectorizer(
            stop_words="english",
            ngram_range=(1, 3),
            sublinear_tf=True,
        )

        matrix = vectorizer.fit_transform(documents)

        similarities = cosine_similarity(
            matrix[0:1],
            matrix[1:],
        )[0]

    except ValueError as error:

        print(
            "PDF SENTENCE TF-IDF WARNING:",
            error,
        )

        return None

    except Exception as error:

        print(
            "PDF SENTENCE MATCH ERROR:",
            error,
        )

        return None

    # =====================================================
    # SPOKEN WORD SET
    # =====================================================

    spoken_words = {
        word.lower()
        for word in re.findall(
            r"[A-Za-z0-9]+",
            spoken_sentence,
        )
        if len(word) >= 4
    }

    best_match = None
    best_score = -1.0

    # =====================================================
    # SCORE EVERY MANUSCRIPT SENTENCE
    # =====================================================

    for index, candidate in enumerate(candidates):

        sentence_similarity = float(similarities[index])

        manuscript_words = {
            word.lower()
            for word in re.findall(
                r"[A-Za-z0-9]+",
                candidate["sentence"],
            )
            if len(word) >= 4
        }

        if spoken_words:

            common_words = spoken_words & manuscript_words

            overlap_ratio = len(common_words) / len(spoken_words)

        else:

            overlap_ratio = 0.0

        # Full sentence similarity is the main score.
        score = sentence_similarity

        # Whole-sentence word overlap is additional evidence.
        score += overlap_ratio * 0.20

        # The short NLP concept is only a small supporting bonus.
        if candidate.get("contains_concept"):

            score += 0.15

        if score > best_score:

            best_score = score

            best_match = {
                "page_number": candidate.get("page_number"),
                "chapter": candidate.get("chapter"),
                # This exact PDF sentence is what the
                # browser should highlight.
                "matched_sentence": candidate.get("sentence"),
                "sentence_similarity": round(
                    sentence_similarity,
                    4,
                ),
                "word_overlap": round(
                    overlap_ratio,
                    4,
                ),
                "match_score": round(
                    score,
                    4,
                ),
            }

    if not best_match:

        return None


    sentence_similarity = best_match.get(
        "sentence_similarity",
        0.0,
    )

    word_overlap = best_match.get(
        "word_overlap",
        0.0,
    )

    match_score = best_match.get(
        "match_score",
        0.0,
    )

    has_reliable_match = (
        match_score >= 0.30
        and
        (
            sentence_similarity >= 0.15
            or
            word_overlap >= 0.25
        )
    )

    if not has_reliable_match:

        print(
            "PDF MATCH REJECTED:",
            {
                "spoken_sentence":
                    spoken_sentence,

                "concept":
                    concept,

                "best_match":
                    best_match,
            },
        )

        return None


    print(
        "PDF SENTENCE MATCH:",
        {
            "spoken_sentence":
                spoken_sentence,

            "concept":
                concept,

            "matched_sentence":
                best_match.get(
                    "matched_sentence"
                ),

            "page_number":
                best_match.get(
                    "page_number"
                ),

            "sentence_similarity":
                best_match.get(
                    "sentence_similarity"
                ),

            "word_overlap":
                best_match.get(
                    "word_overlap"
                ),

            "match_score":
                best_match.get(
                    "match_score"
                ),
        },
    )

    return best_match


# =========================================================
# RESOLVE COMMENT LOCATION
# =========================================================


def resolve_comment_location(sentence_text, concept, pdf_path):

    result = {
        "chapter": None,
        "page_number": None,
        "source": None,
        "matched_sentence": None,
        "sentence_similarity": None,
        "match_score": None,
    }

    spoken_chapter, spoken_page = extract_spoken_location(sentence_text)

    pdf_pages = build_pdf_index(pdf_path)

    if not pdf_pages:

        return result

    # =====================================================
    # PRIORITY 1:
    # EXPLICITLY SPOKEN PAGE
    #
    # Example:
    # "On page 12, revise the general objective."
    #
    # Trust the page first, then find the closest actual
    # manuscript sentence specifically on that page.
    # =====================================================

    if spoken_page and 1 <= spoken_page <= len(pdf_pages):

        page_info = pdf_pages[spoken_page - 1]

        result["page_number"] = spoken_page

        result["chapter"] = spoken_chapter or page_info.get("chapter")

        sentence_match = find_best_sentence_in_pdf(
            [page_info],
            sentence_text,
            concept=concept,
            preferred_chapter=None,
        )

        if sentence_match:

            result["matched_sentence"] = sentence_match.get("matched_sentence")

            result["sentence_similarity"] = sentence_match.get("sentence_similarity")

            result["match_score"] = sentence_match.get("match_score")

        result["source"] = "spoken_page_sentence_match"

        return result

    # =====================================================
    # PRIORITY 2:
    # FULL PANELIST SENTENCE MATCH
    #
    # This is now the primary automatic manuscript search.
    # =====================================================

    sentence_match = find_best_sentence_in_pdf(
        pdf_pages,
        sentence_text,
        concept=concept,
        preferred_chapter=spoken_chapter,
    )

    if sentence_match:

        result["page_number"] = sentence_match.get("page_number")

        result["chapter"] = spoken_chapter or sentence_match.get("chapter")

        result["matched_sentence"] = sentence_match.get("matched_sentence")

        result["sentence_similarity"] = sentence_match.get("sentence_similarity")

        result["match_score"] = sentence_match.get("match_score")

        result["source"] = "sentence_match"

        return result

    # =====================================================
    # PRIORITY 3:
    # OLD SHORT-CONCEPT SEARCH
    #
    # This is now only a fallback.
    # =====================================================

    concept_match = find_concept_in_pdf(
        pdf_pages,
        concept,
        preferred_chapter=spoken_chapter,
    )

    if concept_match:

        result["page_number"] = concept_match.get("page_number")

        result["chapter"] = spoken_chapter or concept_match.get("chapter")

        result["source"] = "concept_fallback"

        return result

    # =====================================================
    # PRIORITY 4:
    # SPOKEN CHAPTER ONLY
    # =====================================================

    if spoken_chapter:

        for page in pdf_pages:

            if page.get("chapter") == spoken_chapter:

                result["chapter"] = spoken_chapter

                result["page_number"] = page.get("page_number")

                result["source"] = "spoken_chapter"

                return result

    return result


# =========================================================
# NORMALIZATION ITEMS
# =========================================================


def normalization_items():

    return sorted(
        CONCEPT_NORMALIZATION.items(), key=lambda item: len(item[0]), reverse=True
    )


# =========================================================
# CONTAINS PHRASE
# =========================================================


def contains_phrase(text, phrase):

    if not text or not phrase:

        return False

    pattern = r"\b" + re.escape(phrase) + r"\b"

    return re.search(pattern, text, flags=re.IGNORECASE) is not None


# =========================================================
# NORMALIZE HALLUCINATION TEXT
# =========================================================


def normalize_hallucination_text(text):

    if not text:

        return ""

    cleaned = re.sub(r"\s+", " ", str(text)).strip().lower()

    cleaned = cleaned.strip(" \t\r\n" ".,!?;:" "\"'" "()[]{}" "-")

    cleaned = re.sub(r"\s+", " ", cleaned).strip()

    return cleaned


# =========================================================
# SILENCE HALLUCINATION CHECK
# =========================================================


def is_likely_silence_hallucination(transcript):

    normalized = normalize_hallucination_text(transcript)

    if not normalized:

        return False

    return normalized in HALLUCINATION_PHRASES


# =========================================================
# NON-FEEDBACK SENTENCE CHECK
# =========================================================


def is_non_feedback_sentence(text):

    if not text:

        return False

    normalized = re.sub(r"[^a-z0-9\s]", "", str(text).lower()).strip()

    normalized = re.sub(r"\s+", " ", normalized)

    return normalized in NON_FEEDBACK_PHRASES


# =========================================================
# CLEAN CONCEPT TEXT
# =========================================================


def clean_concept_text(concept):

    if not concept:

        return ""

    concept = re.sub(r"\s+", " ", str(concept)).strip()

    concept = re.sub(
        r"^(?:"
        r"the|"
        r"a|"
        r"an|"
        r"this|"
        r"that|"
        r"these|"
        r"those|"
        r"your|"
        r"our|"
        r"their|"
        r"his|"
        r"her|"
        r"its"
        r")\s+",
        "",
        concept,
        flags=re.IGNORECASE,
    )

    return concept.strip(" ,.;:!?-\t\n\r")


# =========================================================
# GENERIC CONCEPT CHECK
# =========================================================


def is_generic_concept(concept):

    cleaned = clean_concept_text(concept).lower()

    return not cleaned or cleaned in GENERIC_CONCEPTS


# =========================================================
# GENERIC TARGET CHECK
# =========================================================


def is_generic_target(concept):

    cleaned = clean_concept_text(concept).lower()

    return not cleaned or cleaned in GENERIC_TARGETS


# =========================================================
# NORMALIZE CONCEPT
# =========================================================


def normalize_concept(concept):

    cleaned = clean_concept_text(concept)

    if not cleaned:

        return ""

    cleaned_lower = cleaned.lower()

    for phrase, normalized in normalization_items():

        if contains_phrase(cleaned_lower, phrase):

            return normalized

    # Unknown concepts are still allowed.
    #
    # Example:
    #
    # iteration
    #
    # becomes:
    #
    # Iteration

    return cleaned.title()


# =========================================================
# FIND KNOWN CONCEPT
# =========================================================


def find_known_concept(text):

    if not text:

        return None

    cleaned = re.sub(r"\s+", " ", text).strip().lower()

    for phrase, normalized in normalization_items():

        if contains_phrase(cleaned, phrase):

            return normalized

    return None


# =========================================================
# FIND ALL KNOWN CONCEPTS
# =========================================================
#
# A panelist can mention more than one research concept
# in one sentence:
#
# "Revise the general objective and specific objectives."
#
# This returns both normalized concepts instead of only
# the first one.
# =========================================================


def find_known_concepts(text):

    if not text:

        return []

    cleaned = re.sub(r"\s+", " ", str(text)).strip().lower()

    matches = []

    occupied_ranges = []

    for phrase, normalized in normalization_items():

        pattern = r"\b" + re.escape(phrase) + r"\b"

        for match in re.finditer(pattern, cleaned, flags=re.IGNORECASE):

            start_index, end_index = match.span()

            overlaps = any(
                start_index < existing_end and end_index > existing_start
                for existing_start, existing_end in occupied_ranges
            )

            if overlaps:

                continue

            occupied_ranges.append((start_index, end_index))

            if normalized not in matches:

                matches.append(normalized)

    return matches


# =========================================================
# CLEAN COMMENT
# =========================================================


def clean_comment(text):

    if not text:

        return ""

    comment = re.sub(r"\s+", " ", text).strip()

    comment = re.sub(r"\s+([,.!?;:])", r"\1", comment)

    if not comment:

        return ""

    comment = comment[0].upper() + comment[1:]

    if comment[-1] not in ".!?":

        comment += "."

    return comment


# =========================================================
# NOUN CHUNK FOR TOKEN
# =========================================================


def noun_chunk_for_token(sentence, target_token):

    for chunk in sentence.noun_chunks:

        if chunk.start <= target_token.i < chunk.end:

            return clean_concept_text(chunk.text)

    return clean_concept_text(target_token.text)


# =========================================================
# ACTION DETECTION
# =========================================================


def find_action_token(sentence):

    # =====================================================
    # KNOWN ACTION WORD
    # =====================================================

    for token in sentence:

        lemma = token.lemma_.strip().lower()
        token_text = token.text.strip().lower()

        if lemma in ACTION_WORDS or token_text in ACTION_WORDS:

            # Accept a known corrective action when spaCy
            # recognizes it as a verb, sentence root, or
            # sentence-initial command. This helps short
            # instructions such as:
            #
            # "Revise the test case document."
            # "Add user registration."
            # "Clarify the methodology."

            if (
                token.pos_ == "VERB"
                or token.dep_ == "ROOT"
                or token.i == sentence.start
            ):

                return (
                    lemma if lemma in ACTION_WORDS else token_text,
                    token,
                )

    # =====================================================
    # UNKNOWN IMPERATIVE ROOT VERB
    # =====================================================

    root_token = next(
        (
            token
            for token in sentence
            if (token.dep_ == "ROOT" and token.pos_ == "VERB")
        ),
        None,
    )

    if not root_token:

        return (None, None)

    has_explicit_subject = any(
        child.dep_ in {"nsubj", "nsubjpass"} for child in root_token.children
    )

    if has_explicit_subject:

        return (None, None)

    root_lemma = root_token.lemma_.strip().lower()

    if root_lemma in NON_CORRECTIVE_ACTIONS:

        print("IGNORED NON-CORRECTIVE ACTION:", root_lemma)

        return (None, None)

    return (root_lemma, root_token)


# =========================================================
# CORRECTIVE FEEDBACK DETECTION
# =========================================================


def has_corrective_feedback(sentence):

    sentence_lower = sentence.text.strip().lower()

    # =====================================================
    # PHRASES
    # =====================================================

    for phrase in FEEDBACK_PHRASES:

        if phrase in sentence_lower:

            return True

    # =====================================================
    # WORDS
    # =====================================================

    for token in sentence:

        lemma = token.lemma_.strip().lower()

        token_text = token.text.strip().lower()

        if lemma in FEEDBACK_WORDS or token_text in FEEDBACK_WORDS:

            return True

    return False


# =========================================================
# DEPENDENCY PARSING CONCEPT EXTRACTION
# =========================================================


def extract_dependency_concept(sentence, action_token):

    if not action_token:

        return None

    direct_candidates = []

    prep_candidates = []

    # =====================================================
    # FIND OBJECTS
    # =====================================================

    for child in action_token.children:

        if child.dep_ in {"dobj", "obj", "attr", "oprd", "dative"}:

            direct_candidates.append(child)

        if child.dep_ == "prep":

            for grandchild in child.children:

                if grandchild.dep_ == "pobj":

                    prep_candidates.append(grandchild)

    # =====================================================
    # DIRECT OBJECT
    # =====================================================

    for token in direct_candidates:

        concept = noun_chunk_for_token(sentence, token)

        if not is_generic_target(concept):

            return concept

    # =====================================================
    # PREPOSITIONAL OBJECT
    # =====================================================

    for token in prep_candidates:

        concept = noun_chunk_for_token(sentence, token)

        if not is_generic_target(concept):

            return concept

    # =====================================================
    # LAST FALLBACK
    # =====================================================

    if direct_candidates:

        fallback = noun_chunk_for_token(sentence, direct_candidates[0])

        if not is_generic_target(fallback):

            return fallback

    return None


# =========================================================
# TF-IDF
# =========================================================


def get_tfidf_keywords(sentences):

    sentence_texts = [
        sentence.text.strip() for sentence in sentences if sentence.text.strip()
    ]

    keywords_by_sentence = {index: [] for index in range(len(sentence_texts))}

    if not sentence_texts:

        return keywords_by_sentence

    try:

        vectorizer = TfidfVectorizer(
            stop_words="english", ngram_range=(1, 3), max_features=50
        )

        matrix = vectorizer.fit_transform(sentence_texts)

        terms = vectorizer.get_feature_names_out()

        for index in range(len(sentence_texts)):

            scores = matrix[index].toarray()[0]

            ranked_indices = scores.argsort()[::-1]

            ranked_keywords = []

            for term_index in ranked_indices:

                if scores[term_index] <= 0:

                    continue

                ranked_keywords.append(terms[term_index])

                if len(ranked_keywords) >= 10:

                    break

            keywords_by_sentence[index] = ranked_keywords

    except ValueError as error:

        print("TF-IDF WARNING:", error)

    except Exception as error:

        print("TF-IDF ERROR:", error)

    return keywords_by_sentence


# =========================================================
# FALLBACK CONCEPT EXTRACTION
# =========================================================


def extract_fallback_concept(sentence, sentence_keywords):

    noun_phrases = []

    # =====================================================
    # NOUN PHRASES
    # =====================================================

    for chunk in sentence.noun_chunks:

        phrase = clean_concept_text(chunk.text)

        if not phrase or is_generic_target(phrase):

            continue

        noun_phrases.append(phrase)

    # =====================================================
    # NOUN PHRASE + TF-IDF
    # =====================================================

    for phrase in noun_phrases:

        phrase_lower = phrase.lower()

        for keyword in sentence_keywords:

            keyword_lower = keyword.strip().lower()

            if keyword_lower in phrase_lower or phrase_lower in keyword_lower:

                return phrase

    # =====================================================
    # FIRST USEFUL NOUN PHRASE
    # =====================================================

    if noun_phrases:

        return noun_phrases[0]

    # =====================================================
    # TF-IDF LAST FALLBACK
    # =====================================================

    for keyword in sentence_keywords:

        keyword = clean_concept_text(keyword)

        if keyword and not is_generic_target(keyword):

            return keyword

    return None


# =========================================================
# INCOMPLETE SENTENCE DETECTION
# =========================================================


def looks_incomplete(text):

    if not text:

        return False

    cleaned = text.strip()

    if not cleaned:

        return False

    without_punctuation = re.sub(r'[.!?]["\')\]]?$', "", cleaned).strip().lower()

    if not without_punctuation:

        return False

    words = without_punctuation.split()

    # =====================================================
    # DANGLING WORD
    # =====================================================

    if words and words[-1] in DANGLING_WORDS:

        return True

    # =====================================================
    # DANGLING PHRASE
    # =====================================================

    for phrase in DANGLING_PHRASES:

        if without_punctuation.endswith(phrase):

            return True

    # =====================================================
    # SPACY ENDING CHECK
    # =====================================================

    try:

        doc = nlp(cleaned)

        sentences = [sentence for sentence in doc.sents if sentence.text.strip()]

        if not sentences:

            return False

        last_sentence = sentences[-1]

        meaningful_tokens = [
            token
            for token in last_sentence
            if (not token.is_space and not token.is_punct)
        ]

        if not meaningful_tokens:

            return False

        last_token = meaningful_tokens[-1]

        # These parts of speech often indicate that
        # the sentence was cut by the 15-second boundary.

        if last_token.pos_ in {"ADP", "CCONJ", "SCONJ", "DET"}:

            return True

    except Exception as error:

        print("INCOMPLETE SENTENCE CHECK ERROR:", error)

    # IMPORTANT:
    #
    # No punctuation alone does NOT mean incomplete.
    #
    # Whisper often returns complete speech without
    # a final period.

    return False


# =========================================================
# CLEAN PENDING TEXT
# =========================================================


def clean_pending_text(text):

    if not text:

        return ""

    text = text.strip()

    text = re.sub(r"[.!?]+$", "", text)

    return text.strip()


# =========================================================
# CLEAN EXPIRED CONTEXT
# =========================================================


def cleanup_expired_contexts():

    current_time = time.time()

    # =====================================================
    # SENTENCE CONTEXT
    # =====================================================

    expired_sentence_keys = [
        key
        for key, saved_time in PENDING_SENTENCE_TIMES.items()
        if (current_time - saved_time > PENDING_SENTENCE_TTL_SECONDS)
    ]

    for key in expired_sentence_keys:

        PENDING_SENTENCES.pop(key, None)

        PENDING_SENTENCE_TIMES.pop(key, None)

    # =====================================================
    # LANGUAGE CONTEXT
    # =====================================================

    expired_language_keys = [
        key
        for key, saved_time in SPEAKER_LANGUAGE_TIMES.items()
        if (current_time - saved_time > SPEAKER_LANGUAGE_TTL_SECONDS)
    ]

    for key in expired_language_keys:

        SPEAKER_LANGUAGES.pop(key, None)

        SPEAKER_LANGUAGE_TIMES.pop(key, None)

    # =====================================================
    # RECENT CONCEPT CONTEXT
    # =====================================================

    expired_concept_keys = [
        key
        for key, saved_time in RECENT_CONCEPT_TIMES.items()
        if (current_time - saved_time > RECENT_CONCEPT_TTL_SECONDS)
    ]

    for key in expired_concept_keys:

        RECENT_CONCEPTS.pop(key, None)

        RECENT_CONCEPT_TIMES.pop(key, None)


# =========================================================
# SAVE PENDING CONTEXT
# =========================================================


def save_pending_context(context_key, text):

    cleaned = clean_pending_text(text)

    if not cleaned:

        PENDING_SENTENCES.pop(context_key, None)

        PENDING_SENTENCE_TIMES.pop(context_key, None)

        return

    PENDING_SENTENCES[context_key] = cleaned[-MAX_PENDING_CHARS:]

    PENDING_SENTENCE_TIMES[context_key] = time.time()


# =========================================================
# CLEAR PENDING CONTEXT
# =========================================================


def clear_pending_context(context_key):

    PENDING_SENTENCES.pop(context_key, None)

    PENDING_SENTENCE_TIMES.pop(context_key, None)


# =========================================================
# SELECT SOURCE LANGUAGE
# =========================================================
#
# WhisperX detects the language using up to the first
# 30 seconds of audio.
#
# Your files are only around 15 seconds.
#
# Therefore detection can sometimes incorrectly return:
#
# id
# nn
# etc.
#
# Only en and tl are accepted.


def select_source_language(audio, context_key):

    previous_language = SPEAKER_LANGUAGES.get(context_key)

    detected_language = None

    try:

        detected_language = model.detect_language(audio)

    except Exception as error:

        print("LANGUAGE DETECTION ERROR:", error)

    print("Detected source language:", detected_language)

    # =====================================================
    # VALID LANGUAGE
    # =====================================================

    if detected_language in ALLOWED_SOURCE_LANGUAGES:

        selected_language = detected_language

        SPEAKER_LANGUAGES[context_key] = selected_language

        SPEAKER_LANGUAGE_TIMES[context_key] = time.time()

        print("Selected source language:", selected_language)

        return selected_language

    # =====================================================
    # INVALID / STRANGE DETECTION
    # =====================================================

    print("Unexpected language detected:", detected_language)

    if previous_language in ALLOWED_SOURCE_LANGUAGES:

        selected_language = previous_language

        print("Reusing previous valid language:", selected_language)

    else:

        selected_language = DEFAULT_SOURCE_LANGUAGE

        print("No previous valid language.")

        print("Using fallback language:", selected_language)

    SPEAKER_LANGUAGES[context_key] = selected_language

    SPEAKER_LANGUAGE_TIMES[context_key] = time.time()

    return selected_language


# =========================================================
# CONTEXT-AWARE SENTENCE RECONSTRUCTION
# =========================================================


def prepare_context_text(defense_record_id, speaker_id, transcript, final_chunk=False):

    context_key = (str(defense_record_id), str(speaker_id))

    transcript = re.sub(r"\s+", " ", transcript or "").strip()

    with CONTEXT_LOCK:

        cleanup_expired_contexts()

        previous_pending = PENDING_SENTENCES.get(context_key, "")

        # =================================================
        # NO SPEECH
        # =================================================

        if not transcript:

            # If mic was turned off and a previous
            # sentence is still pending, process it.

            if final_chunk and previous_pending:

                pending_text = previous_pending

                clear_pending_context(context_key)

                return pending_text

            if final_chunk:

                clear_pending_context(context_key)

            return ""

        # =================================================
        # COMBINE PREVIOUS UNFINISHED SENTENCE
        # =================================================

        if previous_pending:

            combined = previous_pending + " " + transcript

            print("Previous Pending Context:", previous_pending)

        else:

            combined = transcript

        combined = re.sub(r"\s+", " ", combined).strip()

        if not combined:

            if final_chunk:

                clear_pending_context(context_key)

            return ""

        # =================================================
        # SENTENCE SEGMENTATION
        # =================================================

        context_doc = nlp(combined)

        sentence_texts = [
            sentence.text.strip()
            for sentence in context_doc.sents
            if sentence.text.strip()
        ]

        if not sentence_texts:

            if final_chunk:

                clear_pending_context(context_key)

            else:

                save_pending_context(context_key, combined)

            return ""

        last_sentence = sentence_texts[-1]

        # =================================================
        # FINAL CHUNK
        # =================================================

        if final_chunk:

            clear_pending_context(context_key)

            return " ".join(sentence_texts).strip()

        # =================================================
        # NORMAL 15-SECOND CHUNK
        # =================================================

        if looks_incomplete(last_sentence):

            print("Pending sentence saved:", last_sentence)

            save_pending_context(context_key, last_sentence)

            complete_sentences = sentence_texts[:-1]

            return " ".join(complete_sentences).strip()

        # =================================================
        # EVERYTHING COMPLETE
        # =================================================

        clear_pending_context(context_key)

        return " ".join(sentence_texts).strip()


# =========================================================
# RECENT KEY CONCEPT MEMORY
# =========================================================


def remember_recent_concept(defense_record_id, speaker_id, concept):

    if defense_record_id is None or speaker_id is None or not concept:

        return

    normalized = normalize_concept(concept)

    if (
        not normalized
        or is_generic_concept(normalized)
        or is_generic_target(normalized)
    ):

        return

    context_key = (str(defense_record_id), str(speaker_id))

    with CONTEXT_LOCK:

        RECENT_CONCEPTS[context_key] = normalized

        RECENT_CONCEPT_TIMES[context_key] = time.time()


def get_recent_concept(defense_record_id, speaker_id):

    if defense_record_id is None or speaker_id is None:

        return None

    context_key = (str(defense_record_id), str(speaker_id))

    current_time = time.time()

    with CONTEXT_LOCK:

        saved_time = RECENT_CONCEPT_TIMES.get(context_key)

        if saved_time is None:

            return None

        if current_time - saved_time > RECENT_CONCEPT_TTL_SECONDS:

            RECENT_CONCEPTS.pop(context_key, None)

            RECENT_CONCEPT_TIMES.pop(context_key, None)

            return None

        return RECENT_CONCEPTS.get(context_key)


# =========================================================
# COMMENT SIMILARITY HELPERS
# =========================================================


def normalize_similarity_text(text):

    if not text:

        return ""

    doc = nlp(str(text).lower())

    words = []

    for token in doc:

        if token.is_space or token.is_punct or token.is_stop:

            continue

        lemma = token.lemma_.strip().lower()

        if lemma:

            words.append(lemma)

    return " ".join(words)


def calculate_comment_similarity(first_text, second_text):

    first = normalize_similarity_text(first_text)

    second = normalize_similarity_text(second_text)

    if not first or not second:

        return 0.0

    if first == second:

        return 1.0

    if first in second or second in first:

        return 1.0

    try:

        vectorizer = TfidfVectorizer(ngram_range=(1, 2))

        vectors = vectorizer.fit_transform([first, second])

        similarity = cosine_similarity(vectors[0:1], vectors[1:2])[0][0]

        return float(similarity)

    except ValueError:

        return 0.0

    except Exception as error:

        print("COMMENT SIMILARITY ERROR:", error)

        return 0.0


def split_existing_comment_sentences(text):

    if not text:

        return []

    try:

        doc = nlp(str(text))

        sentences = [
            sentence.text.strip() for sentence in doc.sents if sentence.text.strip()
        ]

        if sentences:

            return sentences

    except Exception as error:

        print("COMMENT SENTENCE SPLIT ERROR:", error)

    return [str(text).strip()]


def comment_already_exists(new_comment, existing_comment):

    if not new_comment or not existing_comment:

        return False

    existing_sentences = split_existing_comment_sentences(existing_comment)

    for existing_sentence in existing_sentences:

        similarity = calculate_comment_similarity(new_comment, existing_sentence)

        print(
            "COMMENT SIMILARITY:",
            round(similarity, 3),
            "| NEW:",
            new_comment,
            "| EXISTING:",
            existing_sentence,
        )

        if similarity >= COMMENT_SIMILARITY_THRESHOLD:

            return True

    return False


def find_existing_concept_comment(existing_comments, concept):

    if not existing_comments or not concept:

        return None

    target_concept = normalize_concept(concept).strip().lower()

    for item in existing_comments:

        if not isinstance(item, dict):

            continue

        existing_concept = normalize_concept(item.get("concept", "")).strip().lower()

        if existing_concept == target_concept:

            return item

    return None


def merge_comment_text(first_comment, second_comment):

    first = clean_comment(first_comment)

    second = clean_comment(second_comment)

    if not first:

        return second

    if not second:

        return first

    if comment_already_exists(second, first):

        return first

    return (first + " " + second).strip()


def consolidate_current_chunk_comment(comments, new_item):

    concept = (
        str(
            new_item.get(
                "concept",
                "",
            )
        )
        .strip()
        .lower()
    )

    if not concept:

        comments.append(new_item)

        return

    for existing_item in comments:

        existing_concept = (
            str(
                existing_item.get(
                    "concept",
                    "",
                )
            )
            .strip()
            .lower()
        )

        if existing_concept != concept:

            continue

        # Same concept and same meaning:
        # keep only one statement.
        if comment_already_exists(
            new_item.get(
                "comment",
                "",
            ),
            existing_item.get(
                "comment",
                "",
            ),
        ):

            return

        # Same concept but new useful information:
        # combine it into the same returned item.
        existing_item["comment"] = merge_comment_text(
            existing_item.get(
                "comment",
                "",
            ),
            new_item.get(
                "comment",
                "",
            ),
        )

        # If an existing DB concept already exists,
        # merge remains the correct action.
        if existing_item.get("action") == "support":

            existing_item["action"] = "merge"

        # =====================================================
        # KEEP THE STRONGEST FULL-SENTENCE PDF MATCH
        # =====================================================

        try:

            existing_score = float(existing_item.get("match_score") or 0.0)

        except (
            TypeError,
            ValueError,
        ):

            existing_score = 0.0

        try:

            new_score = float(new_item.get("match_score") or 0.0)

        except (
            TypeError,
            ValueError,
        ):

            new_score = 0.0

        if new_item.get("matched_sentence") and (
            not existing_item.get("matched_sentence") or new_score > existing_score
        ):

            existing_item["matched_sentence"] = new_item.get("matched_sentence")

            existing_item["sentence_similarity"] = new_item.get("sentence_similarity")

            existing_item["match_score"] = new_item.get("match_score")

            if new_item.get("chapter"):

                existing_item["chapter"] = new_item.get("chapter")

            if new_item.get("page_number"):

                existing_item["page_number"] = new_item.get("page_number")

            if new_item.get("location_source"):

                existing_item["location_source"] = new_item.get("location_source")

            if new_item.get("source_sentence"):

                existing_item["source_sentence"] = new_item.get("source_sentence")

        else:

            # Preserve a location if the first statement did
            # not have one but the later statement does.

            if not existing_item.get("chapter") and new_item.get("chapter"):

                existing_item["chapter"] = new_item.get("chapter")

            if not existing_item.get("page_number") and new_item.get("page_number"):

                existing_item["page_number"] = new_item.get("page_number")

            if not existing_item.get("location_source") and new_item.get(
                "location_source"
            ):

                existing_item["location_source"] = new_item.get("location_source")

        return

    comments.append(new_item)


# =========================================================
# NLP COMMENT EXTRACTION
# =========================================================


def extract_comments(
    transcript,
    pdf_path=None,
    defense_record_id=None,
    speaker_id=None,
    existing_comments=None,
):

    if not transcript or not transcript.strip():

        return []

    if existing_comments is None:

        existing_comments = []

    doc = nlp(transcript.strip())

    sentences = [sentence for sentence in doc.sents if sentence.text.strip()]

    if not sentences:

        return []

    # =====================================================
    # TF-IDF
    # =====================================================

    keywords_by_sentence = get_tfidf_keywords(sentences)

    comments = []

    seen_comments = set()

    # =====================================================
    # PROCESS EACH SENTENCE
    # =====================================================

    for index, sentence in enumerate(sentences):

        sentence_text = sentence.text.strip()

        if not sentence_text:

            continue

        # =================================================
        # IGNORE SOCIAL / NON-CORRECTIVE SPEECH
        # =================================================

        if is_non_feedback_sentence(sentence_text):

            print("IGNORED NON-FEEDBACK SENTENCE:", sentence_text)

            continue

        # =================================================
        # KNOWN RESEARCH CONCEPTS
        # =================================================
        #
        # Do this BEFORE requiring an action. A sentence like:
        #
        # "Your general objective is too broad."
        #
        # should update the recent concept memory even if the
        # next instruction comes in another 15-second chunk.
        # =================================================

        known_concepts = find_known_concepts(sentence_text)

        for known_concept in known_concepts:

            remember_recent_concept(
                defense_record_id=defense_record_id,
                speaker_id=speaker_id,
                concept=known_concept,
            )

        # =================================================
        # ACTION
        # =================================================

        detected_action, action_token = find_action_token(sentence)

        # =================================================
        # CORRECTIVE FEEDBACK
        # =================================================

        detected_feedback = has_corrective_feedback(sentence)

        if not detected_action and not detected_feedback:

            continue

        sentence_keywords = keywords_by_sentence.get(index, [])

        candidate_concepts = []

        # =================================================
        # 1. KNOWN RESEARCH CONCEPTS
        # =================================================

        if known_concepts:

            candidate_concepts.extend(known_concepts)

        # =================================================
        # 2. DEPENDENCY PARSING
        # =================================================

        if not candidate_concepts and action_token:

            dependency_concept = extract_dependency_concept(sentence, action_token)

            if dependency_concept:

                candidate_concepts.append(dependency_concept)

        # =================================================
        # 3. RECENT SPEAKER CONCEPT
        # =================================================
        #
        # Example:
        #
        # "The general objective is too broad."
        #
        # Later:
        #
        # "Revise this."
        #
        # "this" => General Objective
        # =================================================

        useful_candidate_exists = any(
            concept and not is_generic_target(concept) for concept in candidate_concepts
        )

        if not useful_candidate_exists:

            recent_concept = get_recent_concept(
                defense_record_id=defense_record_id, speaker_id=speaker_id
            )

            if recent_concept:

                candidate_concepts = [recent_concept]

        # =================================================
        # 4. NOUN PHRASE + TF-IDF FALLBACK
        # =================================================
        #
        # Unknown concepts are allowed.
        #
        # Example:
        #
        # "Improve the authentication mechanism."
        #
        # can become:
        #
        # Authentication Mechanism
        # =================================================

        useful_candidate_exists = any(
            concept and not is_generic_target(concept) for concept in candidate_concepts
        )

        if not useful_candidate_exists:

            fallback_concept = extract_fallback_concept(sentence, sentence_keywords)

            if fallback_concept:

                candidate_concepts = [fallback_concept]

        # =================================================
        # NORMALIZE + REMOVE DUPLICATE CONCEPTS
        # =================================================

        normalized_concepts = []

        for raw_concept in candidate_concepts:

            concept = normalize_concept(raw_concept)

            if not concept or is_generic_concept(concept) or is_generic_target(concept):

                continue

            if concept not in normalized_concepts:

                normalized_concepts.append(concept)

        if not normalized_concepts:

            continue

        # =================================================
        # COMMENT
        # =================================================

        comment = clean_comment(sentence_text)

        if not comment:

            continue

        # =================================================
        # PROCESS EVERY CONCEPT FOUND IN THIS SENTENCE
        # =================================================

        for concept in normalized_concepts:

            remember_recent_concept(
                defense_record_id=defense_record_id,
                speaker_id=speaker_id,
                concept=concept,
            )

            # =============================================
            # EXACT DUPLICATE INSIDE CURRENT NLP CALL
            # =============================================

            duplicate_key = (concept.lower(), comment.lower())

            if duplicate_key in seen_comments:

                continue

            seen_comments.add(duplicate_key)

            # =============================================
            # CHECK EXISTING DATABASE COMMENT
            # =============================================

            existing_item = find_existing_concept_comment(
                existing_comments=existing_comments, concept=concept
            )

            action = "insert"

            existing_comment_id = None

            if existing_item:

                existing_comment_id = existing_item.get("comment_id")

                existing_comment_text = existing_item.get("comment", "")

                if comment_already_exists(
                    new_comment=comment, existing_comment=existing_comment_text
                ):

                    # Same concept + same meaning.
                    #
                    # Node.js should NOT append this text,
                    # but it can still record this speaker
                    # as another contributor.
                    action = "support"

                else:

                    # Same concept + new useful information.
                    #
                    # Node.js should append it to the
                    # existing consolidated concept row.
                    action = "merge"

            # =============================================
            # FIND CHAPTER / PDF PAGE
            # =============================================

            location = resolve_comment_location(
                sentence_text=sentence_text, concept=concept, pdf_path=pdf_path
            )

            new_item = {
                "action": action,
                "existing_comment_id": existing_comment_id,
                # Short normalized concept remains useful
                # for redundancy/consolidation.
                "concept": concept,
                # Full panelist feedback sentence/comment.
                "comment": comment,
                "chapter": location.get("chapter"),
                "page_number": location.get("page_number"),
                "location_source": location.get("source"),
                # Exact manuscript sentence selected using
                # full-sentence similarity.
                "matched_sentence": location.get("matched_sentence"),
                "sentence_similarity": location.get("sentence_similarity"),
                "match_score": location.get("match_score"),
                # Useful for debugging and evaluation.
                "source_sentence": sentence_text,
            }

            # =============================================
            # CURRENT 15-SECOND CHUNK CONSOLIDATION
            # =============================================
            #
            # Two statements for General Objective inside
            # the same chunk should still return only one
            # consolidated General Objective item.
            # =============================================

            consolidate_current_chunk_comment(comments, new_item)

    return comments


# =========================================================
# HOME
# =========================================================


@app.get("/")
def home():

    return {"message": "WhisperX Server is Running!"}


# =========================================================
# RESOLVE MANUAL COMMENT LOCATION
# =========================================================
#
# Used by Node.js when a Chairperson or Panelist types a
# manual defense comment.
#
# Behavior:
#
# 1. If a page was manually supplied:
#    - search ONLY that physical PDF.js page;
#    - keep that page even when there is no text match;
#    - return matched_sentence only when a match exists.
#
# 2. If no page was supplied:
#    - search the manuscript automatically;
#    - if there is no reliable sentence match, found=False.
#
# This endpoint does NOT create a database comment.
# Node.js decides whether the returned result should be saved.
# =========================================================


@app.post("/resolve-comment-location")
def resolve_manual_comment_location(
    comment: str = Form(...),
    pdf_path: str = Form(""),
    chapter: str = Form(""),
    page_number: str = Form(""),
):

    clean_comment_text = re.sub(
        r"\s+",
        " ",
        str(comment or ""),
    ).strip()

    requested_chapter = str(chapter or "").strip() or None

    if not clean_comment_text:

        return {
            "found": False,
            "page_valid": True,
            "chapter": requested_chapter,
            "page_number": None,
            "matched_sentence": None,
            "sentence_similarity": None,
            "word_overlap": None,
            "match_score": None,
            "source": None,
        }

    pdf_pages = build_pdf_index(pdf_path)

    if not pdf_pages:

        return {
            "found": False,
            "page_valid": False,
            "chapter": requested_chapter,
            "page_number": None,
            "matched_sentence": None,
            "sentence_similarity": None,
            "word_overlap": None,
            "match_score": None,
            "source": "pdf_unavailable",
        }

    known_concepts = find_known_concepts(clean_comment_text)

    concept = known_concepts[0] if known_concepts else None

    typed_page = None

    if str(page_number or "").strip():

        try:

            typed_page = int(str(page_number).strip())

        except (
            TypeError,
            ValueError,
        ):

            typed_page = None

    # =====================================================
    # MANUAL PAGE WAS PROVIDED
    # =====================================================

    if typed_page is not None:

        if typed_page < 1 or typed_page > len(pdf_pages):

            return {
                "found": False,
                "page_valid": False,
                "chapter": requested_chapter,
                "page_number": typed_page,
                "matched_sentence": None,
                "sentence_similarity": None,
                "word_overlap": None,
                "match_score": None,
                "source": "manual_page_invalid",
            }

        page_info = pdf_pages[typed_page - 1]

        sentence_match = find_best_sentence_in_pdf(
            [page_info],
            clean_comment_text,
            concept=concept,
            preferred_chapter=None,
        )

        return {
            "found": bool(sentence_match),
            "page_valid": True,
            "chapter": (requested_chapter or page_info.get("chapter")),
            # Always preserve the manually selected physical
            # PDF.js page when it exists.
            "page_number": typed_page,
            "matched_sentence": (
                sentence_match.get("matched_sentence") if sentence_match else None
            ),
            "sentence_similarity": (
                sentence_match.get("sentence_similarity") if sentence_match else None
            ),
            "word_overlap": (
                sentence_match.get("word_overlap") if sentence_match else None
            ),
            "match_score": (
                sentence_match.get("match_score") if sentence_match else None
            ),
            "source": (
                "manual_page_sentence_match" if sentence_match else "manual_page_only"
            ),
        }

    # =====================================================
    # NO MANUAL PAGE
    # AUTOMATIC FULL-COMMENT SEARCH
    # =====================================================

    sentence_match = find_best_sentence_in_pdf(
        pdf_pages,
        clean_comment_text,
        concept=concept,
        preferred_chapter=requested_chapter,
    )

    if not sentence_match:

        return {
            "found": False,
            "page_valid": True,
            "chapter": requested_chapter,
            "page_number": None,
            "matched_sentence": None,
            "sentence_similarity": None,
            "word_overlap": None,
            "match_score": None,
            "source": None,
        }

    return {
        "found": True,
        "page_valid": True,
        "chapter": (requested_chapter or sentence_match.get("chapter")),
        "page_number": sentence_match.get("page_number"),
        "matched_sentence": sentence_match.get("matched_sentence"),
        "sentence_similarity": sentence_match.get("sentence_similarity"),
        "word_overlap": sentence_match.get("word_overlap"),
        "match_score": sentence_match.get("match_score"),
        "source": "manual_sentence_match",
    }


# =========================================================
# TRANSCRIBE
# =========================================================


@app.post("/transcribe")
def transcribe(
    file: UploadFile = File(...),
    defense_record_id: str = Form(...),
    speaker_id: str = Form(...),
    final_chunk: bool = Form(False),
    pdf_path: str = Form(""),
    existing_comments: str = Form("[]"),
):

    original_filename = file.filename or "speech.webm"

    suffix = os.path.splitext(original_filename)[1]

    if not suffix:

        suffix = ".webm"

    temp_file = None

    try:

        # =================================================
        # SAVE TEMP AUDIO
        # =================================================

        with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as temp:

            shutil.copyfileobj(file.file, temp)

            temp_file = temp.name

        file_size = os.path.getsize(temp_file)

        print("\n========== NEW REQUEST ==========")

        print("Original filename:", original_filename)

        print("Defense Record ID:", defense_record_id)

        print("Speaker ID:", speaker_id)

        print("Final Chunk:", final_chunk)

        print("PDF Path:", pdf_path or None)

        print("Temp file:", temp_file)

        print("File size:", file_size, "bytes")

        transcript = ""

        source_language = None

        context_key = (str(defense_record_id), str(speaker_id))

        # =================================================
        # TRANSCRIBE AUDIO
        # =================================================

        if file_size > 0:

            audio = whisperx.load_audio(temp_file)

            audio_duration = len(audio) / 16000

            print("Audio duration:", round(audio_duration, 2), "seconds")

            # =================================================
            # ONE MODEL REQUEST AT A TIME
            # =================================================

            with MODEL_LOCK:

                # =================================================
                # LANGUAGE DETECTION
                # =================================================

                source_language = select_source_language(audio, context_key)

                # =================================================
                # WHISPER TRANSLATION
                # =================================================
                #
                # Source can be:
                #
                # English
                # Tagalog
                # Taglish
                #
                # task="translate"
                #
                # returns English text for spaCy.

                result = model.transcribe(
                    audio, batch_size=1, language=source_language, task="translate"
                )

            # =================================================
            # SEGMENTS
            # =================================================

            segments = result.get("segments", [])

            transcript = " ".join(
                segment.get("text", "").strip()
                for segment in segments
                if segment.get("text", "").strip()
            ).strip()

        # =================================================
        # RAW WHISPER OUTPUT
        # =================================================

        raw_transcript = transcript

        print("Raw Transcript:")

        print(raw_transcript)

        # =================================================
        # FILTER SILENCE HALLUCINATION
        # =================================================

        if is_likely_silence_hallucination(transcript):

            print("Likely silence hallucination ignored:", transcript)

            transcript = ""

        # =================================================
        # FILTERED TRANSCRIPT
        # =================================================

        print("Transcript:")

        print(transcript)

        # =================================================
        # EXISTING NLP COMMENTS FROM NODE.JS
        # =================================================
        #
        # Node.js sends the current defense comments as JSON.
        # This makes the redundancy check persistent even
        # if this Python process restarts.
        # =================================================

        try:

            existing_comment_rows = json.loads(existing_comments)

            if not isinstance(existing_comment_rows, list):

                existing_comment_rows = []

        except Exception as error:

            print("EXISTING COMMENTS JSON ERROR:", error)

            existing_comment_rows = []

        print("Existing NLP concepts received:", len(existing_comment_rows))

        # =================================================
        # CONTEXT-AWARE NLP
        # =================================================

        nlp_text = prepare_context_text(
            defense_record_id=defense_record_id,
            speaker_id=speaker_id,
            transcript=transcript,
            final_chunk=final_chunk,
        )

        print("NLP Context:")

        print(nlp_text)

        # =================================================
        # NLP COMMENTS
        # =================================================

        if nlp_text:

            comments = extract_comments(
                nlp_text,
                pdf_path=pdf_path,
                defense_record_id=defense_record_id,
                speaker_id=speaker_id,
                existing_comments=existing_comment_rows,
            )

        else:

            comments = []

        print("NLP COMMENTS:")

        print(comments)

        # =================================================
        # RESPONSE
        # =================================================

        return {"transcript": transcript, "comments": comments}

    except Exception:

        traceback.print_exc()

        raise

    finally:

        # =================================================
        # CLOSE UPLOAD
        # =================================================

        try:

            file.file.close()

        except Exception:

            pass

        # =================================================
        # DELETE TEMP AUDIO
        # =================================================

        if temp_file and os.path.exists(temp_file):

            try:

                os.remove(temp_file)

            except Exception as error:

                print("TEMP FILE CLEANUP ERROR:", error)
