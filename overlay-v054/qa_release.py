"""Build gate: physical results, geospatial consistency, request guard and numerical regressions."""
import asyncio,json,base64
from starlette.responses import JSONResponse
from fastapi import HTTPException
from request_guard import RequestGuard
from metro_api import domain,calculate,historical,terrain_tile,Scenario
from regional_api import scenario as local,Request as LocalRequest
import numpy as np

async def echo(scope,receive,send):
    m=await receive()
    await JSONResponse({'size':len(m['body'])})(scope,receive,send)

async def exercise(guard,headers,chunks,path='/api/v6/metro/scenario'):
    sent=[];it=iter(chunks)
    async def receive():
        try:
            chunk,more=next(it)
            return {'type':'http.request','body':chunk,'more_body':more}
        except StopIteration:return {'type':'http.disconnect'}
    async def send(m):sent.append(m)
    await guard({'type':'http','method':'POST','headers':headers,'path':path},receive,send)
    return next(m['status'] for m in sent if m['type']=='http.response.start')

async def guards():
    g=RequestGuard(echo,max_bytes=8)
    assert await exercise(g,[],[(b'1234',True),(b'5678',False)])==200
    assert await exercise(g,[],[(b'1234',True),(b'56789',False)])==413
    assert await exercise(g,[(b'content-length',b'bad')],[])==400
    assert await exercise(g,[(b'content-length',b'9')],[])==413
    assert await exercise(g,[(b'content-length',b'2'),(b'content-length',b'2')],[])==400
    assert await exercise(g,[(b'content-length',b'3')],[(b'12',False)])==400
    g.gate.acquire()
    try:assert await exercise(g,[],[(b'12',False)])==429
    finally:g.gate.release()
    assert await exercise(g,[],[(b'12',False)])==200
asyncio.run(guards())
print('PASS 8 request-guard checks',flush=True)
z,t,m=domain()
assert z.shape==(173,185) and m['original_area_km2']<m['area_km2']
dry=calculate(0.,1)
assert len(dry['frames'])==5 and dry['metrics'][-1]['maximum_m']==0
assert calculate(0.,1) is dry
wet=calculate(82.,1)
assert wet['mass_relative_error']<1e-6 and wet['metrics'][-1]['wet_km2']>0
assert len(base64.b64decode(wet['frames'][-1]))==z.size*2
for e in ('2017','2023','2026'):
    h=historical(e)
    assert len(h['frames'])==1 and len(base64.b64decode(h['observed']))==z.size
try:terrain_tile(13,0,0)
except HTTPException as e:assert e.status_code==404
else:raise AssertionError('Out-of-domain terrain accepted')
assert terrain_tile(13,2261,4214).startswith(b'\x89PNG')
try:Scenario(intensity_mmh=100,hours=24)
except ValueError:pass
else:raise AssertionError('Rain budget accepted')
p=local(LocalRequest(lon=-80.632,lat=-5.194,intensity_mmh=0,hours=1))
assert p['mass_relative_error']<1e-6 and max(p['frames'][-1])==0
print('PASS metro dry/wet/cache/encoding, 3 historical layers, terrain coverage, rainfall bounds, local dry',flush=True)
print('METRO_GATE '+json.dumps({'dry':dry['metrics'][-1],'wet':wet['metrics'][-1],'mass_error':wet['mass_relative_error'],'cells':z.size}),flush=True)
