"""Install the same immutable administrative snapshot used by the frontend."""
import json,hashlib,shutil
from pathlib import Path
from shapely.geometry import shape
SRC=Path('/tmp/admin-source');DEST=Path('/app/data/admin_piura');DEST.mkdir(parents=True,exist_ok=True)
raw=(SRC/'manifest.json').read_bytes()
assert hashlib.sha256(raw).hexdigest()=='caf4601873104446f6b1e3c90b888934ada471224a960a783b935ab973700d74'
source=json.loads(raw);by_path={f['path']:f for f in source['files']};manifest={'source':'INDECI GeoSINPAD · copia persistente del repositorio','acquired_utc':source['acquired_utc'],'files':{}}
for n,count in [(2,1),(4,8),(6,65)]:
    path=f'admin-{n}.geojson';data=(SRC/path).read_bytes();item=by_path[path]
    assert len(data)==item['bytes'] and hashlib.sha256(data).hexdigest()==item['sha256']
    doc=json.loads(data);assert len(doc['features'])==count and len({f['properties']['code'] for f in doc['features']})==count
    for f in doc['features']:
        q=shape(f['geometry']);assert q.is_valid and not q.is_empty and q.area>0
    (DEST/path).write_bytes(data);manifest['files'][str(n)]={'count':count,'sha256':item['sha256']}
(DEST/'manifest.json').write_text(json.dumps(manifest),encoding='utf8')
print('PASS BACKEND PINNED ADMIN SNAPSHOT',json.dumps(manifest),flush=True)
