#!/usr/bin/env python3
"""Copy the immutable acquired snapshot, verify each file, and build a compact selection index."""
import json,hashlib,sys,math
from pathlib import Path
ROOT=Path(sys.argv[2])
OUT=Path(sys.argv[1])
OUT.mkdir(parents=True,exist_ok=True)
def fetch(path):
    return (ROOT/path).read_bytes()
raw=fetch("manifest.json")
manifest=json.loads(raw)
assert hashlib.sha256(raw).hexdigest()=="caf4601873104446f6b1e3c90b888934ada471224a960a783b935ab973700d74","Snapshot no autorizado; actualizar contrato de versión explícitamente"
osm=next(s for s in manifest["sources"] if s["source"]=="OSM / Geofabrik")
assert osm["status"]=="acquired" and osm["count"]>0 and len(osm["archive_sha256"])==64
index=[];ids=set()
def vertices(g):
    for poly in ([g["coordinates"]] if g["type"]=="Polygon" else g["coordinates"]):
        for ring in poly:
            yield from ring
for item in manifest["files"]:
    path=item["path"]
    assert not path.startswith("/") and ".." not in path and path.endswith(".geojson")
    data=fetch(path)
    assert len(data)==item["bytes"] and hashlib.sha256(data).hexdigest()==item["sha256"],path
    dest=OUT/path;dest.parent.mkdir(parents=True,exist_ok=True);dest.write_bytes(data)
    if not path.startswith("osm/"):continue
    for f in json.loads(data)["features"]:
        p=f["properties"];g=f["geometry"];key=f["id"]
        assert key not in ids;ids.add(key)
        pts=list(vertices(g));lon,lat=p["anchor"]
        # Use representative point; conservative estimate for initial domain width, validated by backend selection before use.
        ext=max(max(abs(x-lon)*111320*math.cos(math.radians(lat)),abs(y-lat)*111195) for x,y in pts)*2+180
        w=next((w for w in (1500,3000,4500) if w>=ext),None)
        reason=None
        if p.get("crosses_department") or not p.get("district_reference") or any(not(-81.4<=x<=-79.15 and -6.45<=y<=-4) for x,y in pts):reason="Fuera del ámbito local verificable"
        elif len(pts)>4000:reason="Supera 4000 vértices del contrato actual"
        elif len(json.dumps(g,separators=(",",":")).encode())>29000:reason="Supera el tamaño máximo de solicitud del motor"
        elif w is None:reason="Supera la extensión local de 4,5 km"
        elif p.get("boundary") and not p.get("place") and not p.get("landuse"):reason="Límite administrativo; usar selector territorial"
        index.append(dict(id=key,name=p["name"] or ("Área residencial" if p.get("landuse")=="residential" else "Área cartografiada")+" · "+key, named=bool(p["name"]),district=p.get("district_reference"),file=path,anchor=p["anchor"],width=w,reason=reason,place=p.get("place"),landuse=p.get("landuse"),snapshot=p.get("source_snapshot")))
assert len(index)==len(ids)==osm["count"]
(OUT/"manifest.json").write_bytes(raw)
(OUT/"index.json").write_text(json.dumps(index,ensure_ascii=False,separators=(",",":")),encoding="utf-8")
summary=dict(total=len(index),named=sum(x["named"] for x in index),local_candidates=sum(x["reason"] is None for x in index),excluded=sum(x["reason"] is not None for x in index),files=len(manifest["files"]),snapshot=osm["source_snapshot"],archive_sha256=osm["archive_sha256"],manifest_sha256=hashlib.sha256(raw).hexdigest(),source_snapshot=osm["archive"],official_candidates=[{k:s.get(k) for k in ("source","exact_department_count","status")} for s in manifest["sources"] if "COFOPRI" in s["source"]])
(OUT/"summary.json").write_text(json.dumps(summary,ensure_ascii=False),encoding="utf-8")
(OUT/"ODbL.txt").write_text("OpenStreetMap data © OpenStreetMap contributors. ODbL 1.0: https://opendatacommons.org/licenses/odbl/1-0/ . Original data archive and checksum in manifest.json. Derived polygon database in osm/ and index.json; independent administrative data in admin-*.geojson.\n",encoding="utf-8")
print("CATALOG VERIFIED "+json.dumps(summary,ensure_ascii=False),flush=True)
