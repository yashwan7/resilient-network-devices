import asyncio, json, os, time, uuid, hashlib, hmac
from pathlib import Path
from aiohttp import web
import serial
from serial.tools import list_ports
import relink_store as store
import delivery_protocol as delivery

PATH=store.database_path(None)
clients=set()
status={'serial':'disconnected','device':None}
field_authenticated=False
last_central_dispatch={}
delivery_key=None

def db():
    return store.connect(PATH)

def event(kind, data):
    c=db()
    try: store.add_event(c,kind,data)
    finally: c.close()

def ingest(line):
    c=db()
    try:
        if line.startswith('NXP UART2:'):
            # Keep the source identity and high-water mark across Field boots
            # and USB reconnects. Field reserves sequences in NVS; resetting
            # this checkpoint here would turn a replayed sequence into a new
            # database record after every restart.
            with store.transaction(c):
                row=c.execute("SELECT state_json FROM recovery_checkpoints WHERE checkpoint_key='collector'").fetchone()
                state=json.loads(row[0]) if row else {'session':uuid.uuid4().hex,'last':-1,'outage':None}
                encoded=store.canonical_json(state)
                last_sequence=state['last'] if state['last']>=0 else None
                c.execute('INSERT OR REPLACE INTO recovery_checkpoints VALUES(?,?,?,?,?,?)',('collector',time.time_ns(),'field:00:4b:12:ef:0b:00',last_sequence,encoded,hashlib.sha256(encoded.encode()).hexdigest()))
                c.execute('INSERT INTO link_events(occurred_at_unix_ns,event_type,details_json) VALUES(?,?,?)',(time.time_ns(),'field_serial_start',json.dumps({'session':state['session'],'last_sequence':state['last']})))
            return
        if line.startswith('UART_TX:'):
            p=line[8:].split(','); kind=p[0]
            if kind not in ('RF','OUTAGE'): return
            seq=int(p[1]); node='field:00:4b:12:ef:0b:00'
            if kind=='RF' and len(p)==8:
                vals=dict(zip(store.FEATURES,map(float,p[2:]))); mask=0
            elif kind=='OUTAGE' and len(p)==5:
                mask=int(p[4]); vals=dict.fromkeys(store.FEATURES)
                vals.update(per=float(p[2]),retry_rate=float(p[3]))
                if mask!=51: raise ValueError('unsupported outage mask')
            else: raise ValueError('invalid feature frame')
            store.validate_record({**vals,'missing_mask':mask})
            with store.transaction(c):
                row=c.execute("SELECT state_json FROM recovery_checkpoints WHERE checkpoint_key='collector'").fetchone()
                state=json.loads(row[0]) if row else {'session':uuid.uuid4().hex,'last':-1,'outage':None}
                if seq<state['last']: raise ValueError('old sequence rejected by the persisted Field high-water mark')
                source=node+':'+state['session']; rid=source+':'+str(seq)
                if c.execute('SELECT 1 FROM sensor_records WHERE record_id=?',(rid,)).fetchone(): return
                # Sender provides sequence but no window timestamps. Zero means unknown here.
                c.execute('INSERT INTO sensor_records(record_id,source_node,sequence,window_start_ms,window_end_ms,captured_at_unix_ns,rssi_dbm,rssi_std_db,per,retry_rate,rtt_ms,jitter_ms,missing_mask,input_complete) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)',(rid,source,seq,0,0,time.time_ns(),*(vals[k] for k in store.FEATURES),mask,int(mask==0)))
                payload=json.dumps({'record_id':rid,'sequence':seq,'features':vals,'missing_mask':mask},allow_nan=False)
                c.execute('INSERT INTO pending_packets(packet_key,source_node,sequence,packet_type,payload_json,created_at_unix_ns,max_attempts) VALUES(?,?,?,?,?,?,?)',(rid,source,seq,'RF' if not mask else 'OUTAGE',payload,time.time_ns(),32))
                # A separate durable queue entry feeds wireless recovery to Central.
                # Existing historical RF/NXP queue rows are deliberately not backfilled.
                central_key=hashlib.sha256((rid+'|'+str(seq)).encode()).hexdigest()[:32]
                c.execute('INSERT OR IGNORE INTO pending_packets(packet_key,source_node,sequence,packet_type,payload_json,created_at_unix_ns,max_attempts) VALUES(?,?,?,?,?,?,?)',('central:'+central_key,source,seq,'CENTRAL_RF',payload,time.time_ns(),32))
                if mask:
                    # A full outage window arrives after the ten-probe rolling
                    # feature window has accumulated losses. Also prioritize
                    # the preceding ten valid measurement records so the
                    # transition samples travel with the outage batch.
                    c.execute("UPDATE pending_packets SET payload_json=json_set(payload_json,'$.recovery_priority',1) WHERE packet_type='CENTRAL_RF' AND source_node=? AND sequence BETWEEN ? AND ? AND json_extract(payload_json,'$.recovery_priority') IS NULL",(source,max(0,seq-10),seq))
                if state['outage']!=bool(mask):
                    c.execute('INSERT INTO link_events(occurred_at_unix_ns,event_type,details_json) VALUES(?,?,?)',(time.time_ns(),'wireless_outage' if mask else 'wireless_recovery',json.dumps({'sequence':seq})))
                state.update(last=seq,outage=bool(mask))
                encoded=store.canonical_json(state)
                c.execute('INSERT OR REPLACE INTO recovery_checkpoints VALUES(?,?,?,?,?,?)',('collector',time.time_ns(),source,seq,encoded,hashlib.sha256(encoded.encode()).hexdigest()))
        elif line.startswith('CENTRAL_ACK|'):
            # Keep the receipt frame strict while separating a known Field
            # AUTH diagnostic that may be interleaved by concurrent Serial writes.
            receipt_line, marker, diagnostic = line.partition('AUTH:')
            if marker and diagnostic and all(ch.isalnum() or ch in ':_- ' for ch in diagnostic):
                event('field_serial_diagnostic', {'message': 'AUTH:' + diagnostic[:120]})
            elif marker:
                raise ValueError('unexpected bytes after Central receipt')
            key=delivery_key or delivery.load_key()
            central_key,seq,digest=delivery.parse_central_ack(receipt_line,key)
            packet_key='central:'+central_key
            row=c.execute('SELECT sequence,payload_json,state FROM pending_packets WHERE packet_key=? AND packet_type=?',(packet_key,'CENTRAL_RF')).fetchone()
            if not row or int(row['sequence'])!=seq: raise ValueError('Central receipt has no matching queued record')
            expected_line,expected_digest=delivery.queue_line(central_key,seq,row['payload_json'])
            if not hmac.compare_digest(expected_digest,digest): raise ValueError('Central receipt digest does not match queued record')
            with store.transaction(c):
                c.execute("UPDATE pending_packets SET state='acked',acknowledged_at_unix_ns=COALESCE(acknowledged_at_unix_ns,?),last_error=NULL WHERE packet_key=? AND packet_type='CENTRAL_RF'",(time.time_ns(),packet_key))
            last_central_dispatch.pop(packet_key,None)
            return f'DB_COMMITTED|{central_key}|{seq}|{digest}\n'
        elif line.startswith('NXP:'):
            p=json.loads(line[4:])
            if not isinstance(p,dict): raise ValueError('prediction payload must be an object')
            # Firmware Error() has no identity or sequence. Retain it as an
            # unattributed transport diagnostic, never as a prediction or ACK.
            if set(p)=={'valid','error'} and p['valid'] is False and isinstance(p['error'],str):
                store.add_event(c,'field_forwarded_error',{'payload':p,'source_verified':False})
                return
            seq=p.get('feature_sequence')
            if p.get('source')!='nxp_mcxn236': raise ValueError('unexpected prediction source')
            session=c.execute("SELECT state_json FROM recovery_checkpoints WHERE checkpoint_key='collector'").fetchone()
            session=json.loads(session[0])['session'] if session else 'unknown'
            key=hashlib.sha256((session+store.canonical_json(p)).encode()).hexdigest()
            with store.transaction(c):
                if c.execute('SELECT 1 FROM recovery_checkpoints WHERE checkpoint_key=?',('nxp:'+key,)).fetchone(): return
                row=c.execute('SELECT record_id FROM sensor_records WHERE sequence=? AND source_node=? ORDER BY captured_at_unix_ns DESC LIMIT 1',(seq,'field:00:4b:12:ef:0b:00:'+session)).fetchone()
                if p.get('valid') and 'healthy_score' in p and row:
                    scores=[p[k] for k in ('healthy_score','degrading_score','critical_score')]
                    if not all(isinstance(v,(int,float)) and 0<=v<=1 for v in scores): raise ValueError('invalid scores')
                    c.execute('UPDATE sensor_records SET prediction_class=?,healthy_score=?,degrading_score=?,critical_score=?,inference_us=? WHERE record_id=?',(p['state'],*scores,p['inference_us'],row[0]))
                if row:
                    queued=c.execute('SELECT payload_json FROM pending_packets WHERE packet_key=?',(row[0],)).fetchone()
                    if queued:
                        payload=json.loads(queued[0]); payload['nxp']=p
                        # A prediction is its own immutable synchronization message.
                        c.execute('INSERT OR IGNORE INTO pending_packets(packet_key,source_node,sequence,packet_type,payload_json,created_at_unix_ns,max_attempts) VALUES(?,?,?,?,?,?,?)',(row[0]+':'+key,'nxp:'+key,seq,'NXP',store.canonical_json(payload),time.time_ns(),32))
                encoded=store.canonical_json(p)
                c.execute('INSERT INTO link_events(occurred_at_unix_ns,event_type,details_json) VALUES(?,?,?)',(time.time_ns(),p.get('event','nxp_response'),encoded))
                c.execute('INSERT INTO recovery_checkpoints VALUES(?,?,?,?,?,?)',('nxp:'+key,time.time_ns(),'nxp',seq,encoded,key))
                if p.get('event')=='LINK_WARNING':
                    snapshot={'warning':p,'pending_keys':[r[0] for r in c.execute("SELECT packet_key FROM pending_packets WHERE state='pending'")], 'collector':dict(c.execute("SELECT * FROM recovery_checkpoints WHERE checkpoint_key='collector'").fetchone() or {})}
                    encoded=store.canonical_json(snapshot); key=hashlib.sha256(encoded.encode()).hexdigest()
                    c.execute('INSERT OR REPLACE INTO recovery_checkpoints VALUES(?,?,?,?,?,?)',('warning_latest',time.time_ns(),'nxp',seq,encoded,key))
    finally: c.close()

