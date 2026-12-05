FROM python:3.13-slim
RUN apt-get update && apt-get install -y --no-install-recommends libexpat1 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 OMP_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1 NUMBA_NUM_THREADS=1
COPY release-parts/ /tmp/release-parts/
RUN cat /tmp/release-parts/part-* > /tmp/release.zip && echo '231ba2944b3aa0ccac2446be883be0ac1c35001318bc52eab5d703e23ed7f756  /tmp/release.zip' | sha256sum -c - && python -m zipfile -e /tmp/release.zip /tmp/release && cp -a /tmp/release/backend/. /app/ && python -m zipfile -e /tmp/release/runtime_data.zip /app && rm -rf /tmp/release /tmp/release.zip /tmp/release-parts
COPY overlay-v052/regional_api.py /app/regional_api.py
RUN printf '\nfrom regional_api import router as regional_router\napp.include_router(regional_router)\n' >> /app/serve.py && sed -i "s/version='0.5.0'/version='0.5.2'/" /app/serve.py
COPY overlay-v057/metro_api.py /app/metro_api.py
COPY overlay-v062/request_guard.py /app/request_guard.py
COPY overlay-v054/qa_release.py /app/qa_release.py
RUN printf '\nfrom metro_api import router as metro_router\napp.include_router(metro_router)\nfrom request_guard import RequestGuard\napp.add_middleware(RequestGuard)\n' >> /app/serve.py && sed -i "s/version='0.5.2'/version='0.5.4'/" /app/serve.py
COPY overlay-v065/forecast_api.py /app/forecast_api.py
COPY overlay-v056/smap_archive.py /app/smap_archive.py
COPY overlay-v065/territory_api.py /app/territory_api.py
COPY overlay-v056/qa_territory.py /app/qa_territory.py
COPY overlay-v066/urban_api.py /app/urban_api.py
COPY overlay-v057/qa_urban.py /app/qa_urban.py
COPY overlay-v066/interventions.py /app/interventions.py
COPY overlay-v061/qa_interventions.py /app/qa_interventions.py
COPY overlay-v066/agent_jobs.py /app/agent_jobs.py
COPY overlay-v067/retro.py /app/retro.py
COPY overlay-v088/gfs_archive.py /app/gfs_archive.py
COPY overlay-v088/gfs-20261129.json /app/data/gfs-20261129.json
COPY overlay-v088/qa_gfs.py /app/qa_gfs.py
COPY overlay-v068/roi.py /app/roi.py
COPY overlay-v068/qa_roi.py /app/qa_roi.py
COPY overlay-v067/qa_retro.py /app/qa_retro.py
COPY overlay-v062/qa_agent_jobs.py /app/qa_agent_jobs.py
COPY overlay-v066/auto_area.py /app/auto_area.py
COPY overlay-v063/qa_auto_area.py /app/qa_auto_area.py
COPY overlay-v065/rain_evidence.py /app/rain_evidence.py
COPY overlay-v065/qa_rain.py /app/qa_rain.py
COPY overlay-v066/evidence_api.py /app/evidence_api.py
COPY overlay-v066/qa_v066.py /app/qa_v066.py
ENV DRAINLAB_MET_NO_ENABLED=1
COPY overlay-v055/qa_forecast.py /app/qa_forecast.py
COPY overlay-v098/qa_history.py /app/qa_history.py
COPY overlay-v055/imerg_*.json /app/data/imerg_hourly/
RUN printf '\nfrom forecast_api import router as forecast_router\napp.include_router(forecast_router)\nfrom territory_api import router as territory_router\napp.include_router(territory_router)\nfrom urban_api import router as urban_router\napp.include_router(urban_router)\nfrom agent_jobs import router as jobs_router\napp.include_router(jobs_router)\nfrom auto_area import router as area_select_router\napp.include_router(area_select_router)\nfrom rain_evidence import router as rain_router\napp.include_router(rain_router)\nfrom evidence_api import router as evidence_router\napp.include_router(evidence_router)\n' >> /app/serve.py && sed -i "s/version='0.5.4'/version='0.6.6'/" /app/serve.py
COPY catalog-snapshot/piura/admin-*.geojson catalog-snapshot/piura/manifest.json /tmp/admin-source/
COPY overlay-v085/install_admin_snapshot.py /app/install_admin_snapshot.py
COPY overlay-v085/qa_catalog.py /app/qa_catalog.py
RUN pip install --no-cache-dir -r requirements.txt shapely==2.1.2 reportlab==4.4.9 && python install_admin_snapshot.py && python qa_catalog.py && python prewarm_preview.py && python qa_release.py && python qa_forecast.py && python qa_territory.py && python qa_urban.py && python qa_interventions.py && python qa_agent_jobs.py && python qa_auto_area.py && python qa_rain.py && python qa_v066.py && python qa_retro.py && python qa_gfs.py && python qa_roi.py && python qa_history.py
CMD ["sh","-c","uvicorn serve:app --host 0.0.0.0 --port ${PORT:-8000} --workers 1"]

