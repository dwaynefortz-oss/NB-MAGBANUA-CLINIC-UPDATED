"""Render unified flows as landscape diagrams using Graphviz, retaining their content."""
from pathlib import Path
import runpy, json, math
root=Path(__file__).resolve().parent
original=runpy.run_path
base=original(str(root/'generate-flow-diagrams.py'))
SVG,Flow=base['SVG'],base['Flow']
graphs=[]
class CaptureSVG(SVG):
    def __init__(self,w,h,title,subtitle):
        super().__init__(w,h,title,subtitle);self.title=title;self.subtitle=subtitle;self.flow=None;self.edges=[]
    def line(self,points,label='',arrow=True,**kwargs):
        super().line(points,label,arrow,**kwargs)
        if arrow and self.flow and self.flow.nodes:
            def nearest(p):
                def dist(n):
                    x,y,w,h=n
                    return min(math.hypot(p[0]-xx,p[1]-yy) for xx,yy in [(x-w/2,y),(x+w/2,y),(x,y-h/2),(x,y+h/2),(x,y)])
                key=min(self.flow.nodes,key=lambda k:dist(self.flow.nodes[k]))
                return key if dist(self.flow.nodes[key])<180 else None
            a,b=nearest(points[0]),nearest(points[-1])
            if a and b and a!=b:self.edges.append([a,b,label])
    def save(self,name):
        if self.flow:graphs.append(dict(name=name,title=self.title,subtitle=self.subtitle,lanes=self.flow.lanes,nodes=self.flow.captured,edges=self.edges))
class CaptureFlow(Flow):
    def __init__(self,*args,**kwargs):
        super().__init__(*args,**kwargs);self.captured={};self.s.flow=self
    def node(self,id,lane,row,label='',kind='action',width=None):
        super().node(id,lane,row,label,kind,width);self.captured[id]=dict(lane=lane,row=row,label=label,kind=kind)
base['SVG']=CaptureSVG;base['Flow']=CaptureFlow
# Booking uses its original globals.
base['booking'].__globals__['SVG']=CaptureSVG;base['booking'].__globals__['Flow']=CaptureFlow
base['usecase']=lambda:None
runpy.run_path=lambda path,*a,**kw:base if Path(path).name=='generate-flow-diagrams.py' else original(path,*a,**kw)
try:original(str(root/'generate-unified-diagrams.py'))
finally:runpy.run_path=original
Path('docs/diagrams/landscape-flows.json').write_text(json.dumps(graphs),encoding='utf-8')
print('Captured',len(graphs),'connected activity diagrams')
