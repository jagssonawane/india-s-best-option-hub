from lab import research


def test_the_company_note_skips_namesakes(monkeypatch):
    pages = {"List of Cupid companies": "Cupid is an Indian company of this list.", "Cupid (song)": "Cupid is a song recorded by a South Korean girl group.", "Cupid Aarti": "Aarti Cupid is an Indian-American cook.", "Cupid Limited": "Cupid Limited is an Indian manufacturer of condoms."}
    monkeypatch.setattr(research.M, "get_json", lambda url, t: {"query": {"search": [{"title": k} for k in pages]}} if "search" in url else {"extract": next(v for k, v in pages.items() if url.endswith(research.urllib.parse.quote(k.replace(" ", "_"))))})
    assert research.wiki("Cupid Limited")["title"] == "Cupid Limited"
    del pages["Cupid Limited"]
    assert research.wiki("Cupid Limited") is None
