"""
app/extractor.py
-----------------
Field extraction heuristics — ported LINE-FOR-LINE from the JS version
that was validated against real cheques. Don't "clean up" these regexes
without testing against real raw OCR text first; several look odd on
purpose because they were built around specific real OCR misreads
(e.g. "5" -> "H", "," -> ".", a stray "." glued in front of a name).
"""

import re
from dataclasses import dataclass, field, asdict
from typing import Optional, List

ACCOUNT_LABEL_RE = re.compile(
    r"(?:a/?c\.?\s*no\.?|account\s*no\.?|acct\.?\s*no\.?)\s*[:\-]?\s*([0-9Xx*\s]{6,20})",
    re.IGNORECASE,
)
# Digit-bounded, not word-bounded: PaddleOCR glues the neighbouring box onto
# the number ("50100858447120SBC" from "50100858447120  SB A/C" on an HDFC
# cheque), and \b never matches between "0" and "S", so the real number was
# dropped. A longer digit run still cannot be cut into a 9-18 digit piece.
BARE_ACCOUNT_RE = re.compile(r"(?<!\d)(\d{9,18})(?!\d)")
# The label WITHOUT a value glued to it. PaddleOCR detects "A/c No." and the
# number printed beside it as two SEPARATE boxes far more often than not, which
# puts them on two different lines — ACCOUNT_LABEL_RE above then matches nothing
# at all, because its capture group needs the digits on the same line.
ACCOUNT_LABEL_ANY_RE = re.compile(
    r"(?:a/?c\.?\s*no\.?|account\s*no\.?|acct\.?\s*no\.?)",
    re.IGNORECASE,
)
# How many following lines may hold that label's value. Two, because an extra
# box ("C/A", a branch code) sometimes lands between the label and the number.
ACCOUNT_VALUE_LOOKAHEAD = 2

# Below this, a long pure-digit run is a real account number; at or above it,
# it is the MICR band (see looks_like_micr_band). 17 = 9 + 6 + 2, the shortest
# that band can come back as. Deliberately not lower: 15- and 16-digit account
# numbers are issued by real banks, and calling those MICR would lose them.
MICR_MIN_DIGITS = 17
NAME_LABEL_RE = re.compile(
    r"(?:a/?c\.?\s*name|account\s*holder(?:'s)?\s*name|account\s*name)\s*[:\-]\s*([A-Za-z.,'\s]{3,40})",
    re.IGNORECASE,
)
# The label WITHOUT a value glued to it — the exact mirror of
# ACCOUNT_LABEL_ANY_RE above, and needed for the same two reasons.
#
#   1. "name" is OPTIONAL after "holder". Cheques print "Account Holder:" at
#      least as often as "Account Holder Name:", and NAME_LABEL_RE demands the
#      word "name", so the plain form matched nothing.
#   2. PaddleOCR puts the label and the value in separate boxes, so they land
#      on different LINES — "Account Holder:." then "AARAV AGARWAL" — and
#      NAME_LABEL_RE's capture group can only see its own line.
#
# Together those two gaps meant the labelled path silently never fired on a
# cheque that states the holder outright, and the search fell through to the
# signature block, which picked up the "TEST DATA" watermark instead.
NAME_LABEL_ANY_RE = re.compile(
    r"(?:a/?c\.?\s*name|account\s*holder(?:'s)?(?:\s*name)?|account\s*name)\s*[:\-]?",
    re.IGNORECASE,
)
# How many following lines may hold that label's value. Two, matching
# ACCOUNT_VALUE_LOOKAHEAD, so a stray box between label and name is tolerated.
NAME_VALUE_LOOKAHEAD = 2
# Boxed-digit dates ("0 5 0 4 2 0 1 9" from a DD MM YYYY grid) as well as normal separated dates
DATE_RE = re.compile(
    r"\b(\d{1,2}[/\-.\s]\d{1,2}[/\-.\s]\d{2,4}|\d{4}[/\-.]\d{1,2}[/\-.]\d{1,2})\b"
)
BOXED_DATE_RE = re.compile(r"\b(\d)\s(\d)\s(\d)\s(\d)\s(\d)\s(\d)\s(\d)\s(\d)\b")
BARE_8DIGIT_RE = re.compile(r"\b\d{8}\b")

