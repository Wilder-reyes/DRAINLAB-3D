from unittest.mock import patch
from fastapi.testclient import TestClient
from serve import app
from building_heights111 import SIZE
with TestClient(app) as c:
    r=c.get('/api/v111/heights/0/0');assert r.status_code==422,r.text
    with patch('building_heights111.height_tile',return_value=(bytes([9])*(SIZE*SIZE),1,SIZE*SIZE)):
        r=c.get('/api/v111/heights/4522/8428');assert r.status_code==200 and len(r.content)==SIZE*SIZE,r.text[:300]
    r=c.get('/api/v105/status');assert r.status_code==200,r.text[:300]
print('PASS actual served application route, binary data contract, research API preserved')
