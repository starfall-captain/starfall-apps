#!/usr/bin/env python3
"""Starfall apps – database helper for scheduled tasks.

Same ideas as the old artifact database tools, but on Supabase:
  list   <app> <collection> [field=value]      -> one JSON object per line: {"id","data","version"}
  get    <app> <collection>/<id>               -> {"exists","id","data","version"}
  write  <app> <ops.json>                      -> applies ops in order, prints the new versions
  upload <file> [content-type]                 -> stores a file, prints its link "/_blob/<id>"
  count  <app> <collection>                    -> number of records

<app> is ml (Maintenance Log), refit (Refit Tracker) or inv (Invoice Tracker).
ops.json: a list of {"op": "set"|"update"|"merge"|"delete", "path": "<collection>/<id>", "data": {...}, "ifVersion": "<version>"}
  set    = create or replace the whole record
  update = change only the given fields of an existing record (fails if missing)
  merge  = change the given fields, creating the record if missing
  ifVersion (optional, recommended on existing records) = the version from your latest read; the op fails if the record changed since.

The key is read from the environment variable SB_KEY, or from the file named in SB_KEY_FILE
(the line starting "sb_secret_"). The key is never printed.
"""
import json, os, sys, urllib.request, urllib.parse, urllib.error, secrets, mimetypes, datetime

URL = "https://nxkemnokgqbstzhjhiss.supabase.co"
APPS = {"ml": "ml_", "refit": "refit_", "inv": "inv_"}


def key():
    k = os.environ.get("SB_KEY", "").strip()
    if not k and os.environ.get("SB_KEY_FILE"):
        for line in open(os.environ["SB_KEY_FILE"], encoding="utf-8", errors="ignore"):
            if line.strip().startswith("sb_secret_"):
                k = line.strip()
                break
    if not k:
        sys.exit("No key: set SB_KEY_FILE to the 'Starfall tasks key.txt' file.")
    return k


def call(method, path, body=None, headers=None, raw=False):
    k = key()
    h = {"apikey": k, "Authorization": "Bearer " + k, "Content-Type": "application/json"}
    h.update(headers or {})
    data = body if isinstance(body, (bytes, type(None))) else json.dumps(body).encode()
    r = urllib.request.Request(URL + path, data=data, headers=h, method=method)
    try:
        with urllib.request.urlopen(r, timeout=60) as f:
            out = f.read()
    except urllib.error.HTTPError as e:
        sys.exit(f"Supabase error {e.code}: {e.read().decode()[:300]}")
    if raw:
        return out
    return json.loads(out) if out else None


def table(app, col):
    if app not in APPS:
        sys.exit("app must be ml, refit or inv")
    return APPS[app] + col


def rows(app, col, where=None):
    out, start = [], 0
    q = "?select=id,data,updated_at&order=id"
    if where:
        f, v = where.split("=", 1)
        q += "&" + urllib.parse.quote(f"data->>{f}") + "=eq." + urllib.parse.quote(v)
    while True:
        part = call("GET", f"/rest/v1/{table(app, col)}{q}", headers={"Range": f"{start}-{start + 999}"})
        out += part
        if len(part) < 1000:
            return out
        start += 1000


def get(app, path):
    col, id_ = path.split("/", 1)
    r = call("GET", f"/rest/v1/{table(app, col)}?select=id,data,updated_at&id=eq.{urllib.parse.quote(id_)}")
    return r[0] if r else None


def put(app, col, id_, data):
    r = call("POST", f"/rest/v1/{table(app, col)}?on_conflict=id",
             [{"id": id_, "data": data, "updated_at": datetime.datetime.now(datetime.timezone.utc).isoformat()}],
             {"Prefer": "resolution=merge-duplicates,return=representation"})
    return r[0]["updated_at"]


def write(app, ops):
    res = []
    for o in ops:
        col, id_ = o["path"].split("/", 1)
        cur = get(app, o["path"])
        if o.get("ifVersion") and cur and cur["updated_at"] != o["ifVersion"]:
            sys.exit(f"STOPPED at {o['path']}: it changed since your read (version {cur['updated_at']}). Re-read and retry. Ops done so far: {json.dumps(res)}")
        if o["op"] == "delete":
            call("DELETE", f"/rest/v1/{table(app, col)}?id=eq.{urllib.parse.quote(id_)}")
            res.append({"path": o["path"], "deleted": True})
            continue
        if o["op"] == "update" and not cur:
            sys.exit(f"STOPPED at {o['path']}: record does not exist. Ops done so far: {json.dumps(res)}")
        data = o.get("data") or {}
        if o["op"] in ("update", "merge") and cur:
            data = {**cur["data"], **data}
        res.append({"path": o["path"], "version": put(app, col, id_, data)})
    return res


def upload(fn, ctype=None):
    fid = secrets.token_hex(16)
    ctype = ctype or mimetypes.guess_type(fn)[0] or "application/octet-stream"
    call("POST", f"/storage/v1/object/files/{fid}", open(fn, "rb").read(), {"Content-Type": ctype})
    return "/_blob/" + fid


if __name__ == "__main__":
    a = sys.argv[1:]
    if not a:
        sys.exit(__doc__)
    cmd = a[0]
    if cmd == "list":
        for r in rows(a[1], a[2], a[3] if len(a) > 3 else None):
            print(json.dumps({"id": r["id"], "data": r["data"], "version": r["updated_at"]}, ensure_ascii=False))
    elif cmd == "get":
        r = get(a[1], a[2])
        print(json.dumps({"exists": bool(r), "id": a[2].split("/", 1)[1], "data": r and r["data"], "version": r and r["updated_at"]}, ensure_ascii=False))
    elif cmd == "write":
        print(json.dumps(write(a[1], json.load(open(a[2]))), indent=1))
    elif cmd == "upload":
        print(upload(a[1], a[2] if len(a) > 2 else None))
    elif cmd == "count":
        print(len(rows(a[1], a[2])))
    else:
        sys.exit(__doc__)
