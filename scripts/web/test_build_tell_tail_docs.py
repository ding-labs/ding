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
        nav, tasks = site.stage_guides(self.checkout, self.stable, 'release')
        self.assertIn('install.md', tasks)
        self.assertIn('Reference', nav[-1])
        (self.guides / 'screens').mkdir(parents=True)
        (self.guides / 'screens/watch.png').write_bytes(b'preview')
        (self.guides / 'index.md').write_text('# Watch one file at {{ref}}')
        (self.guides / 'navigation.yml').write_text('- Start here: index.md')
        nav, tasks = site.stage_guides(self.checkout, self.preview, 'preview-sha')
        self.assertEqual(nav, [{'Start here': 'index.md'}])
        self.assertEqual(tasks, ['index.md'])
        self.assertEqual((self.preview / 'index.md').read_text(), '# Watch one file at preview-sha')
        self.assertNotEqual((self.stable / 'index.md').read_text(), '# Watch one file at preview-sha')
        self.assertEqual(list((self.preview / 'screens').iterdir()), [self.preview / 'screens/watch.png'])
        self.assertFalse((self.stable / 'screens/watch.png').exists())

    def test_reference_uses_screens_from_its_own_guide_bundle(self):
        def rewrite(target):
            return site.rewrite_links(f'![Example]({target})', 'docs/DESKTOP-ACTIVITY.md', {}, 'pin')

        self.assertEqual(rewrite('guides/screens/failed-call.png'), '![Example](screens/failed-call.png)')
        self.assertEqual(rewrite('design/desktop-activity-implemented.png'),
                         '![Example](assets/tell-tail/desktop-activity-implemented.png)')
        self.assertEqual(rewrite('guides/screens/../other.png'),
                         f"![Example]({site.PRODUCT['repositoryUrl']}/blob/pin/docs/guides/other.png)")

    def test_incomplete_bundle_fails_instead_of_using_release_files(self):
        self.guides.mkdir(parents=True)
        (self.guides / 'navigation.yml').write_text('- Start here: index.md')
        with self.assertRaisesRegex(FileNotFoundError, 'index.md'):
            site.stage_guides(self.checkout, self.preview, 'preview-sha')
        (self.guides / 'index.md').write_text('# Watch')
        with self.assertRaisesRegex(FileNotFoundError, 'screens'):
            site.stage_guides(self.checkout, self.preview, 'preview-sha')

    def test_new_command_reference_preserves_usage_url_and_fragments(self):
        legacy = site.reference_pages(self.checkout)
        reference = self.checkout / 'docs/COMMANDS.md'
        reference.parent.mkdir(parents=True)
        reference.write_text('# Commands')
        current = site.reference_pages(self.checkout)
        self.assertNotIn('README.md', current)
        self.assertEqual(current['docs/COMMANDS.md'], legacy['README.md'])
        self.assertEqual(site.rewrite_links('[Alerts](COMMANDS.md#webhook-alerts)',
                                            'docs/MONITORING.md', current, 'test'),
                         '[Alerts](usage.md#webhook-alerts)')
