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

model = whisperx.load_model(
    "medium",
    device="cpu",
    compute_type="int8",
    task="translate",
    asr_options={"initial_prompt": WHISPER_INITIAL_PROMPT},
)

MODEL_LOCK = threading.Lock()

nlp = spacy.load("en_core_web_sm")

CONTEXT_LOCK = threading.Lock()

PENDING_SENTENCES = {}

PENDING_SENTENCE_TIMES = {}

MAX_PENDING_CHARS = 1500

PENDING_SENTENCE_TTL_SECONDS = 120

SPEAKER_LANGUAGE_TTL_SECONDS = 60 * 60

RECENT_CONCEPTS = {}

RECENT_CONCEPT_TIMES = {}

RECENT_CONCEPT_TTL_SECONDS = 180

COMMENT_SIMILARITY_THRESHOLD = 0.62

ALLOWED_SOURCE_LANGUAGES = {"en", "tl"}

DEFAULT_SOURCE_LANGUAGE = "tl"

SPEAKER_LANGUAGES = {}

SPEAKER_LANGUAGE_TIMES = {}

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

CONCEPT_NORMALIZATION = {
    "general objective": "General Objective",
    "specific objectives": "Specific Objectives",
    "specific objective": "Specific Objectives",
    "research objectives": "Research Objectives",
    "research objective": "Research Objectives",
    "objectives": "Research Objectives",
    "statement of the problem": "Statement of the Problem",
    "research questions": "Research Questions",
    "research question": "Research Questions",
    "conceptual framework": "Conceptual Framework",
    "theoretical framework": "Theoretical Framework",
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
    "discussion of results": "Discussion of Results",
    "results and findings": "Results and Findings",
    "findings": "Results and Findings",
    "results": "Results and Findings",
    "conclusion": "Conclusion",
    "recommendations": "Recommendations",
    "recommendation": "Recommendations",
    "references": "References",
    "bibliography": "References",
    "review of related literature": "Review of Related Literature",
    "related literature": "Review of Related Literature",
    "literature review": "Review of Related Literature",
    "abstract": "Abstract",
    "introduction": "Introduction",
    "scope and limitations": "Scope and Limitations",
    "scope and limitation": "Scope and Limitations",
    "significance of the study": "Significance of the Study",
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
    "first person": "Point of View",
    "first-person": "Point of View",
    "third person": "Point of View",
    "third-person": "Point of View",
    "point of view": "Point of View",
    "passive voice": "Writing Style",
    "active voice": "Writing Style",
}

PDF_INDEX_LOCK = threading.Lock()

PDF_INDEX_CACHE = {}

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


def normalize_chapter_token(token):

    if not token:

        return None

    cleaned = str(token).strip()

    if not cleaned:

        return None

    if cleaned.isdigit():

        number = int(cleaned)

        if number > 0:

            return f"Chapter {number}"

    lower = cleaned.lower()

    if lower in CHAPTER_WORD_NUMBERS:

        return f"Chapter " f"{CHAPTER_WORD_NUMBERS[lower]}"

    roman_number = roman_to_integer(cleaned)

    if roman_number:

        return f"Chapter {roman_number}"

    return None


def detect_chapter_heading(lines):

    if not lines:

        return None

    for line in lines[:20]:

        cleaned = re.sub(r"\s+", " ", str(line)).strip()

        if not cleaned or len(cleaned) > 120:

            continue

        match = CHAPTER_PATTERN.search(cleaned)

        if not match:

            continue

        return normalize_chapter_token(match.group(1))

    return None


def looks_like_table_of_contents(text, lines):

    cleaned = str(text or "").lower()

    if "table of contents" in cleaned[:2000]:

        return True

    dotted_lines = 0

    for line in lines[:80]:

        if re.search(r"\.{3,}\s*\d+\s*$", str(line)):

            dotted_lines += 1

    return dotted_lines >= 3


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

                pages.append(
                    {
                        "page_number": page_index + 1,
                        "text": page_text,
                        "text_lower": page_text.lower(),
                        "lines": lines,
                        "chapter": current_chapter,
                        "is_toc": is_toc,
                    }
                )

        finally:

            document.close()

        stale_keys = [
            key for key in PDF_INDEX_CACHE if (key[0] == safe_path and key != cache_key)
        ]

        for stale_key in stale_keys:

            PDF_INDEX_CACHE.pop(stale_key, None)

        PDF_INDEX_CACHE[cache_key] = pages

        print("PDF manuscript pages indexed:", len(pages))

        return pages


