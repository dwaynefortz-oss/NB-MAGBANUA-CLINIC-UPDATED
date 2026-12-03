"""Hand-arranged landscape activities with orthogonal, obstacle-aware arrows."""
from pathlib import Path
from xml.sax.saxutils import escape
import json,heapq,textwrap,math
OUT=Path('docs/diagrams');graphs=json.loads((OUT/'landscape-flows.json').read_text())
# Scope each activity to its named module and use the two role lanes requested.
for graph in graphs:
 if graph['name']=='activity-a-account-access':
  graph['lanes']=['Patient','System']
  removed={'current','match','fixcurrent'}
  graph['nodes']={id:n for id,n in graph['nodes'].items() if id not in removed}
  graph['edges']=[e for e in graph['edges'] if e[0] not in removed and e[1] not in removed]
  graph['title']='A. Patient registration, login and password recovery'
 if graph['name']=='activity-c-status-followups':
  graph['lanes']=['Authorized Staff','System']
  removed={'confirmed','rejectedview','read','patientbook','pendingview','reviewagain'}
  graph['nodes']={id:n for id,n in graph['nodes'].items() if id not in removed}
  graph['edges']=[e for e in graph['edges'] if e[0] not in removed and e[1] not in removed]
  for node in graph['nodes'].values():
   if node['lane']==2:node['lane']=1
  graph['nodes']['rejectend']['row']=8
  graph['nodes']['who'].update(lane=0,row=11,label='Schedule follow-up\nfor patient now?')
  graph['nodes']['end'].update(lane=1,row=12)
  graph['nodes']['bookingend']={'lane':1,'row':16,'kind':'end','label':''}
  graph['nodes']['pending']['label']='Save Pending follow-up; separate appointment approval is required'
  graph['edges']=[e for e in graph['edges'] if e[0]!='who' and e[:2]!=['followup','end']]
  graph['edges'] += [['approved','followup',''],['rejected','rejectend',''],['recommend','who',''],['who','staffbook','Yes'],['who','end','No: patient may book later'],['pending','bookingend',''],['followup','end','No']]
 if graph['name']=='activity-d-history-reports':graph['lanes']=['Authorized Staff','System']