# Accepts EITHER separator (comma or period) between digit groups — OCR frequently
# swaps a comma for a period or vice versa, so the separator character itself can't
# be trusted. normalize_indian_amount() rebuilds the correct grouping from digit-group
# lengths instead. Lookbehind (fixed-width, 1 char) instead of \b so a stray misread
# character glued onto the number ("5" -> "H") doesn't push the match one group late.
AMOUNT_NUMERIC_RE = re.compile(
    r"(?:₹|rs\.?|inr)\s*[\d,]{4,}(?:\.\d{2})?/?-?|(?<!\d)\d{1,3}(?:[.,]\d{2,3}){1,}/?-?",
    re.IGNORECASE,
)

AMOUNT_WORDS_LEAD_RE = re.compile(r"(?:rupees|inr)\s+(.+?)(?:\s+only\b|$)", re.IGNORECASE)
# No word boundary after "pay": the handwritten payee runs straight into the
# printed word, so OCR returns "Payan" / "PayaRcDSoluleontand" for
# "Pay RCD Solution..." and \b never fired — leaving the payee eligible as
# the account holder. "Payable at par ..." is excluded explicitly.
PAY_LINE_RE = re.compile(r"^\s*pay(?!able)", re.IGNORECASE)

# The printed placeholder under the holder's name. OCR often drops the space
# ("Pleasesign above") or garbles the Hindi after it, so match loosely.
SIGN_PLACEHOLDER_RE = re.compile(r"please\s*sign|sign\s*above", re.IGNORECASE)
# How far above the placeholder the name may sit, in placeholder line heights.
SIGN_NAME_MAX_GAP = 4.0
SIGN_CONTEXT_RE = re.compile(
    r"please\s*sign|authoris(?:ed|ation)|authoriz(?:ed|ation)|signatory", re.IGNORECASE
)
BANK_KEYWORDS = re.compile(
    r"\b(bank|branch|ifsc|ltd|limited|road|street|nagar|colony|pin\s?code|dist(rict)?|"
    r"po\b|state|payable|please|cheque|a/c|account|bearer|order|valid|upto|lacs?|"
    r"savings|current)\b",
    re.IGNORECASE,
)
# Printed names can be Title Case ("Deepak Choudhary") or ALL CAPS ("DEEPAK CHOUDHARY").
# Intentionally case-SENSITIVE (no IGNORECASE) — this is what stops lowercase OCR
# garbage from being mistaken for a real printed name.
#   [A-Z][a-zA-Z.]{1,20}  "Priya", "Choudhary"
#   [A-Z.]{2,20}          "PRIYA", "R.K."
#   [A-Z]\.?              a bare middle initial: the "S" in "Priya S Pawale"
# Hyphens, ampersands and apostrophes are inside the character class because
# real account holders are often COMPANIES, not people: "COWRKS
# RAIDURG-SKYVIEW", "R&D LABS", "ST. MARY'S TRUST". Without them the hyphen
# alone made a correctly-read company name fail the shape test.
NAME_LIKE_RE = re.compile(
    r"^(?:[A-Z][a-zA-Z.&'\-]{1,20}|[A-Z.&'\-]{2,20}|[A-Z]\.?)"
    r"(?:\s+(?:[A-Z][a-zA-Z.&'\-]{1,20}|[A-Z.&'\-]{2,20}|[A-Z]\.?)){1,3}$"
)

# "For COWRKS RAIDURG-SKYVIEW" — on an Indian cheque the signature block is
# printed as "For <ACCOUNT HOLDER>", so this "for" is the single most reliable
# holder marker on the page. It is also in HARD_NON_NAME_RE as an English
# function word, which is why a perfectly-read company name came back missing:
# the very word identifying the holder was the word disqualifying the line.
# Stripped as a PREFIX only, so "FOR SOFTWARE TESTING ONLY" still dies on
# 'software'/'testing'/'only' the moment the prefix is gone.
FOR_HOLDER_RE = re.compile(r"^for\s+(?=\S)", re.IGNORECASE)

# ---- Best-effort single-token name, for scans too poor for the rules above --
#
# One word, letters only, 5-20 of them. The bounds are what separate a garbled
# NAME from the two things that sit next to it on a bad scan:
#   < 5   "PDF", "SHAC", "044"          - badges and noise
#   > 20  "PAASECTOASOINOWOLRLLETAFCA"  - a mangled address line
BEST_EFFORT_NAME_RE = re.compile(r"^[A-Za-z]{5,20}$")

# The printed holder name under the signature, read WITHOUT its spaces —
# "PRIYANKAANKUSHPAWAE" for "PRIYANKA ANKUSH PAWALE" on a real HDFC cheque.
# Bold condensed capitals leave gaps too narrow for PaddleOCR to emit a space,
# so NAME_LIKE_RE (2-4 words) rejects it. Only trusted next to the signature
# line, and only in capitals, which is how banks print that name.
GLUED_SIGNATURE_NAME_RE = re.compile(r"^[A-Z][A-Z ]{7,39}$")

