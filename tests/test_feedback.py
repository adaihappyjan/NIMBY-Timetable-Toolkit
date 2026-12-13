"""Feedback is independent of the private task history and safe to share."""
from concurrent.futures import ThreadPoolExecutor
import json
import threading
from urllib.request import urlopen
import pytest

import toolkit_binary as binary
import toolkit_feedback as feedback
import toolkit_webapp as web
from test_compatibility_1204 import HEADER, depot_network


def test_track_layout_log_omits_route_and_unrecognized_directions():
    info=feedback.context('autotrack',dict(track_count=1,track_direction='reverse',from_station='secret'))
    assert info==dict(action='autotrack',phase='preview',track_count=1,track_direction='reverse')
    assert 'track_direction' not in feedback.context('autotrack',dict(track_direction='secret'))


def test_player_data_never_enters_log_or_export(tmp_path):
    secret = 'private-station-name'
    path = tmp_path / (secret + '.nimbyrails5')
    path.write_bytes(HEADER)
    info = feedback.context('workspace', dict(save=str(path), operation='line-style',
                            selected=[secret], icon_assignments={secret: '123/path'}), tmp_path)
    assert info == dict(action='workspace', operation='line-style', phase='preview', game='1.20.4', model=246)
    error = feedback.failure(ValueError(f'[STATION-RECORD] {secret} {path}'))
    feedback.record(tmp_path, '2.4.2', info, 'failed', diagnostic=error, result={
        'stations': [dict(name=secret)], 'lines': [str(path)], 'error': secret,
        'tags': [secret], 'output_save': str(path), 'source_sha256': 'a' * 64})
    filename = tmp_path / 'logs' / 'feedback.json'
    assert secret not in filename.read_text('utf-8')
    rows = json.loads(filename.read_text('utf-8'))
    rows['events'][0].update(reason=secret, code=secret, at=str(path), arbitrary=secret, nodes=secret)
    filename.write_text(json.dumps(rows), encoding='utf-8')
    log = feedback.export(tmp_path, '2.4.2')
    assert 'stations=1' in log and 'lines=1' in log and 'game=1.20.4' in log
    assert secret not in log and 'a' * 64 not in log and str(tmp_path) not in log


def test_ui_events_only_accept_known_scripts_and_numeric_lines():
    event = dict(phase='runtime', event='error', script='app', error='TypeError', line='312')
    assert feedback.ui_event(dict(event, message='private')) == dict(event, action='ui')
    assert feedback.ui_event(dict(event, script='private', line='private', error='private')) == {
        'action':'ui', 'event':'error', 'phase':'runtime'}
    assert not feedback.ui_event(dict(event, event='private'))


def test_rotation_concurrency_and_corrupt_log(tmp_path, monkeypatch):
    monkeypatch.setattr(feedback, 'LIMIT', 6)
    info = {'action': 'save-health'}
    path = tmp_path / 'logs' / 'feedback.json'
    path.parent.mkdir()
    path.write_text('{"events": [', encoding='utf-8')
    with ThreadPoolExecutor(4) as pool:
        assert all(pool.map(lambda i: feedback.record(tmp_path, '2.4.2', info, 'ok', token=f'{i:08x}'), range(12)))
    rows = json.loads(path.read_text('utf-8'))['events']
    assert len({r['id'] for r in rows}) == 6
    def locked(*args):
        raise PermissionError('readonly')
    monkeypatch.setattr(feedback, 'atomic_store', locked)
    assert not feedback.record(tmp_path, '2.4.2', info, 'failed')
    assert '6 events' in feedback.export(tmp_path, '2.4.2')


def test_worker_reports_structure_without_names_or_paths(tmp_path, monkeypatch):
    monkeypatch.setattr(web, 'SAVE_DIR', tmp_path)
    monkeypatch.setattr(web, 'SETTINGS_DIR', tmp_path/'settings')
    monkeypatch.setattr(web, 'TASK_DIR', tmp_path/'jobs')
    source, output = [tmp_path / (x + '.nimbyrails5') for x in ('player-secret', 'new-save')]
    invalid = depot_network().replace(b'\x04Yard' + bytes(3), b'\x04Yard' + bytes(2) + b'\1\0', 1)
    source.write_bytes(HEADER + binary.Zstd().compress(invalid))
    manager = web.TaskManager()
    request = dict(save=str(source), output=str(output), preview=True, pairs=['0x1=sensitive-name'])
    task_id = manager.start('station-name-write', request, 1)['task_id']
    assert 'status=started' in feedback.export(web.SETTINGS_DIR, web.APP_VERSION)
    manager.task['process'].wait(timeout=30)
    status = manager.status()
    assert status['state'] == 'failed' and status['feedback_saved']
    assert 'STATION-RECORD' in status['result']['error']
    assert manager.status() == status
    log = feedback.export(web.SETTINGS_DIR, web.APP_VERSION)
    assert log.count(task_id[:8]) == 1 and 'status=started' not in log
    for field in ['status=failed', 'phase=preview', 'code=STATION-RECORD', 'found=1', 'expected=2',
                  'first=1', 'at=toolkit_', 'model=246', 'ms=']:
        assert field in log
    assert all(x not in log for x in [str(tmp_path), 'player-secret', 'sensitive-name', 'Yard'])
    assert not output.exists()


def test_feedback_api_handles_validation_and_cross_origin(tmp_path, monkeypatch):
    from urllib.error import HTTPError
    from urllib.request import Request
    monkeypatch.setattr(web, 'SETTINGS_DIR', tmp_path)
    monkeypatch.setattr(web, 'SETTINGS_FILE', tmp_path/'settings.json')
    monkeypatch.setattr(web, 'SAVE_DIR', tmp_path/'saves')
    monkeypatch.setattr(web, 'TASKS', web.TaskManager())
    server = web.make_server()
    url = f'http://127.0.0.1:{server.server_port}/api/'
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        body = json.dumps({'action':'autotrack', 'operation':'catalog', 'save':'private-file'}).encode()
        with pytest.raises(HTTPError) as exc:
            urlopen(Request(url+'task/start', data=body), timeout=5)
        assert exc.value.code == 400
        with urlopen(url+'feedback', timeout=5) as response:
            assert 'no-store' in response.headers['Cache-Control']
            log = json.load(response)['log']
            assert 'action=autotrack' in log and 'phase=request' in log and 'private-file' not in log
        with pytest.raises(HTTPError) as exc:
            urlopen(Request(url+'feedback', headers={'Origin': 'https://example.com'}), timeout=5)
        assert exc.value.code == 403
    finally:
        server.shutdown()
        server.server_close()
        thread.join()