def get_concept_search_terms(concept):

    if not concept:

        return []

    terms = {str(concept).strip()}

    concept_lower = str(concept).strip().lower()

    for phrase, normalized in CONCEPT_NORMALIZATION.items():

        if str(normalized).strip().lower() == concept_lower:

            terms.add(phrase)

    return sorted((term for term in terms if term), key=len, reverse=True)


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


def find_concept_in_pdf(pdf_pages, concept, preferred_chapter=None):

    if not pdf_pages or not concept:

        return None

    search_terms = get_concept_search_terms(concept)

    if not search_terms:

        return None

    candidates = []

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

            score += 20 + min(occurrence_count, 5)

            first_position = page_text.find(term_lower)

            if first_position >= 0 and first_position < 1200:

                score += 25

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

        non_toc_candidates = [
            candidate for candidate in candidates if not candidate.get("is_toc")
        ]

        if non_toc_candidates:

            candidates = non_toc_candidates

        candidates.sort(key=lambda item: (-item["score"], item["page_number"]))

        winner = candidates[0]

        print("PDF concept match:", concept, winner)

        return winner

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


def resolve_comment_location(sentence_text, concept, pdf_path):

    result = {"chapter": None, "page_number": None, "source": None}

    spoken_chapter, spoken_page = extract_spoken_location(sentence_text)

    pdf_pages = build_pdf_index(pdf_path)

    if spoken_page and 1 <= spoken_page <= len(pdf_pages):

        page_info = pdf_pages[spoken_page - 1]

        result["page_number"] = spoken_page

        result["chapter"] = spoken_chapter or page_info.get("chapter")

        result["source"] = "spoken_page"

        return result

    concept_match = find_concept_in_pdf(
        pdf_pages, concept, preferred_chapter=spoken_chapter
    )

    if concept_match:

        result["page_number"] = concept_match["page_number"]

        result["chapter"] = spoken_chapter or concept_match.get("chapter")

        result["source"] = "concept_search"

        return result

    if spoken_chapter:

        for page in pdf_pages:

            if page.get("chapter") == spoken_chapter:

                result["chapter"] = spoken_chapter

                result["page_number"] = page["page_number"]

                result["source"] = "spoken_chapter"

                return result

    return result


def normalization_items():

    return sorted(
        CONCEPT_NORMALIZATION.items(), key=lambda item: len(item[0]), reverse=True
    )


def contains_phrase(text, phrase):

    if not text or not phrase:

        return False

    pattern = r"\b" + re.escape(phrase) + r"\b"

    return re.search(pattern, text, flags=re.IGNORECASE) is not None


def normalize_hallucination_text(text):

    if not text:

        return ""

    cleaned = re.sub(r"\s+", " ", str(text)).strip().lower()

    cleaned = cleaned.strip(" \t\r\n" ".,!?;:" "\"'" "()[]{}" "-")

    cleaned = re.sub(r"\s+", " ", cleaned).strip()

    return cleaned


def is_likely_silence_hallucination(transcript):

    normalized = normalize_hallucination_text(transcript)

    if not normalized:

        return False

    return normalized in HALLUCINATION_PHRASES


def is_non_feedback_sentence(text):

    if not text:

        return False

    normalized = re.sub(r"[^a-z0-9\s]", "", str(text).lower()).strip()

    normalized = re.sub(r"\s+", " ", normalized)

    return normalized in NON_FEEDBACK_PHRASES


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


def is_generic_concept(concept):

    cleaned = clean_concept_text(concept).lower()

    return not cleaned or cleaned in GENERIC_CONCEPTS


def is_generic_target(concept):

    cleaned = clean_concept_text(concept).lower()

    return not cleaned or cleaned in GENERIC_TARGETS


def normalize_concept(concept):

    cleaned = clean_concept_text(concept)

    if not cleaned:

        return ""

    cleaned_lower = cleaned.lower()

    for phrase, normalized in normalization_items():

        if contains_phrase(cleaned_lower, phrase):

            return normalized

    return cleaned.title()


