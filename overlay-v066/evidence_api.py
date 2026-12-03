"""Evidence endpoints: bounded public OSM inventory, NASA GIBS imagery and PDF from a completed job."""
import base64,io,json,time,math,xml.etree.ElementTree as ET
from datetime import datetime,timezone
from functools import lru_cache
from threading import Lock
import requests,numpy as np
from PIL import Image
from fastapi import APIRouter,HTTPException
from fastapi.responses import Response
from shapely.geometry import Polygon,LineString,Point,shape
from shapely.ops import unary_union,transform as geom_transform
from shapely import make_valid
from rasterio.features import shapes
from rasterio.transform import Affine
from reportlab.platypus import SimpleDocTemplate,Paragraph,Spacer,Table,TableStyle,Image as PDFImage,PageBreak,KeepTogether
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from xml.sax.saxutils import escape
from agent_jobs import get_job
router=APIRouter(prefix='/api/v13',tags=['Evidence and reports'])
def completed(j):
    v=get_job(j)
    if v['state']!='done':raise HTTPException(409,'Primero complete el análisis')
    return json.loads(v['payload'])
def peak_depth(r):
    return np.maximum.reduce([np.frombuffer(base64.b64decode(f),dtype='<u2').reshape(r['shape']) for f in r['frames']])
def project(lon,lat):
    return (np.asarray(lon)/360+.5,.5-np.arcsinh(np.tan(np.radians(lat)))/(2*np.pi))
def roi_mask(r):
    roi=r.get('roi')
    if not roi:return None
    # New jobs expose the authoritative rasterization used to compute the metrics.
    if roi.get('mask_encoding')!='uint8_row_major' or not roi.get('mask_u8'):return None
    m=np.frombuffer(base64.b64decode(roi['mask_u8'],validate=True),dtype='uint8').reshape(r['shape'])
    if (m>1).any() or int(m.sum())!=roi['cells']:raise ValueError('Máscara ROI incompatible')
    return m.astype(bool)
def study_boundary(r):
    roi=r.get('roi')
    return geom_transform(project,shape(roi['geometry'])) if roi else Polygon([tuple(project(*p)) for p in r['corners']])
def wet_geometry(r):
    h=peak_depth(r);rows,cols=h.shape
    # Mesh corner coordinates are exact in normalized Mercator; affine approximation for cell footprint only.
    mesh=r.get('terrain_mesh')
    if not mesh:raise ValueError('Malla no disponible')
    coords=np.frombuffer(base64.b64decode(mesh['xy_local_f32']),dtype='<f4').reshape(rows+1,cols+1,2).astype(float)+np.array(mesh['origin'])
    p=coords[0,0];x=(coords[0,-1]-p)/cols;y=(coords[-1,0]-p)/rows
    aff=Affine(x[0],y[0],p[0],x[1],y[1],p[1])
    mask=h>=50
    selected=roi_mask(r)
    if selected is not None:mask&=selected
    if not mask.any():return Polygon()
    # Small local areas only; use georeferenced raster polygons, no centroid-only test.
    return unary_union([shape(g) for g,v in shapes(mask.astype('uint8'),mask=mask,transform=aff)]).intersection(study_boundary(r))
def category(tags):
    amen=tags.get('amenity','')
    if amen in ('hospital','clinic','doctors','health_centre'):return 'salud'
    if amen in ('school','college','university','kindergarten'):return 'educacion'
    if tags.get('highway'):return 'vias'
    if tags.get('building') and tags['building']!='no':return 'edificaciones'
    return None
