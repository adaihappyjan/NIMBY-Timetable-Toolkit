"""Keep both UI languages, command routes and Windows icon assets in sync."""
import re
import struct
import unittest
from pathlib import Path
from xml.etree import ElementTree

ROOT = Path(__file__).resolve().parents[1]
WEB = ROOT / 'web'


def read(folder, name):
    return (folder / name).read_text(encoding='utf-8')


class UIIconTests(unittest.TestCase):
    def test_command_routes_have_distinct_symbols(self):
        for folder in (WEB, WEB / 'locales/en'):
            with self.subTest(folder=folder):
                paths = dict(re.findall(r"^\s*(\w+): '(M[^']+)'", read(folder, 'ui-icons.js'), re.M))
                app = read(folder, 'app.js')
                routes = set()
                for table in ('viewMeta', 'taskRoutes'):
                    fields = re.search(r'const\s+' + table + r'\s*=\s*\{(.*?)\};', app, re.S)
                    routes.update(re.findall(r'(\w+)\s*:\s*\[', fields[1]))
                for script in folder.glob('*.js'):
                    routes.update(re.findall(r'viewMeta\.(\w+)\s*=\s*\[', script.read_text('utf-8')))
                self.assertGreaterEqual(len(routes), 33)
                self.assertFalse(routes - paths.keys(), routes - paths.keys())
                self.assertEqual(len(routes), len({paths[key] for key in routes}))

                html = read(folder, 'index.html')
                nav = html.split('<nav id="main-nav"', 1)[1].split('</nav>', 1)[0]
                keys = re.findall(r'data-(?:view|jump)="([^"]+)"', nav)
                self.assertEqual(len(keys), nav.count('<button'))
                self.assertGreaterEqual(len(keys), 26)
                self.assertFalse(set(keys) - routes)
                groups = re.findall(r'<div class="job-links">(.*?)</div>', html, re.S)
                shortcuts = re.findall(r'<button\b[^>]*>', ''.join(groups))
                self.assertGreaterEqual(len(shortcuts), 16)
                for button in shortcuts:
                    self.assertRegex(button, r'data-(icon|jump)="\w+"')
                controls = set(re.findall(r'data-(?:icon|jump)="([^"]+)"', html))
                self.assertFalse(controls - paths.keys(), controls - paths.keys())
                self.assertTrue({'ground', 'tunnel', 'bridge', 'turnout'} <= controls)
                self.assertLess(html.index('src="/ui-icons.js"'), html.index('src="/app.js"'))
                self.assertIn('href="/ui-icons.css"', html)
                self.assertIn('href="/favicon.ico"', html)
                self.assertIn('src="/assets/toolkit.svg"', html)

    def test_application_icons_are_multi_resolution(self):
        logo = ElementTree.parse(WEB / 'assets/toolkit.svg').getroot()
        self.assertEqual(logo.get('viewBox'), '0 0 64 64')
        app = (WEB / 'favicon.ico').read_bytes()
        diagnostics = (ROOT / 'scripts/diagnostics.ico').read_bytes()
        self.assertNotEqual(app, diagnostics)
        for ico in (app, diagnostics):
            reserved, kind, count = struct.unpack_from('<HHH', ico)
            self.assertEqual((reserved, kind), (0, 1))
            sizes = set()
            for i in range(count):
                w, h, length, offset = struct.unpack_from('<BB6xII', ico, 6 + 16 * i)
                self.assertEqual(w, h)
                sizes.add(w or 256)
                png = ico[offset:offset + length]
                self.assertEqual(len(png), length)
                self.assertTrue(png.startswith(b'\x89PNG\r\n\x1a\n'))
                self.assertEqual(struct.unpack_from('>II', png, 16), (w or 256, h or 256))
            self.assertTrue({16, 20, 24, 32, 40, 48, 64, 128, 256} <= sizes)
