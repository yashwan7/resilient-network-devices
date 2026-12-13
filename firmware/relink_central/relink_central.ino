#include <Arduino.h>
#include <WiFi.h>
#include <esp_now.h>
#include <esp_wifi.h>
#include <Wire.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
#include <esp_arduino_version.h>
#include <SPIFFS.h>
#include <freertos/FreeRTOS.h>
#include <freertos/queue.h>
#include <math.h>
#include "../../relink_shared/relink_delivery_auth.h"
#include "../../relink_shared/relink_auth.h"

static constexpr uint8_t FIELD_MAC[6] = {0x00,0x4B,0x12,0xEF,0x0B,0x00};
static constexpr uint8_t WIFI_CHANNEL = 6;
static constexpr uint8_t OLED_SDA = 21, OLED_SCL = 22;
static constexpr uint32_t HEARTBEAT_TIMEOUT_MS = 3000, DISPLAY_PERIOD_MS = 250;
static constexpr int SCREEN_WIDTH = 128, SCREEN_HEIGHT = 64;
static Adafruit_SSD1306 display(SCREEN_WIDTH, SCREEN_HEIGHT, &Wire, -1);
static uint8_t displayAddress = 0;
static portMUX_TYPE stateMux = portMUX_INITIALIZER_UNLOCKED;
static volatile uint32_t receivedPackets = 0, lastHeartbeatMs = 0, lastSequence = 0;
static volatile int lastRssiDbm = 0;
static volatile bool haveHeartbeat = false;
static uint8_t psk[32], fNonce[16], cNonce[16], sessionKey[32];
static char fHex[33], cHex[33], sid[33];
static bool authPending=false, authenticated=false;
static uint32_t lastAuthenticatedMs=0, lastAcceptedSeq=0; static uint8_t lastAttempt=0;
static uint32_t lastDisplayMs = 0, lastSerialReport = 0;
static uint8_t deliveryKey[32];
static bool spoolReady=false;
static QueueHandle_t relayQueue=nullptr;
struct RelayFrame { char text[251]; };
static const char RELAY_FILE[]="/relink-delivery.log";
// Field sequence reservations are monotonic. Load the committed high-water
// mark once so new records do not rescan the entire append-only spool.
static uint32_t maxStoredSequence=0;
static bool haveStoredSequence=false;
static constexpr uint8_t RELAY_CACHE_SIZE=64;
struct RelayCacheEntry { char key[33]; char digest[33]; uint32_t seq; bool valid; };
static RelayCacheEntry relayCache[RELAY_CACHE_SIZE] = {};
static uint8_t relayCacheNext=0;

