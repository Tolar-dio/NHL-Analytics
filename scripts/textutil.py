"""Small text helpers shared by the build and the writers (stdlib only)."""
import re

# a period after one of these doesn't end a sentence ("the St. Louis Blues", "J.T. Miller", "Nov. 27", "No. 1")
_ABBR = re.compile(r"(?:\b(?:St|Ste|Mt|Ft|Jr|Sr|Dr|Mr|Mrs|Ms|No|vs|Jan|Feb|Aug|Sept|Oct|Nov|Dec)|\b[A-Z])\.$")


def first_sentence(text):
    """The first sentence of a story, for the one-line blurb on the Games list."""
    text = " ".join((text or "").split())
    for m in re.finditer(r"[.!?][\"\u201d\u2019']?(?=\s)", text):
        if not (text[m.start()] == "." and _ABBR.search(text[:m.start() + 1])):
            return text[:m.end()]
    return text