def find_known_concept(text):

    if not text:

        return None

    cleaned = re.sub(r"\s+", " ", text).strip().lower()

    for phrase, normalized in normalization_items():

        if contains_phrase(cleaned, phrase):

            return normalized

    return None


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


def noun_chunk_for_token(sentence, target_token):

    for chunk in sentence.noun_chunks:

        if chunk.start <= target_token.i < chunk.end:

            return clean_concept_text(chunk.text)

    return clean_concept_text(target_token.text)


def find_action_token(sentence):

    for token in sentence:

        lemma = token.lemma_.strip().lower()
        token_text = token.text.strip().lower()

        if lemma in ACTION_WORDS or token_text in ACTION_WORDS:

            if (
                token.pos_ == "VERB"
                or token.dep_ == "ROOT"
                or token.i == sentence.start
            ):

                return (
                    lemma if lemma in ACTION_WORDS else token_text,
                    token,
                )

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


def has_corrective_feedback(sentence):

    sentence_lower = sentence.text.strip().lower()

    for phrase in FEEDBACK_PHRASES:

        if phrase in sentence_lower:

            return True

    for token in sentence:

        lemma = token.lemma_.strip().lower()

        token_text = token.text.strip().lower()

        if lemma in FEEDBACK_WORDS or token_text in FEEDBACK_WORDS:

            return True

    return False


def extract_dependency_concept(sentence, action_token):

    if not action_token:

        return None

    direct_candidates = []

    prep_candidates = []

    for child in action_token.children:

        if child.dep_ in {"dobj", "obj", "attr", "oprd", "dative"}:

            direct_candidates.append(child)

        if child.dep_ == "prep":

            for grandchild in child.children:

                if grandchild.dep_ == "pobj":

                    prep_candidates.append(grandchild)

    for token in direct_candidates:

        concept = noun_chunk_for_token(sentence, token)

        if not is_generic_target(concept):

            return concept

    for token in prep_candidates:

        concept = noun_chunk_for_token(sentence, token)

        if not is_generic_target(concept):

            return concept

    if direct_candidates:

        fallback = noun_chunk_for_token(sentence, direct_candidates[0])

        if not is_generic_target(fallback):

            return fallback

    return None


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


def extract_fallback_concept(sentence, sentence_keywords):

    noun_phrases = []

    for chunk in sentence.noun_chunks:

        phrase = clean_concept_text(chunk.text)

        if not phrase or is_generic_target(phrase):

            continue

        noun_phrases.append(phrase)

    for phrase in noun_phrases:

        phrase_lower = phrase.lower()

        for keyword in sentence_keywords:

            keyword_lower = keyword.strip().lower()

            if keyword_lower in phrase_lower or phrase_lower in keyword_lower:

                return phrase

    if noun_phrases:

        return noun_phrases[0]

    for keyword in sentence_keywords:

        keyword = clean_concept_text(keyword)

        if keyword and not is_generic_target(keyword):

            return keyword

    return None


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

    if words and words[-1] in DANGLING_WORDS:

        return True

    for phrase in DANGLING_PHRASES:

        if without_punctuation.endswith(phrase):

            return True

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

        if last_token.pos_ in {"ADP", "CCONJ", "SCONJ", "DET"}:

            return True

    except Exception as error:

        print("INCOMPLETE SENTENCE CHECK ERROR:", error)

    return False


def clean_pending_text(text):

    if not text:

        return ""

    text = text.strip()

    text = re.sub(r"[.!?]+$", "", text)

    return text.strip()


def cleanup_expired_contexts():

    current_time = time.time()

    expired_sentence_keys = [
        key
        for key, saved_time in PENDING_SENTENCE_TIMES.items()
        if (current_time - saved_time > PENDING_SENTENCE_TTL_SECONDS)
    ]

    for key in expired_sentence_keys:

        PENDING_SENTENCES.pop(key, None)

        PENDING_SENTENCE_TIMES.pop(key, None)

    expired_language_keys = [
        key
        for key, saved_time in SPEAKER_LANGUAGE_TIMES.items()
        if (current_time - saved_time > SPEAKER_LANGUAGE_TTL_SECONDS)
    ]

    for key in expired_language_keys:

        SPEAKER_LANGUAGES.pop(key, None)

        SPEAKER_LANGUAGE_TIMES.pop(key, None)

    expired_concept_keys = [
        key
        for key, saved_time in RECENT_CONCEPT_TIMES.items()
        if (current_time - saved_time > RECENT_CONCEPT_TTL_SECONDS)
    ]

    for key in expired_concept_keys:

        RECENT_CONCEPTS.pop(key, None)

        RECENT_CONCEPT_TIMES.pop(key, None)