static const char FIELD_ID[]="004b12ef0b00", CENTRAL_ID[]="3076f50518f0";
static void sendText(const char *x);
static bool hex32(const char*s){if(!s||strlen(s)!=32)return false;for(int i=0;i<32;i++)if(!isxdigit((unsigned char)s[i]))return false;return true;}
static bool contentDigest(const char*key,uint32_t seq,uint8_t mask,const char*csv,char out[33]){char m[180];snprintf(m,sizeof(m),"%s|%lu|%u|%s",key,(unsigned long)seq,mask,csv);uint8_t d[32];if(mbedtls_md(mbedtls_md_info_from_type(MBEDTLS_MD_SHA256),(const uint8_t*)m,strlen(m),d))return false;RelinkAuth::hex(d,16,out);return true;}
static int relayCacheLookup(const char*key,uint32_t seq,const char*digest){for(auto &e:relayCache)if(e.valid&&e.seq==seq&&!strcmp(e.key,key))return !strcmp(e.digest,digest)?1:0;return -1;}
static void relayCachePut(const char*key,uint32_t seq,const char*digest){RelayCacheEntry &e=relayCache[relayCacheNext];strncpy(e.key,key,sizeof(e.key)-1);strncpy(e.digest,digest,sizeof(e.digest)-1);e.seq=seq;e.valid=true;relayCacheNext=(relayCacheNext+1)%RELAY_CACHE_SIZE;}
static int sameRelayOnDisk(const char*key,uint32_t seq,const char*digest){File f=SPIFFS.open(RELAY_FILE,FILE_READ);if(!f)return -1;char line[240];int found=-1;while(f.available()){size_t n=f.readBytesUntil('\n',line,sizeof(line)-1);line[n]=0;if(line[0]!='R'||line[1]!='|')continue;char *save=nullptr;strtok_r(line,"|",&save);char*k=strtok_r(nullptr,"|",&save),*s=strtok_r(nullptr,"|",&save),*d=strtok_r(nullptr,"|",&save);if(k&&s&&d&&!strcmp(k,key)&&strtoul(s,nullptr,10)==seq){found=!strcmp(d,digest)?1:0;break;}}f.close();return found;}
static void loadRelaySpool(){spoolReady=SPIFFS.begin(true);if(!spoolReady){Serial.println("RELAY:SPOOL_UNAVAILABLE");return;}File f=SPIFFS.open(RELAY_FILE,FILE_READ);if(f){char line[240];while(f.available()){size_t n=f.readBytesUntil('\n',line,sizeof(line)-1);line[n]=0;if(line[0]!='R'||line[1]!='|')continue;char *save=nullptr;strtok_r(line,"|",&save);char*k=strtok_r(nullptr,"|",&save),*s=strtok_r(nullptr,"|",&save),*d=strtok_r(nullptr,"|",&save);if(k&&s&&d&&hex32(k)&&hex32(d)){uint32_t q=(uint32_t)strtoul(s,nullptr,10);if(!haveStoredSequence||q>maxStoredSequence)maxStoredSequence=q;haveStoredSequence=true;}}f.close();}Serial.printf("RELAY:SPOOL_READY used=%u total=%u high=%lu\n",SPIFFS.usedBytes(),SPIFFS.totalBytes(),(unsigned long)maxStoredSequence);}
static bool validRelayCsv(char*csv,uint8_t mask){char *save=nullptr;for(int i=0;i<6;i++){char*v=strtok_r(i?nullptr:csv,",",&save);if(!v)return false;bool missing=(mask&(1u<<i))!=0;if(missing){if(strcmp(v,"NA"))return false;continue;}if(!strcmp(v,"NA"))return false;char*end=nullptr;float x=strtof(v,&end);if(!end||*end||!isfinite(x))return false;if(i==0&&(x < -128.0f||x>0.0f))return false;if(i==2||i==3){if(x<0.0f||x>1.0f)return false;}if((i==1||i==4||i==5)&&x<0.0f)return false;}return strtok_r(nullptr,",",&save)==nullptr;}
static void sendDeliveryAck(const char*key,uint32_t seq,const char*digest){char msg[140],sessionTag[33],receiptTag[33],reply[230];snprintf(msg,sizeof(msg),"DA|%s|%s|%lu|%s",sid,key,(unsigned long)seq,digest);if(!RelinkAuth::tag128(sessionKey,msg,sessionTag))return;snprintf(msg,sizeof(msg),"DR|%s|%lu|%s",key,(unsigned long)seq,digest);if(!RelinkDelivery::tag128(deliveryKey,msg,receiptTag))return;snprintf(reply,sizeof(reply),"DA|%s|%s|%lu|%s|%s|%s",sid,key,(unsigned long)seq,digest,sessionTag,receiptTag);sendText(reply);}
static void processRelayFrame(char*frame){if(!spoolReady||!authenticated)return;char *last=strrchr(frame,'|');if(!last)return;*last=0;char*given=last+1;if(!hex32(given))return;char *save=nullptr,*kind=strtok_r(frame,"|",&save),*inSid=strtok_r(nullptr,"|",&save),*key=strtok_r(nullptr,"|",&save),*seqText=strtok_r(nullptr,"|",&save),*field5=strtok_r(nullptr,"|",&save),*field6=strtok_r(nullptr,"|",&save),*field7=strtok_r(nullptr,"|",&save);if(!kind||!inSid||!key||!seqText||!field5||strcmp(inSid,sid)||!hex32(key))return;uint32_t seq=(uint32_t)strtoul(seqText,nullptr,10);char body[230];
 if(!strcmp(kind,"G")){if(field6||field7||!hex32(field5))return;snprintf(body,sizeof(body),"G|%s|%s|%s|%s",inSid,key,seqText,field5);if(!RelinkAuth::verify128(sessionKey,body,given))return;/* Receipt is advisory: the durable R entry is also the duplicate ledger. */return;}
 if(strcmp(kind,"D")||!field6||!field7)return;snprintf(body,sizeof(body),"D|%s|%s|%s|%s|%s|%s",inSid,key,seqText,field5,field6,field7);if(!RelinkAuth::verify128(sessionKey,body,given))return;
 if(!strcmp(kind,"D")){uint8_t mask=(uint8_t)strtoul(field5,nullptr,10);char *csv=field6,*digest=field7;if((mask!=0&&mask!=51)||!hex32(digest))return;char csvCopy[96];strncpy(csvCopy,csv,sizeof(csvCopy)-1);csvCopy[sizeof(csvCopy)-1]=0;if(!validRelayCsv(csvCopy,mask))return;char expected[33];if(!contentDigest(key,seq,mask,csv,expected)||strcmp(expected,digest))return;int cached=relayCacheLookup(key,seq,digest);if(cached==0)return;if(cached==1){sendDeliveryAck(key,seq,digest);return;}if(!haveStoredSequence||seq<=maxStoredSequence){int disk=sameRelayOnDisk(key,seq,digest);if(disk==0)return;if(disk==1){relayCachePut(key,seq,digest);sendDeliveryAck(key,seq,digest);return;}}if(SPIFFS.totalBytes()-SPIFFS.usedBytes()<512){Serial.println("RELAY:SPOOL_FULL");return;}File f=SPIFFS.open(RELAY_FILE,FILE_APPEND);if(!f)return;f.printf("R|%s|%lu|%s|%u|%s\n",key,(unsigned long)seq,digest,mask,csv);f.flush();bool saved=!f.getWriteError();f.close();if(!saved)return;if(!haveStoredSequence||seq>maxStoredSequence)maxStoredSequence=seq;haveStoredSequence=true;relayCachePut(key,seq,digest);sendDeliveryAck(key,seq,digest);return;}
}
static void sendText(const char *x){esp_now_send(FIELD_MAC,(const uint8_t*)x,strlen(x));}
static void deriveSession(){char m[128],h[65];snprintf(m,sizeof(m),"S|%s|%s|%s|%s",FIELD_ID,CENTRAL_ID,fHex,cHex);RelinkAuth::session(psk,m,sessionKey);RelinkAuth::tag(sessionKey,m,h);strncpy(sid,h,32);sid[32]=0;}
static void authReceive(char *line){char *save=nullptr,*type=strtok_r(line,"|",&save);if(!type)return;char *a=strtok_r(nullptr,"|",&save),*b=strtok_r(nullptr,"|",&save),*tag=strtok_r(nullptr,"|",&save);if(!tag&&b){tag=b;b=nullptr;}char msg[180],out[65];uint8_t n[16];
 if(!strcmp(type,"A1")&&a&&tag&&RelinkAuth::unhex(a,16,n)){snprintf(msg,sizeof(msg),"A1|%s|%s|%s",FIELD_ID,CENTRAL_ID,a);if(!RelinkAuth::verify(psk,msg,tag))return;if(!authPending||strcmp(a,fHex)){memcpy(fNonce,n,16);strcpy(fHex,a);RelinkAuth::nonce(cNonce);RelinkAuth::hex(cNonce,16,cHex);authPending=true;authenticated=false;}snprintf(msg,sizeof(msg),"A2|%s|%s|%s|%s",FIELD_ID,CENTRAL_ID,fHex,cHex);RelinkAuth::tag(psk,msg,out);char reply[180];snprintf(reply,sizeof(reply),"A2|%s|%s|%s",fHex,cHex,out);sendText(reply);return;}
 if(!strcmp(type,"A3")&&a&&b&&tag&&authPending&&!strcmp(a,fHex)&&!strcmp(b,cHex)){snprintf(msg,sizeof(msg),"A3|%s|%s|%s|%s",FIELD_ID,CENTRAL_ID,a,b);if(!RelinkAuth::verify(psk,msg,tag))return;deriveSession();snprintf(msg,sizeof(msg),"A4|%s|%s|%s",FIELD_ID,CENTRAL_ID,sid);RelinkAuth::tag(psk,msg,out);char reply[140];snprintf(reply,sizeof(reply),"A4|%s|%s",sid,out);sendText(reply);return;}
 if(!strcmp(type,"A5")&&a&&tag&&authPending&&!strcmp(a,sid)){snprintf(msg,sizeof(msg),"A5|%s|%s|%s",FIELD_ID,CENTRAL_ID,sid);if(!RelinkAuth::verify(psk,msg,tag))return;authenticated=true;lastAuthenticatedMs=millis();snprintf(msg,sizeof(msg),"A6|%s|%s|%s",FIELD_ID,CENTRAL_ID,sid);RelinkAuth::tag(psk,msg,out);char reply[140];snprintf(reply,sizeof(reply),"A6|%s|%s",sid,out);sendText(reply);return;}
}
#if ESP_ARDUINO_VERSION_MAJOR >= 3
static void onReceive(const esp_now_recv_info_t *info,const uint8_t *data,int len){const uint8_t *mac=info->src_addr;int rssi=info->rx_ctrl?info->rx_ctrl->rssi:0;
#else
static void onReceive(const uint8_t *mac,const uint8_t *data,int len){int rssi=0;
#endif
 if(memcmp(mac,FIELD_MAC,6)||len<=0||len>250)return;char text[251];memcpy(text,data,len);text[len]=0;
 if(text[0]=='A'){authReceive(text);return;}if(!authenticated)return;
 if((text[0]=='D'&&text[1]=='|')||(text[0]=='G'&&text[1]=='|')){RelayFrame r={};strncpy(r.text,text,sizeof(r.text)-1);if(relayQueue)xQueueSend(relayQueue,&r,0);return;}
 unsigned seq,attempt;char inSid[33],given[65],msg[128];if(sscanf(text,"H|%32[0-9a-f]|%u|%u|%64[0-9a-f]",inSid,&seq,&attempt,given)!=4||strcmp(inSid,sid)||attempt>1)return;
 snprintf(msg,sizeof(msg),"H|%s|%u|%u",sid,seq,attempt);if(!RelinkAuth::verify(sessionKey,msg,given))return;
 bool fresh=false;portENTER_CRITICAL(&stateMux);if(seq>lastAcceptedSeq){lastAcceptedSeq=seq;lastSequence=seq;lastAttempt=attempt;fresh=true;}else if(seq==lastAcceptedSeq&&attempt==1&&lastAttempt==0){lastAttempt=1;}else{portEXIT_CRITICAL(&stateMux);return;}lastAuthenticatedMs=millis();lastHeartbeatMs=lastAuthenticatedMs;lastRssiDbm=rssi;haveHeartbeat=true;if(fresh)receivedPackets++;portEXIT_CRITICAL(&stateMux);
 char ackBody[64],ackMsg[128],ackTag[65],ack[180];snprintf(ackBody,sizeof(ackBody),"ACK | HELLO | SEQ: %u",seq);snprintf(ackMsg,sizeof(ackMsg),"ACK|%s|%u|%u",sid,seq,attempt);RelinkAuth::tag(sessionKey,ackMsg,ackTag);snprintf(ack,sizeof(ack),"%s|%s|%u|%s",ackBody,sid,attempt,ackTag);
 sendText(ack);
}
static bool initDisplay() {
  Wire.begin(OLED_SDA, OLED_SCL);
  Wire.setClock(400000);
  for (uint8_t address : {0x3C, 0x3D}) {
    Wire.beginTransmission(address);
    if (Wire.endTransmission() == 0 && display.begin(SSD1306_SWITCHCAPVCC, address)) {
      displayAddress = address;
      display.clearDisplay();
      display.setTextColor(SSD1306_WHITE);
      display.setTextSize(1);
      display.display();
      return true;
    }
  }
  return false;
}

static void updateDisplay() {
  uint32_t count, beat, seq;
  int rssi;
  bool have;
  portENTER_CRITICAL(&stateMux);
  count = receivedPackets; beat = lastHeartbeatMs; seq = lastSequence;
  rssi = lastRssiDbm; have = haveHeartbeat;
  portEXIT_CRITICAL(&stateMux);
  const bool connected = have && (uint32_t)(millis() - beat) < HEARTBEAT_TIMEOUT_MS;

  display.clearDisplay();
  display.setCursor(0, 0);
  display.setTextSize(1);
  display.println("RELINK | NODE B");
  display.println("---------------------");
  display.print("Link: "); display.println(connected ? "CONNECTED" : "DISCONNECTED");
  display.print("Heartbeat: "); display.println(connected ? "RECEIVED" : "LOST");
  display.print("Packets: "); display.println((unsigned long)count);
  display.print("Sequence: ");
  if (have) display.println((unsigned long)seq); else display.println("--");
  display.print("RSSI: ");
  if (have) { display.print(rssi); display.println(" dBm"); }
  else display.println("-- dBm");
  display.display();

  if (millis() - lastSerialReport >= 1000) {
    lastSerialReport = millis();
    Serial.printf("OLED@0x%02X LINK:%s HEARTBEAT:%s PACKETS:%lu SEQ:",
      displayAddress, connected ? "CONNECTED" : "DISCONNECTED", connected ? "RECEIVED" : "LOST",
      (unsigned long)count);
    if (have) Serial.printf("%lu RSSI:%d dBm\n", (unsigned long)seq, rssi);
    else Serial.println("-- RSSI:-- dBm");
  }
}

void setup() {
  Serial.begin(115200);
  RelinkAuth::key(psk);
  RelinkDelivery::key(deliveryKey);
  loadRelaySpool();
  const bool oledReady = initDisplay();
  Serial.printf("OLED %s%s\n", oledReady ? "READY at " : "NOT FOUND", oledReady ? (displayAddress == 0x3C ? "0x3C" : "0x3D") : "");
  WiFi.mode(WIFI_STA);
  WiFi.disconnect(false, false);
  esp_wifi_set_channel(WIFI_CHANNEL, WIFI_SECOND_CHAN_NONE);
  Serial.printf("Central MAC pinned; ESP-NOW channel %u\n", WIFI_CHANNEL);
  if (esp_now_init() != ESP_OK) { Serial.println("ESP_NOW_INIT_FAILED"); return; }
  esp_now_peer_info_t peer = {};
  memcpy(peer.peer_addr, FIELD_MAC, 6);
  peer.channel = WIFI_CHANNEL;
  peer.encrypt = false;
  if (esp_now_add_peer(&peer) != ESP_OK) Serial.println("PEER_ADD_FAILED");
  esp_now_register_recv_cb(onReceive);
  relayQueue=xQueueCreate(8,sizeof(RelayFrame));
}

void loop() {
  if(authenticated&&relayQueue){RelayFrame r;while(xQueueReceive(relayQueue,&r,0)==pdTRUE)processRelayFrame(r.text);}
  if (authenticated && (uint32_t)(millis()-lastAuthenticatedMs)>=HEARTBEAT_TIMEOUT_MS) { authenticated=false; authPending=false; haveHeartbeat=false; }
  if (displayAddress && (uint32_t)(millis() - lastDisplayMs) >= DISPLAY_PERIOD_MS) {
    lastDisplayMs = millis();
    updateDisplay();
  }
  delay(1);
}