LAYOUT={
'activity-a-account-access':{'start':(0,2),'action':(1,2),'register':(2,0),'details':(3,0),'sendreg':(4,0),'codereg':(5,0),'validreg':(6,0),'created':(7,0),'fixdetails':(3,1),'retryreg':(6,1),'login':(3,2),'validlogin':(4,2),'dashboard':(5,2),'endlogin':(6,2),'forgot':(4,3),'email':(2,4),'sendreset':(3,4),'codereset':(4,4),'validreset':(5,4),'new':(6,4),'validnew':(7,4),'save':(8,4),'return':(9,4),'retryreset':(5,5),'fixnew':(7,5),'current':(2,6),'match':(3,6),'fixcurrent':(4,6)},
'activity-b-booking-availability':{'start':(0,1),'date':(1,1),'service':(2,1),'dentist':(3,1),'calculate':(4,1),'available':(5,1),'choose':(6,1),'review':(7,1),'recheck':(8,1),'change':(5,0),'retry':(8,0),'save':(8,3),'notify':(7,3),'track':(6,3),'end':(5,3)},
'activity-c-status-followups':{'start':(0,0),'select':(1,0),'action':(2,0),'review':(3,0),'approve':(4,0),'approved':(5,0),'confirmed':(6,0),'followup':(7,0),'end':(8,0),'reason':(4,1),'reasonvalid':(5,1),'rejected':(6,1),'rejectedview':(7,1),'rejectend':(8,1),'fixreason':(5,2),'form':(2,3),'valid':(3,3),'recommend':(4,3),'read':(5,3),'who':(6,3),'staffbook':(7,3),'patientbook':(6,4),'slot':(8,3),'pending':(9,3),'pendingview':(9,4),'reviewagain':(9,5),'retry':(8,4),'fix':(3,4)},
'activity-d-history-reports':{'start':(0,2),'type':(1,2),'patient':(2,0),'history':(3,0),'export':(4,0),'single':(5,0),'finish':(4,1),'endview':(5,1),'all':(2,2),'authorized':(3,2),'allbuild':(4,2),'denied':(3,3),'enddenied':(4,3),'owner':(2,4),'ownercheck':(3,4),'aggregate':(4,4),'ownerdenied':(3,5),'ownerend':(4,5),'preview':(6,2),'review':(7,2),'print':(8,2),'dialog':(8,3),'save':(8,4),'end':(9,4)}}
SHORT={'register':'Enter registration details, password and confirmation','sendreset':'Send reset OTP to registered email','return':'Return to sign in','current':'Enter registered email and current password','fixcurrent':'Correct credentials or choose Forgot password?','pending':'Save Pending appointment; link recommendation','reviewagain':'Review follow-up appointment request','form':'Enter follow-up details and care note','all':'Choose all-patient export; confirm scope','allbuild':'Retrieve all patient records','owner':'Choose Export overview report','ownerdenied':'Overview report unavailable for this role'}
def main(g):
 pos=LAYOUT[g['name']]
 # Vertical actor swimlanes: human actors at the left, System at the right.
 slots={};bands=[]
 lane_names=list(g['lanes'])
 order=sorted(range(len(lane_names)),key=lambda lane: 2 if lane_names[lane]=='System' else 0 if lane_names[lane]=='Patient' else 1)
 H=500+max(n['row'] for n in g['nodes'].values())*180
 W=max(4000,math.ceil(H*1.5/20)*20)
 lane_width=(W-70)/len(order)
 for index,lane in enumerate(order):bands.append((35+index*lane_width,lane_width,lane_names[lane]))
 nodes={}
 for id,n in g['nodes'].items():
  index=order.index(n['lane']);band_x,band_w,_=bands[index]
  x=round((band_x+band_w/2)/20)*20;y=320+n['row']*180
  w,h=(32,32) if n['kind'] in ('start','end') else (660,130) if n['kind']=='decision' else (720,120)
  nodes[id]=(x,y,w,h)
  assert band_x<x-w/2 and x+w/2<band_x+band_w, f'{id} falls outside its swimlane'
 step=20;used={};bounds=(int(W/step)-3,int((H-100)/step))
 def blocked(p):
  x,y=p[0]*step,p[1]*step
  return any(abs(x-cx)<w/2+20 and abs(y-cy)<h/2+20 for cx,cy,w,h in nodes.values())
 def ports(id):
  x,y,w,h=nodes[id]
  return [((round((x+w/2+40)/step),round(y/step)),(x+w/2,y)),((round(x/step),round((y+h/2+40)/step)),(x,y+h/2)),((round((x-w/2-40)/step),round(y/step)),(x-w/2,y)),((round(x/step),round((y-h/2-40)/step)),(x,y-h/2))]
 def route(a,b):
  starts=ports(a);ends=ports(b);targets=dict(ends);heap=[];dist={};prev={}
  for p,actual in starts:
   state=(*p,-1);dist[state]=0;heapq.heappush(heap,(0,0,state));prev[state]=None
  final=None
  while heap:
   _,cost,state=heapq.heappop(heap)
   if cost!=dist[state]:continue
   x,y,d=state
   if (x,y) in targets:final=state;break
   for nd,(dx,dy) in enumerate(((1,0),(0,1),(-1,0),(0,-1))):
    p=(x+dx,y+dy)
    if p[0]<3 or p[0]>bounds[0] or p[1]<13 or p[1]>bounds[1] or blocked(p):continue
    ns=(*p,nd);nc=cost+1+(4 if d!=-1 and nd!=d else 0)+used.get(p,0)*6
    if nc<dist.get(ns,1e9):
     dist[ns]=nc;prev[ns]=state;heur=min(abs(p[0]-t[0])+abs(p[1]-t[1]) for t in targets);heapq.heappush(heap,(nc+heur,nc,ns))
  if not final:raise RuntimeError('No route '+a+' '+b)
  chain=[];p=final
  while p is not None:chain.append((p[0],p[1]));p=prev[p]
  chain.reverse();pts=[dict(starts)[chain[0]]]+[(x*step,y*step) for x,y in chain]+[targets[chain[-1]]]
  for p in chain:used[p]=used.get(p,0)+1
  simple=[pts[0]]
  for i in range(1,len(pts)-1):
   a0=simple[-1];b0=pts[i];c0=pts[i+1]
   if (b0[0]-a0[0])*(c0[1]-b0[1])!=(b0[1]-a0[1])*(c0[0]-b0[0]):simple.append(b0)
  simple.append(pts[-1]);return simple
 parts=[f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}"><title>{escape(g["title"])}</title><defs><marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="9" markerHeight="9" orient="auto"><path d="M1 1 L9 5 L1 9" fill="white" stroke="black" stroke-width="1.5"/></marker></defs><rect width="100%" height="100%" fill="white"/><g font-family="Arial,Helvetica,sans-serif" fill="black">']
 def text(x,y,t,size=22,bold=False):parts.append(f'<text x="{x}" y="{y}" text-anchor="middle" font-size="{size}" font-weight="{700 if bold else 400}">{escape(t)}</text>')
 text(W/2,65,g['title'],44,True);text(W/2,110,'Each swimlane identifies who performs the action. Follow arrows and labeled branches.',26)
 for x,width,name in bands:
  parts.append(f'<rect x="{x}" y="160" width="{width}" height="{H-220}" fill="none" stroke="black" stroke-width="2"/>')
  parts.append(f'<line x1="{x}" y1="235" x2="{x+width}" y2="235" stroke="black" stroke-width="2"/>')
  text(x+width/2,208,name,38,True)
 labels=[]
 edges=sorted(g['edges'],key=lambda e:abs(nodes[e[0]][0]-nodes[e[1]][0])+abs(nodes[e[0]][1]-nodes[e[1]][1]))
 for a,b,label in edges:
  pts=route(a,b)
  points=' '.join(f'{x},{y}' for x,y in pts)
  # A white under-stroke separates unavoidable crossings from real junctions.
  parts.append(f'<polyline points="{points}" fill="none" stroke="white" stroke-width="7"/>')
  parts.append(f'<polyline points="{points}" fill="none" stroke="black" stroke-width="2" marker-end="url(#arrow)"/>')
  if label:
   p,q=max(zip(pts,pts[1:]),key=lambda v:abs(v[0][0]-v[1][0])+abs(v[0][1]-v[1][1]));labels.append(((p[0]+q[0])/2,(p[1]+q[1])/2-10,label))
 for id,n in g['nodes'].items():
  x,y,w,h=nodes[id];kind=n['kind']
  if kind in ('start','end'):
   if kind=='end':parts.append(f'<circle cx="{x}" cy="{y}" r="17" fill="white" stroke="black" stroke-width="2"/>')
   parts.append(f'<circle cx="{x}" cy="{y}" r="11" fill="black"/>');continue
  if kind=='decision':parts.append(f'<polygon points="{x},{y-h/2} {x+w/2},{y} {x},{y+h/2} {x-w/2},{y}" fill="white" stroke="black" stroke-width="2"/>')
  else:parts.append(f'<rect x="{x-w/2}" y="{y-h/2}" width="{w}" height="{h}" rx="9" fill="white" stroke="black" stroke-width="2"/>')
  label=(n['label'] if id=='pending' and g['name']=='activity-c-status-followups' else SHORT.get(id,n['label'])).replace('\n',' ');lines=textwrap.wrap(label,42 if kind!='decision' else 30)
  for i,line in enumerate(lines):text(x,y-(len(lines)-1)*16+i*32+9,line,28)
 for x,y,label in labels:parts.append(f'<text x="{x}" y="{y}" text-anchor="middle" font-size="24" font-weight="700" stroke="white" stroke-width="8" paint-order="stroke" stroke-linejoin="round">{escape(label)}</text>')
 notes={
 'activity-a-account-access':'Password is supplied before registration OTP. Normal login needs no OTP. Forgot password? is available directly on the login page.',
 'activity-b-booking-availability':'Whole visits must fit: Mon–Sat, 9 AM–12 PM / 1–5 PM; next 90 days; no dentist/patient overlaps or blocked dates. Starts every 30 minutes.',
 'activity-c-status-followups':'Authorized Staff includes staff and owner. Approved is shown as Confirmed to patients. Recommendations do not reserve time; patients may book through flow B.',
 'activity-d-history-reports':'Authorized Staff includes staff and owner. All-patient logs include inactive and unbooked patients. Overview export is owner-only and contains aggregate data.'}
 text(W/2,H-68,notes[g['name']],20)
 text(W/2,H-28,'Solid circle = start   •   Double circle = end   •   Diamond = decision   •   Swimlane = responsible role',18)
 parts.append('</g></svg>');(OUT/(g['name']+'.svg')).write_text(''.join(parts),encoding='utf-8')
 print(g['name'],W,H,len(edges),'routed connections')
