#!/usr/bin/env python3
"""Offline snapshot of source polygons for Piura; fail closed, no fabricated footprints."""
import json, hashlib, os, sys, time
from datetime import datetime,timezone
from pathlib import Path
import requests
from shapely.geometry import shape,mapping,box
from shapely import wkb
from shapely.strtree import STRtree
from shapely.validation import explain_validity
import osmium

OUT=Path(sys.argv[1] if len(sys.argv)>1 else "public/catalog/piura")
OUT.mkdir(parents=True,exist_ok=True)
BASE="https://geosinpad.indeci.gob.pe/indeci/rest/services/LimitesAdministrativos/limitesAdministrativos/MapServer"
PBF="https://download.geofabrik.de/south-america/peru-261124.osm.pbf"
S=requests.Session()
S.headers["User-Agent"]="DRAINLAB-3D research catalog (public cartography; github.com/Wilder-reyes/DRAINLAB-3D)"
def get(url,params=None,timeout=45):
    last=None
    for i in range(3):
        try:
            r=S.get(url,params=params,timeout=(10,timeout));r.raise_for_status()
            j=r.json()
            if "error" in j:raise RuntimeError(str(j["error"])[:400])
            return j
        except (requests.RequestException,ValueError,RuntimeError) as e:
            last=e;time.sleep(1+i)
    raise RuntimeError(str(last))
def dump(path,data):
    raw=json.dumps(data,ensure_ascii=False,separators=(",",":"),allow_nan=False).encode()
    p=OUT/path;p.parent.mkdir(parents=True,exist_ok=True);p.write_bytes(raw)
    return {"path":path,"bytes":len(raw),"sha256":hashlib.sha256(raw).hexdigest()}
def collection(features,source,**meta):
    return {"type":"FeatureCollection","source":source,**meta,"features":features}
def poly(g):
    if not g or g.get("type") not in ("Polygon","MultiPolygon"):return None
    q=shape(g)
    if q.is_empty or not q.is_valid or q.area<=0:return None
    return q
def arcgis(url,where,fields):
    meta=get(url,{"f":"json"})
    if meta.get("geometryType")!="esriGeometryPolygon":raise ValueError("not polygon layer")
    count=get(url+"/query",{"f":"json","where":where,"returnCountOnly":"true"})["count"]
    ids=get(url+"/query",{"f":"json","where":where,"returnIdsOnly":"true"}).get("objectIds") or []
    if len(ids)!=count or len(set(ids))!=count:raise ValueError("IDs/count mismatch")
    features=[];oid=meta.get("objectIdField") or meta.get("objectIdFieldName") or next(f["name"] for f in meta["fields"] if f["type"]=="esriFieldTypeOID")
    fields=list(dict.fromkeys([oid,*fields]))
    for i in range(0,len(ids),min(200,meta.get("maxRecordCount",1000))):
        step=min(200,meta.get("maxRecordCount",1000));batch=ids[i:i+step]
        j=get(url+"/query",{"f":"geojson","objectIds":",".join(map(str,batch)),"outFields":",".join(fields),"outSR":4326,"returnGeometry":"true"})
        fs=j.get("features",[])
        if j.get("exceededTransferLimit") or len(fs)!=len(batch):raise ValueError("incomplete page")
        features.extend(fs)
    if len(features)!=count or len({f["properties"][oid] for f in features})!=count:raise ValueError("feature count mismatch")
    return features,meta