async def collector():
    global field_authenticated,delivery_key
    while True:
        port=None
        try:
            # Exact bridge serial must be configured; never select an arbitrary ESP32.
            expected=os.getenv('RELINK_USB_SERIAL','0001')
            expected_location=os.getenv('RELINK_USB_LOCATION','')
            matches=[p for p in list_ports.comports() if p.vid==0x10c4 and p.serial_number==expected and (not expected_location or p.location==expected_location)]
            if len(matches)!=1:
                status.update(serial='waiting_for_field',device=None); await asyncio.sleep(2); continue
            port=serial.Serial(); port.port=matches[0].device; port.baudrate=115200; port.timeout=.2; port.dtr=False; port.rts=False; port.exclusive=True; port.open()
            status.update(serial='connected',device=port.port); field_authenticated=False; event('serial_connected',status.copy())
            try: delivery_key=delivery.load_key()
            except (OSError,ValueError): delivery_key=None
            last_queue_scan=0.0
            serial_partial=b""
            while True:
                raw=await asyncio.to_thread(port.read_until,b'\n',2048)
                if raw:
                    serial_partial += raw
                    if len(serial_partial)>2048:
                        event('serial_noise_discarded',{'reason':'oversize unterminated frame','bytes':len(serial_partial)})
                        serial_partial=b""
                        continue
                    if not serial_partial.endswith(b'\n'): continue
                    line=serial_partial.decode('ascii',errors='replace').strip()
                    serial_partial=b""
                    if '\ufffd' in line:
                        event('serial_noise_discarded',{'bytes':len(raw)})
                        continue
                    if line in ('AUTH:ESTABLISHED','AUTH:STATE:UP'): field_authenticated=True
                    elif line=='AUTH:LINK_TIMEOUT' or line=='AUTH:STATE:DOWN': field_authenticated=False
                    try:
                        response=ingest(line)
                        if response: port.write(response.encode('ascii'))
                    except (ValueError,KeyError,TypeError,OSError) as exc:
                        event('input_rejected',{'error':str(exc)[:200],'line':line})
                    for ws in list(clients):
                        try: await asyncio.wait_for(ws.send_json({'type':'update','line':line}),1)
                        except Exception: clients.discard(ws)
                # Single-flight, idempotent replay. No queue entry is leased or
                # acknowledged until a signed Central receipt is verified.
                now=time.monotonic()
                if field_authenticated and now-last_queue_scan>=0.10:
                    last_queue_scan=now
                    try:
                        packet=next_central_packet(now)
                        if packet:
                            line,queue_key=packet
                            port.write(line.encode('ascii'))
                            last_central_dispatch[queue_key]=now
                    except (ValueError,KeyError,TypeError,OSError) as exc:
                        event('central_queue_dispatch_error',{'error':str(exc)[:200]})
        except Exception as exc:
            event('serial_disconnected',{'error':str(exc)[:200]}); status.update(serial='disconnected',device=None)
        finally:
            field_authenticated=False
            if port: port.close()
        await asyncio.sleep(2)

