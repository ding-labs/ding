"""Run with python -m unittest discover -s scripts/web."""
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

import build_tell_tail_docs as site


class PinnedGuides(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.checkout = Path(temp.name) / 'source'
        self.guides = self.checkout / 'docs/guides'
        self.stable = Path(temp.name) / 'stable'
        self.preview = Path(temp.name) / 'preview'
        self.stable.mkdir()
        self.preview.mkdir()

    def test_distinct_navigation_search_and_media(self):
        nav, tasks = site.stage_guides(self.checkout, self.stable)
        self.assertIn('install.md', tasks)
        self.assertIn('Reference', nav[-1])
        (self.guides / 'screens').mkdir(parents=True)
        (self.guides / 'screens/watch.png').write_bytes(b'preview')
        (self.guides / 'index.md').write_text('# Watch one file')
        (self.guides / 'navigation.yml').write_text('- Start here: index.md')
        nav, tasks = site.stage_guides(self.checkout, self.preview)
        self.assertEqual(nav, [{'Start here': 'index.md'}])
        self.assertEqual(tasks, ['index.md'])
        self.assertEqual((self.preview / 'index.md').read_text(), '# Watch one file')
        self.assertNotEqual((self.stable / 'index.md').read_text(), '# Watch one file')
        self.assertEqual(list((self.preview / 'screens').iterdir()), [self.preview / 'screens/watch.png'])
        self.assertFalse((self.stable / 'screens/watch.png').exists())

    def test_incomplete_bundle_fails_instead_of_using_release_files(self):
        self.guides.mkdir(parents=True)
        (self.guides / 'navigation.yml').write_text('- Start here: index.md')
        with self.assertRaisesRegex(FileNotFoundError, 'index.md'):
            site.stage_guides(self.checkout, self.preview)
        (self.guides / 'index.md').write_text('# Watch')
        with self.assertRaisesRegex(FileNotFoundError, 'screens'):
            site.stage_guides(self.checkout, self.preview)
