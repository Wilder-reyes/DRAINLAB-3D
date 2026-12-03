"""Acquire and verify all Piura administrative polygons during image build."""
import json,hashlib
from datetime import datetime,timezone
from pathlib import Path
from shapely.geometry import shape
import requests
BASE="https://geosinpad.indeci.gob.pe/indeci/rest/services/LimitesAdministrativos/limitesAdministrativos/MapServer"
OUT=Path("/app/data/admin_piura")
OUT.mkdir(parents=True,exist_ok=True)
s=requests.Session();s.headers["User-Agent"]="DRAINLAB-3D public administrative snapshot"
def query(layer,**params):
    r=s.get(BASE+"/"+str(layer)+"/query",params=params,timeout=(10,40))
    r.raise_for_status();j=r.json()
    if j.get("error"):raise ValueError(j["error"])
    return j
manifest={"source":BASE,"acquired_utc":datetime.now(timezone.utc).isoformat(),"files":{}}
for n,l,field,name,expected in [(2,2,"UBI_DEP","NOMBDEP",1),(4,1,"UBI_PROV","NOMBPROV",8),(6,0,"UBI_DIST","NOMBDIST",65)]:
    where=f"{field} LIKE '20%'"
    count=query(l,f="json",where=where,returnCountOnly="true")["count"]
    ids=query(l,f="json",where=where,returnIdsOnly="true")["objectIds"]
    assert count==len(set(ids))==expected,(n,count,expected)
    fields=[field,"NOMBDEP"]+(["NOMBPROV"] if n>=4 else [])+(["NOMBDIST"] if n==6 else [])
    fs=query(l,f="geojson",objectIds=",".join(map(str,ids)),outFields=",".join(fields),outSR=4326,returnGeometry="true")
    assert len(fs["features"])==count and not fs.get("exceededTransferLimit")
    out=[];codes=set()
    for f in fs["features"]:
        p=f["properties"];c=str(p[field]);g=f["geometry"];q=shape(g)
        assert len(c)==n and c.startswith("20") and c not in codes and q.is_valid and not q.is_empty and q.geom_type in ("Polygon","MultiPolygon") and q.area>0
        codes.add(c);out.append({"type":"Feature","geometry":g,"properties":{"code":c,"name":p[name],"department":p["NOMBDEP"],"province":p.get("NOMBPROV"),"district":p.get("NOMBDIST")}})
    path=f"admin-{n}.geojson";data=json.dumps({"type":"FeatureCollection","features":out,"source":"INDECI GeoSINPAD · copia local verificada","source_url":BASE+"/"+str(l),"level":n},ensure_ascii=False,separators=(",",":")).encode()
    (OUT/path).write_bytes(data);manifest["files"][str(n)]={"count":count,"sha256":hashlib.sha256(data).hexdigest()}
(OUT/"manifest.json").write_text(json.dumps(manifest),encoding="utf8")
print("ADMIN SNAPSHOT VERIFIED",json.dumps(manifest),flush=True)
