import gdb
import json
import os

MAX_STEPS = 1500
output_path = os.path.join(os.environ.get('STUDY_NATIVE_TRACE_DIR', ''), 'stdout.txt')
exited = False
exit_code = None
signal = None

def on_exit(event):
    global exited, exit_code
    exited = True
    exit_code = getattr(event, 'exit_code', None)

def on_stop(event):
    global signal
    signal = getattr(event, 'stop_signal', None)

gdb.events.exited.connect(on_exit)
gdb.events.stop.connect(on_stop)
gdb.execute('set pagination off')
gdb.execute('set print elements 24')
gdb.execute('set print repeats 4')
gdb.execute('set auto-load off')

def emit(value):
    print('NATIVE_EVENT:' + json.dumps(value, ensure_ascii=True))
    gdb.flush()

def in_source(frame):
    if frame is None:
        return False
    sal = frame.find_sal()
    return sal.symtab is not None and os.path.basename(sal.symtab.filename.replace('\\', '/')) == 'main.c'

def describe(value, depth=0):
    result = {'type': str(value.type), 'value': str(value)[:1200]}
    try:
        if value.address is not None:
            result['address'] = str(value.address)
        kind = value.type.strip_typedefs()
        if depth < 2 and kind.code == gdb.TYPE_CODE_STRUCT:
            result['children'] = [named(field.name, value[field.name], depth + 1) for field in kind.fields()[:24] if field.name]
        elif depth < 2 and kind.code == gdb.TYPE_CODE_ARRAY:
            lo, hi = kind.range()
            result['children'] = [named(str(index), value[index], depth + 1) for index in range(lo, min(hi + 1, lo + 24))]
    except (gdb.error, RuntimeError):
        result['unavailable'] = True
    return result

def named(name, value, depth=0):
    result = describe(value, depth)
    result['name'] = name
    return result

def read_frame(frame):
    values = []
    seen = set()
    block = frame.block()
    while block is not None:
        for symbol in block:
            if symbol.name and symbol.name not in seen and (symbol.is_argument or symbol.is_variable):
                seen.add(symbol.name)
                try:
                    values.append(named(symbol.name, frame.read_var(symbol)))
                except (gdb.error, RuntimeError):
                    values.append({'name': symbol.name, 'value': '<unavailable>', 'unavailable': True})
            if len(values) >= 64:
                break
        if block.is_global or block.is_static or len(values) >= 64:
            break
        block = block.superblock
    return {'function': frame.name(), 'line': frame.find_sal().line, 'variables': values}

try:
    # The Windows loader may emit a SIGTRAP before the main breakpoint.
    for attempt in range(8):
        signal = None
        gdb.execute('continue', to_string=True)
        if exited or in_source(gdb.newest_frame()):
            break
        if signal and signal != 'SIGTRAP':
            raise RuntimeError('Program stopped with ' + signal)
    if exited:
        emit({'type': 'end', 'status': 'completed', 'exitCode': exit_code})
    elif not in_source(gdb.newest_frame()):
        raise RuntimeError('main breakpoint was not reached')
    else:
        for index in range(MAX_STEPS):
            frame = gdb.newest_frame()
            if not in_source(frame):
                signal = None
                gdb.execute('finish', to_string=True)
                if exited:
                    emit({'type': 'end', 'status': 'completed', 'exitCode': exit_code})
                    break
                if signal and signal != 'SIGTRAP':
                    raise RuntimeError('Program stopped with ' + signal)
                continue
            frames = []
            cursor = frame
            while cursor is not None and len(frames) < 32:
                if in_source(cursor):
                    frames.append(read_frame(cursor))
                cursor = cursor.older()
            with open(output_path, 'rb') as handle:
                output = handle.read(131072).decode('utf-8', 'replace')
            emit({'type': 'step', 'line': frame.find_sal().line, 'frames': frames, 'output': output})
            signal = None
            gdb.execute('step', to_string=True)
            if exited:
                emit({'type': 'end', 'status': 'completed', 'exitCode': exit_code})
                break
            if signal and signal != 'SIGTRAP':
                raise RuntimeError('Program stopped with ' + signal)
        else:
            emit({'type': 'end', 'status': 'step-limit'})
            gdb.execute('kill', to_string=True)
except (gdb.error, RuntimeError) as error:
    emit({'type': 'end', 'status': 'runtime-error', 'message': str(error)})
    try:
        gdb.execute('kill', to_string=True)
    except gdb.error:
        pass