async def health(request): return web.json_response({'status':'ok',**status,'database':str(PATH)})
async def records(request):
    table=request.match_info['table']
    if table not in ('sensor_records','pending_packets','link_events','recovery_checkpoints'): raise web.HTTPNotFound()
    c=db()
    try: return web.json_response([dict(r) for r in c.execute('SELECT * FROM '+table+' ORDER BY rowid DESC LIMIT 100')])
    finally: c.close()

def next_central_packet(now):
    c=db()
    try:
        # Deliver outage windows first, then preserve FIFO order for the
        # remaining backlog. Eight-frame window matches Central's RX queue.
        in_flight=sum(1 for k,t in last_central_dispatch.items() if now-t<2.0)
        if in_flight>=8: return None
        rows=c.execute("SELECT packet_key,sequence,payload_json FROM pending_packets WHERE packet_type='CENTRAL_RF' AND state='pending' ORDER BY CASE WHEN json_extract(payload_json,'$.recovery_priority')=1 OR json_extract(payload_json,'$.missing_mask')>0 THEN 0 ELSE 1 END, created_at_unix_ns LIMIT 64").fetchall()
        for row in rows:
            k=row['packet_key']
            if now-last_central_dispatch.get(k,-1000.0)<2.0: continue
            central_key=k.removeprefix('central:')
            line,_=delivery.queue_line(central_key,int(row['sequence']),row['payload_json'])
            last_central_dispatch[k]=now
            return line,k
        return None
    finally: c.close()

