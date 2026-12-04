"""Archived SMAP L4 soil moisture sampled from user-provided datasets.
Only preceding 04:30 UTC snapshots, nearest six native grid locations, never extrapolate to whole Piura.
"""
import numpy as np
import base64,zlib,hashlib
from datetime import timezone
from datetime import datetime,timedelta
POINTS=np.array([(x,y) for x in [-80.75,-80.65,-80.55] for y in [-5.25,-5.15]])
# Values m3/m3, for warmup beginning the preceding local day. Source archive SHA256 below.
SOURCES={2017:'3f73f88cdd81040deb3d7d0b9ca14a358e452cb9c052d182f0877e9f19ae7395',2023:'b026bbff0d7937b02021219589b175486cf06855a01783cf776af6cf89c8b914',2026:'0f0f1b39fdbb36866eb12b571adf15f2686443cbb6a7ca5079070a0cdbc27732'}
TABLES={2017:('03-20',[
[.2619,.1566,.2646,.2817,.1676,.185],[.2671,.1605,.2729,.2754,.1614,.1714],[.2572,.1638,.2721,.2874,.1759,.1997],[.2937,.2205,.3104,.3494,.2397,.2766],[.2991,.1672,.303,.3116,.1753,.1857],[.2589,.1495,.2691,.2818,.1844,.1881],[.271,.1593,.2755,.2799,.1657,.1774],[.3527,.217,.3338,.3212,.2087,.204],[.2744,.1643,.2779,.2935,.1719,.1867],[.2798,.1763,.2837,.3041,.175,.193],[.2576,.1635,.2643,.2879,.1739,.1924],[.2992,.2168,.3121,.3326,.2223,.2372],[.3634,.2466,.3633,.363,.251,.2593],[.3062,.1814,.3098,.3096,.2034,.2116],[.2712,.1834,.2789,.3106,.1765,.2025],[.2364,.1461,.2375,.2616,.1475,.1709],[.2308,.156,.2318,.2717,.1476,.183]]),
2023:('03-09',[
[.2105,.1472,.2183,.2321,.153,.167],[.2019,.1194,.2236,.2207,.1361,.1396],[.239,.1528,.2481,.2507,.1496,.1614],[.2463,.1571,.2492,.2578,.1522,.1618],[.237,.1414,.2506,.2529,.137,.1442],[.2089,.1259,.2215,.229,.1235,.1383],[.206,.1226,.2188,.2173,.1418,.1558],[.2173,.1456,.2294,.2469,.1326,.1512],[.1869,.128,.193,.2239,.1117,.1446],[.1794,.1062,.1925,.2079,.1068,.124],[.1458,.0789,.1509,.1597,.0703,.092],[.1336,.0708,.1362,.1417,.0626,.0805],[.1679,.0767,.1777,.1546,.1025,.1022],[.1473,.0741,.1534,.1467,.0781,.0924],[.1368,.0687,.1389,.1361,.0643,.0797],[.1217,.0628,.1235,.1248,.0532,.0737],[.1195,.0663,.1261,.1328,.0608,.087]]),
2026:('11-16',[
[.181,.147,.1979,.2362,.1434,.1845],[.1633,.1042,.1752,.1858,.1196,.1355],[.1306,.0735,.1451,.157,.1041,.1257],[.1217,.0705,.1381,.1494,.1015,.1138],[.1095,.0588,.1214,.1276,.0834,.0984],[.1171,.0767,.1354,.1618,.1162,.1469],[.1158,.0735,.127,.1458,.0881,.1085],[.1351,.1223,.1509,.2033,.1124,.1463],[.1741,.1255,.2045,.2225,.1647,.173],[.1326,.0823,.144,.1626,.098,.117],[.1046,.0529,.1123,.123,.0663,.084],[.2587,.2012,.288,.3452,.2006,.225],[.3028,.2001,.3092,.3211,.1858,.2046],[.2312,.1334,.2177,.232,.1338,.1504]])}
# Actual 3-hourly 2026 archive: surface layer 0-5 cm, six nearest EASE2 cells.
SMAP2026={"start":"2026-11-15T04:30:00+00:00","count":111,"sha256":"31b03935e785217bebb77ac186588f7f5c4ff6e1372fe579db9ef4a807bab239","data":"eJwVk3lQ12UQxnX32X3f7w+ZEAkMh0TzTCdnNLAQVKAyPBFQkyTB6LCaNA80b9QSf1qmZprUpOMBilSItxMIOhFohkn6GwclnTwyJ69JHVHr7b+dnXff3efZz4aaCjlo4rz1EmNu6GKdYTJ9qZJk2LTSt0ypFy55elxZIs0wWwS/vKtZ2KF5phuuIl8zUK1p5hUX+3UK7uonpqscksmaiAuaberwtuRoKAKaZHZgiKToH1yjnU0pEuUp3cOF2qz/196WpZyltdoCX6FKcvkJnaUVPBYLpSsfFk+H8RUeIY8oX3ZJNB/gYDlBK6RZNvE8REoTlUhHbY0/ESWXqUzi1MMtREgjbZW+GuDdrkM5bZZYbeRCBFBMi0R1H09GDTbTRAnIOh6CndhCg2WvzOWeOIhDNFrqZbvLV6GK3pBTcpenuPxuypJjEuAc976IMqRSyjgOm7CGEmWLLOHW+AizKULel+F8nicgky6gm4TwVh6OkfQTrCRxLadgOFWhpbzqdA3CUKrAAyRxgF9ACh3EfTzNh3gABlE57iCMi3kE5lE9Bkp73ue6vUO7EC73aS1HIJkW4YRTl8ZBmEbz4Uln/sXVdqEjIImAH6vxr9OVpn78IOsRz6OkSNOxQb5EJ06VBapoK6sQzAkyRuu4GlPQSOq8zXPTT8ZZCqBE+nAYFuAGNWGtJLOHpbhH/6Bc/JyKj9FEd7BTPuAE5OMY3cI2SXfv52IPXcc38hz/zXnYQJdQIFFc5yomufn7SYAWcDQSaKbb1WeU4HwopmNYJKs5A9cQi1JZbMrQXgdJDS7KTZOLvRIjvXFYRponES0d5AwXySN9wL9iAhfQdV7jPLnNOTyFrvKb7v8KruAGGord8pDu80Vc4ZuSYsbJDM1RI02mrbfO9LI/62U8NGV2klbrHJ2NVHPTJMh3kqhxuKTLzX7ESQu9xn7tYkbjLLY6paG6Wg84NrIdn5XSS7P5EafJVK6RZdrMFRggY3mX6+PhNzwjfXmDZGoDr3J8tuMV8qJud/wEC/EC6aN+7ueo+IvmSzud6xw5iVLq57jqxPW8EtnOt2Gyk3J4FsZQDTpKLb3HoQil11CLL+hlDkdreh3HsdbFkQihiWjA55TIHRBGU9GE9RTPsRhMC/GYlFAG90J/mo67jthk1y2GxuEoplJ3jkclLXcX9yy/hCUS5K6l3vr1jmnnazQDg+YEnzJ1Nt6zWuHN8G3TGBNls6TQjvA26XWtNkZ62P32nHTXHqYIc4zP3kOuNOg+tDFN5lO37x/teZnuFXiV2sa0D4owjUH5QS3tKNsQdMKEtVrWKsk8MjN94Wahrzyohz5uGu1JeWhveOOls3b3BSTaN84XrAN0o5cs871vvWzZKA9sCY7YJnvUMbzSzkS6HW9X4BJCvUT50DZbyHaxXqzk2xAvTn6XSC/FzdzbxadFvCgpsG28EPleGuw5ZNqj9gqmSa4txGWTbr9GT7lhkpFnqk0qTqPYPI/+xm8ScAb/AcoJVg8=","source_sha256":"0f0f1b39fdbb36866eb12b571adf15f2686443cbb6a7ca5079070a0cdbc27732"}
def initial_2026(start,points):
    if start.tzinfo is None:return [None]*len(points),None
    begin=start.astimezone(timezone.utc)-timedelta(hours=24)
    first=datetime.fromisoformat(SMAP2026['start'])
    # Center of 3-hour support; use only records whose entire nominal interval ends before warmup.
    idx=int((begin-first-timedelta(minutes=90)).total_seconds()//10800)
    if idx<0 or idx>=SMAP2026['count']:return [None]*len(points),None
    stamp=first+timedelta(hours=3*idx);end=stamp+timedelta(minutes=90)
    if begin-end>=timedelta(hours=3):return [None]*len(points),None
    raw=zlib.decompress(base64.b64decode(SMAP2026['data'],validate=True))
    if hashlib.sha256(raw).hexdigest()!=SMAP2026['sha256'] or len(raw)!=12*SMAP2026['count']:raise RuntimeError('SMAP archive integrity mismatch')
    row=np.frombuffer(raw,dtype='<u2').reshape(-1,6)[idx]/10000
    values=[]
    for p in points:
        dist=np.linalg.norm(POINTS-np.asarray(p),axis=1);k=int(np.argmin(dist))
        values.append(float(row[k]) if dist[k]<=.071 else None)
    return values,{'provider':'NASA SMAP L4 SPL4SMGP v8 / archivo histórico','time_utc':stamp.isoformat(),'nominal_interval_end_utc':end.isoformat(),'warmup_start_utc':begin.isoformat(),'native_resolution_km':9,'source_archive_sha256':SMAP2026['source_sha256'],'sampled_sha256':SMAP2026['sha256'],'coverage':'Seis puntos meteorológicos metropolitanos; no cobertura departamental','units':'m3/m3','values':values,'applied_as':'proxy de saturación inicial no calibrado; producto histórico asimilado, no observación puntual ni pronóstico en tiempo real'}
def initial_soil(start,points):
    if start.year==2026:return initial_2026(start,points)
    if start.year not in TABLES:return [None]*len(points),None
    day,rows=TABLES[start.year];d=datetime.fromisoformat(str(start.year)+'-'+day).date();idx=(start.date()-d).days
    if idx<0 or idx>=len(rows) or start.hour!=5:return [None]*len(points),None
    values=[]
    for p in points:
        dist=np.linalg.norm(POINTS-np.asarray(p),axis=1);j=int(np.argmin(dist))
        values.append(rows[idx][j] if dist[j]<=.071 else None)
    return values,{'provider':'NASA SMAP L4 SPL4SMGP v8 / archivo histórico','time_utc':(start-timedelta(hours=24,minutes=30)).isoformat(),'native_resolution_km':9,'source_archive_sha256':SOURCES[start.year],'coverage':'Seis puntos meteorológicos metropolitanos; no cobertura departamental','units':'m3/m3','values':values,'applied_as':'proxy de saturación inicial no calibrado'}