for g in graphs:main(g)

def usecase():
 W,H=3400,2000
 parts=[f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}"><title>Appointment system use-case diagram</title><defs><marker id="inherit" markerWidth="16" markerHeight="16" refX="15" refY="8" orient="auto"><path d="M1 1 L15 8 L1 15 Z" fill="white" stroke="black" stroke-width="1.5"/></marker></defs><rect width="100%" height="100%" fill="white"/><g font-family="Arial,Helvetica,sans-serif" fill="black">']
 def text(x,y,label,size=24,bold=False):
  lines=label.split('\n')
  for i,line in enumerate(lines):parts.append(f'<text x="{x}" y="{y+i*29}" text-anchor="middle" font-size="{size}" font-weight="{700 if bold else 400}">{escape(line)}</text>')
 def line(points):parts.append('<polyline points="'+' '.join(f'{x},{y}' for x,y in points)+'" fill="none" stroke="black" stroke-width="2"/>')
 def oval(x,y,label,w=680):
  parts.append(f'<ellipse cx="{x}" cy="{y}" rx="{w/2}" ry="49" fill="white" stroke="black" stroke-width="2"/>')
  text(x,y-(len(label.split('\n'))-1)*14+8,label)
 text(W/2,66,'NB MAGBANUA DENTAL CLINIC — USE-CASE DIAGRAM',36,True)
 roles=[(650,'Patient'),(1700,'Authorized Staff'),(2750,'Clinic owner')]
 for x,role in roles:
  parts.append(f'<circle cx="{x}" cy="175" r="27" fill="white" stroke="black" stroke-width="2"/>')
  line([(x,202),(x,275)]);line([(x-48,228),(x+48,228)]);line([(x,275),(x-42,328)]);line([(x,275),(x+42,328)])
  text(x,373,role,28,True)
 parts.append('<path d="M2698 228 H1755" fill="none" stroke="black" stroke-width="2" marker-end="url(#inherit)"/>')
 text(2210,207,'inherits staff capabilities',21)
 parts.append('<rect x="100" y="420" width="3200" height="1490" fill="none" stroke="black" stroke-width="2"/>')
 text(W/2,465,'APPOINTMENT MANAGEMENT SYSTEM',27,True)
 groups=[(650,'PATIENT ACTIONS',[
 'Register account with email OTP','Browse services and dentist availability','Submit appointment request','View status and rejection reason','Request cancellation or rescheduling','Respond to a proposed appointment time','View / book follow-up recommendation','View own appointment and service history','View own notifications']),
 (1700,'STAFF OPERATIONS',[
 'Book appointments for patients','Approve / reject requests with reason','Review cancellation and reschedule requests','Propose times; mark eligible visits Completed','Manage dentist availability and new bookings','Manage follow-up recommendations','View records; export one / all patient logs','View accounts, notifications and overview']),
 (2750,'OWNER-ONLY ACTIONS',[
 'Grant or remove staff access','Manage / archive services and dentist profiles','Set service prices and estimated durations','View analytics; export overview report'])]
 for x,title,labels in groups:
  text(x,520,title,25,True);bus=x-410
  line([(x-48,228),(bus,228),(bus,600+120*(len(labels)-1))])
  for i,label in enumerate(labels):
   y=600+120*i;line([(bus,y),(x-340,y)]);oval(x,y,label)
 # Shared account access is associated with patient and staff; owner inherits staff.
 oval(1700,1800,'Log in / log out • Update own profile\nChange password with OTP • Recover forgotten password',1900)
 line([(240,1560),(240,1800),(750,1800)]);line([(1290,1440),(1290,1705),(1700,1705),(1700,1751)])
 text(2750,1210,'ROLE NOTES',24,True)
 text(2750,1260,'Public registration creates patient accounts.\nOnly the owner grants staff access.\n\nDentists are profiles, not account users.\nDentist email approval is not implemented.\n\nThe owner can also perform staff operations.',22)
 text(W/2,1960,'Solid line = actor association   •   Hollow triangle = owner inherits staff capabilities   •   Use cases do not represent workflow order',21)
 parts.append('</g></svg>');(OUT/'use-case-current-system.svg').write_text(''.join(parts),encoding='utf-8')
usecase()
