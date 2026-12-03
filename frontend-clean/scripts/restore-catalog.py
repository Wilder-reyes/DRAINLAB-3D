#!/usr/bin/env python3
import json,hashlib,sys
from pathlib import Path
from urllib.request import urlopen,Request
ROOT="https://drainlab-3d-preview-nxtiloyh3-wilderreyeshnasa-8398.vercel.app/catalog/piura/"
OUT=Path(sys.argv[1]);OUT.mkdir(parents=True,exist_ok=True)
def fetch(p):
    with urlopen(Request(ROOT+p,headers={"User-Agent":"DRAINLAB reproducible snapshot"}),timeout=25) as r:
        data=r.read(30_000_001)
        if len(data)>30_000_000:raise ValueError("Oversized catalog file")
        return data
raw=fetch("manifest.json")
assert hashlib.sha256(raw).hexdigest()=="caf4601873104446f6b1e3c90b888934ada471224a960a783b935ab973700d74"
manifest=json.loads(raw)
for f in manifest["files"]:
    p=f["path"];assert not p.startswith("/") and ".." not in p
    data=fetch(p);assert len(data)==f["bytes"] and hashlib.sha256(data).hexdigest()==f["sha256"],p
    d=OUT/p;d.parent.mkdir(parents=True,exist_ok=True);d.write_bytes(data)
(OUT/"manifest.json").write_bytes(raw)
print("RESTORED IMMUTABLE CATALOG",len(manifest["files"]),flush=True)
