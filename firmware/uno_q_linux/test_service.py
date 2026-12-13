"""SIMULATED inputs only; temporary DB on the UNO Q, never production."""
import os,tempfile,json,asyncio
from pathlib import Path
folder=tempfile.TemporaryDirectory(prefix='relink-simulation-')
os.environ['RELINK_DB_PATH']=str(Path(folder.name)/'test.sqlite3')
import service as s
from aiohttp.test_utils import TestClient,TestServer
c=s.db();s.store.initialize(c);c.close()
rf='UART_TX:RF,10,-60,1,0,0,4,1'
s.ingest(rf);s.ingest(rf)
p={'source':'nxp_mcxn236','feature_sequence':10,'valid':True,'state':'HEALTHY','healthy_score':.8,'degrading_score':.1,'critical_score':.1,'inference_us':800}
s.ingest('NXP:'+json.dumps(p));s.ingest('NXP:'+json.dumps(p))
s.ingest('NXP:'+json.dumps({'source':'nxp_mcxn236','event':'LINK_WARNING','feature_sequence':10}))
# Source-less error frames must never be accepted as predictions.
s.ingest('NXP:{"valid":false,"error":"duplicate_or_old"}')
for bad in ({**p,'source':'unknown'}, {k:v for k,v in p.items() if k!='source'},
            {'valid':True,'error':'duplicate_or_old'}, []):
 try: s.ingest('NXP:'+json.dumps(bad))
 except ValueError: pass
 else: raise AssertionError('unverified prediction accepted')
c=s.db()
assert c.execute("SELECT count(*) FROM link_events WHERE event_type='field_forwarded_error'").fetchone()[0]==1
assert c.execute('SELECT count(*) FROM sensor_records WHERE prediction_class IS NOT NULL').fetchone()[0]==1
assert c.execute("SELECT count(*) FROM pending_packets WHERE packet_type='NXP'").fetchone()[0]==2
c.close()
s.ingest('UART_TX:OUTAGE,11,1,1,51')
s.ingest('UART_TX:RF,12,-60,1,0,0,4,1')
c=s.db()
assert c.execute('SELECT count(*) FROM sensor_records').fetchone()[0]==3
assert c.execute('SELECT healthy_score FROM sensor_records WHERE sequence=10').fetchone()[0]==.8
assert c.execute('SELECT rssi_dbm FROM sensor_records WHERE sequence=11').fetchone()[0] is None
assert c.execute("SELECT count(*) FROM recovery_checkpoints WHERE checkpoint_key='warning_latest'").fetchone()[0]==1
try:
 with s.store.transaction(c):
  c.execute("DELETE FROM sensor_records")
  raise RuntimeError('simulated crash before commit')
except RuntimeError: pass
assert c.execute('SELECT count(*) FROM sensor_records').fetchone()[0]==3
c.close()
import subprocess,sys
subprocess.run([sys.executable,'-c',"import service as s; c=s.db(); assert c.execute('SELECT count(*) FROM sensor_records').fetchone()[0]==3; assert c.execute('SELECT count(*) FROM pending_packets').fetchone()[0]>0; assert c.execute(\"SELECT count(*) FROM recovery_checkpoints WHERE checkpoint_key='warning_latest'\").fetchone()[0]==1; print('PASS SIMULATED separate-process persistence')"],check=True)
try: s.ingest('UART_TX:RF,13,NaN,1,0,0,4,1')
except ValueError: pass
else: raise AssertionError('nonfinite accepted')
async def check():
 async with TestClient(TestServer(s.app)) as client:
  assert (await client.get('/health')).status==200
  ws=await client.ws_connect('/ws'); assert (await ws.receive_json())['type']=='status';await ws.close()
  batch=await (await client.post('/sync/pull')).json();assert batch
  assert await (await client.post('/sync/pull')).json()==[]
  key=batch[0]['packet_key']
  for _ in range(2): assert (await client.post('/sync/ack',json={'packet_key':key})).status==200
  rows=await (await client.get('/api/pending_packets')).json()
  assert next(r for r in rows if r['packet_key']==key)['state']=='acked'
asyncio.run(check())
print('PASS SIMULATED: RF, predictions, duplicates, outage/recovery, warning checkpoint, rollback, queue lease, idempotent ACK, REST, WebSocket; isolated DB',s.PATH)