# "DDMMYYYY" is the printed date-box template. It is all caps, all letters and
# 8 long, so it clears BEST_EFFORT_NAME_RE and would otherwise be read as a name.
DATE_TEMPLATE_RE = re.compile(r"^[DMY]+$", re.IGNORECASE)

# What the best-effort tier reports instead of PaddleOCR's raw character score.
#
# This exists because the raw score LIES here. On the 396x298 cheque that drove
# this, PaddleOCR rated "SUERASHSHVEAS" (actually "SUBHASHISH VYAS") at 88.4% —
# it is confident about characters it read wrongly. Publishing 88% beside a
# wrong name is worse than publishing nothing, because a reviewer would trust
# it. Scaling it lands that line near 35%, which reads as "check this one".
BEST_EFFORT_CONF_SCALE = 0.4
# Also case-sensitive on purpose — see the amount-words fallback below.
NUM_WORD_RE = re.compile(
    r"((?:[A-Z][a-zA-Z]{1,15}\s+){1,8}(?:[Ll]akh|[Ll]ac|[Tt]housand|[Hh]undred|[Cc]rore|[Mm]illion)\b[a-zA-Z\s]{0,25})"
)

# Printed asides like "PRIYA TRIAL (fictional name)" or "Authorised Signatory
# (specimen)" — the bracketed part is never part of the name, and leaving it in
# breaks NAME_LIKE_RE, which is what used to make a correct name get skipped.
PARENTHETICAL_RE = re.compile(r"\([^)]*\)?")

# A line can look name-shaped and still obviously not be a person. Two tiers,
# because one flat blocklist gets this wrong in both directions.
#
# HARD — fatal wherever it appears. English function words (a person's name is
# not a sentence) plus vocabulary that only ever describes the document. This
# tier alone kills "FOR SOFTWARE TESTING ONLY" and "NOT A NEGOTIABLE INSTRUMENT".
HARD_NON_NAME_RE = re.compile(
    r"\b(?:"
    r"for|the|and|or|of|to|at|by|on|in|with|only|not|all|any|per|this|that|"
    r"software|testing|negotiable|instrument|"
    r"bearer|rupees|payable|clearing|transfer|branch|branches|"
    r"signatory|signature|sign|signed|"
    r"account|acc|holder|name|date|amount|cheque|check|bank|ltd|limited|"
    r"drawee|drawer|payee|micr|ifsc|valid|upto|until|crossed|order"
    r")\b",
    re.IGNORECASE,
)

# SOFT — words that mark a cheque as non-genuine. On their own they are NOT
# fatal, because synthetic test data happily uses them as surnames: real holder
# names here read "NEHA DUMMY", "KAVITA FICTIONAL", "PRIYA TRIAL". A line is
# only rejected when EVERY word is one of these, i.e. it is pure document
# vocabulary with no actual name in it ("SPECIMEN COPY", "DUPLICATE COPY").
# "data" earns its place here for the "TEST DATA" watermark: both words are
# descriptors, so the whole line is rejected, while a genuine specimen name
# like "NEHA DUMMY" survives because "NEHA" is not one.
SOFT_DESCRIPTOR_RE = re.compile(
    r"^(?:specimen|decimen|sample|void|cancelled|canceled|duplicate|copy|original|"
    r"dummy|fictional|fake|demo|mockup|placeholder|practice|trial|test|example|data)$",
    re.IGNORECASE,
)

LEADING_TRAILING_JUNK_RE = re.compile(r"^[^A-Za-z]+|[^A-Za-z]+$")
TRAILING_SLASH_RE = re.compile(r"[/\-~]+$")
NON_NUMERIC_RE = re.compile(r"[^\d.,]")


