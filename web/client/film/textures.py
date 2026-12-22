import json,os,urllib.request as u
from concurrent.futures import ThreadPoolExecutor as T
g=lambda x:u.urlopen(u.Request(x,headers={'User-Agent':'Mozilla/5.0'}),timeout=50).read()
jobs=[]
def add(p,url):
    os.makedirs(os.path.dirname(p),exist_ok=True)
    if not os.path.exists(p): jobs.append((p,url))
for a in ['walnut_veneer','oak_veneer_01','herringbone_parquet','clay_plaster']:
    f=json.loads(g('https://api.polyhaven.com/files/'+a))
    for m,n in (('Diffuse','diff'),('Rough','rough'),('nor_gl','nor')): add(f'tex/{a}_{n}.jpg',f[m]['2k']['jpg']['url'])
for a in ['ceramic_vase_01','ceramic_vase_04','decorative_book_set_01','potted_plant_02','potted_plant_04']:
    f=json.loads(g('https://api.polyhaven.com/files/'+a))['blend']['1k']['blend']
    add(f'mod/{a}/{a}.blend',f['url'])
    for k,v in f['include'].items(): add(f'mod/{a}/{k}',v['url'])
def d(j): open(j[0],'wb').write(g(j[1]))
list(T(8).map(d,jobs))
