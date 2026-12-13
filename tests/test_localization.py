import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import threading
from urllib.request import Request, urlopen

import pytest
import toolkit_locale as locale
import toolkit_webapp as web

ROOT = Path(__file__).resolve().parents[1]


def test_language_switch_state():
    if not shutil.which('node'): pytest.skip('Node required')
    result = subprocess.run(['node','--test',str(ROOT/'tests/locale_state.test.cjs')],capture_output=True)
    assert result.returncode == 0, result.stdout + result.stderr


def test_generated_assets_are_current_and_valid_javascript():
    folder = ROOT / 'web/locales/en'
    sources = json.loads((folder / 'sources.json').read_text('utf-8'))
    for name, expected in sources.items():
        assert hashlib.sha256((ROOT/'web'/name).read_text('utf-8').encode()).hexdigest() == expected, name
        assert (folder/name).is_file()
        if name.endswith('.js') and shutil.which('node'):
            result = subprocess.run(['node', '--check', str(folder/name)], capture_output=True)
            assert result.returncode == 0, result.stderr
    assert '<html lang="en">' in (folder/'index.html').read_text('utf-8')


def test_catalog_has_reviewed_terminology():
    catalog = json.loads((ROOT/'web/locales/en.json').read_text('utf-8'))
    reviewed = json.loads((ROOT/'web/locales/en.overrides.json').read_text('utf-8'))
    assert catalog == reviewed
    assert catalog['单轨'] == 'Monorail'
    assert catalog['简体中文'] == '简体中文'
    assert all('▁' not in value and value.strip() for value in catalog.values())


def test_backend_message_catalog_is_complete():
    import ast, re
    messages = locale.messages()
    for path in ROOT.glob('toolkit_*.py'):
        if path.name == 'toolkit_locale.py': continue
        for node in ast.walk(ast.parse(path.read_text('utf-8-sig'))):
            if isinstance(node, ast.Constant) and isinstance(node.value,str) and re.search(r'[\u3400-\u9fff]',node.value):
                assert node.value in messages, (path.name,node.value)


def test_display_translation_preserves_player_data_and_template_captures():
    assert locale.translate_message('[STATION-RECORD] 仅识别出 1 / 2 条记录，首个未识别的位置为 1。') == (
        '[STATION-RECORD] Recognized only 1 / 2 records. First unread record at position 1.')
    data = {'error':'所选站点不在当前存档，请重新自动读取',
            'name':'所选站点不在当前存档，请重新自动读取',
            'station_name':'中央车站', 'path':'D:/铁路/最新存档.nimbyrails5',
            'nested':{'notes':['新存档已安全写入'], 'code':'车库'}}
    english = locale.localize_payload(data)
    assert english['error'] == 'Selected station is not in the current save; reload automatically'
    for key in ('name','station_name','path'): assert english[key] == data[key]
    assert english['nested']['code'] == '车库'
    assert english['nested']['notes'] == ['New save written safely']
    assert locale.localize_payload(data, 'zh-CN') is data
    assert locale.translate_message('玩家自定义提示：中央车站') == '玩家自定义提示：中央车站'
    # Every generated f-string template preserves arbitrary captured player text.
    for source, target in locale.messages().items():
        if '{{0}}' not in source: continue
        import re
        value = re.sub(r'\{\{\d+\}\}', '玩家线路/Line 甲', source)
        result = locale.translate_message(value)
        assert result.count('玩家线路/Line 甲') == value.count('玩家线路/Line 甲')


@pytest.mark.parametrize("name,expected", [
    ("zh-CN","zh-CN"), ("zh-Hant-TW","zh-CN"), ("zh_HK.UTF-8","zh-CN"),
    ("en-US","en"), ("ja-JP","en"), ("de_DE","en"), ("unknown","en"), ("","en"),
])
def test_display_language_fallback(name,expected):
    assert locale.normalize_language(name) == expected


@pytest.mark.parametrize("lang_id,expected", [
    (0x0804,"zh-CN"), (0x0404,"zh-CN"), (0x0c04,"zh-CN"),
    (0x0409,"en"), (0x0411,"en"), (0,"en"), (None,"en"),
])
def test_windows_display_language(monkeypatch,lang_id,expected):
    import ctypes
    from types import SimpleNamespace
    def get_ui_language():
        if lang_id is None:
            raise OSError("API unavailable")
        return lang_id
    monkeypatch.setattr(locale, "sys", SimpleNamespace(platform="win32"))
    kernel = SimpleNamespace(GetUserDefaultUILanguage=get_ui_language)
    monkeypatch.setattr(ctypes, 'windll', SimpleNamespace(kernel32=kernel), raising=False)
    assert locale.system_language() == expected


