"""Unified black-and-white diagrams matching the user's supplied style."""
from pathlib import Path
import runpy
import re

base=runpy.run_path(str(Path(__file__).with_name('generate-flow-diagrams.py')))
SVG,Flow=base['SVG'],base['Flow']
OUT=Path('docs/diagrams')

def right_loop(f,a,b,label='',gutter=None):
    ax,ay,aw,ah=f.nodes[a];bx,by,bw,bh=f.nodes[b]
    gx=gutter or f.x+f.w-28
    f.s.line([(ax+aw/2,ay),(gx,ay),(gx,by),(bx+bw/2,by)],label)

def left_route(f,a,b,label='',gutter=None):
    f.edge(a,b,label,mode='loop',gutter=gutter)

def account():
    s=SVG(1800,3230,'A. Registration, login and password management','Single connected activity flow — patient, staff and owner account access')
    f=Flow(s,35,120,1730,3020,'Account access',('Account holder','System'),step=135)
    nodes=[('start',0,0,'','start'),('action',0,1,'Select\naction','decision'),('register',0,2,'Fill patient registration form,\nincluding password and confirmation'),('details',1,3,'Registration\nvalid?','decision'),('fixdetails',0,3,'Correct registration details'),('sendreg',1,4,'Send registration OTP by email'),('codereg',0,5,'Enter registration OTP'),('validreg',1,6,'OTP\nvalid?','decision'),('retryreg',0,6,'Retry code or request resend'),('created',1,7,'Create active patient account'),('login',0,8,'Enter login username/email\nand password'),('validlogin',1,9,'Credentials\nvalid?','decision'),('forgot',0,10,'Forgot\npassword?','decision'),('dashboard',1,10,'Open dashboard for account role'),('endlogin',1,11,'','end'),('email',0,11,'Enter registered email'),('sendreset',1,12,'Send password-reset OTP\nto eligible registered email'),('codereset',0,13,'Enter password-reset OTP'),('validreset',1,14,'OTP and applicable\nsession valid?','decision'),('retryreset',0,14,'Retry / resend code; restart\nif session has expired'),('new',0,15,'Enter new password\nand confirmation'),('validnew',1,16,'New password\nvalid?','decision'),('fixnew',0,16,'Correct new password'),('save',1,17,'Save new password; invalidate\nold sessions and reset authorization'),('return',0,18,'Return to sign in'),('current',0,19,'From profile: enter registered\nemail and current password'),('match',1,20,'Matches signed-in\naccount?','decision'),('fixcurrent',0,20,'Correct email/current password\nor select Forgot password?')]
    for args in nodes:f.node(*args)
    f.edge('start','action');f.edge('action','register','Register');left_route(f,'action','login','Sign in',100);left_route(f,'action','email','Forgot password?',130);right_loop(f,'action','current','Profile change',790)
    f.chain('register','details');f.edge('details','fixdetails','No','side');left_route(f,'fixdetails','register',gutter=160);f.edge('details','sendreg','Yes');f.chain('sendreg','codereg','validreg');f.edge('validreg','retryreg','No','side');left_route(f,'retryreg','codereg',gutter=190);f.edge('validreg','created','Yes');f.edge('created','login')
    f.edge('login','validlogin');f.edge('validlogin','dashboard','Yes');f.edge('dashboard','endlogin');f.edge('validlogin','forgot','No');left_route(f,'forgot','login','No',220);f.edge('forgot','email','Yes');f.chain('email','sendreset','codereset','validreset');f.edge('validreset','retryreset','No','side');left_route(f,'retryreset','codereset',gutter=250);f.edge('validreset','new','Yes');f.edge('new','validnew');f.edge('validnew','fixnew','No','side');left_route(f,'fixnew','new',gutter=280);f.edge('validnew','save','Yes');f.chain('save','return');left_route(f,'return','login',gutter=70)
    f.edge('current','match');f.edge('match','fixcurrent','No','side');left_route(f,'fixcurrent','current',gutter=310);right_loop(f,'match','sendreset','Yes',1715);left_route(f,'fixcurrent','email',gutter=40)
    f.note('Forgot password? can be selected directly on login or profile. OTP expiry, attempt limits and resend cooldown apply. Public registration creates patients only.')
    s.save('activity-a-account-access')