def save_pending_context(context_key, text):

    cleaned = clean_pending_text(text)

    if not cleaned:

        PENDING_SENTENCES.pop(context_key, None)

        PENDING_SENTENCE_TIMES.pop(context_key, None)

        return

    PENDING_SENTENCES[context_key] = cleaned[-MAX_PENDING_CHARS:]

    PENDING_SENTENCE_TIMES[context_key] = time.time()


def clear_pending_context(context_key):

    PENDING_SENTENCES.pop(context_key, None)

    PENDING_SENTENCE_TIMES.pop(context_key, None)


def select_source_language(audio, context_key):

    previous_language = SPEAKER_LANGUAGES.get(context_key)

    detected_language = None

    try:

        detected_language = model.detect_language(audio)

    except Exception as error:

        print("LANGUAGE DETECTION ERROR:", error)

    print("Detected source language:", detected_language)

    if detected_language in ALLOWED_SOURCE_LANGUAGES:

        selected_language = detected_language

        SPEAKER_LANGUAGES[context_key] = selected_language

        SPEAKER_LANGUAGE_TIMES[context_key] = time.time()

        print("Selected source language:", selected_language)

        return selected_language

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


def prepare_context_text(defense_record_id, speaker_id, transcript, final_chunk=False):

    context_key = (str(defense_record_id), str(speaker_id))

    transcript = re.sub(r"\s+", " ", transcript or "").strip()

    with CONTEXT_LOCK:

        cleanup_expired_contexts()

        previous_pending = PENDING_SENTENCES.get(context_key, "")

        if not transcript:

            if final_chunk and previous_pending:

                pending_text = previous_pending

                clear_pending_context(context_key)

                return pending_text

            if final_chunk:

                clear_pending_context(context_key)

            return ""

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

        if final_chunk:

            clear_pending_context(context_key)

            return " ".join(sentence_texts).strip()

        if looks_incomplete(last_sentence):

            print("Pending sentence saved:", last_sentence)

            save_pending_context(context_key, last_sentence)

            complete_sentences = sentence_texts[:-1]

            return " ".join(complete_sentences).strip()

        clear_pending_context(context_key)

        return " ".join(sentence_texts).strip()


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

    concept = str(new_item.get("concept", "")).strip().lower()

    if not concept:

        comments.append(new_item)

        return

    for existing_item in comments:

        existing_concept = str(existing_item.get("concept", "")).strip().lower()

        if existing_concept != concept:

            continue

        if comment_already_exists(
            new_item.get("comment", ""), existing_item.get("comment", "")
        ):

            return

        existing_item["comment"] = merge_comment_text(
            existing_item.get("comment", ""), new_item.get("comment", "")
        )

        if existing_item.get("action") == "support":

            existing_item["action"] = "merge"

        if not existing_item.get("chapter") and new_item.get("chapter"):

            existing_item["chapter"] = new_item.get("chapter")

        if not existing_item.get("page_number") and new_item.get("page_number"):

            existing_item["page_number"] = new_item.get("page_number")

        if not existing_item.get("location_source") and new_item.get("location_source"):

            existing_item["location_source"] = new_item.get("location_source")

        return

    comments.append(new_item)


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

    keywords_by_sentence = get_tfidf_keywords(sentences)

    comments = []

    seen_comments = set()

    for index, sentence in enumerate(sentences):

        sentence_text = sentence.text.strip()

        if not sentence_text:

            continue

        if is_non_feedback_sentence(sentence_text):

            print("IGNORED NON-FEEDBACK SENTENCE:", sentence_text)

            continue

        known_concepts = find_known_concepts(sentence_text)

        for known_concept in known_concepts:

            remember_recent_concept(
                defense_record_id=defense_record_id,
                speaker_id=speaker_id,
                concept=known_concept,
            )

        detected_action, action_token = find_action_token(sentence)

        detected_feedback = has_corrective_feedback(sentence)

        if not detected_action and not detected_feedback:

            continue

        sentence_keywords = keywords_by_sentence.get(index, [])

        candidate_concepts = []

        if known_concepts:

            candidate_concepts.extend(known_concepts)

        if not candidate_concepts and action_token:

            dependency_concept = extract_dependency_concept(sentence, action_token)

            if dependency_concept:

                candidate_concepts.append(dependency_concept)

        useful_candidate_exists = any(
            concept and not is_generic_target(concept) for concept in candidate_concepts
        )

        if not useful_candidate_exists:

            recent_concept = get_recent_concept(
                defense_record_id=defense_record_id, speaker_id=speaker_id
            )

            if recent_concept:

                candidate_concepts = [recent_concept]

        useful_candidate_exists = any(
            concept and not is_generic_target(concept) for concept in candidate_concepts
        )

        if not useful_candidate_exists:

            fallback_concept = extract_fallback_concept(sentence, sentence_keywords)

            if fallback_concept:

                candidate_concepts = [fallback_concept]

        normalized_concepts = []

        for raw_concept in candidate_concepts:

            concept = normalize_concept(raw_concept)

            if not concept or is_generic_concept(concept) or is_generic_target(concept):

                continue

            if concept not in normalized_concepts:

                normalized_concepts.append(concept)

        if not normalized_concepts:

            continue

        comment = clean_comment(sentence_text)

        if not comment:

            continue

        for concept in normalized_concepts:

            remember_recent_concept(
                defense_record_id=defense_record_id,
                speaker_id=speaker_id,
                concept=concept,
            )

            duplicate_key = (concept.lower(), comment.lower())

            if duplicate_key in seen_comments:

                continue

            seen_comments.add(duplicate_key)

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

                    action = "support"

                else:

                    action = "merge"

            location = resolve_comment_location(
                sentence_text=sentence_text, concept=concept, pdf_path=pdf_path
            )

            new_item = {
                "action": action,
                "existing_comment_id": existing_comment_id,
                "concept": concept,
                "comment": comment,
                "chapter": location.get("chapter"),
                "page_number": location.get("page_number"),
                "location_source": location.get("source"),
            }

            consolidate_current_chunk_comment(comments, new_item)

    return comments


