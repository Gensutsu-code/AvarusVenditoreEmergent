"""Keep catalogue words and part numbers only. Never store arbitrary user input."""
import json
import re
import unicodedata
from pathlib import Path

OTHER = "Прочие запросы"
TERMS = set(json.loads(Path(__file__).with_suffix(".json").read_text(encoding="utf-8")))
WORDS = set(TERMS)
for term in TERMS:
    if re.fullmatch(r"[а-я]{4,}", term):
        adj = re.fullmatch(r"(.+?)(?:ый|ий|ой|ая|яя|ое|ее|ые|ие)", term)
        stem = adj[1] if adj else re.sub("[аьяй]$", "", term)
        ends = ("ый ий ой ая яя ое ее ые ие ого его ом ем ых их ым им ую юю ей ыми ими" if adj else
                "а у ом е ы и ов ам ами ах ой я ю ей ях ям ями ок")
        WORDS.update(stem + end for end in ends.split())

PRIVATE = re.compile(r"(?<![a-z0-9])[a-hj-npr-z0-9]{17}(?![a-z0-9])|[@:+()=\n\r]|https?|наценк|доход|прибыл|кэшбэк|cashback|\bvin\b|телефон|адрес|паспорт|карт[аыу]|клиент|логин|партнер|снилс|\binn\b|инн|(?<!\d)(?:[78][\s.-]?)?9(?:[\s.-]?\d){9}(?!\d)|\d{3}-\d{3}-\d{3}[\s-]?\d{2}|\d{14,}")
PLATE = re.compile(r"[авекмнорстухabekmhopctyx]\d{3}[авекмнорстухabekmhopctyx]{2}(?:\d{2,3})?")
SKIP = set("на для нужна нужен нужны нужно найти ищу пожалуйста подберите мне артикул арт. номер oem oe".split())


def article(word):
    if re.fullmatch(r"[0-9]{3,13}", word):
        if re.fullmatch(r"[78][3489]\d{9}|9\d{9}|(?:495|499|812)\d{7}|1[2-9]\d{2}[2-9]\d{6}", word):
            return False
        digits = list(map(int, word))
        if len(word) == 11 and sum((9-i)*digits[i] for i in range(9)) % 101 % 100 == int(word[-2:]):
            return False
        if len(word) == 12:
            weights = ([7,2,4,10,3,5,9,4,6,8], [3,7,2,4,10,3,5,9,4,6,8])
            if all(sum(w*d for w,d in zip(ws,digits)) % 11 % 10 == digits[len(ws)] for ws in weights):
                return False
        return True
    if re.fullmatch(r"\d{2}\.\d{5}\.\d{4}|\d\.\d{5}|\d{3}/\d{2}(?:r\d{2}(?:\.5)?)?|r\d{2}(?:\.5)?", word):
        return True
    if not re.fullmatch(r"(?=.{3,22}$)(?=.*\d)(?=.*[a-z])[a-z0-9]+(?:[-./][a-z0-9]+){0,3}", word):
        return False
    return all(len(p) <= 3 or p in TERMS or p in {"rlde", "llde", "rl", "ll", "kpd"} for p in re.findall("[a-z]+", word))


def safe_label(text):
    if not text or len(text) > 150:
        return OTHER
    s = unicodedata.normalize("NFKC", text).strip().lower().replace("ё","е")
    if PRIVATE.search(s):
        return OTHER
    if re.fullmatch(r"\d{3}/\d{2}\s+r\d{2}(?:\.5)?", s):
        return re.sub(r"\s+", "", s).upper()
    if re.fullmatch(r"\d{3} \d{3} \d{3} \d", s):
        s = s.replace(" ", "")
    words = [w for w in re.split(r"[,;\s]+", s) if w and w not in SKIP]
    if any(PLATE.fullmatch(w) for w in words):
        return OTHER
    if len(words) == 1 and words[0] not in WORDS and article(words[0]):
        return words[0].upper()
    if not any(w in WORDS for w in words):
        return OTHER
    kept = [w if w in WORDS else w.upper() for w in words if w in WORDS or article(w) or re.fullmatch(r"\d{1,3}(?:мм|mm)?", w)]
    return " ".join(kept[:9]) or OTHER