def count_exposure(r,elements):
    wet=wet_geometry(r);counts={k:{'mapped':0,'exposed':0} for k in ('edificaciones','vias','salud','educacion')};named=[];seen=set()
    boundary=study_boundary(r)
    for e in elements:
        k=category(e.get('tags',{}));ident=(e.get('type'),e.get('id'))
        if not k or ident in seen or e.get('type') not in ('node','way'):continue
        seen.add(ident)
        try:
            if e['type']=='node':g=Point(*project(e['lon'],e['lat']))
            else:
                a=e.get('geometry',[]);xy=[tuple(project(p['lon'],p['lat'])) for p in a]
                if len(xy)<2:continue
                g=Polygon(xy) if len(xy)>=4 and xy[0]==xy[-1] and k!='vias' else LineString(xy)
                if not g.is_valid:g=make_valid(g)
            if g.is_empty:continue
            # Restrict the infrastructure and wet intersection to the actual evaluated perimeter.
            if not boundary.intersects(g):continue
            g=g.intersection(boundary)
            if g.is_empty:continue
            counts[k]['mapped']+=1
            if not wet.is_empty and wet.intersects(g):
                counts[k]['exposed']+=1
                n=e.get('tags',{}).get('name')
                if n and len(named)<40:named.append({'name':str(n)[:150],'category':k,'osm_id':e['id'],'osm_type':e['type']})
        except (ValueError,KeyError,TypeError):continue
    return counts,named
OSM_LOCK=Lock();EXPOSURE={};LAST_OSM=0.
@lru_cache(maxsize=12)
def osm_inventory(bounds,bucket):
    global LAST_OSM
    w,s,e,n=bounds
    if not OSM_LOCK.acquire(False):raise HTTPException(429,'Inventario ocupado; reintente.')
    try:
        if time.monotonic()-LAST_OSM<3:raise HTTPException(429,'Espere antes de otra consulta de inventario.')
        LAST_OSM=time.monotonic();bb=f'{s},{w},{n},{e}'
        q=f'[out:json][timeout:18][maxsize:16777216];(way["building"]({bb});way["highway"]({bb});nwr["amenity"~"^(hospital|clinic|doctors|health_centre|school|college|university|kindergarten)$"]({bb}););out geom 25001;'
        try:
            res=requests.get('https://overpass.private.coffee/api/interpreter',params={'data':q},headers={'User-Agent':'DRAINLAB3D/0.66 (https://drainlab-3d-preview.vercel.app)'},timeout=(5,24))
            res.raise_for_status()
            if len(res.content)>20000000:raise ValueError('Respuesta excesiva')
            d=res.json()
            if d.get('remark'):raise ValueError('Consulta incompleta')
            els=d['elements']
            if len(els)>25000:raise ValueError('Inventario excede límite')
            return els,d.get('osm3s',{}).get('timestamp_osm_base')
        except (requests.RequestException,ValueError,KeyError) as exc:raise HTTPException(503,'Inventario OSM no disponible o incompleto; no se asignaron conteos cero.') from exc
    finally:OSM_LOCK.release()