def clean_name_candidate(raw: str) -> Optional[str]:
    """
    Turns one OCR line into a usable account-holder name, or None if the line
    can't be one. Every rejection reason is a real misread seen on cheques:

      "PRIYA TRIAL (fictional name)"  -> "PRIYA TRIAL"  (aside dropped)
      "FOR SOFTWARE TESTING ONLY"     -> None           (function words)
      "Pay JOHN SMITH"                -> None           (that's the PAYEE)
      "SAMPLE BANK LTD"               -> None           (bank furniture)
      "05/04/2019"                    -> None           (a date)
    """
    text = PARENTHETICAL_RE.sub(" ", raw)          # drop "(fictional name)" asides
    text = SIGN_CONTEXT_RE.sub("", text)           # drop "Authorised Signatory"
    text = FOR_HOLDER_RE.sub("", text, count=1)    # "For ACME LTD" -> "ACME LTD"
    text = LEADING_TRAILING_JUNK_RE.sub("", text).strip()
    text = re.sub(r"\s+", " ", text)
    if not text:
        return None

    # The payee is not the account holder — never take a "Pay ..." line.
    if PAY_LINE_RE.search(text) or BANK_KEYWORDS.search(text) or DATE_RE.search(text):
        return None
    # A person's name contains no function words and no cheque furniture.
    if HARD_NON_NAME_RE.search(text):
        return None
    # Reject only if the WHOLE line is document vocabulary — "SPECIMEN COPY" is
    # not a person, but "NEHA DUMMY" is (NEHA is not a descriptor).
    tokens = [t.strip(".,") for t in text.split() if t.strip(".,")]
    if tokens and all(SOFT_DESCRIPTOR_RE.match(t) for t in tokens):
        return None
    # Finally the shape test: 2-4 Title Case or ALL CAPS words.
    if not NAME_LIKE_RE.match(text):
        return None
    # Now that bare initials are allowed, insist on at least one real word —
    # otherwise OCR noise like "A B" would qualify as a name.
    if not any(len(token.strip(".")) >= 3 for token in text.split()):
        return None
    return text


def looks_like_micr_band(line: str) -> bool:
    """
    True for the magnetic band printed along the bottom edge of a cheque:

        |'000001|'  560240022|:  069423|'  30
         cheque no  MICR code     serial  txn code

    Its E-13B symbols come back from OCR as junk or as nothing at all, so those
    groups arrive glued into one run — "56024002206942330" on the HDFC sample.
    Not one digit of that band is the printed A/c No., yet it used to be chosen
    as the account number for the sole reason that it was the LONGEST digit run
    on the page (17 digits beating the real 14-digit number).

    Letters rule a line out: the account line often carries "C/A" or a branch
    code next to the number, while the band is digits and symbols only.
    """
    if re.search(r"[A-Za-z]", line):
        return False
    return len(re.sub(r"\D", "", line)) >= MICR_MIN_DIGITS


def account_value_after_label(lines: List[str], label_idx: int):
    """
    Finds the value for an "A/c No." label sitting alone on its own line.
    Returns (digits, line_index) so the field can carry the confidence of the
    line the NUMBER was read from, rather than the label's.

    The 9-digit floor inherited from BARE_ACCOUNT_RE matters here: it is what
    stops a boxed date ("05042019", 8 digits) or a short branch code from being
    taken as the account number merely because it followed the label.
    """
    end = min(label_idx + 1 + ACCOUNT_VALUE_LOOKAHEAD, len(lines))
    for j in range(label_idx + 1, end):
        if looks_like_micr_band(lines[j]):
            continue
        m = BARE_ACCOUNT_RE.search(lines[j])
        if m:
            return m.group(1), j
    return None, -1


def payee_line_indexes(lines: List[str]) -> set:
    """
    Indexes that belong to the PAYEE, not the account holder. A cheque prints
    "Pay <name> Or Bearer", and the name lands either on the "Pay" line itself or
    on the line straight after it — so both are off limits when hunting for the
    account holder.
    """
    blocked = set()
    for i, line in enumerate(lines):
        if PAY_LINE_RE.search(line):
            blocked.add(i)
            if i + 1 < len(lines):
                blocked.add(i + 1)
    return blocked


def _box_extent(box):
    """(x0, y0, x1, y1) of a PaddleOCR 4-point box, or None."""
    if not box:
        return None
    xs = [float(p[0]) for p in box]
    ys = [float(p[1]) for p in box]
    return min(xs), min(ys), max(xs), max(ys)


def clean_signature_name(raw: str) -> str:
    """The line above the sign placeholder, minus asides, "For " and edge junk."""
    text = PARENTHETICAL_RE.sub(" ", raw)
    text = FOR_HOLDER_RE.sub("", text.strip(), count=1)
    text = LEADING_TRAILING_JUNK_RE.sub("", text)
    return re.sub(r"\s+", " ", text).strip()


def _is_signature_name(raw: str) -> bool:
    """
    Loose on purpose — whatever is printed above "Please sign above" is the
    holder, company names included ("RCD SOLUTION AND SERVICES PVT LTD").
    Only rules out what cannot be a name: digits, the bank's own name, pure
    document vocabulary, or too little text.
    """
    text = clean_signature_name(raw)
    if len(re.sub(r"[^A-Za-z]", "", text)) < 3:
        return False
    if re.search(r"\d", text) or not re.fullmatch(r"[A-Za-z .&'\-]+", text):
        return False
    if SIGN_PLACEHOLDER_RE.search(text) or re.search(r"bank", text, re.IGNORECASE):
        return False
    tokens = [t for t in text.split() if t]
    return not all(SOFT_DESCRIPTOR_RE.match(t) for t in tokens)


