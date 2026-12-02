"""Serve audited evidence separately from operational prediction."""
import json
from fastapi import HTTPException
from fastapi.responses import FileResponse
from data_pipeline import DATA,ROOT,sha

def register(app,load):
    @app.get('/historia',include_in_schema=False)
    def history_page():return FileResponse(ROOT/'static'/'history.html')
    @app.get('/api/v1/history')
    def history():
        report=DATA/'historical_report.json'; layers=DATA/'historical_layers.json'
        if not report.exists() or not layers.exists():raise HTTPException(409,'Ejecuta historical.py con los archivos originales.')
        try:
            r=json.loads(report.read_text(encoding='utf8'));_,_,m=load()
            if r['terrain_sha256']!=m['processed_sha256'] or r['layers_sha256']!=sha(layers) or r['approved_for_operational_use'] is not False:raise ValueError('Incompatible evidence')
            return {'report':r,'maps':json.loads(layers.read_text(encoding='utf8'))}
        except (OSError,ValueError,KeyError) as e:raise HTTPException(409,'Evidencia histórica incompatible; vuelve a procesarla.') from e
