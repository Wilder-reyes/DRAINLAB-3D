"""Bound request bodies and share a single compute admission gate in the free-tier service."""
import asyncio
from threading import Lock
from starlette.responses import JSONResponse

COMPUTE_GATE=Lock()

class RequestGuard:
    def __init__(self, app, max_bytes=32768):
        self.app=app
        self.max_bytes=max_bytes
        self.gate=COMPUTE_GATE

    async def __call__(self, scope, receive, send):
        if scope['type']!='http' or scope.get('method')!='POST':
            return await self.app(scope,receive,send)
        async def reject(code,detail):
            await JSONResponse({'detail':detail},status_code=code)(scope,receive,send)
        values=[v for k,v in scope.get('headers',[]) if k.lower()==b'content-length']
        if len(values)>1 or (values and (len(values[0])>10 or not values[0].isdigit())):
            return await reject(400,'Content-Length inválido')
        if values and int(values[0])>self.max_bytes:
            return await reject(413,'Solicitud demasiado grande')
        chunks=[];size=0
        try:
            async with asyncio.timeout(10):
                while True:
                    msg=await receive()
                    if msg['type']=='http.disconnect':return
                    if msg['type']!='http.request':return await reject(400,'Solicitud inválida')
                    chunk=msg.get('body',b'');size+=len(chunk)
                    if size>self.max_bytes:return await reject(413,'Solicitud demasiado grande')
                    chunks.append(chunk)
                    if not msg.get('more_body',False):break
        except TimeoutError:return await reject(408,'Tiempo de lectura agotado')
        if values and size!=int(values[0]):return await reject(400,'Longitud de solicitud incompatible')
        body=b''.join(chunks);del chunks
        sent=False
        async def replay():
            nonlocal sent
            if not sent:
                sent=True
                return {'type':'http.request','body':body,'more_body':False}
            return await receive()
        expensive=scope.get('path','').endswith('/scenario')
        if expensive and not self.gate.acquire(blocking=False):
            return await reject(429,'Motor ocupado; reintente después de completar la simulación activa')
        try:await self.app(scope,replay,send)
        finally:
            if expensive:self.gate.release()