manifest={"acquired_utc":datetime.now(timezone.utc).isoformat(),"scope":"Piura (UBIGEO 20)","sources":[],"files":[]}
admin={};district_shapes=[];district_codes=[]
for level,layer,code,name in [(2,2,"UBI_DEP","NOMBDEP"),(4,1,"UBI_PROV","NOMBPROV"),(6,0,"UBI_DIST","NOMBDIST")]:
    fields=[code,"NOMBDEP"]+(["NOMBPROV"] if level>=4 else [])+(["NOMBDIST"] if level==6 else [])
    fs,meta=arcgis(f"{BASE}/{layer}",f"{code} LIKE '20%'",fields)
    clean=[];seen=set()
    for f in fs:
        p=f["properties"];c=str(p[code]).strip();g=f["geometry"]
        if len(c)!=level or not c.startswith("20") or c in seen or poly(g) is None:raise ValueError("invalid administrative polygon "+c)
        seen.add(c);clean.append({"type":"Feature","geometry":g,"properties":{"code":c,"name":p[name],"department":p["NOMBDEP"],"province":p.get("NOMBPROV"),"district":p.get("NOMBDIST")}})
        if level==6:district_shapes.append(shape(g));district_codes.append(c)
    admin[level]=clean
    manifest["files"].append(dump(f"admin-{level}.geojson",collection(clean,"INDECI GeoSINPAD · límites referenciales",source_url=f"{BASE}/{layer}",level=level)))
    manifest["sources"].append({"source":"INDECI","layer":level,"count":len(clean),"status":"acquired","source_url":f"{BASE}/{layer}","copyright":meta.get("copyrightText","")})
    print("ADMIN",level,len(clean),flush=True)
if len(admin[2])!=1 or any(f["properties"]["code"][:4] not in {p["properties"]["code"] for p in admin[4]} for f in admin[6]):raise ValueError("administrative hierarchy inconsistent")
dept=shape(admin[2][0]["geometry"]);tree=STRtree(district_shapes)
# Public official services: check actual count and metadata; no redistribution until terms are confirmed.
checks=[("MINSA GeoRIS","https://geominsa.minsa.gob.pe/geominsaserver/rest/services/WMS_PUBLIC/SRV_GeoRIS_MZ/MapServer/0","UBIGEO LIKE '20%'"),
("COFOPRI pueblos / SERFOR","https://geo.serfor.gob.pe/geoservicios/rest/services/Integracion/Int_IDE_COFOPRI/MapServer/1",None),
("COFOPRI manzanas / SERFOR","https://geo.serfor.gob.pe/geoservicios/rest/services/Integracion/Int_IDE_COFOPRI/MapServer/3",None)]
for label,url,where in checks:
    try:
        m=get(url,{"f":"json"});p={"f":"json","returnCountOnly":"true","where":where or "1=1"}
        if where is None:
            p.update({"geometry":",".join(map(str,dept.bounds)),"geometryType":"esriGeometryEnvelope","inSR":4326,"spatialRel":"esriSpatialRelIntersects"})
        n=get(url+"/query",p)["count"]
        exact=None
        if where is None:
            depfield=next((f for f in m.get("fields",[]) if f["name"].upper()=="ID_DPTO"),None)
            if depfield:
                v="\u002720\u0027" if depfield["type"]=="esriFieldTypeString" else "20"
                exact=get(url+"/query",{"f":"json","returnCountOnly":"true","where":depfield["name"]+"="+v})["count"]
        manifest["sources"].append({"source":label,"source_url":url,"count":n,"exact_department_count":exact,"count_scope":"UBIGEO Piura" if where else "envelope candidates, may extend outside Piura","status":"metadata_and_count_only","geometry_type":m.get("geometryType"),"copyright":m.get("copyrightText",""),"fields":[f["name"] for f in m.get("fields",[])],"reason":"Reuse terms not confirmed; raw third-party polygons not republished."})
        print("SOURCE",label,n,flush=True)
    except Exception as e:
        manifest["sources"].append({"source":label,"source_url":url,"status":"unavailable","reason":str(e)[:300]});print("SOURCE unavailable",label,str(e)[:150],flush=True)