async def sync(request):
    c=db()
    try:
        with store.transaction(c):
            exhausted=c.execute("SELECT packet_key FROM pending_packets WHERE state='pending' AND packet_type!='CENTRAL_RF' AND attempt_count>=max_attempts AND next_attempt_unix_ns<=?",(time.time_ns(),)).fetchall()
            for packet in exhausted:
                c.execute("UPDATE pending_packets SET state='failed',last_error='ACK retry limit reached' WHERE packet_key=?",(packet[0],))
                c.execute('INSERT INTO link_events(occurred_at_unix_ns,event_type,details_json) VALUES(?,?,?)',(time.time_ns(),'sync_retry_exhausted',json.dumps({'packet_key':packet[0]})))
            rows=c.execute("SELECT * FROM pending_packets WHERE state='pending' AND packet_type!='CENTRAL_RF' AND attempt_count<max_attempts AND (next_attempt_unix_ns IS NULL OR next_attempt_unix_ns<=?) ORDER BY created_at_unix_ns LIMIT 20",(time.time_ns(),)).fetchall()
            for r in rows: c.execute('UPDATE pending_packets SET attempt_count=attempt_count+1,next_attempt_unix_ns=? WHERE packet_key=?',(time.time_ns()+30_000_000_000,r['packet_key']))
        return web.json_response([dict(r) for r in rows])
    finally: c.close()
async def ack(request):
    p=await request.json(); c=db()
    try:
        with store.transaction(c):
            row=c.execute('SELECT state,packet_type FROM pending_packets WHERE packet_key=?',(p.get('packet_key'),)).fetchone()
            if not row: raise web.HTTPNotFound()
            if row['packet_type']=='CENTRAL_RF': raise web.HTTPForbidden(text='Central delivery requires a verified relayed receipt')
            c.execute("UPDATE pending_packets SET state='acked',acknowledged_at_unix_ns=COALESCE(acknowledged_at_unix_ns,?) WHERE packet_key=?",(time.time_ns(),p['packet_key']))
        return web.json_response({'acked':p['packet_key']})
    finally: c.close()
async def websocket(request):
    ws=web.WebSocketResponse(heartbeat=20); await ws.prepare(request); clients.add(ws)
    await ws.send_json({'type':'status',**status})
    try:
        async for msg in ws: pass
    finally: clients.discard(ws)
    return ws
async def lifecycle(app):
    c=db(); store.initialize(c); c.close(); event('service_started',{'pid':os.getpid()})
    task=asyncio.create_task(collector()); yield
    task.cancel()
    try: await task
    except asyncio.CancelledError: pass
app=web.Application(client_max_size=16384)
app.cleanup_ctx.append(lifecycle)
app.router.add_get('/health',health)
app.router.add_get('/api/{table}',records)
app.router.add_post('/sync/pull',sync)
app.router.add_post('/sync/ack',ack)
app.router.add_get('/ws',websocket)
if __name__=='__main__': web.run_app(app,host='127.0.0.1',port=8087)