@app.get("/")
def home():

    return {"message": "WhisperX Server is Running!"}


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

        if file_size > 0:

            audio = whisperx.load_audio(temp_file)

            audio_duration = len(audio) / 16000

            print("Audio duration:", round(audio_duration, 2), "seconds")

            with MODEL_LOCK:

                source_language = select_source_language(audio, context_key)

                result = model.transcribe(
                    audio, batch_size=1, language=source_language, task="translate"
                )

            segments = result.get("segments", [])

            transcript = " ".join(
                segment.get("text", "").strip()
                for segment in segments
                if segment.get("text", "").strip()
            ).strip()

        raw_transcript = transcript

        print("Raw Transcript:")

        print(raw_transcript)

        if is_likely_silence_hallucination(transcript):

            print("Likely silence hallucination ignored:", transcript)

            transcript = ""

        print("Transcript:")

        print(transcript)

        try:

            existing_comment_rows = json.loads(existing_comments)

            if not isinstance(existing_comment_rows, list):

                existing_comment_rows = []

        except Exception as error:

            print("EXISTING COMMENTS JSON ERROR:", error)

            existing_comment_rows = []

        print("Existing NLP concepts received:", len(existing_comment_rows))

        nlp_text = prepare_context_text(
            defense_record_id=defense_record_id,
            speaker_id=speaker_id,
            transcript=transcript,
            final_chunk=final_chunk,
        )

        print("NLP Context:")

        print(nlp_text)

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

        return {"transcript": transcript, "comments": comments}

    except Exception:

        traceback.print_exc()

        raise

    finally:

        try:

            file.file.close()

        except Exception:

            pass

        if temp_file and os.path.exists(temp_file):

            try:

                os.remove(temp_file)

            except Exception as error:

                print("TEMP FILE CLEANUP ERROR:", error)
                
        