COPY research105/research105.zip /tmp/research105.zip
COPY research105/install_research.py /tmp/install_research.py
COPY research105/research_bridge.py /app/research_bridge.py
RUN python -m zipfile -e /tmp/research105.zip /tmp/research105_test && pip install --no-cache-dir --index-url https://download.pytorch.org/whl/cpu torch==2.10.0 && pip install --no-cache-dir -r /tmp/research105_test/requirements.txt && pip check && cd /tmp/research105_test && python -m unittest -v test_dem105 test_v105 test_live_guard test_v104 test_state test_state_api test_legacy_guard
RUN python /tmp/install_research.py && cd /app && python -c "from research105.regional_api import app; assert any(r.path=='/api/v105/status' for r in app.routes)" && printf '\nfrom research_bridge import ResearchBridge\napp.add_middleware(ResearchBridge)\n' >> /app/serve.py

ENV NUMBA_CPU_NAME=generic
RUN cd /app && python qa_release.py && python qa_forecast.py && python qa_territory.py && python qa_urban.py && python qa_interventions.py && python qa_agent_jobs.py && python qa_auto_area.py && python qa_history.py
RUN cd /app && python -c "from research105.state_api import app,tile; from research105 import regional_api; from fastapi.testclient import TestClient; from shapely.geometry import Polygon,mapping; _,_,_,_,c=tile('piura'); q={'geometry':mapping(Polygon([c[12,12],c[12,34],c[34,34],c[34,12]])),'mode':'custom','engine':'hybrid_state_candidate','boundary':'closed_experimental','rain_mm_per_30min':[5.]*12,'initial':{'soil':{'theta_m3_m3':.35,'porosity':.45,'residual_theta':.05,'ksat_mm_h':20,'manning_n':.05,'impervious_fraction':.4,'effective_layer_m':.15,'provenance':'scenario_assumption'},'surface_depth_mm':20.,'surface_provenance':'scenario_assumption','antecedent_rain_mm_per_30min':[],'antecedent_provenance':'not_used_direct_state','initial_flux':'rest_assumption'}}; r=TestClient(app).post('/api/v105/predict',json=q); assert r.status_code==200, r.text[:500]; assert r.json()['engine']=='hybrid_state_candidate'; print('PASS packaged hybrid API and warm cache')"

COPY research105/auto_inputs.py /app/research105/auto_inputs.py
COPY research105/test_auto_inputs.py /app/research105/test_auto_inputs.py
RUN python -m unittest -v research105.test_auto_inputs

COPY research110/gfs110.py research110/legacy_gfs110.py research110/test_gfs110.py research110/test_legacy_gfs110.py /app/
COPY research110/patch_legacy.py /tmp/patch_legacy.py
COPY research105/auto_inputs.py /app/research105/auto_inputs.py
RUN pip install --no-cache-dir --only-binary=:all: eccodes==2.50.1 eccodeslib==2.50.0.34 && pip check && python /tmp/patch_legacy.py && python -m unittest -v test_gfs110 test_legacy_gfs110 research105.test_auto_inputs
RUN python -c "import forecast_api,retro; from research105 import auto_inputs; assert forecast_api.weather.__module__=='forecast_api'; assert any(r.path=='/api/v109/inputs' for r in auto_inputs.app.routes)"

COPY research111/building_heights111.py research111/test_building_heights111.py /app/
RUN python -m unittest -v test_building_heights111
RUN printf '\nfrom building_heights111 import heights\napp.add_api_route("/api/v111/heights/{x}/{y}",heights,methods=["GET"])\n' >> /app/serve.py
COPY research111/test_served_route.py /app/
RUN python /app/test_served_route.py

COPY research112/seismic112.py research112/test_seismic112.py /app/
RUN printf '\nfrom seismic112 import router as seismic_router\napp.include_router(seismic_router)\n' >> /app/serve.py && python -m unittest -v test_seismic112

COPY research113/engineering113.py research113/test_engineering113.py /app/
RUN printf '\nfrom engineering113 import router as engineering_router\napp.include_router(engineering_router)\n' >> /app/serve.py && python -m unittest -v test_engineering113

COPY research114/ground114.py research114/test_ground114.py /app/
COPY research113/engineering113.py /app/engineering113.py
RUN printf '\nfrom ground114 import router as ground_router\napp.include_router(ground_router)\n' >> /app/serve.py && python -m unittest -v test_ground114 test_engineering113
