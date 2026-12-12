# Never overwrite Steve's work. art/.placeholders.json maps 'path/under/art' -> sha1 of the bytes a generator wrote
# (shared with tools/art/pix.js). A file may be (re)written only when it is missing or still byte-identical to what a
# generator last wrote; anything else was changed by hand and is kept.
# Writes to the record are merged under a lock file, so several generators (Node and Blender) can run at once.
import hashlib
import json
import os
import time

ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
ART = os.environ.get('SD_ART') or os.path.join(ROOT, 'art')  # SD_ART: another art folder (tests)
RECORD = os.path.join(ART, '.placeholders.json')
LOCK = RECORD + '.lock'


def sha1(data):
    return hashlib.sha1(data).hexdigest()


def file_sha1(path):
    with open(path, 'rb') as f:
        return sha1(f.read())


def rel(path):
    return os.path.relpath(os.path.abspath(path), ART).replace('\\', '/')


def load():
    try:
        with open(RECORD, 'r', encoding='utf-8') as f:
            return json.load(f)
    except (OSError, ValueError):
        return {}


class _Lock:
    def __enter__(self):
        t0 = time.time()
        while True:
            try:
                self.fd = os.open(LOCK, os.O_CREAT | os.O_EXCL | os.O_WRONLY)
                return self
            except FileExistsError:
                if time.time() - t0 > 30:  # a crashed writer left it behind
                    try:
                        os.unlink(LOCK)
                    except OSError:
                        pass
                    t0 = time.time()
                time.sleep(0.05)

    def __exit__(self, *a):
        os.close(self.fd)
        try:
            os.unlink(LOCK)
        except OSError:
            pass


def _dump(rec):
    return json.dumps(rec, separators=(',', ':'), sort_keys=True).replace(',"', ',\n"') + '\n'


def update(changes):
    """changes: {rel: sha1 or None (forget)}; merged into the record on disk under the lock."""
    if not changes:
        return
    with _Lock():
        rec = load()
        for k, v in changes.items():
            if v is None:
                rec.pop(k, None)
            else:
                rec[k] = v
        tmp = RECORD + '.tmp%d' % os.getpid()
        with open(tmp, 'w', encoding='utf-8', newline='\n') as f:
            f.write(_dump(rec))
        os.replace(tmp, RECORD)


def is_hand_made(path, record=None):
    """True when the file exists and is not what a generator last wrote (Steve changed or drew it)."""
    if not os.path.exists(path):
        return False
    record = load() if record is None else record
    return record.get(rel(path)) != file_sha1(path)


class Writer:
    """Collects protected writes and commits the record once: w = Writer(); w.write(path, bytes); w.commit()."""

    def __init__(self, record=True):
        self.rec = load()
        self.record = record  # False: write freely (e.g. renders to a temp folder), no bookkeeping
        self.changes = {}
        self.stats = {'wrote': 0, 'same': 0, 'kept': 0, 'removed': 0}
        self.written = set()

    def can_write(self, path):
        return not self.record or not is_hand_made(path, self.rec)

    def write(self, path, data):
        """Write bytes unless the file is hand-made. Returns True if the file now holds `data`."""
        r = rel(path) if self.record else path
        self.written.add(r)
        h = sha1(data)
        if os.path.exists(path):
            cur = file_sha1(path)
            if cur == h:
                if self.record:
                    self.changes[r] = h
                self.stats['same'] += 1
                return True
            if self.record and self.rec.get(r) != cur:
                self.stats['kept'] += 1
                return False
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, 'wb') as f:
            f.write(data)
        if self.record:
            self.changes[r] = h
        self.stats['wrote'] += 1
        return True

    def adopt(self, path):
        """Record a file a tool (e.g. Blender's save) just wrote as generated."""
        if self.record:
            self.changes[rel(path)] = file_sha1(path)
            self.written.add(rel(path))

    def remove_stale(self, prefix, keep=None):
        """Delete generated files under art/<prefix> that this run did not produce (only if untouched)."""
        if not self.record:
            return
        for r, h in list(self.rec.items()):
            if not r.startswith(prefix) or r in self.written or (keep and keep(r)):
                continue
            p = os.path.join(ART, r)
            if os.path.exists(p) and file_sha1(p) == h:
                os.unlink(p)
                self.stats['removed'] += 1
            if not os.path.exists(p):
                self.changes[r] = None

    def commit(self):
        if self.record:
            update(self.changes)
            self.rec = load()
        self.changes = {}
        return self.stats
