"""Check that the released static suite is complete and locally navigable."""
from html.parser import HTMLParser
from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[1]


class Page(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.resources = []
        self.navigation = []
        self.connect_policy = None
        self.ids = []
        self._inside_suite = False

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if "id" in a:
            self.ids.append(a["id"])
        if tag == "nav" and a.get("id") == "suite-navigation":
            self._inside_suite = True
        if tag == "a" and self._inside_suite:
            self.navigation.append((a.get("href"), a.get("aria-current")))
        if tag == "meta" and a.get("http-equiv", "").lower() == "content-security-policy":
            self.connect_policy = a.get("content")
        if "src" in a:
            self.resources.append(a["src"])
        if tag == "link" and a.get("rel","").lower() == "stylesheet":
            self.resources.append(a.get("href"))

    def handle_endtag(self, tag):
        if tag == "nav":
            self._inside_suite = False


class SuiteTests(unittest.TestCase):
    def test_offline_pages_and_navigation(self):
        pages = {p.name for p in ROOT.glob("*.html")}
        self.assertEqual(len(pages), 5)
        for path in sorted(pages):
            with self.subTest(page=path):
                parser = Page()
                parser.feed((ROOT/path).read_text(encoding="utf-8"))
                self.assertEqual(len(parser.ids), len(set(parser.ids)), "duplicate element IDs")
                self.assertEqual({href for href, _ in parser.navigation}, pages)
                self.assertEqual([href for href, current in parser.navigation if current=="page"], [path])
                self.assertIn("connect-src 'none'", parser.connect_policy or "")
                for resource in parser.resources:
                    self.assertIsNotNone(resource)
                    self.assertNotIn(":", resource)
                    self.assertFalse(resource.startswith(("/", "..")))
                    self.assertTrue((ROOT / resource).is_file(), f"Missing asset: {resource}")


if __name__ == "__main__":
    unittest.main()
