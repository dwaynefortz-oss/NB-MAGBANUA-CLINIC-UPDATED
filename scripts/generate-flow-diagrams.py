from pathlib import Path
from xml.sax.saxutils import escape
import textwrap

OUT = Path('docs/diagrams')
OUT.mkdir(parents=True, exist_ok=True)
INK = '#203b50'
BLUE = '#e7f1f8'

class SVG:
    def __init__(self,w,h,title,subtitle):
        self.w,self.h=w,h
        self.parts=[f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}" role="img"><title>{escape(title)}</title><desc>{escape(subtitle)}</desc><defs><marker id="arrow" markerWidth="10" markerHeight="10" refX="9" refY="5" orient="auto"><path d="M0,1 L9,5 L0,9 Z" fill="{INK}"/></marker><marker id="inherit" markerWidth="14" markerHeight="14" refX="13" refY="7" orient="auto"><path d="M1,1 L13,7 L1,13 Z" fill="white" stroke="{INK}" stroke-width="1.3"/></marker></defs><rect width="100%" height="100%" fill="white"/><g font-family="Arial, Helvetica, sans-serif" fill="{INK}">']
        self.text(w/2,47,title,29,bold=True)
        self.text(w/2,80,subtitle,16,color='#50697a')
    def text(self,x,y,text,size=17,bold=False,color=INK,anchor='middle',wrap=None):
        lines=[]
        for line in text.split('\n'):
            lines.extend(textwrap.wrap(line,wrap,break_long_words=False) if wrap else [line])
        for i,line in enumerate(lines):
            self.parts.append(f'<text x="{x}" y="{y+i*size*1.3}" font-size="{size}" text-anchor="{anchor}" font-weight="{700 if bold else 400}" fill="{color}">{escape(line)}</text>')
        return len(lines)
    def rect(self,x,y,w,h,fill='white',r=0,stroke='#8ca6b9'):
        self.parts.append(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{r}" fill="{fill}" stroke="{stroke}" stroke-width="1.5"/>')
    def line(self,points,label='',arrow=True,color=INK,dashed=False):
        pts=' '.join(f'{x},{y}' for x,y in points)
        self.parts.append(f'<polyline points="{pts}" fill="none" stroke="{color}" stroke-width="1.7" stroke-linejoin="round"'+(' marker-end="url(#arrow)"' if arrow else '')+(' stroke-dasharray="6 5"' if dashed else '')+'/>')
        if label:
            a,b=max(zip(points,points[1:]),key=lambda pair:abs(pair[0][0]-pair[1][0])+abs(pair[0][1]-pair[1][1]))
            vertical=a[0]==b[0]
            self.text((a[0]+b[0])/2+(24 if vertical else 0),(a[1]+b[1])/2+(5 if vertical else -8),label,14,bold=True)
    def save(self,name):
        (OUT/(name+'.svg')).write_text(''.join(self.parts)+'</g></svg>',encoding='utf-8')

class Flow:
    def __init__(self,svg,x,y,w,h,title,lanes=('Patient','System'),step=103):
        self.s,self.x,self.y,self.w,self.h,self.step=svg,x,y,w,h,step
        self.lanes=lanes;self.cw=w/len(lanes);self.nodes={}
        svg.rect(x,y,w,h)
        svg.rect(x,y,w,48,BLUE)
        svg.text(x+w/2,y+31,title,20,bold=True)
        for i,lane in enumerate(lanes):
            svg.rect(x+i*self.cw,y+48,self.cw,42,'#f2f6f9')
            svg.text(x+(i+.5)*self.cw,y+75,lane,16,bold=True)
            if i: svg.line([(x+i*self.cw,y+90),(x+i*self.cw,y+h)],arrow=False,color='#bbcad4')
    def node(self,id,lane,row,label='',kind='action',width=None):
        cx=self.x+(lane+.5)*self.cw;cy=self.y+125+row*self.step
        w=width or min(self.cw-90,310);h=62
        if kind=='decision':w=min(w,260);h=86
        if kind in ('start','end'):w=h=20
        self.nodes[id]=(cx,cy,w,h)
        if kind in ('start','end'):
            if kind=='end':self.s.parts.append(f'<circle cx="{cx}" cy="{cy}" r="15" fill="white" stroke="{INK}" stroke-width="2"/>')
            self.s.parts.append(f'<circle cx="{cx}" cy="{cy}" r="9" fill="{INK}"/>')
        elif kind=='decision':
            self.s.parts.append(f'<polygon points="{cx},{cy-h/2} {cx+w/2},{cy} {cx},{cy+h/2} {cx-w/2},{cy}" fill="#fff9e9" stroke="{INK}" stroke-width="1.5"/>')
            lines=label.split('\n');self.s.text(cx,cy-(len(lines)-1)*10+5,label,15,bold=True)
        else:
            self.s.rect(cx-w/2,cy-h/2,w,h,'white',10,INK)
            lines=label.split('\n');self.s.text(cx,cy-(len(lines)-1)*10+5,label,16)
    def edge(self,a,b,label='',mode='down',gutter=None):
        ax,ay,aw,ah=self.nodes[a];bx,by,bw,bh=self.nodes[b]
        if mode=='side':
            sign=1 if bx>ax else -1
            self.s.line([(ax+sign*aw/2,ay),(bx-sign*bw/2,by)],label)
        elif mode=='right':
            self.s.line([(ax+aw/2,ay),(bx,ay),(bx,by-bh/2)],label)
        elif mode=='into-right':
            self.s.line([(ax,ay+ah/2),(ax,by),(bx+bw/2,by)],label)
        elif mode=='loop':
            gx=self.x+22 if gutter is None else gutter
            self.s.line([(ax-aw/2,ay),(gx,ay),(gx,by),(bx-bw/2,by)],label)
        else:
            mid=(ay+ah/2+by-bh/2)/2
            self.s.line([(ax,ay+ah/2),(ax,mid),(bx,mid),(bx,by-bh/2)],label)
    def chain(self,*ids):
        for a,b in zip(ids,ids[1:]):self.edge(a,b)
    def note(self,text):
        self.s.text(self.x+22,self.y+self.h-31,text,13,anchor='start',wrap=int((self.w-44)/7))

def auth():
    s=SVG(1880,2720,'A. Account registration, login and password access','Implemented flows • Email OTP is required for registration and password reset; ordinary login does not require OTP.')
    f=Flow(s,30,120,900,1220,'A1. Patient registration',step=117)
    for args in [('start',0,0,'','start'),('form',0,1,'Enter name, email, optional phone,\npassword and confirmation'),('valid',1,2,'Details\nvalid?','decision'),('fix',0,2,'Correct registration details'),('send',1,3,'Send six-digit email OTP'),('code',0,4,'Enter latest OTP'),('otp',1,5,'OTP\nvalid?','decision'),('retry',0,5,'Retry code or request resend'),('create',1,6,'Create active patient account'),('login',0,7,'Return to sign-in page'),('end',0,8,'','end')]:f.node(*args)
    f.chain('start','form','valid');f.edge('valid','fix','No','side');f.edge('fix','form',mode='loop');f.edge('valid','send','Yes');f.chain('send','code','otp');f.edge('otp','retry','No','side');f.edge('retry','code',mode='loop');f.edge('otp','create','Yes');f.chain('create','login','end')
    f.note('Invalid/duplicate details do not create an account. Password is chosen before OTP verification.')
    f=Flow(s,950,120,900,1220,'A2. Login — patient, staff or owner',('Account holder','System'),step=117)
    for args in [('start',0,0,'','start'),('enter',0,1,'Enter username/email\nand password'),('valid',1,2,'Credentials\nvalid?','decision'),('fix',0,2,'Correct credentials and retry'),('access',1,3,'Open dashboard for account role'),('end',0,4,'','end')]:f.node(*args)
    f.chain('start','enter','valid');f.edge('valid','fix','No','side');f.edge('fix','enter',mode='loop');f.edge('valid','access','Yes');f.edge('access','end')
    s.text(1400,1040,'Forgot password? is available directly on the login page.',16)
    s.text(1400,1070,'Use the email recovery flow below; a failed login is not required.',15)
    f=Flow(s,30,1370,900,1290,'A3. Forgot password — email recovery',('Account holder','System'),step=111)
    for args in [('start',0,0,'','start'),('email',0,1,'Select Forgot password?\nand enter registered email'),('send',1,2,'Acknowledge request; send OTP\nonly to an eligible account'),('code',0,3,'Enter latest OTP'),('valid',1,4,'OTP\nvalid?','decision'),('retry',0,4,'Retry code or request resend'),('new',0,5,'Enter new password\nand confirmation'),('pass',1,6,'New password\nvalid?','decision'),('fix',0,6,'Correct new password'),('save',1,7,'Save password; end all sessions\nand consume authorization'),('login',0,8,'Sign in with new password'),('end',0,9,'','end')]:f.node(*args)
    f.chain('start','email','send','code','valid');f.edge('valid','retry','No','side');f.edge('retry','code',mode='loop');f.edge('valid','new','Yes');f.edge('new','pass');f.edge('pass','fix','No','side');f.edge('fix','new',mode='loop');f.edge('pass','save','Yes');f.chain('save','login','end')
    f.note('OTP: 10-minute validity, limited attempts and resend cooldown. Unknown email receives a generic acknowledgement.')
    f=Flow(s,950,1370,900,1290,'A4. Change password — signed-in profile',('Account holder','System'),step=111)
    for args in [('start',0,0,'','start'),('credentials',0,1,'Enter registered email\nand current password'),('match',1,2,'Credentials match\nsigned-in account?','decision'),('fix',0,2,'Correct credentials, or select\nForgot password? → A3'),('send',1,3,'Send email OTP; do not yet\nauthorize password reset'),('code',0,4,'Enter latest OTP'),('valid',1,5,'OTP and session\nvalid?','decision'),('retry',0,5,'Retry/resend; sign in again\nif session is no longer valid'),('new',0,6,'Enter new password\nand confirmation'),('save',1,7,'Validate new password; save it\nand end all account sessions'),('login',0,8,'Sign in with new password'),('end',0,9,'','end')]:f.node(*args)
    f.chain('start','credentials','match');f.edge('match','fix','No','side');f.edge('fix','credentials',mode='loop');f.edge('match','send','Yes');f.chain('send','code','valid');f.edge('valid','retry','No','side');f.edge('retry','code',mode='loop');f.edge('valid','new','Yes');f.chain('new','save','login','end')
    f.note('An invalid new password stays on the form for correction. The signed-in change flow is session-bound.')
    s.save('activity-a-account-access')

def booking():
    s=SVG(1500,1840,'B. Appointment booking and dentist availability','Patient confirms a request; staff or owner approval is a separate step. See Diagram C.')
    f=Flow(s,35,120,1430,1660,'Online appointment request',step=110)
    nodes=[('start',0,0,'','start'),('date',0,1,'Choose appointment date'),('service',0,2,'Choose dental service'),('dentist',0,3,'Choose dentist'),('calculate',1,4,'Calculate times using service\nduration and dentist availability'),('available',1,5,'Any fitting time\navailable?','decision'),('change',0,5,'Change date, service or dentist'),('choose',0,6,'Choose start/end time;\nenter optional clinic notes'),('review',0,7,'Review and confirm request'),('recheck',1,8,'Slot still available\nand duration unchanged?','decision'),('retry',0,8,'Refresh availability\nand choose another time'),('save',1,9,'Save appointment as Pending\nwith reserved service duration'),('notify',1,10,'Notify patient and, for a patient\nrequest, clinic staff/owner'),('track',0,11,'View request in My appointments\nand await clinic decision'),('end',0,12,'','end')]
    for args in nodes:f.node(*args)
    f.chain('start','date','service','dentist','calculate','available');f.edge('available','change','No','side');f.edge('change','date',mode='loop');f.edge('available','choose','Yes');f.chain('choose','review','recheck');f.edge('recheck','retry','No','side');f.edge('retry','date',mode='loop',gutter=90);f.edge('recheck','save','Yes');f.chain('save','notify','track','end')
    f.note('Availability refreshes when date, service or dentist changes. Cancelling review returns to the booking form.')
    s.text(750,1804,'Checks: Mon–Sat • next 90 days • 9 AM–12 PM / 1–5 PM • no overlaps • blocked dates respected • up to 4 hours online',15)
    s.save('activity-b-booking-availability')

def status():
    s=SVG(1700,2670,'C. Appointment decisions and follow-up recommendations','Separate workflows: approval does not automatically create a follow-up. Notifications here are in-app, not dentist emails.')
    f=Flow(s,35,120,1630,1200,'C1. Approve or reject a Pending appointment',('Staff / Clinic owner','System','Patient'),step=114)
    for args in [('start',0,0,'','start'),('review',0,1,'Open and review Pending request'),('decision',0,2,'Approve\nrequest?','decision'),('approve',1,3,'Save as Approved;\nnotify patient'),('confirmed',2,4,'See Confirmed appointment'),('endyes',2,5,'','end'),('reason',0,3,'Choose Reject request;\nenter reason (required)'),('valid',1,5,'Rejection reason\nvalid?','decision'),('fix',0,5,'Enter 1–1,000 characters'),('reject',1,6,'Save as Rejected with reason;\nnotify patient with explanation'),('read',2,7,'View Rejected tab, reason\nand appointment details'),('endno',2,8,'','end')]:f.node(*args)
    f.chain('start','review','decision');f.edge('decision','approve','Yes','right');f.chain('approve','confirmed','endyes');f.edge('decision','reason','No');f.edge('reason','valid');f.edge('valid','fix','No','side');f.edge('fix','reason',mode='loop');f.edge('valid','reject','Yes');f.chain('reject','read','endno')
    f.note('Staff perform routine decisions; the owner retains the same capability. No dentist login or automated dentist-email approval exists.')
    f=Flow(s,35,1350,1630,1220,'C2. Optional follow-up recommendation and booking',('Staff / Clinic owner','System','Patient'),step=112)
    for args in [('start',0,0,'','start'),('recommend',0,1,'Choose patient, service, dentist,\nrecommended time and care note'),('valid',1,2,'Recommendation\nvalid?','decision'),('fix',0,2,'Correct recommendation details'),('save',1,3,'Save recommendation; notify\npatient (time is not reserved)'),('review',2,4,'View recommendation'),('staffbook',0,4,'Alternatively: schedule follow-up\nfor the patient'),('book',2,5,'Choose Schedule visit;\nreview and confirm request'),('available',1,6,'Booking still\navailable?','decision'),('retry',0,6,'Offer another valid date/time;\npatient can also choose another'),('pending',1,7,'Create Pending appointment;\nlink recommendation to booking'),('view',2,8,'View Pending visit; await\nclinic approval → C1'),('end',2,9,'','end')]:f.node(*args)
    f.node('who',1,4,'Booking\nactor?','decision')
    f.chain('start','recommend','valid');f.edge('valid','fix','No','side');f.edge('fix','recommend',mode='loop');f.edge('valid','save','Yes');f.edge('save','who');f.edge('who','review','Patient','side');f.chain('review','book','available');f.edge('who','staffbook','Staff / owner','side');f.edge('staffbook','available');f.edge('available','retry','No','side');f.edge('retry','recommend',mode='loop',gutter=95);f.edge('available','pending','Yes');f.chain('pending','view','end')
    f.note('Active unbooked recommendations may be edited or withdrawn. Existing visits and past records remain available.')
    s.text(850,2616,'Other implemented paths: patient cancellation/reschedule requests → staff review; staff time proposals → patient accepts/declines.',15)
    s.text(850,2644,'The current booking stays until the change is accepted. Confirmed visits can later be marked Completed; future visits cannot.',15)
    s.save('activity-c-status-followups')

def history():
    s=SVG(2460,1510,'D. Patient history, patient logs and owner overview reports','Reports are separate: patient logs contain patient records; the owner overview contains aggregate statistics only.')
    titles=['D1. One patient’s history and log','D2. All patient records export','D3. Owner overview report']
    for i,title in enumerate(titles):
        actor='Clinic owner only' if i==2 else 'Staff / Clinic owner'
        f=Flow(s,25+i*815,120,790,1310,title,(actor,'System'),step=110)
        if i==0:
            ns=[('start',0,0,'','start'),('access',0,1,'Open Patients; search\nand select a patient'),('history',1,2,'Display patient appointment\nhistory and current records'),('choice',0,3,'Export\nlog?','decision'),('finish',0,4,'Finish viewing records'),('endno',0,5,'','end'),('preview',1,4,'Generate patient log\nand open print preview'),('print',0,6,'Choose Print / Save as PDF'),('dialog',1,7,'Open browser print dialog'),('save',0,8,'Print report or save PDF'),('end',0,9,'','end')]
            for args in ns:f.node(*args)
            f.chain('start','access','history','choice');f.edge('choice','finish','No');f.edge('finish','endno');f.edge('choice','preview','Yes','right');f.edge('preview','print',mode='into-right');f.chain('print','dialog','save','end')
            f.note('Patients may view their own histories in the portal, but do not receive staff patient-log export controls.')
        elif i==1:
            ns=[('start',0,0,'','start'),('access',0,1,'Open Patients; choose\nExport all patient records'),('confirm',0,2,'Review scope and confirm export'),('load',1,3,'Retrieve all patient records,\nincluding inactive accounts'),('preview',1,4,'Generate all-patient\nprint preview'),('review',0,5,'Review patient tables'),('print',0,6,'Choose Print / Save as PDF'),('dialog',1,7,'Open browser print dialog'),('save',0,8,'Print report or save PDF'),('end',0,9,'','end')]
            for args in ns:f.node(*args)
            f.chain(*[n[0] for n in ns]);f.note('Includes patients with no appointments. Credentials are excluded. Search filters do not limit the all-patient report.')
        else:
            ns=[('start',0,0,'','start'),('access',0,1,'Open owner Overview'),('export',0,2,'Choose Export overview report'),('aggregate',1,3,'Build monthly KPI summary\nand six-month chart aggregates'),('preview',1,4,'Open branded report preview\nwith reporting dates and counts'),('review',0,5,'Review four metrics\nand three charts'),('print',0,6,'Choose Print / Save as PDF'),('dialog',1,7,'Open browser print dialog'),('save',0,8,'Print report or save PDF'),('end',0,9,'','end')]
            for args in ns:f.node(*args)
            f.chain(*[n[0] for n in ns]);f.note('Owner only. No patient names, contact information, appointment notes or individual patient histories are included.')
    s.text(1230,1473,'All paths support closing the preview without printing. Temporary print content is removed when the preview closes.',16)
    s.save('activity-d-history-reports')

def usecase():
    s=SVG(2400,1870,'Use case diagram — Dental clinic appointment system','Current roles and permissions. The owner inherits staff capabilities. Associations show access, not execution order.')
    s.rect(60,410,2280,1360,'#fcfdff',0,INK)
    s.text(1200,449,'NB MAGBANUA DENTAL CLINIC — SYSTEM BOUNDARY',21,bold=True)
    def actor(x,y,label):
        s.parts.append(f'<circle cx="{x}" cy="{y}" r="25" fill="white" stroke="{INK}" stroke-width="2"/>')
        s.line([(x,y+25),(x,y+95)],arrow=False);s.line([(x-48,y+50),(x+48,y+50)],arrow=False);s.line([(x,y+95),(x-42,y+146)],arrow=False);s.line([(x,y+95),(x+42,y+146)],arrow=False)
        s.text(x,y+180,label,23,bold=True)
    def case(x,y,label,w=430):
        s.parts.append(f'<ellipse cx="{x}" cy="{y}" rx="{w/2}" ry="39" fill="white" stroke="{INK}" stroke-width="1.6"/>')
        lines=label.split('\n');s.text(x,y-(len(lines)-1)*11+6,label,18)
    actor(450,155,'Patient');actor(1220,155,'Staff');actor(1990,155,'Clinic owner')
    s.parts.append(f'<path d="M1942,205 L1270,205" fill="none" stroke="{INK}" stroke-width="1.8" marker-end="url(#inherit)"/>')
    s.text(1600,188,'inherits staff capabilities',16)
    case(1210,525,'Log in / log out; change password with email OTP;\nrecover forgotten password; update own profile',830)
    s.line([(498,205),(740,205),(740,525),(795,525)],arrow=False)
    s.line([(1172,205),(795,365),(795,525)],arrow=False)
    groups=[(450,120,'PATIENT ACTIONS',[
        'Register patient account\nwith email OTP','Browse services and\ndentist availability','Submit appointment request','View status and\nrejection reason','Request cancellation\nor rescheduling','Respond to proposed\nappointment time','View / book follow-up\nrecommendation','View own appointment\nand service history','View own notifications']),
        (1220,890,'STAFF OPERATIONS',[
        'Book appointments\nfor patients','Approve / reject requests\nwith rejection reason','Manage cancellation\nand reschedule requests','Propose new times; mark\neligible visits Completed','Manage dentist calendars\nand pause new bookings','Create / edit / withdraw\nfollow-up recommendations','View patient records; export\none or all patient logs','View notifications, account list\nand operational overview']),
        (1990,1660,'OWNER-ONLY ACTIONS',[
        'Grant / remove staff access','Add / edit / archive / restore\nservices and dentist profiles','Set service prices and\nestimated booking durations','View owner analytics;\nexport overview report'])]
    for x,gutter,title,labels in groups:
        s.text(x,620,title,18,bold=True,color='#50697a')
        for i,label in enumerate(labels):
            y=700+i*119
            case(x,y,label)
            # Shared association routes stay in the empty margin beside each role column.
            s.line([(x-48,205),(gutter,205),(gutter,y),(x-215,y)],arrow=False)
    s.rect(1750,1235,505,390,'#edf5fa',8,'#bdcddb')
    s.text(2002,1278,'IMPLEMENTATION NOTES',18,bold=True)
    s.text(1773,1320,'Public registration creates patients only.\nStaff access is granted by the owner.\n\nDentists are managed profiles, not logins.\nDentist email approval is not implemented.\n\nAppointment updates are in-app.\nEmail is used for account OTP verification.\n\nOwner overview export excludes patient\nnames, contact details and visit notes.',16,anchor='start')
    s.text(1200,1815,'Solid lines = actor associations. Hollow triangle = actor generalization (owner → staff). Activity diagrams A–D show workflow order.',16)
    s.save('use-case-current-system')

if __name__ == '__main__':
    usecase();auth();booking();status();history()
    print('Generated five SVG diagram sources in docs/diagrams.')