def test_default_and_saved_language(tmp_path, monkeypatch):
    monkeypatch.setattr(web, 'SETTINGS_DIR', tmp_path)
    monkeypatch.setattr(web, 'SETTINGS_FILE', tmp_path/'settings.json')
    monkeypatch.setattr(locale,'system_language',lambda:'zh-CN')
    assert web.read_settings()['language'] == 'auto'
    web.write_settings({'workers':1})
    assert json.loads(web.SETTINGS_FILE.read_text('utf-8'))['language']=='auto'
    assert locale.resolve_language(web.read_settings()['language']) == 'zh-CN'
    web.write_settings({'language':'en'})
    assert locale.resolve_language(web.read_settings()['language']) == 'en'
    web.write_settings({'language':'zh-CN'})
    monkeypatch.setattr(locale,'system_language',lambda:'en')
    assert locale.resolve_language(web.read_settings()['language']) == 'zh-CN'
    web.write_settings({'language':'auto'})
    assert locale.resolve_language(web.read_settings()['language']) == 'en'
    web.write_settings({'language':'unknown'})
    assert web.read_settings()['language'] == 'en'
    web.SETTINGS_FILE.write_text('{"workers":1}',encoding='utf-8')
    assert web.read_settings()['language'] == 'auto'


def test_http_languages_and_api_header(tmp_path, monkeypatch):
    monkeypatch.setattr(web, 'SETTINGS_DIR', tmp_path)
    monkeypatch.setattr(web, 'SETTINGS_FILE', tmp_path/'settings.json')
    monkeypatch.setattr(locale,'system_language',lambda:'en')
    server = web.make_server()
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    base = f'http://127.0.0.1:{server.server_port}'
    try:
        html = urlopen(base+'/').read().decode('utf-8')
        assert '<html lang="en">' in html and '&lang=en' in html
        assert 'English' in html and '简体中文' in html
        assert 'data-preference="auto"' in html and 'Follow system' in html
        monkeypatch.setattr(locale,'system_language',lambda:'zh-CN')
        detected = urlopen(base+'/').read().decode('utf-8')
        assert '<html lang="zh-CN">' in detected and '&lang=zh-CN' in detected
        assert 'data-preference="auto"' in detected and '跟随系统' in detected
        assert '<html lang="en">' in urlopen(base+'/?lang=en').read().decode('utf-8')
        assert web.read_settings()['language']=='auto'
        chinese = urlopen(base+'/?lang=zh-CN').read().decode('utf-8')
        assert '<html lang="zh-CN">' in chinese and '&lang=zh-CN' in chinese
        assert '铁路运营总览' in chinese
        script = urlopen(base+'/app.js?lang=en').read().decode('utf-8')
        assert script.index('function metroTopology(') < script.index('const APP_BUILD')
        request = Request(base+'/api/settings', data=b'{"language":"zh-CN"}', headers={'Content-Type':'application/json','X-NIMBY-Language':'en'})
        assert json.loads(urlopen(request).read())['ok']
        monkeypatch.setattr(locale,'system_language',lambda:'en')
        assert 'data-preference="zh-CN"' in urlopen(base+'/').read().decode('utf-8')
        assert '<html lang="zh-CN">' in urlopen(base+'/').read().decode('utf-8')
    finally:
        server.shutdown(); server.server_close(); thread.join(timeout=5)


def test_stale_english_source_is_rejected(tmp_path, monkeypatch):
    monkeypatch.setattr(web, 'WEB_ROOT', tmp_path)
    (tmp_path/'app.js').write_text('// changed', encoding='utf-8')
    translated = tmp_path/'locales/en'
    translated.mkdir(parents=True)
    (translated/'app.js').write_text('// stale', encoding='utf-8')
    (translated/'sources.json').write_text('{"app.js":"wrong"}', encoding='utf-8')
    with pytest.raises(OSError, match='out of date'): web.static_bytes('app.js','en')


def test_bilingual_files_are_packaged_without_3d():
    import sys
    sys.path.insert(0, str(ROOT/'scripts'))
    from build_portable import portable_files
    files = {p.relative_to(ROOT).as_posix() for p in portable_files()}
    for name in ('README.md','README.zh-CN.md','START HERE.txt','toolkit_locale.py',
                 'web/locale.js','web/locales/en/app.js','web/locales/messages.en.json',
                 'docs/USER_GUIDE.md','docs/RELEASE_1.9.0.txt'):
        assert name in files
    assert not any(p.startswith(('experiments/','.claude/','dist/')) for p in files)