def name_above_sign_placeholder(lines: List[str], boxes: list, payee_idxs: set) -> int:
    """
    Index of the line printed directly above "Please sign above", or -1.

    With boxes: the closest line whose bottom edge is above the placeholder's
    top, within SIGN_NAME_MAX_GAP line heights, and overlapping it
    horizontally. Without boxes: the line just before it in reading order.
    """
    sign_idx = next((i for i, l in enumerate(lines) if SIGN_PLACEHOLDER_RE.search(l)), -1)
    if sign_idx == -1:
        return -1

    sign = _box_extent(boxes[sign_idx]) if sign_idx < len(boxes) else None
    if sign is None:
        prev = sign_idx - 1
        return prev if prev >= 0 and prev not in payee_idxs and _is_signature_name(lines[prev]) else -1

    sx0, sy0, sx1, sy1 = sign
    height = max(sy1 - sy0, 1.0)
    # With positions, the payee is whatever shares the "Pay" ROW — reading
    # order can put any line straight after "Pay", so payee_idxs is too blunt.
    pay_rows = [_box_extent(boxes[i]) for i, l in enumerate(lines)
                if PAY_LINE_RE.search(l) and i < len(boxes) and boxes[i]]
    best, best_gap = -1, None
    for i, line in enumerate(lines):
        if i == sign_idx or i >= len(boxes):
            continue
        ext = _box_extent(boxes[i])
        if ext is None:
            continue
        x0, y0, x1, y1 = ext
        if PAY_LINE_RE.search(line) or any(
                p and y0 < p[3] and y1 > p[1] for p in pay_rows):
            continue
        centre_y = (y0 + y1) / 2
        gap = sy0 - centre_y
        if gap <= 0 or gap > SIGN_NAME_MAX_GAP * height:
            continue
        if x1 < sx0 - height or x0 > sx1 + height:   # not in the same column
            continue
        if not _is_signature_name(line):
            continue
        if best_gap is None or gap < best_gap:
            best, best_gap = i, gap
    return best


def normalize_indian_amount(raw: str) -> str:
    """
    Indian cheque amounts group as XX,XX,XXX (last group 3 digits, middle groups
    2 digits each) with an optional 2-digit paise decimal at the very end. OCR
    can't be trusted to output the right separator character, so rebuild it from
    group lengths instead of trusting whatever punctuation OCR printed.
    """
    trailing_match = TRAILING_SLASH_RE.search(raw)
    trailing = trailing_match.group(0) if trailing_match else ""
    numeric = NON_NUMERIC_RE.sub("", raw)
    parts = [p for p in re.split(r"[.,]", numeric) if p]
    if len(parts) < 2:
        return raw
    result = parts[0]
    for i in range(1, len(parts)):
        is_last = i == len(parts) - 1
        if is_last and len(parts[i]) == 2:
            result += "." + parts[i]
        else:
            result += "," + parts[i]
    return result + trailing


@dataclass
class ExtractedCheck:
    account_number: Optional[str] = None
    account_number_conf: float = 0.0
    holder_name: Optional[str] = None
    holder_conf: float = 0.0
    date: Optional[str] = None
    date_conf: float = 0.0
    amount_words: Optional[str] = None
    amount_words_conf: float = 0.0
    amount_figures: Optional[str] = None
    amount_figures_conf: float = 0.0

    # PaddleOCR's own certainty (0.0-1.0) about the CHARACTERS on the line each
    # field was read from. Independent of the *_conf scores above: those say
    # "how sure am I this is the right field", these say "how sure am I I read
    # the characters correctly". None when the field wasn't found.
    account_number_ocr_conf: Optional[float] = None
    holder_ocr_conf: Optional[float] = None
    date_ocr_conf: Optional[float] = None
    amount_words_ocr_conf: Optional[float] = None
    amount_figures_ocr_conf: Optional[float] = None

    # True when holder_name came from the last-ditch single-token tier, i.e.
    # OCR almost certainly garbled it and a human must confirm it.
    holder_best_effort: bool = False

    needs_review: bool = True
    reasons: List[str] = field(default_factory=list)
    raw_text: str = ""


