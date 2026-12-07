# D131: ο ΑΔΜΗΕ (από 3–4/12/2026) απορρίπτει αιτήματα που φεύγουν «κολλητά»· επαναλήψεις σε 429/5xx, παύση μεταξύ αιτημάτων, κωδικός στο log,
# και «χωρίς δεδομένα» της ENTSO-E σε μικρό χειροκίνητο παράθυρο χωρίς κόκκινο σφάλμα.
import sys, os, io, contextlib, json, tempfile
from datetime import date
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(HERE); sys.path.insert(0, os.path.join(ROOT, 'scripts'))
import update_hydro as U
import fetch_entsoe_reservoir as F
PASS = FAIL = 0
def check(n, c, e=""):
    global PASS, FAIL
    if c: PASS += 1; print("  PASS", n)
    else: FAIL += 1; print("  FAIL", n, e)
def cap(fn, *a, **k):
    b = io.StringIO()
    with contextlib.redirect_stdout(b): r = fn(*a, **k)
    return r, b.getvalue()
class R:
    def __init__(s, status=200, headers=None, js=None, content=b""):
        s.status_code = status; s.headers = headers or {}; s._js = js; s.content = content; s.text = ""
    def json(s):
        if s._js is None: raise ValueError
        return s._js
sleeps = []
U.time.sleep = lambda s: sleeps.append(round(s, 2))
def fake(seq):
    it = iter(seq); calls = []
    def g(url, params=None, timeout=None, allow_redirects=True):
        calls.append(url); return next(it)
    return g, calls

print("TEST 1: retries on 429 and 5xx, not on 4xx")
U._last_admie[0] = 0; sleeps.clear()
g, calls = fake([R(429), R(200)]); U.session.get = g
r, lg = cap(U.http_get, U.API_FILES, params={}, what="ADMIE X")
check("429 then 200: returns the 200 after one wait of 3 s, and logs « HTTP 429 … αναμονή 3 s »", r.status_code == 200 and len(calls) == 2 and 3 in sleeps and "HTTP 429, προσπάθεια 1/4, αναμονή 3 s" in lg, (sleeps, lg))
sleeps.clear(); g, calls = fake([R(429, {"Retry-After": "5"}), R(200)]); U.session.get = g
r, lg = cap(U.http_get, U.API_FILES, what="ADMIE X")
check("Retry-After: 5 is respected", r.status_code == 200 and 5 in sleeps, sleeps)
sleeps.clear(); g, calls = fake([R(429, {"Retry-After": "120"}), R(200)]); U.session.get = g
r, lg = cap(U.http_get, U.API_FILES, what="ADMIE X")
check("…but capped at 30 s", 30 in sleeps and 120 not in sleeps, sleeps)
sleeps.clear(); g, calls = fake([R(429)] * 4); U.session.get = g
r, lg = cap(U.http_get, U.API_FILES, what="ADMIE X")
check("four 429 in a row: gives up after 4 tries with waits 3, 6, 10 s and returns the 429", r.status_code == 429 and len(calls) == 4 and [s for s in sleeps if s >= 3] == [3, 6, 10], sleeps)
sleeps.clear(); g, calls = fake([R(503), R(502), R(200)]); U.session.get = g
r, lg = cap(U.http_get, U.API_FILES, what="ADMIE X")
check("5xx are retried as before (503, 502, then 200)", r.status_code == 200 and len(calls) == 3)
sleeps.clear(); g, calls = fake([R(404), R(200)]); U.session.get = g
r, lg = cap(U.http_get, U.API_FILES, what="ADMIE X")
check("404 is not retried (a missing file is an answer)", r.status_code == 404 and len(calls) == 1)
def boom(url, params=None, timeout=None, allow_redirects=True):
    raise U.requests.ConnectionError("x")
sleeps.clear(); U.session.get = boom
r, lg = cap(U.http_get, U.API_FILES, what="ADMIE X")
check("network errors: 4 tries, waits 3, 6, 10 s, then None", r is None and [s for s in sleeps if s >= 3] == [3, 6, 10] and lg.count("ConnectionError") == 4, (sleeps, lg))

print("TEST 2: pause between ADMIE requests")
sleeps.clear(); U._last_admie[0] = 0; g, calls = fake([R(200), R(200)]); U.session.get = g
cap(U.http_get, U.API_FILES, what="a"); cap(U.http_get, U.API_FILES, what="b")
check("two ADMIE requests back to back: the second waits about ADMIE_PAUSE (1 s)", U.ADMIE_PAUSE == 1.0 and any(0.9 <= s <= 1.0 for s in sleeps), sleeps)
sleeps.clear(); g, calls = fake([R(200), R(200)]); U.session.get = g
cap(U.http_get, "https://web-api.tp.entsoe.eu/api", what="e"); cap(U.http_get, "https://web-api.tp.entsoe.eu/api", what="e")
check("no pause for other sites (ENTSO-E)", sleeps == [], sleeps)

print("TEST 3: the log names the HTTP code")
sleeps.clear(); g, calls = fake([R(403)]); U.session.get = g
c, lg = cap(U.fetch_admie_file, U.CAT_SCADA, date(2026, 12, 5))
check("« το API δεν απάντησε σωστά (HTTP 403) »", c is None and "το API δεν απάντησε σωστά (HTTP 403)" in lg, lg)
def none(*a, **k): raise U.requests.Timeout("t")
U.session.get = none
c, lg = cap(U.fetch_admie_file, U.CAT_ISP, date(2026, 12, 5))
check("« … (χωρίς απάντηση) » when nothing came back", c is None and "το API δεν απάντησε σωστά (χωρίς απάντηση)" in lg, lg[-200:])
sleeps.clear(); g, calls = fake([R(429), R(200, js=[{"file_path": "/x/20261205_SystemRealizationSCADA_01.xlsx", "file_fromdate": "05.12.2026", "file_todate": "05.12.2026"}]), R(200, content=b"abc")]); U.session.get = g
c, lg = cap(U.fetch_admie_file, U.CAT_SCADA, date(2026, 12, 5))
check("end to end: a 429 on the list, then the file is fetched", c == b"abc" and "HTTP 429" in lg and "+ SystemRealizationSCADA: 3 bytes" in lg, lg)

print("TEST 4: ENTSO-E « no data » in a short manual window is not an error")
tmp = tempfile.mkdtemp(); F.OUT = os.path.join(tmp, "e.json"); json.dump({"Weeks": []}, open(F.OUT, "w"))
F.TOKEN = "t"; os.environ["START_DATE"] = "2026-12-01"; os.environ["END_DATE"] = "2026-12-01"
def nodata(s, e): F.NO_DATA[0] = True; return None
F.fetch = nodata; sys.argv = ["x"]
rc, lg = cap(F.main)
check("one-day window, « no data » -> exit 0 with an explanation", rc == 0 and "δεν είναι σφάλμα" in lg, lg)
os.environ["START_DATE"] = "2026-10-01"; os.environ["END_DATE"] = "2026-12-01"
rc, lg = cap(F.main)
check("a long window with « no data » is still an error (exit 1)", rc == 1)
def httperr(s, e): F.NO_DATA[0] = False; return None
F.fetch = httperr; os.environ["START_DATE"] = "2026-12-01"; os.environ["END_DATE"] = "2026-12-01"
rc, lg = cap(F.main)
check("a real failure (not « no data ») in a short window is still an error", rc == 1)
for k in ("START_DATE", "END_DATE"): os.environ.pop(k, None)

print(f"\n{PASS} passed, {FAIL} failed")
sys.exit(1 if FAIL else 0)
