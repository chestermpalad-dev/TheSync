"""TheSync post-defense, full-transcript concept extraction endpoint.

Mount this router inside the existing FastAPI service:
    from thesync_full_transcript_nlp import router as full_transcript_router
    app.include_router(full_transcript_router)

This is a self-contained compatibility implementation using spaCy dependency
parsing + TF-IDF + explicit research-concept normalization. Merge additional
normalization terms from your existing NLP module for full parity.
"""
from __future__ import annotations

import re
import logging
from collections import defaultdict
from functools import lru_cache
from typing import Optional

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

router = APIRouter(tags=["Defense NLP"])
logger = logging.getLogger("thesync.full_transcript_nlp")

# Add the domain normalization rules already used by your old NLP pipeline here.
CONCEPT_ALIASES = {
    "sampling technique": ["sampling technique", "sampling method", "sampling procedure", "sampling approach"],
    "research methodology": ["research methodology", "research method", "research design", "methodology"],
    "research instrument": ["research instrument", "research instruments", "survey questionnaire", "questionnaire", "interview guide"],
    "conceptual framework": ["conceptual framework", "conceptual model"],
    "theoretical framework": ["theoretical framework", "theoretical model"],
    "data gathering procedure": ["data gathering procedure", "data collection procedure", "data collection method", "gathering of data"],
    "statistical treatment": ["statistical treatment", "statistical analysis", "data analysis method"],
    "respondent selection": ["respondent selection", "selection of respondents", "participant selection", "target respondents"],
    "sample size": ["sample size", "sampling size", "number of respondents"],
    "research objectives": ["research objectives", "general objective", "specific objectives", "study objectives"],
    "statement of the problem": ["statement of the problem", "research problem", "research questions"],
    "scope and limitations": ["scope and limitations", "scope and limitation", "scope and delimitation", "delimitations"],
    "literature review": ["review of related literature", "review of related studies", "r r l", "literature review"],
    "system architecture": ["system architecture", "architecture diagram", "system design"],
    "functional requirements": ["functional requirements", "system functions", "functional suitability"],
    "performance efficiency": ["performance efficiency", "response time", "system performance"],
    "security requirements": ["security requirements", "security controls", "data security", "access control"],
    "database design": ["database design", "database schema", "entity relationship diagram", "er diagram"],
    "plagiarism detection": ["plagiarism detection", "similarity detection", "similarity report", "copyleaks"],
    "natural language processing": ["natural language processing", "nlp", "key concept extraction", "tf idf", "dependency parsing"],
    "speech transcription": ["speech transcription", "speech to text", "automatic speech recognition", "speaker diarization", "whisperx", "assemblyai"],
    "testing and validation": ["test cases", "system testing", "testing and validation", "functional testing", "user acceptance testing"],
    "evaluation metrics": ["f1 score", "precision", "recall", "accuracy", "evaluation metrics"],
    "revision tracking": ["revision tracking", "revision history", "required revisions", "change tracking"],
}

CONTEXT_WORDS = set((
    "research study paper manuscript chapter introduction literature respondent participant "
    "sample sampling methodology method framework objective instrument questionnaire "
    "survey interview population result validation evaluation metric accuracy "
    "database api system security performance testing software architecture "
    "revision presentation defense algorithm documentation design implementation "
    "scope limitation recommendation plagiarism transcript concept"
).split())

class Utterance(BaseModel):
    utterance_id: Optional[int] = None
    speaker: Optional[str] = None
    start_ms: int = Field(default=0, ge=0)
    end_ms: int = Field(default=0, ge=0)
    text: str = ""

class DefenseTranscriptRequest(BaseModel):
    defense_record_id: int = Field(gt=0)
    transcript: str = Field(min_length=1)
    utterances: list[Utterance] = Field(default_factory=list)

@lru_cache(maxsize=1)
def get_spacy_pipeline():
    try:
        import spacy
        return spacy.load("en_core_web_sm", disable=["ner"])
    except Exception as exc:
        logger.warning("spaCy English dependency model not available: %s", exc)
        return None

def normalized_text(value: str) -> str:
    return re.sub(r"\s+", " ", re.sub(r"[^\w\s]", " ", value.lower())).strip()

def label_from_key(key: str) -> str:
    return key.upper() if key in ("nlp", "tf idf") else key.title()

# Word boundaries prevent false positives inside unrelated words.
PATTERNS = [
    (key, re.compile(r"(?<!\w)" + r"\s+".join(re.escape(tok) for tok in normalized_text(alias).split()) + r"(?!\w)", re.I))
    for key, aliases in CONCEPT_ALIASES.items() for alias in aliases
]

@router.post("/analyze-defense-transcript")
def analyze_defense_transcript(payload: DefenseTranscriptRequest):
    if len(payload.transcript) > 2_000_000 or len(payload.utterances) > 20_000:
        raise HTTPException(status_code=413, detail="Transcript exceeds analysis limits.")

    segments = payload.utterances or [Utterance(start_ms=0, end_ms=0, text=payload.transcript)]
    texts = [seg.text.strip()[:30000] for seg in segments]
    concepts = defaultdict(list)
    seen = set()

    def add_concept(concept_name: str, i: int):
        source = texts[i]
        key = (concept_name, i)
        if not source or key in seen:
            return
        seen.add(key)
        seg = segments[i]
        concepts[concept_name].append({
            "utterance_id": seg.utterance_id,
            "timestamp_ms": int(seg.start_ms),
            "source_text": source[:900],
        })

    # Explicit conceptual normalization gives stable, interpretable labels.
    for i, sentence in enumerate(texts):
        norm = normalized_text(sentence)
        if not norm:
            continue
        for key, pat in PATTERNS:
            if pat.search(norm):
                add_concept(label_from_key(key), i)

    # Additional noun concepts: dependency parsing + TF-IDF relevance.
    # Output is limited to avoid overwhelming long defense transcripts.
    nlp = get_spacy_pipeline()
    if nlp:
        candidates = []
        for idx, doc in enumerate(nlp.pipe(texts, batch_size=24)):
            try:
                for chunk in doc.noun_chunks:
                    terms = [t.lemma_.lower() for t in chunk if t.is_alpha and not t.is_stop]
                    if not (2 <= len(terms) <= 5):
                        continue
                    if not any(t in CONTEXT_WORDS for t in terms):
                        continue
                    phrase = " ".join(terms)
                    if len(phrase) >= 8:
                        candidates.append((phrase, idx))
            except ValueError:
                continue
        if candidates:
            try:
                from sklearn.feature_extraction.text import TfidfVectorizer
                vectorizer = TfidfVectorizer(ngram_range=(1, 2), stop_words="english", max_features=5000)
                matrix = vectorizer.fit_transform([c[0] for c in candidates])
                scores = matrix.sum(axis=1).A1
                ranked = sorted(zip(scores, candidates), key=lambda x: -x[0])
                added = 0
                for score, (phrase, idx) in ranked:
                    if added >= 80:
                        break
                    label = phrase.title()
                    if label in concepts or any(label.lower() == k.lower() for k in concepts):
                        continue
                    add_concept(label, idx)
                    added += 1
            except (ImportError, ValueError) as exc:
                logger.warning("TF-IDF enrichment skipped: %s", exc)

    result = []
    for name, mentions in sorted(concepts.items(), key=lambda x: (-len(x[1]), x[0]))[:150]:
        result.append({
            "concept": name,
            "normalized_concept": name,
            "mention_count": len(mentions),
            "mentions": mentions[:500]
        })
    return {"defense_record_id": payload.defense_record_id, "concepts": result}