@router.get('/jobs/{j}/exposure')
def exposure(j:str):
    r=completed(j)
    if r.get('scope')=='admin' or r.get('area_km2',999)>20.25:raise HTTPException(422,'Seleccione un sector local de hasta 20,25 km² para inventariar infraestructura.')
    if r.get('roi'):
        bounds=tuple(round(float(v),5) for v in shape(r['roi']['geometry']).bounds)
    else:
        c=np.asarray(r['corners']);bounds=(round(float(c[:,0].min()),5),round(float(c[:,1].min()),5),round(float(c[:,0].max()),5),round(float(c[:,1].max()),5))
    els,stamp=osm_inventory(bounds,int(time.time()//3600));counts,named=count_exposure(r,els)
    ans={'status':'mapped_inventory','counts':counts,'named':named,'source':'© OpenStreetMap contributors / Overpass API (Private.coffee)','as_of':stamp,'threshold_m':.05,'scope':'selected_polygon' if r.get('roi') else 'hydraulic_domain','warning':('Perímetro seleccionado. ' if r.get('roi') else 'Dominio hidráulico completo. ')+'Intersección con la máxima extensión horaria calculada ≥5 cm. Vías contadas por segmento OSM; edificios por geometría de vía, centros por elemento mapeado. Relaciones complejas y objetos no cartografiados pueden faltar; no es censo ni daño confirmado.'}
    if len(EXPOSURE)>=6:EXPOSURE.pop(next(iter(EXPOSURE)))
    EXPOSURE[j]=ans;return ans
GIBS='https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi'
LAYER='IMERG_Precipitation_Rate_30min'
@lru_cache(maxsize=2)
def satellite(bucket):
    try:
        # Obtain the actual advertised time, not an assumed current timestamp.
        u='https://gibs.earthdata.nasa.gov/wmts/epsg4326/best/1.0.0/WMTSCapabilities.xml'
        res=requests.get(u,timeout=(5,15));res.raise_for_status()
        if len(res.content)>30000000:raise ValueError('Capabilities too large')
        root=ET.fromstring(res.content);stamp=None
        for layer in root.findall('.//{*}Layer'):
            ident=layer.find('{*}Identifier')
            if ident is None or ident.text!=LAYER:continue
            for dim in layer.findall('{*}Dimension'):
                idn=dim.find('{*}Identifier')
                if idn is not None and idn.text.lower()=='time':
                    stamp=dim.findtext('{*}Default');break
        if not stamp or stamp=='default':raise ValueError('No advertised acquisition time')
        dt=datetime.fromisoformat(stamp.replace('Z','+00:00'))
        if dt.tzinfo is None:dt=dt.replace(tzinfo=timezone.utc)
        age=(datetime.now(timezone.utc)-dt).total_seconds()/3600
        if not 0<=age<=72:raise ValueError('Published acquisition time is stale or future')
        w,s,e,n=-81.4,-6.45,-79.15,-4.
        params={'SERVICE':'WMS','VERSION':'1.1.1','REQUEST':'GetMap','LAYERS':LAYER,'STYLES':'','SRS':'EPSG:4326','BBOX':f'{w},{s},{e},{n}','WIDTH':512,'HEIGHT':560,'FORMAT':'image/png','TRANSPARENT':'TRUE','TIME':stamp}
        image=requests.get(GIBS,params=params,timeout=(5,15));image.raise_for_status()
        if len(image.content)>2000000:raise ValueError('Image too large')
        im=Image.open(io.BytesIO(image.content));im.verify()
        if im.format!='PNG':raise ValueError('Expected PNG')
        return {'status':'available','time_utc':stamp,'age_hours':round(age,1),'source':'NASA GIBS · GPM IMERG 30 min','image':'data:image/png;base64,'+base64.b64encode(image.content).decode(),'corners':[[w,n],[e,n],[e,s],[w,s]],'note':'Estimación satelital retrospectiva 0,1°; latencia de varias horas. Imagen de tasa de precipitación, no dato de radar ni entrada del escenario.'}
    except (requests.RequestException,ValueError,ET.ParseError,OSError) as exc:raise HTTPException(503,'NASA GIBS no entregó una imagen reciente verificable.') from exc
@router.get('/satellite')
def satellite_now():return satellite(int(time.time()//900))
def comparison_metrics(r):
    ai=r.get('ai') or {}
    if ai.get('status')!='experimental_shadow':return None
    try:
        a=np.frombuffer(base64.b64decode(ai['final_ai_frame'],validate=True),dtype='<u2').astype(np.float64)
        b=np.frombuffer(base64.b64decode(ai['final_reference_frame'],validate=True),dtype='<u2').astype(np.float64)
        if a.size!=576 or a.shape!=b.shape:return None
        p=a>=50;o=b>=50;tp=int((p&o).sum());fp=int((p&~o).sum());fn=int((~p&o).sum());tn=int((~p&~o).sum())
        d=lambda x,y:x/y if y else None
        return {'n':int(a.size),'tp':tp,'fp':fp,'fn':fn,'tn':tn,'precision':d(tp,tp+fp),'recall':d(tp,tp+fn),'f1':d(2*tp,2*tp+fp+fn),'accuracy':d(tp+tn,a.size),'iou':d(tp,tp+fp+fn),'mae_mm':float(np.abs(a-b).mean()),'rmse_mm':float(np.sqrt(np.square(a-b).mean()))}
    except (ValueError,KeyError,TypeError):return None
def pdf_bytes(r,inventory=None):
    out=io.BytesIO();styles=getSampleStyleSheet();story=[]
    def p(s,style='BodyText'):story.append(Paragraph(escape(str(s)),styles[style]));story.append(Spacer(1,6))
    def table(data,widths):
        t=Table(data,colWidths=widths,repeatRows=1);t.setStyle(TableStyle([('BACKGROUND',(0,0),(-1,0),colors.HexColor('#24496b')),('TEXTCOLOR',(0,0),(-1,0),colors.white),('FONTNAME',(0,0),(-1,0),'Helvetica-Bold'),('FONTSIZE',(0,0),(-1,-1),9),('VALIGN',(0,0),(-1,-1),'TOP'),('ROWBACKGROUNDS',(0,1),(-1,-1),[colors.white,colors.HexColor('#eef3f7')]),('BOTTOMPADDING',(0,0),(-1,-1),7),('TOPPADDING',(0,0),(-1,-1),7)]));story.append(t);story.append(Spacer(1,10))
    p('DRAINLAB 3D | Informe de ingeniería preventiva','Title')
    p(f"{r.get('name','Área de estudio')} · {r.get('area_km2','—')} km² · malla {r['shape'][0]} × {r['shape'][1]}, {r['cell_m']} m · inicio UTC {r.get('start_utc')}")
    anchor=(r.get('selection') or {}).get('anchor')
    if anchor:p(f"Coordenadas de ejecución: {anchor['lat']:.5f}, {anchor['lon']:.5f}")
    p('Resultados calculados, no profundidades observadas. Decisión profesional requerida.')
    p('Resultados del dominio hidráulico completo al final del horizonte','Heading2')
    def row(name,m):return [name,f"{m['maximum_m']:.3f}",f"{m['critical_km2']:.4f}",f"{m['wet_km2']:.4f}",f"{m['volume_m3']:.0f}"]
    opts=(r.get('comparison') or {}).get('alternatives',[])
    table([['Escenario','Máx. (m)','≥30 cm km²','≥5 cm km²','Volumen m³'],row('Base',r['metrics'][-1])]+[row(a['title'],a['metrics'][-1]) for a in opts],[155,65,85,85,80])
    if r.get('roi'):
        roi=r['roi'];p('Resultados dentro del perímetro seleccionado','Heading2');p(f"Área vectorial {roi['vector_area_km2']:.4f} km² · área rasterizada {roi['raster_area_km2']:.4f} km² · {roi['cells']} celdas")
        table([['Escenario','Máx. (m)','≥30 cm km²','≥5 cm km²','Volumen m³'],row('Base',roi['metrics'][-1])]+[row(a['title'],roi['alternatives'][a['id']][-1]) for a in opts],[155,65,85,85,80]);p(roi['warning']);p(f"Máxima profundidad horaria del perímetro: {max(m['maximum_m'] for m in roi['metrics'])*1000:.0f} mm. {'Muestra espacial muy pequeña; no usar como evaluación predial.' if roi['cells']<25 else ''}")
    map_title=Paragraph('Mapa de máxima profundidad calculada · '+('perímetro' if r.get('roi') else 'dominio'),styles['Heading2'])
    h=peak_depth(r);rgb=np.full((*h.shape,3),[237,241,246],dtype=np.uint8);rgb[h>=50]=[121,194,235];rgb[h>=300]=[30,113,185];rgb[h>=1000]=[15,47,112]
    selected=roi_mask(r)
    if selected is not None:
        rgb[~selected]=[255,255,255]
        ys,xs=np.where(selected);rgb=rgb[ys.min():ys.max()+1,xs.min():xs.max()+1]
    rows,cols=rgb.shape[:2];scale=195/max(rows,cols)
    im=Image.fromarray(rgb).resize((cols*max(1,400//max(rows,cols)),rows*max(1,400//max(rows,cols))),Image.Resampling.NEAREST);img=io.BytesIO();im.save(img,format='PNG');img.seek(0)
    caption=Paragraph('Gris: &lt;5 cm · celeste: 5–30 cm · azul: 30–100 cm · oscuro: ≥1 m. Blanco: fuera del perímetro. Vista recortada a las celdas seleccionadas, no se aumenta la resolución del modelo. Norte arriba aproximado; sin base cartográfica.',styles['BodyText'])
    story.append(KeepTogether([map_title,PDFImage(img,width=cols*scale,height=rows*scale),caption,Spacer(1,8)]))
    p('Alternativas y decisión','Heading2')
    if r.get('comparison'):p(r['comparison'].get('design_note','Intervenciones del dominio; revisar su ubicación antes de usar como solución local.'))
    for a in opts:p(a['title']+': '+a['assumption'])
    if inventory:
        p('Infraestructura potencialmente expuesta','Heading2')
        table([['Categoría','Cartografiada','Expuesta ≥5 cm']]+[[k,str(v['mapped']),str(v['exposed'])] for k,v in inventory['counts'].items()],[200,120,150]);p(inventory['warning'])
    else:p('Inventario de infraestructura: no consultado o no disponible.')
    p('Evidencia y alcance','Heading2');p('Terreno: '+str(r.get('source'))+' · meteorología: '+str(r.get('weather',{}).get('provider')))
    p('CNN-GRU: precisión 98,16%, F1 98,25%, exactitud 99,42% en 12 escenarios sintéticos sobre terreno real frente a SWE. Estado en este análisis: '+str(r.get('ai',{}).get('status'))+'. No es exactitud empírica del pronóstico.')
    a=comparison_metrics(r)
    def pct(v):return 'No definida' if v is None else f'{100*v:.2f}%'
    if a:
        p('Comparación neuronal de este caso · ventana física cerrada, 576 celdas, umbral 5 cm, primeras 6 h','Heading2')
        table([['Métrica','Valor']]+[[k,pct(a[k])] for k in ('precision','recall','f1','accuracy','iou')]+[['MAE',f"{a['mae_mm']:.2f} mm"],['RMSE',f"{a['rmse_mm']:.2f} mm"]],[250,220]);table([['Referencia física / CNN-GRU','Inundado','No inundado'],['Inundado',str(a['tp']),str(a['fn'])],['No inundado',str(a['fp']),str(a['tn'])]],[250,110,110]);p('Matriz de confusión numérica. No es validación empírica ni se restringe al perímetro.')
    else:p('Sin comparación neuronal compatible para este caso.')
    b=r.get('backtest')
    if b:
        p('Validación retrospectiva del dominio','Heading2');p('Corrida: '+str((r.get('weather') or {}).get('model_run_utc'))+' · inicio: '+str(r.get('start_utc')))
        if b.get('status')=='compared':
            p(f"Observación {b.get('observed_at_utc')} · {b.get('n')} celdas válidas · VP {b.get('tp')} · FP {b.get('fp')} · FN {b.get('fn')} · VN {b.get('tn')}")
            table([['Métrica','Valor']]+[[k,pct(b.get(k))] for k in ('precision','recall','f1','accuracy','iou')],[250,220]);p(b.get('warning',''))
        else:p(b.get('reason','Sin máscara independiente coincidente.'))
    p('Error relativo de balance: '+str(r.get('mass_relative_error'))+'. '+str(r.get('warning')))
    SimpleDocTemplate(out,pagesize=A4,rightMargin=42,leftMargin=42,topMargin=42,bottomMargin=42,title='DRAINLAB 3D - Informe técnico').build(story)
    return out.getvalue()
@router.get('/jobs/{j}/pdf')
def pdf(j:str):return Response(pdf_bytes(completed(j),EXPOSURE.get(j)),media_type='application/pdf',headers={'Content-Disposition':'attachment; filename="DRAINLAB_informe.pdf"','Cache-Control':'no-store'})
