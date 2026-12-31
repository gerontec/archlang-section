"""Messages in English or German: --lang en|de, else ARCHLANG_LANG, else the locale."""
import os
import sys


def pick(argv=None):
    argv = sys.argv if argv is None else argv
    for i, a in enumerate(argv):
        if a.startswith("--lang="):
            return "de" if a[7:] == "de" else "en"
        if a == "--lang" and i + 1 < len(argv):
            return "de" if argv[i + 1] == "de" else "en"
    env = os.environ.get("ARCHLANG_LANG") or os.environ.get("LC_ALL") or os.environ.get("LC_MESSAGES") or os.environ.get("LANG") or ""
    return "de" if env.lower().startswith("de") else "en"


LANG = pick()


def t(en, de):
    return de if LANG == "de" else en


def add_option(parser):
    parser.add_argument("--lang", choices=("en", "de"), help=t("language of the messages (default: from the locale)", "Sprache der Meldungen (Vorgabe: aus der Umgebung)"))


WORDS = {
    "levels": "Geschosse", "walls": "Wände", "rooms": "Räume", "columns": "Stützen", "doors": "Türen", "windows": "Fenster", "openings": "Öffnungen",
    "pipe": "Rohre", "duct": "Kanäle", "cable": "Kabel", "cable_carrier": "Kabeltrassen", "segment": "Leitungsstücke", "fitting": "Formstücke", "terminal": "Anschlüsse",
    "controller": "Armaturen", "device": "Geräte", "control": "Regelgeräte", "chamber": "Schächte", "void_request": "Durchbruchsanfragen",
}


def word(w):
    return WORDS.get(w, w) if LANG == "de" else w