# Separate ODbL database, exact archive, verify publisher checksum.
try:
    for candidate in [PBF,"https://download.geofabrik.de/south-america/peru-latest.osm.pbf","https://download.geofabrik.de/south-america/peru/peru-latest.osm.pbf"]:
        checksum=S.get(candidate+".md5",timeout=25)
        if checksum.ok and len(checksum.text.split()[0])==32:
            PBF=candidate;break
    checksum.raise_for_status();expected=checksum.text.split()[0].lower()
    if len(expected)!=32:raise ValueError("invalid MD5")
    p=Path("/tmp/drainlab-peru-261124.osm.pbf");md5=hashlib.md5();sha=hashlib.sha256();n=0
    with S.get(PBF,stream=True,timeout=(10,60)) as response:
        response.raise_for_status()
        with p.open("wb") as fd:
            for chunk in response.iter_content(1024*1024):
                n+=len(chunk)
                if n>400_000_000:raise ValueError("archive exceeds safety cap")
                md5.update(chunk);sha.update(chunk);fd.write(chunk)
    if md5.hexdigest()!=expected:raise ValueError("MD5 mismatch")
    with osmium.io.Reader(str(p)) as reader:
        snapshot=reader.header().get("osmosis_replication_timestamp") or None
    print("OSM archive verified",n,sha.hexdigest(),snapshot,flush=True)
    class Areas(osmium.SimpleHandler):
        def __init__(self):
            super().__init__();self.factory=osmium.geom.WKBFactory();self.records={};self.invalid=0;self.cross=0
        def area(self,a):
            t=dict(a.tags);place=t.get("place","");land=t.get("landuse","");boundary=t.get("boundary","")
            if boundary=="administrative" and t.get("admin_level") in {"2","3"}:return
            if place not in {"city","town","village","hamlet","suburb","neighbourhood","quarter","locality","isolated_dwelling"} and land not in {"residential","allotments"} and boundary not in {"administrative","political"}:return
            try:
                g=wkb.loads(bytes.fromhex(self.factory.create_multipolygon(a)))
                if not g.intersects(dept):return
                if not g.is_valid or g.is_empty or g.area<=0:self.invalid+=1;return
                # Preserve source geometry (do not turn a node into a polygon).
                pt=g.representative_point()
                hits=[int(i) for i in tree.query(pt,predicate="intersects")]
                district=district_codes[hits[0]] if len(hits)==1 else None
                if not dept.covers(g):self.cross+=1
                k=("way" if a.from_way() else "relation")+"/"+str(a.orig_id())
                self.records[k]={"type":"Feature","id":k,"geometry":mapping(g),"properties":{"name":t.get("name:es") or t.get("name"),"place":place or None,"landuse":land or None,"boundary":boundary or None,"admin_level":t.get("admin_level"),"district_reference":district,"anchor":[pt.x,pt.y],"crosses_department":not dept.covers(g),"source":"© OpenStreetMap contributors","source_snapshot":snapshot,"license":"ODbL-1.0"}}
            except Exception:self.invalid+=1
    handler=Areas();handler.apply_file(str(p),locations=True,idx="flex_mem")
    records=list(handler.records.values());groups={}
    for f in records:groups.setdefault(f["properties"]["district_reference"] or "unassigned",[]).append(f)
    license_url="https://www.openstreetmap.org/copyright"
    for key,features in sorted(groups.items()):
        manifest["files"].append(dump(f"osm/{key}.geojson",collection(features,"© OpenStreetMap contributors",license="ODbL-1.0",license_url=license_url,archive=PBF)))
    manifest["sources"].append({"source":"OSM / Geofabrik","status":"acquired","archive":PBF,"source_snapshot":snapshot,"archive_bytes":n,"archive_md5":expected,"archive_sha256":sha.hexdigest(),"count":len(records),"named":sum(bool(f["properties"]["name"]) for f in records),"invalid_or_unreadable_candidates":handler.invalid,"cross_department":handler.cross,"license":"ODbL-1.0","license_url":license_url,"selection":"Closed polygon features with settlement place, residential/allotments landuse, or administrative/political boundary; intersect department. Not all OSM feature categories."})
    print("OSM_POLYGONS",len(records),"NAMED",sum(bool(f["properties"]["name"]) for f in records),flush=True)
    p.unlink(missing_ok=True)
except Exception as e:
    manifest["sources"].append({"source":"OSM / Geofabrik","status":"failed","archive":PBF,"reason":str(e)[:500]});print("OSM FAILED",str(e)[:300],flush=True)
dump("manifest.json",manifest)
print("CATALOG_MANIFEST",json.dumps({k:v for k,v in manifest.items() if k!="files"},ensure_ascii=False),flush=True)