def extract_fields(raw_text: str, line_confidences: Optional[List[float]] = None,
                   line_boxes: Optional[list] = None) -> ExtractedCheck:
    """
    line_confidences, when given, is PaddleOCR's per-line character confidence,
    positionally aligned with raw_text's lines BEFORE blank-stripping. Each
    field then carries the confidence of the line it was read from.

    line_boxes, aligned the same way, is each line's 4-point PaddleOCR box.
    It lets the holder name be taken from what is physically ABOVE the
    "Please sign above" placeholder rather than from reading order.
    """
    raw_lines = (raw_text or "").split("\n")
    if line_confidences is None:
        line_confidences = [None] * len(raw_lines)
    # Pad/truncate defensively so a mismatch can never raise mid-extraction.
    line_confidences = (list(line_confidences) + [None] * len(raw_lines))[:len(raw_lines)]
    line_boxes = (list(line_boxes or []) + [None] * len(raw_lines))[:len(raw_lines)]

    kept = [(l.strip(), c, b) for l, c, b in zip(raw_lines, line_confidences, line_boxes) if l.strip()]
    lines = [t for t, _, _ in kept]
    confs = [c for _, c, _ in kept]
    boxes = [b for _, _, b in kept]

    def conf_at(index: int) -> Optional[float]:
        return confs[index] if 0 <= index < len(confs) else None

    result = ExtractedCheck(raw_text=raw_text or "")

    # Account number, in descending order of how much the source can be trusted:
    #   1. label and value on the SAME line
    #   2. label alone on its line, value on the next — how PaddleOCR usually
    #      splits a cheque's "A/c No." box from the number printed beside it
    #   3. no label found anywhere: longest bare digit run, MICR band excluded
    for i, line in enumerate(lines):
        m = ACCOUNT_LABEL_RE.search(line)
        if m:
            result.account_number = re.sub(r"[^0-9Xx*]", "", m.group(1))
            result.account_number_conf = 0.85
            result.account_number_ocr_conf = conf_at(i)
            break

    if not result.account_number:
        for i, line in enumerate(lines):
            if not ACCOUNT_LABEL_ANY_RE.search(line):
                continue
            value, value_idx = account_value_after_label(lines, i)
            if value:
                result.account_number = value
                # One notch below the same-line match: label and value are paired
                # by reading order here, not by sitting next to each other.
                result.account_number_conf = 0.8
                result.account_number_ocr_conf = conf_at(value_idx)
                break

    if not result.account_number:
        best = None
        best_idx = -1
        for i, line in enumerate(lines):
            # Never let the bottom band win this on length alone.
            if looks_like_micr_band(line):
                continue
            for m in BARE_ACCOUNT_RE.finditer(line):
                if not best or len(m.group(1)) > len(best):
                    best = m.group(1)
                    best_idx = i
        if best:
            result.account_number = best
            result.account_number_conf = 0.5
            result.account_number_ocr_conf = conf_at(best_idx)

    # Account holder name — explicit label first; NEVER the "Pay" line (that's the payee).
    # Next best signal: the printed name sits right next to "Please sign above" /
    # "Authorised signatory" — check nearby lines before a blind scan.
    payee_idxs = payee_line_indexes(lines)

    # 0. The text printed directly ABOVE "Please sign above". On a personalised
    #    cheque that line IS the account holder, so it outranks every other rule.
    #    The payee (handwritten after "Pay") is never above the placeholder.
    above_idx = name_above_sign_placeholder(lines, boxes, payee_idxs)
    if above_idx != -1:
        result.holder_name = clean_signature_name(lines[above_idx])
        result.holder_conf = 0.9
        result.holder_ocr_conf = conf_at(above_idx)

    # 1. An explicit "A/c Name:" label is the only thing worth full confidence.
    for i, line in enumerate(lines):
        if result.holder_name:
            break
        m = NAME_LABEL_RE.search(line)
        if m:
            labelled = PARENTHETICAL_RE.sub(" ", m.group(1))
            labelled = re.sub(r"\s+", " ", labelled).strip()
            if labelled:
                result.holder_name = labelled
                result.holder_conf = 0.85
                result.holder_ocr_conf = conf_at(i)
                break

    # 1b. Same label, but the value landed on a FOLLOWING line because OCR read
    #     it as its own box. Still the labelled path, so still full confidence —
    #     the cheque said in plain words whose account this is, and that beats
    #     every positional guess below.
    if not result.holder_name:
        for i, line in enumerate(lines):
            if not NAME_LABEL_ANY_RE.search(line):
                continue
            # Nothing usable on the label line itself (that is case 1 above),
            # so look at the next line or two for the value.
            for j in range(i + 1, min(i + 1 + NAME_VALUE_LOOKAHEAD, len(lines))):
                if j in payee_idxs:
                    continue
                candidate = clean_name_candidate(lines[j])
                if candidate:
                    result.holder_name = candidate
                    result.holder_conf = 0.85
                    result.holder_ocr_conf = conf_at(j)
                    break
            if result.holder_name:
                break

    # 2. Otherwise the name printed by the signature block — the account holder
    #    signs, the payee does not, so this anchor is specific to the right person.
    if not result.holder_name:
        sign_idx = next((i for i, l in enumerate(lines) if SIGN_CONTEXT_RE.search(l)), -1)
        if sign_idx != -1:
            candidate_idxs = [sign_idx, sign_idx - 1, sign_idx + 1, sign_idx - 2,
                               sign_idx + 2, sign_idx - 3, sign_idx + 3]
            for i in candidate_idxs:
                if i < 0 or i >= len(lines) or i in payee_idxs:
                    continue
                candidate = clean_name_candidate(lines[i])
                if candidate:
                    result.holder_name = candidate
                    result.holder_conf = 0.7
                    result.holder_ocr_conf = conf_at(i)
                    break
            # Same window, but the name came back with its spaces missing.
            if not result.holder_name:
                for i in candidate_idxs:
                    if i < 0 or i >= len(lines) or i == sign_idx or i in payee_idxs:
                        continue
                    line = lines[i].strip()
                    if not GLUED_SIGNATURE_NAME_RE.match(line) or DATE_TEMPLATE_RE.match(line):
                        continue
                    if BANK_KEYWORDS.search(line) or HARD_NON_NAME_RE.search(line) \
                            or SOFT_DESCRIPTOR_RE.match(line) or "BANK" in line:
                        continue
                    result.holder_name = line
                    result.holder_conf = 0.6
                    result.holder_ocr_conf = conf_at(i)
                    break

    # 2b. A line printed as "For <NAME>". On an Indian cheque that IS the
    #     signature block naming the account holder, but it often sits several
    #     lines above the "Authorised signatories" text — on a real HDFC cheque
    #     the gap was 5 lines, outside the +/-3 window above. Widening that
    #     window would start dragging in the payee, so this gets its own pass.
    #     Scored like the signature block, because the marker is just as
    #     specific — far better than falling through to the blind scan below.
    if not result.holder_name:
        for i, line in enumerate(lines):
            if i in payee_idxs or not FOR_HOLDER_RE.match(line.strip()):
                continue
            candidate = clean_name_candidate(line)
            if candidate:
                result.holder_name = candidate
                result.holder_conf = 0.7
                result.holder_ocr_conf = conf_at(i)
                break

    # 3. Last resort: any name-shaped line that survives every rejection rule.
    #    Low confidence on purpose — nothing on the cheque said this is the holder.
    if not result.holder_name:
        for i, line in enumerate(lines):
            if i in payee_idxs:
                continue
            candidate = clean_name_candidate(line)
            if candidate:
                result.holder_name = candidate
                result.holder_conf = 0.45
                result.holder_ocr_conf = conf_at(i)
                break

    # 4. Best effort — only for scans too poor for every rule above.
    #
    #    Deliberately returns a name OCR has plainly garbled ("SUERASHSHVEAS"
    #    for "SUBHASHISH VYAS") rather than nothing at all: a rough read that
    #    is flagged as rough is more use to a human reviewer than a blank cell,
    #    which tells them nothing about whether a name was even there.
    #
    #    Scanned from the BOTTOM up because the signature block is the lowest
    #    printed thing on a cheque above the MICR band. Top-down would find the
    #    mangled branch-address line first.
    if not result.holder_name:
        for i in range(len(lines) - 1, -1, -1):
            line = lines[i].strip()
            if i in payee_idxs or looks_like_micr_band(line):
                continue
            if not BEST_EFFORT_NAME_RE.match(line) or DATE_TEMPLATE_RE.match(line):
                continue
            if BANK_KEYWORDS.search(line) or HARD_NON_NAME_RE.search(line):
                continue
            if SOFT_DESCRIPTOR_RE.match(line):
                continue
            result.holder_name = line
            result.holder_conf = 0.2
            # NOT the raw OCR score — see BEST_EFFORT_CONF_SCALE.
            result.holder_ocr_conf = conf_at(i) * BEST_EFFORT_CONF_SCALE
            result.holder_best_effort = True
            break

    # Date — normal separated form first, then boxed/spaced digit grids
    for i, line in enumerate(lines):
        m = DATE_RE.search(line)
        if m:
            result.date = m.group(1)
            result.date_conf = 0.8
            result.date_ocr_conf = conf_at(i)
            break
    if not result.date:
        for i, line in enumerate(lines):
            m = BOXED_DATE_RE.search(line)
            if m:
                digits = "".join(m.groups())
                dd, mm, yyyy = digits[0:2], digits[2:4], digits[4:8]
                if int(dd) <= 31 and int(mm) <= 12:
                    result.date = f"{dd}/{mm}/{yyyy}"
                    result.date_conf = 0.6
                    result.date_ocr_conf = conf_at(i)
                    break
    if not result.date:
        for i, line in enumerate(lines):
            for digits in BARE_8DIGIT_RE.findall(line):
                dd, mm, yyyy = digits[0:2], digits[2:4], digits[4:8]
                if 1 <= int(dd) <= 31 and 1 <= int(mm) <= 12 and 1990 <= int(yyyy) <= 2099:
                    result.date = f"{dd}/{mm}/{yyyy}"
                    result.date_conf = 0.5
                    result.date_ocr_conf = conf_at(i)
                    break
            if result.date:
                break

    # Amount in words
    for i, line in enumerate(lines):
        m = AMOUNT_WORDS_LEAD_RE.search(line)
        if m and len(m.group(1).strip()) > 2:
            result.amount_words = re.sub(r"\s+", " ", m.group(1).strip()) + " Only"
            result.amount_words_conf = 0.75
            result.amount_words_ocr_conf = conf_at(i)
            break
    if not result.amount_words:
        rupees_idx = next(
            (i for i, l in enumerate(lines)
             if re.match(r"^(rupees|inr)\b", l.strip(), re.IGNORECASE) or "रुपये" in l),
            -1,
        )
        if rupees_idx != -1:
            for i in range(rupees_idx, min(rupees_idx + 3, len(lines))):
                if re.search(r"only\b", lines[i], re.IGNORECASE):
                    result.amount_words = lines[i].strip()
                    result.amount_words_conf = 0.35
                    result.amount_words_ocr_conf = conf_at(i)
                    break
            if not result.amount_words:
                stripped = re.sub(r"^(rupees|inr)\b", "", lines[rupees_idx], flags=re.IGNORECASE)
                stripped = stripped.replace("रुपये", "").strip()
                if len(stripped) > 2:
                    result.amount_words = stripped
                    result.amount_words_conf = 0.25
                    result.amount_words_ocr_conf = conf_at(rupees_idx)
                elif rupees_idx + 1 < len(lines) and len(lines[rupees_idx + 1]) > 2:
                    result.amount_words = lines[rupees_idx + 1].strip()
                    result.amount_words_conf = 0.25
                    result.amount_words_ocr_conf = conf_at(rupees_idx + 1)
    if not result.amount_words:
        # The "RUPEES" label often OCRs to complete gibberish, so don't depend on
        # finding it — search directly for number-scale words instead, which tend
        # to survive OCR even when the label around them doesn't.
        for i, line in enumerate(lines):
            m = NUM_WORD_RE.search(line)
            if m:
                phrase = m.group(1).strip()
                nxt = lines[i + 1] if i + 1 < len(lines) else None
                if nxt and len(nxt) <= 15 and not BANK_KEYWORDS.search(nxt) and \
                        not DATE_RE.search(nxt) and not re.search(r"\d", nxt):
                    phrase += " " + nxt.strip()
                result.amount_words = re.sub(r"\s+", " ", phrase).strip()
                result.amount_words_conf = 0.4
                result.amount_words_ocr_conf = conf_at(i)
                break

    # Amount in figures — prefer the last currency-looking match
    candidates = []
    for i, line in enumerate(lines):
        for m in AMOUNT_NUMERIC_RE.finditer(line):
            candidates.append((m.group(0).strip(), i))
    if candidates:
        last_value, last_idx = candidates[-1]
        result.amount_figures = normalize_indian_amount(last_value)
        result.amount_figures_conf = 0.75
        result.amount_figures_ocr_conf = conf_at(last_idx)

    reasons = []
    if not result.account_number or result.account_number_conf < 0.55:
        reasons.append("account number low confidence or missing")
    if not result.holder_name:
        reasons.append("account holder name missing")
    elif result.holder_best_effort:
        reasons.append("account holder name is a rough read from a low-quality "
                       "image — characters are likely wrong, verify against the cheque")
    if not result.date:
        reasons.append("date missing")
    if not result.amount_words:
        reasons.append("amount in words missing")
    if not result.amount_figures:
        reasons.append("amount in figures missing")
    result.reasons = reasons
    result.needs_review = len(reasons) > 0

    return result
