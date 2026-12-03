import json,hashlib,pathlib
p=pathlib.Path(__file__).resolve().parents[1]/'public/urban-context/piura-chipe'
m=json.loads((p/'manifest.json').read_text())
assert m['release']=='2026-11-18.0'
for k,v in m['layers'].items():
    n=0; ids=set()
    for c in v['chunks']:
        b=(p/c['path']).read_bytes()
        assert len(b)==c['bytes'] and hashlib.sha256(b).hexdigest()==c['sha256'],c['path']
        f=json.loads(b)['features']; assert len(f)==c['count']
        for x in f:
            assert x['id'] not in ids and x['properties']['kind']==k
            ids.add(x['id'])
        n+=len(f)
    assert n==v['count'],k
    print('PASS urban',k,n)
