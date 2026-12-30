"""Compare save snapshots and screen scheduled depot moves, without writing."""
from pathlib import Path

import toolkit_binary as binary
import toolkit_linestyle as ls
import toolkit_savereader as sr
import toolkit_scheduleconfig as sc
from toolkit_extension import mirrored
from toolkit_workspace import read_save, fingerprint, WEEK

DAY = 86400


def timetable_snapshot(raw):
    stations = {s.id: s.name for s in sr.read_stations_from_raw(raw)}
    times = {t.id: t for t in sr.read_line_timetables(raw)}
    result = {}
    for k, line in ls.read_routes(raw).items():
        t = times.get(hex(line.schedule))
        if t and not line.depot:
            result[k] = t
    return stations, result


def stop_stats(t, i):
    stop = t.stops[i]
    start = t.stops[i-1].departure if i else t.stops[-1].departure - t.cycle_seconds
    dwell = stop.departure - stop.arrival
    pad = None if stop.minimum_dwell is None else dwell - stop.minimum_dwell
    return [stop.arrival, stop.departure, dwell, stop.arrival - start, pad]


def compare(before, after, names):
    lines, skipped = [], []
    for key in sorted(before.keys() | after.keys()):
        a, b = before.get(key), after.get(key)
        if not a or not b or a.id != b.id:
            skipped.append([key, (a or b).name, 'missing'])
            continue
        sids = [s.station_id for s in a.stops]
        if not sids or sids != [s.station_id for s in b.stops]:
            skipped.append([key, a.name, 'sequence'])
            continue
        if (a.minimum_seconds is None or b.minimum_seconds is None or
                any(stop_stats(t, i)[3] < 0 for t in (a, b) for i in range(len(sids)))):
            skipped.append([key, a.name, 'timing'])
            continue
        ends = {0, len(sids)//2} if mirrored(sids) else set()
        stops = []
        for i, sid in enumerate(sids):
            old, new = stop_stats(a, i), stop_stats(b, i)
            stops.append(dict(index=i+1, station=sid, name=names.get(sid) or sid, terminal=i in ends,
                              before=old, after=new, changed=old != new))
        lines.append(dict(id=key, name=a.name, after_name=b.name, stops=stops,
                          changed=sum(s['changed'] for s in stops), minimum_changed=a.minimum_seconds != b.minimum_seconds,
                          cycle=[a.cycle_seconds, b.cycle_seconds],
                          minimum=[a.minimum_seconds, b.minimum_seconds],
                          margin=[t.cycle_seconds-t.minimum_seconds for t in (a,b)]))
    ls.check(lines, '未找到对象编号、站序和闭环时间都可核对的线路。')
    return dict(lines=lines, skipped=skipped)


def expand(entries):
    return sorted(((day*DAY+e.time_seconds) % WEEK, i, e)
                  for i, e in enumerate(entries) for day in range(7) if e.days_mask & (1 << day))


def trip(entry, line, t):
    """Exact departure at a selected stop, once. Do not infer open-ended repeats."""
    if (not line or not t or not t.stops or t.minimum_seconds is None or entry.repeat_count != 1
            or entry.parameters[2] != sc.TIMING_DEPART_EXACT or entry.parameters[5:7] != (1, 0)
            or entry.stacked_entries or len(t.stops) != line.stop_count):
        return
    keys = {x.selector: x for x in line.selectors}
    enter, leave = entry.parameters[3:5]
    if enter == leave == 1:
        a = b = 0
    elif enter in keys and leave in keys:
        a, b = keys[enter].route_index, keys[leave].route_index
        if any(not 0 <= i < len(t.stops) or t.stops[i].station_id != keys[v].station_id
               for v, i in ((enter, a), (leave, b))):
            return
    else:
        return
    duration = t.stops[b].arrival - t.stops[a].departure + (t.cycle_seconds if b <= a else 0)
    if duration > 0:
        return t.stops[b].station_id, duration


def wait_report(raw, threshold, allowance):
    groups = sc.read_operating_groups(raw)
    lines = {l.line_id: l for l in sc.read_operating_lines(raw, groups)}
    times = {t.id:t for t in sr.read_line_timetables(raw)}
    active = {a.schedule_id for a in sr.read_schedule_assignments(raw) if a.train_ids}
    depots = {k for k, x in ls.read_routes(raw).items() if x.depot and k in lines and lines[k].stop_count == 1}
    names = {s.id:s.name for s in sr.read_stations_from_raw(raw)}
    warnings, checked, skipped, deadlines = [], 0, 0, 0
    for group in groups:
        if group.schedule_id not in active:
            continue
        seq = expand(group.entries)
        for i, (when, _, entry) in enumerate(seq):
            if entry.line_id not in depots:
                continue
            if entry.parameters[2] == sc.TIMING_ARRIVE_BY:
                deadlines += 1
                continue
            prev, _, last = seq[i-1]
            following = seq[(i+1) % len(seq)][0]
            line = lines.get(last.line_id)
            leg = trip(last, line, times.get(line.route_schedule_id)) if line else None
            if (not leg or group.readonly_reason or entry.stacked_entries or entry.repeat_count != 1
                    or entry.offset_group_index is None or entry.parameters[5:7] != (1, 0)
                    or entry.parameters[2] != sc.TIMING_DEPART_EXACT
                    or not last.continue_into_next or entry.offset_group_index != last.offset_group_index
                    or (when-prev) % WEEK == 0 or (following-when) % WEEK == 0):
                skipped += 1
                continue
            checked += 1
            station, duration = leg
            arrival = when - (when-prev) % WEEK + duration
            gap = when-arrival
            if gap < threshold:
                continue
            # Keep weekdays coupled to timestamps when the previous trip falls
            # on Sunday and the depot movement is scheduled for Monday.
            proposed = arrival + allowance
            warnings.append(dict(schedule=group.schedule_name, group=group.group_name, station_id=station,
                                 key=group.selection_key, order=entry.order_id,
                                 station=names.get(station) or station, line=last.line_name,
                                 depot=entry.line_name, arrival=arrival % WEEK, current=when,
                                 suggested=proposed % WEEK if proposed < when else None, gap=gap))
    return dict(warnings=sorted(warnings, key=lambda x: -x['gap']), checked=checked, skipped=skipped,
                deadlines=deadlines, threshold=threshold, allowance=allowance)


def snapshot(path):
    mark, header, raw, _ = read_save(path)
    ls.check(header[:12] in binary.MODERN_SAVE_PREFIXES and binary.require_verified_save(header)['safe_to_write'],
             '运营核对目前支持 1.20.4 / 1.20.5 存档。')
    return mark, raw


def dispatch(path, req):
    ls.check(not req.get('apply'), '运营核对只读取存档。')
    mark, raw = snapshot(path)
    mode = req.get('mode')
    if mode == 'compare':
        target = Path(req['second_save'])
        ls.check(target.resolve() != path.resolve(), '请选择另一份游戏另存档。')
        _, before = timetable_snapshot(raw)
        del raw
        mark2, other = snapshot(target)
        names, after = timetable_snapshot(other)
        result = compare(before, after, names)
        ls.check(fingerprint(target) == mark2, '文件已改变，请重新检查')
        result.update(second_fingerprint=mark2, second_name=target.name)
    elif mode == 'wait':
        threshold, allowance = req.get('threshold', 60), req.get('allowance', 15)
        ls.check(all(type(x) is int for x in (threshold, allowance)) and
                 1 <= threshold <= 1440 and 1 <= allowance <= 240, '请核对等待阈值和回库余量。')
        result = wait_report(raw, threshold*60, allowance*60)
    elif mode == 'yards':
        routes = ls.read_routes(raw)
        result = dict(yards=[[k,x.name] for k,x in routes.items() if x.depot])
    elif mode == 'paths':
        from toolkit_yard import inspect
        ls.check(req.get('source_fingerprint') == mark, '存档已变化，请重新读取后再写入')
        result = inspect(raw, req.get('yard'))
    else:
        raise ValueError('请选择核对方式。')
    ls.check(fingerprint(path) == mark, '文件已改变，请重新检查')
    return dict(mode=mode, source_fingerprint=mark, source_name=path.name, **result)
