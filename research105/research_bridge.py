import importlib, threading
from starlette.responses import JSONResponse
from request_guard import COMPUTE_GATE, RequestGuard
from pathlib import Path
import sys
class ResearchBridge:
    def __init__(self, app):
        self.app=app
        self.research=None
        self.lock=threading.Lock()
        self.bounded=RequestGuard(self.dispatch)
    async def __call__(self, scope, receive, send):
        path=scope.get('path','')
        if scope['type']!='http' or not any(path.startswith('/api/v'+v+'/') for v in ('103','104','105','109','111')):
            return await self.app(scope,receive,send)
        return await self.bounded(scope,receive,send)
    async def dispatch(self,scope,receive,send):
        if self.research is None:
            with self.lock:
                if self.research is None:
                    from research105.state_api import app as research_app
                    from research105 import regional_api, auto_inputs
                    import building_heights111
                    self.research=research_app
        expensive=scope.get('method')=='POST'
        if expensive and not COMPUTE_GATE.acquire(blocking=False):
            return await JSONResponse({'detail':'Motor ocupado'},status_code=429)(scope,receive,send)
        try:
            return await self.research(scope,receive,send)
        finally:
            if expensive: COMPUTE_GATE.release()