def status():
    s=SVG(1800,2920,'C. Appointment status management and follow-up scheduling','Single connected activity flow — staff/owner decisions, patient updates and optional follow-up booking')
    f=Flow(s,35,120,1730,2690,'Appointment management',('Staff / Clinic owner','System','Patient'),step=128)
    nodes=[('start',0,0,'','start'),('select',0,1,'Open appointment management'),('action',0,2,'Review pending\nrequest?','decision'),('review',0,3,'Review patient appointment request'),('approve',0,4,'Approve\nrequest?','decision'),('reason',0,5,'Enter required rejection reason'),('approved',1,5,'Save as Approved; notify patient'),('confirmed',2,6,'View Confirmed appointment'),('reasonvalid',1,6,'Rejection reason\nvalid?','decision'),('fixreason',0,6,'Correct rejection reason'),('rejected',1,7,'Save Rejected status and reason;\nnotify patient'),('rejectedview',2,8,'Read rejection reason in\nRejected tab / notification'),('rejectend',2,9,'','end'),('followup',0,7,'Recommend\nfollow-up?','decision'),('form',0,8,'Enter patient, service, dentist,\nrecommended date/time and care note'),('valid',1,9,'Recommendation\nvalid?','decision'),('fix',0,9,'Correct recommendation'),('recommend',1,10,'Save recommendation and notify\npatient; time is NOT reserved'),('read',2,11,'View follow-up recommendation'),('who',1,12,'Who books\nfollow-up?','decision'),('staffbook',0,13,'Schedule visit for patient'),('patientbook',2,13,'Choose Schedule visit;\nreview and confirm'),('slot',1,14,'Full appointment\nstill available?','decision'),('retry',0,14,'Choose another valid time;\nupdate recommendation if needed'),('pending',1,15,'Save Pending appointment and\nlink it to recommendation'),('pendingview',2,16,'View Pending follow-up request'),('reviewagain',0,17,'Review new request\nusing approval flow above'),('end',1,18,'','end')]
    for args in nodes:f.node(*args)
    # End the optional-follow-up branch in its own lane, with routes outside action boxes.
    ex,ey,ew,eh=f.nodes['end'];s.parts=s.parts[:-2];f.node('end',0,18,'','end')
    f.chain('start','select','action');f.edge('action','review','Yes');left_route(f,'action','form','No: follow-up',55);f.edge('review','approve');f.edge('approve','approved','Yes','right');f.edge('approve','reason','No');f.edge('reason','reasonvalid');f.edge('reasonvalid','fixreason','No','side');left_route(f,'fixreason','reason',gutter=80);f.edge('reasonvalid','rejected','Yes');f.chain('rejected','rejectedview','rejectend');f.edge('approved','confirmed',mode='right');f.edge('confirmed','followup');f.edge('followup','form','Yes');left_route(f,'followup','end','No',40)
    f.edge('form','valid');f.edge('valid','fix','No','side');left_route(f,'fix','form',gutter=105);f.edge('valid','recommend','Yes');f.chain('recommend','read','who');f.edge('who','staffbook','Staff/owner');f.edge('who','patientbook','Patient');f.chain('staffbook','slot');f.chain('patientbook','slot');f.edge('slot','retry','No','side');left_route(f,'retry','form',gutter=130);f.edge('slot','pending','Yes');f.chain('pending','pendingview','reviewagain');left_route(f,'reviewagain','review',gutter=155)
    f.note('Follow-up recommendations can also be created independently. Cancellation/reschedule requests and patient responses to proposed times are reviewed separately.')
    s.text(900,2870,'The owner retains approval/rejection access. No dentist login or automatic dentist-email approval is implemented.',16)
    s.save('activity-c-status-followups')

def reports():
    s=SVG(1800,2600,'D. Patient record history, logs and overview reports','Single connected activity flow — select report scope, review the print preview, then print or save as PDF')
    f=Flow(s,35,120,1730,2380,'Records and reporting',('Staff / Clinic owner','System'),step=124)
    nodes=[('start',0,0,'','start'),('type',0,1,'Select\nreport type','decision'),('patient',0,2,'Open Patients; search\nand select one patient'),('history',1,3,'Display selected patient history'),('export',0,4,'Export patient\nlog?','decision'),('finish',0,5,'Finish viewing history'),('endview',0,6,'','end'),('single',1,5,'Build selected patient log'),('all',0,7,'Choose Export all patient records;\nreview scope and confirm'),('authorized',1,7,'Staff/owner\nauthorized?','decision'),('denied',0,8,'Access denied'),('enddenied',0,9,'','end'),('allbuild',1,8,'Retrieve all patient records,\nincluding inactive/unbooked patients'),('owner',0,10,'Open owner Overview; choose\nExport overview report'),('ownercheck',1,10,'Clinic\nowner?','decision'),('ownerdenied',0,11,'Overview export unavailable\nto staff and patients'),('ownerend',0,12,'','end'),('aggregate',1,11,'Build four summary metrics\nand three aggregate charts'),('preview',1,12,'Display print preview\nfor the selected report'),('review',0,13,'Review report contents'),('print',0,14,'Choose Print / Save as PDF'),('dialog',1,15,'Open browser print dialog'),('save',0,16,'Print report or save PDF'),('end',0,17,'','end')]
    for args in nodes:f.node(*args)
    f.edge('start','type');f.edge('type','patient','One patient');left_route(f,'type','all','All patients',95);left_route(f,'type','owner','Overview',145)
    f.chain('patient','history','export');f.edge('export','finish','No');f.edge('finish','endview');f.edge('export','single','Yes','right');right_loop(f,'single','preview',gutter=1680)
    f.edge('all','authorized',mode='side');f.edge('authorized','denied','No','side');f.edge('denied','enddenied');f.edge('authorized','allbuild','Yes');right_loop(f,'allbuild','preview',gutter=1715)
    f.edge('owner','ownercheck',mode='side');f.edge('ownercheck','ownerdenied','No');f.edge('ownerdenied','ownerend');f.edge('ownercheck','aggregate','Yes');f.edge('aggregate','preview');f.edge('preview','review');f.chain('review','print','dialog','save','end')
    f.note('Patient logs retain appointment history and reasons. Owner overview exports contain aggregate data only, without patient names, contacts or visit notes.')
    s.text(900,2549,'All previews can be closed without printing. Print output is landscape; closing the preview clears temporary print content.',15)
    s.save('activity-d-history-reports')

# Keep the single-flow booking and use-case content, then redraw A, C and D as unified activities.
base['usecase']();base['booking']();account();status();reports()
for path in OUT.glob('*.svg'):
    text=path.read_text(encoding='utf-8')
    # Original reference style: black lines/text, white shapes, unfilled swimlane headers.
    text=re.sub(r'#[0-9a-fA-F]{6}',lambda match:'#ffffff' if match.group().lower() in {'#e7f1f8','#f2f6f9','#fff9e9','#fcfdff','#edf5fa','#f0f6fa'} else '#000000',text)
    path.write_text(text,encoding='utf-8')
print('Updated all five diagrams to unified black-and-white reference style.')
