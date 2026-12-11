import json,sys,math,heapq
d=json.load(open(sys.argv[1]))
CAR={'primary','secondary','tertiary','unclassified','residential','trunk','primary_link','secondary_link','tertiary_link','living_street','service'}
pos={};adj={}
def hav(a,b):
  R=6371008.8;la1,lo1=map(math.radians,a);la2,lo2=map(math.radians,b)
  x=math.sin((la2-la1)/2)**2+math.cos(la1)*math.cos(la2)*math.sin((lo2-lo1)/2)**2
  return 2*R*math.asin(math.sqrt(x))
for e in d['elements']:
  t=e.get('tags',{})
  if e['type']!='way' or t.get('highway') not in CAR: continue
  pen=3.0 if t['highway']=='service' else 1.0
  ns=e['nodes'];g=e['geometry']
  for n,p in zip(ns,g): pos[n]=(p['lat'],p['lon'])
  for a,b in zip(ns,ns[1:]):
    w=hav(pos[a],pos[b])
    adj.setdefault(a,[]).append((b,w,pen));adj.setdefault(b,[]).append((a,w,pen))
def nearest(p):
  return min(adj,key=lambda n:hav(pos[n],p))
def path(a,b):
  dist={a:0};prev={};q=[(0,a)]
  while q:
    c,u=heapq.heappop(q)
    if u==b: break
    if c>dist[u]: continue
    for v,w,pen in adj[u]:
      nc=c+w*pen
      if nc<dist.get(v,1e18): dist[v]=nc;prev[v]=u;heapq.heappush(q,(nc,v))
  out=[b]
  while out[-1]!=a: out.append(prev[out[-1]])
  return out[::-1]
spec=json.load(open(sys.argv[2]))
res={}
for cid,c in spec.items():
  coords=[];segs=[]
  for seg in c['segments']:
    if seg['type']=='raw':
      pts=[tuple(p) for p in seg['pts']]
    else:
      wps=[nearest(tuple(p)) for p in seg['via']]
      ns=[wps[0]]
      for a,b in zip(wps,wps[1:]): ns+=path(a,b)[1:]
      pts=[pos[n] for n in ns]
    if coords and hav(coords[-1],pts[0])<0.5: pts=pts[1:]
    coords+=pts
  L=sum(hav(a,b) for a,b in zip(coords,coords[1:]))
  res[cid]=[[round(lo,7),round(la,7)] for la,lo in coords]
  print(cid,'length m',round(L))
json.dump(res,open(sys.argv[3],'w'))
