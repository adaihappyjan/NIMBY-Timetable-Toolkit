"""Passenger departures from the game's weekly timetable export."""
from collections import Counter, defaultdict
from pathlib import Path

DAY = 86400


def report(objects, request):
    stations = {v['id']: v['name'] for v in objects if v.get('class') == 'Station'}
    lines = {v['id']: v['stops'] for v in objects if v.get('class') == 'Line'}
    schedules = [x for x in objects if x.get('class') == 'Schedule' and x.get('trains')]
    if not stations or not lines or not schedules:
        raise ValueError('请选择游戏导出的时刻表 JSON，需包含车站、线路及已配车的排班。')
    sid = request.get('station')
    if not sid:
        return dict(stations=sorted(stations.items(), key=lambda x: x[1].casefold()))
    if sid not in stations:
        raise ValueError('导出中找不到所选车站。')
    start = int(request.get('day_start', 4))
    if not 0 <= start <= 23:
        raise ValueError('运营日起点应为 0–23 时。')
    origin = start*3600
    choices = {}
    directions = Counter()
    events = [[] for _ in range(7)]
    excluded = Counter()
    offsets = set()
    for schedule in schedules:
        key = schedule['id']
        assigned = {i for ids in schedule['trains'].values() for i in ids}
        tz = int(schedule['tz_delta_s'])
        active = not request.get('schedule') or request['schedule'] == key
        for shift in schedule['shifts']:
            if shift['id'] not in assigned:
                continue
            assigned.remove(shift['id'])
            for run in shift['runs']:
                stops = lines.get(run.get('line_id'), [])
                n = len(stops)
                times = run['arrival_departure']
                i, j = run['enter_stop_idx'], run['exit_stop_idx']
                if n < 2 or len(times) <= 2 or i == j:
                    excluded['single'] += 1
                    continue
                size = (j-i) % n + 1
                if not (0 <= i < n and 0 <= j < n and len(times) == 2*size):
                    excluded['invalid'] += 1
                    continue
                for k in range(size):
                    index = (i+k) % n
                    if stops[index]['station_id'] != sid:
                        continue
                    # The last record of a complete loop runs back to stop 0.
                    # A truncated fragment has no inferred departure at its exit.
                    if k == size-1 and not (size == n and i == 0 and stops[0].get('leg_distance', 0) > 0):
                        continue
                    dest = stops[(index+1) % n]['station_id']
                    if dest == sid or dest not in stations:
                        continue
                    choices[key] = dict(name=schedule['name'], offset=tz)
                    if not active:
                        continue
                    directions[dest] += 1
                    if request.get('direction') and request['direction'] != dest:
                        continue
                    offsets.add(tz)
                    clock = int(times[k*2+1]) + (0 if request.get('utc') else tz)
                    day, seconds = divmod(clock-origin, DAY)
                    events[day % 7].append(seconds+origin)
    days = []
    for row in events:
        row.sort()
        hours = defaultdict(list)
        prev = None
        for value in row:
            gaps = hours[value//3600]
            if prev is not None:
                gaps.append(value-prev)
            prev = value
        counts = Counter(x//3600 for x in row)
        days.append(dict(count=len(row), first=row[0] if row else None, last=row[-1] if row else None,
                         hours=[dict(hour=h, count=counts[h], minimum=min(gaps, default=None),
                                     maximum=max(gaps, default=None),
                                     average=round(sum(gaps)/len(gaps)) if gaps else None)
                                for h, gaps in hours.items()]))
    return dict(days=days, total=sum(map(len, events)), schedules=choices, offsets=sorted(offsets),
                directions={k: dict(name=stations[k], count=n) for k, n in directions.most_common()},
                excluded=dict(excluded))


def dispatch(request):
    from toolkit_backend import load_objects
    from toolkit_workspace import fingerprint
    path = Path(request['export'])
    mark = fingerprint(path)
    if request.get('station') and mark != request.get('export_fingerprint'):
        raise ValueError('文件已改变，请重新检查')
    result = report(load_objects(path), request)
    if fingerprint(path) != mark:
        raise ValueError('文件已改变，请重新检查')
    return dict(result, export_fingerprint=mark)
