"""Preserve the historical API; require complete forecast forcing."""
import numpy as np
from fastapi import HTTPException
import gfs110
def complete(raw,soil,meta,points,hours):
    a=np.asarray(raw,float)
    return a.shape==(24+hours,len(points)) and np.isfinite(a).all() and (a>=0).all() and len(soil)==len(points) and all(s is not None and np.isfinite(s) and 0<=s<=1 for s in soil) and meta.get('antecedent_hours')==24
def live(original,points,start,hours,mode):
    if mode!='forecast':return original(points,start,hours,mode)
    try:
        result=gfs110.weather(tuple(points),start,hours)
        if complete(*result,points,hours):return result
        raise gfs110.Unavailable('GFS forcing incomplete')
    except gfs110.Unavailable as e:
        # Preserve a complete alternate only; never forward the dry MET fallback.
        try:
            result=original(points,start,hours,mode)
            if complete(*result,points,hours):return result
        except HTTPException:pass
        raise HTTPException(503,'Pronóstico bloqueado: no hay precipitación y humedad completas. NOAA GFS: '+str(e)[:200]) from e
def retrospective(points,start,hours):
    try:
        result=gfs110.weather(tuple(points),start,hours,retro=True)
        if complete(*result,points,hours):return result
        raise gfs110.Unavailable('GFS archived forcing incomplete')
    except gfs110.Unavailable as e:
        raise HTTPException(503,'Pronóstico retrospectivo sin corrida GFS completa anterior al corte: '+str(e)[:200]) from e
