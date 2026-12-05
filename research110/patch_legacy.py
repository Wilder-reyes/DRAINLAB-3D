from pathlib import Path
p=Path('/app/forecast_api.py')
s=p.read_text()
assert 'def weather(points,start,hours,mode):' in s
s += '''
# GFS110: preserve historical routes; block incomplete meteorological forecasts.
_weather_before_gfs110=weather
def weather(points,start,hours,mode):
    from legacy_gfs110 import live
    return live(_weather_before_gfs110,points,start,hours,mode)
'''
p.write_text(s)
p=Path('/app/retro.py')
s=p.read_text()
assert 'def archived_weather(points,start,hours):' in s
s += '''
# Complete fixed-run meteorology, no observed future information.
@lru_cache(maxsize=12)
def archived_weather(points,start,hours):
    from legacy_gfs110 import retrospective
    start=normalize_issue(start,hours)
    return retrospective(points,start,hours)
'''
p.write_text(s)
