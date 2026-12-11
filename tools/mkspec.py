import json,math,sys
# key points (lat,lon)
P=dict(
 KOTOBUKI=(34.8290952,137.3749607),   # 寿橋南
 SHIEI_NW=(34.8290617,137.3710723),   # 市営グラウンド北西
 TAIIKUKAN=(34.826805,137.371055),    # 体育館前 (姫街道)
 SHIYAKUSHO_MAE=(34.825618,137.375879),
 CHUO5=(34.825159,137.377811),        # 中央通り5丁目
 SHIYAKUSHO_N=(34.829128,137.377738), # 市役所北 (OSM: 豊川市民プール北東)
 KAIUN_E=(34.829005,137.384262),      # 開運橋東
 ARAKO_S=(34.833673,137.38697),       # 荒古橋南
 TOMON=(34.8336527,137.377698),       # 東門橋
 HONO3E=(34.8402483,137.3775934),     # 穂ノ原3丁目東
 HONO3=(34.8401818,137.370844),       # 穂ノ原3丁目
 HONO3_S1=(34.8372487,137.3708852),
 HONO_W=(34.8372102,137.3663776),
 HONO2=(34.8335178,137.3664185),      # 穂ノ原2丁目
 DIAG1=(34.8324982,137.377707),
 DIAG2=(34.8314083,137.3750974),
 S_ROAD_W=(34.8274217,137.3710962),   # stadium south road W end
 S_ROAD_E=(34.8274862,137.3777679),   # stadium south road E end
)
C=(34.82835,137.37435); mlat=111000.0; mlon=111320*math.cos(math.radians(C[0]))
HS=42.195; R=36.5; LAP=4*HS+2*math.pi*R
def track(s):
  s%=LAP
  # s=0 at NE (top straight east end), running CCW (west along top)
  if s<2*HS: x,y=HS-s,R
  elif s<2*HS+math.pi*R:
    a=math.pi/2+(s-2*HS)/R; x,y=-HS+R*math.cos(a),R*math.sin(a)
  elif s<4*HS+math.pi*R: x,y=-HS+(s-2*HS-math.pi*R),-R
  else:
    a=-math.pi/2+(s-4*HS-math.pi*R)/R; x,y=HS+R*math.cos(a),R*math.sin(a)
  return (C[0]+y/mlat, C[1]+x/mlon)
def arc(s0,s1,step=5):
  n=max(2,int(abs(s1-s0)/step)+1); return [track(s0+(s1-s0)*i/(n-1)) for i in range(n)]
def road(*names): return {'type':'road','via':[P[n] if isinstance(n,str) else n for n in names]}
def raw(pts): return {'type':'raw','pts':pts}
cfg=json.loads(sys.argv[1]) if len(sys.argv)>1 else {}
g=lambda k,v:cfg.get(k,v)
NGATE=(34.82895,137.37475)
spec={
 '10k':{'segments':[
   raw(arc(0,g('k10a',250))+[(34.82770,137.37530)]),
   road((34.8274862,137.3755),'S_ROAD_E','SHIYAKUSHO_N','KOTOBUKI','SHIEI_NW','TAIIKUKAN','SHIYAKUSHO_MAE','CHUO5','SHIYAKUSHO_N','KAIUN_E','ARAKO_S','TOMON','HONO3E','HONO3','HONO3_S1','HONO_W','HONO2','TOMON','DIAG1','DIAG2','KOTOBUKI','SHIEI_NW','S_ROAD_W',(34.8274828,137.3735)),
   raw([(34.82770,137.37360)]+arc(205,240)),
 ]},
 '5k':{'segments':[
   raw(arc(70,LAP+5)+[NGATE]),
   road('KOTOBUKI','SHIEI_NW','TAIIKUKAN','SHIYAKUSHO_MAE','CHUO5','SHIYAKUSHO_N','KAIUN_E','ARAKO_S','TOMON','DIAG1','DIAG2','KOTOBUKI'),
   raw([NGATE]+arc(15,240)),
 ]},
 '3k':{'segments':[
   raw(arc(25,5)+[NGATE]),
   road('KOTOBUKI','SHIEI_NW','TAIIKUKAN','SHIYAKUSHO_MAE','CHUO5','SHIYAKUSHO_N',(34.82905,137.3813),'SHIYAKUSHO_N','S_ROAD_E',(34.8274862,137.3755)),
   raw([(34.82770,137.37530)]+arc(283,240)),
 ]},
}
json.dump(spec,open(cfg.get('out','spec.json'),'w'))
print('LAP',round(LAP,1))
