#include <WiFi.h>
#include <nvs.h>
#include "SequenceAllocator.h"
#include "../relink_shared/relink_auth.h"
#include <esp_now.h>
#include <esp_wifi.h>
#include <esp_arduino_version.h>
#include <freertos/FreeRTOS.h>
#include <freertos/queue.h>

// Field ESP32 probes the Central every 500 ms using the existing HELLO/ACK
// protocol. The central firmware and wire format are unchanged.
static const uint8_t centralMAC[] = {
  0x30, 0x76, 0xF5, 0x05, 0x18, 0xF0
};

static constexpr uint32_t PROBE_INTERVAL_MS = 500;
static constexpr uint32_t RETRY_AFTER_MS = 200;
static constexpr uint8_t MAX_RETRANSMISSIONS = 1;
static constexpr uint8_t WINDOW_PROBES = 10;
static constexpr int NXP_UART_RX_GPIO = 16;
static constexpr int NXP_UART_TX_GPIO = 17;

// UART2 is reserved for the NXP inference link; USB Serial stays available
// for CSV diagnostics and the NXP's returned prediction JSON.
static HardwareSerial NxpUart(2);

struct AckMessage {
  char text[96];
  uint32_t receivedUs;
  int8_t rssiDbm;
  bool rssiValid;
};

struct DeliveryReceipt { char line[220]; };

struct ProbeSample {
  bool success;
  bool rssiValid;
  int8_t rssiDbm;
  uint8_t retransmissions;
  float rttMs;
};

static QueueHandle_t ackQueue = nullptr;
static QueueHandle_t deliveryReceiptQueue = nullptr;
static ProbeSample window[WINDOW_PROBES] = {};
static uint8_t windowCount = 0;
static uint8_t windowNext = 0;

static uint32_t sequence = 0;
static nvs_handle_t sequenceStore;
static SequenceAllocator sequenceAllocator;
static uint32_t nextProbeAtMs = 0;
static uint32_t probeStartedUs = 0;
static bool probeActive = false;
static bool ackSeen = false;
static bool ackFrameAccepted = false;
static bool retryIssued = false;
static uint8_t retransmissions = 0;
static bool ready = false;
static char expectedAck[96] = {};
static char probeMessage[180] = {};
static uint8_t psk[32], fNonce[16], cNonce[16], sessionKey[32];
static char fHex[33], cHex[33], sessionId[33];
static uint8_t authState=0;
static uint32_t authLastSend=0, lastValidAckMs=0;
static char authRetryFrame[180]={};
static ProbeSample currentSample = {};
static char nxpReply[1200] = {};
static size_t nxpReplyUsed = 0;
static bool nxpReplyDiscard = false;
static char usbCommand[320]={};
static size_t usbCommandUsed=0;
static bool usbCommandDiscard=false;
static uint32_t lastAuthStateReport=0;

static const char FIELD_ID[]="004b12ef0b00", CENTRAL_ID[]="3076f50518f0";
static bool isHexString(const char *p,size_t n){if(strlen(p)!=n)return false;for(size_t i=0;i<n;i++)if(!isxdigit((unsigned char)p[i]))return false;return true;}
static void sendRelayCommand(char *line){if(!strncmp(line,"DB_COMMITTED|",13)){char *save=nullptr,*kind=strtok_r(line,"|",&save),*key=strtok_r(nullptr,"|",&save),*seq=strtok_r(nullptr,"|",&save),*digest=strtok_r(nullptr,"|",&save);if(kind&&key&&seq&&digest&&isHexString(key,32)&&isHexString(digest,32)&&authState==6){char msg[180],tag[33],frame[220];snprintf(msg,sizeof(msg),"G|%s|%s|%s|%s",sessionId,key,seq,digest);if(RelinkAuth::tag128(sessionKey,msg,tag)){snprintf(frame,sizeof(frame),"%s|%s",msg,tag);esp_now_send(centralMAC,(const uint8_t*)frame,strlen(frame));}}return;}char *save=nullptr,*kind=strtok_r(line,"|",&save),*key=strtok_r(nullptr,"|",&save),*seqText=strtok_r(nullptr,"|",&save),*maskText=strtok_r(nullptr,"|",&save),*csv=strtok_r(nullptr,"|",&save),*digest=strtok_r(nullptr,"|",&save);if(!kind||!key||!seqText||!maskText||!csv||!digest||strtok_r(nullptr,"|",&save))return;if(strcmp(kind,"QUEUE")||authState!=6||!isHexString(key,32)||!isHexString(digest,32)||strlen(csv)>90)return;char *end=nullptr;unsigned long seq=strtoul(seqText,&end,10);if(!end||*end||seq>UINT32_MAX)return;unsigned long mask=strtoul(maskText,&end,10);if(!end||*end||(mask!=0&&mask!=51))return;char body[200],frame[240],tag[33];int n=snprintf(body,sizeof(body),"D|%s|%s|%lu|%lu|%s|%s",sessionId,key,seq,mask,csv,digest);if(n<0||n>=(int)sizeof(body)||!RelinkAuth::tag128(sessionKey,body,tag))return;n=snprintf(frame,sizeof(frame),"%s|%s",body,tag);if(n>0&&n<=250)esp_now_send(centralMAC,(const uint8_t*)frame,n);else Serial.println("SYNC:FRAME_TOO_LARGE");}
static void pollUsbCommands(){while(Serial.available()){char c=(char)Serial.read();if(c=='\n'){if(!usbCommandDiscard&&usbCommandUsed){usbCommand[usbCommandUsed]='\0';sendRelayCommand(usbCommand);}usbCommandUsed=0;usbCommandDiscard=false;continue;}if(c=='\r')continue;if(c<' '||c>'~'||usbCommandUsed>=sizeof(usbCommand)-1){usbCommandDiscard=true;continue;}if(!usbCommandDiscard)usbCommand[usbCommandUsed++]=c;}}
static void sendAuth1(){RelinkAuth::nonce(fNonce);RelinkAuth::hex(fNonce,16,fHex);char m[128],t[65],p[120];snprintf(m,sizeof(m),"A1|%s|%s|%s",FIELD_ID,CENTRAL_ID,fHex);RelinkAuth::tag(psk,m,t);snprintf(p,sizeof(p),"A1|%s|%s",fHex,t);NxpUart.flush();strncpy(authRetryFrame,p,sizeof(authRetryFrame)-1);esp_now_send(centralMAC,(const uint8_t*)p,strlen(p));authState=1;authLastSend=millis();Serial.println("AUTH:challenge_started");}
static void deriveSession(){char m[128];snprintf(m,sizeof(m),"S|%s|%s|%s|%s",FIELD_ID,CENTRAL_ID,fHex,cHex);RelinkAuth::session(psk,m,sessionKey);char h[65];RelinkAuth::tag(sessionKey,m,h);strncpy(sessionId,h,32);sessionId[32]=0;}
static void handleAuth(char *line){char *save=nullptr,*type=strtok_r(line,"|",&save),*a=strtok_r(nullptr,"|",&save),*b=strtok_r(nullptr,"|",&save),*tag=strtok_r(nullptr,"|",&save);if(!tag&&b){tag=b;b=nullptr;}char msg[180],out[65],p[150];uint8_t n[16];if(!type||!a)return;
 if(!strcmp(type,"A2")&&authState==1&&tag&&!strcmp(a,fHex)&&RelinkAuth::unhex(b,16,n)){snprintf(msg,sizeof(msg),"A2|%s|%s|%s|%s",FIELD_ID,CENTRAL_ID,a,b);if(!RelinkAuth::verify(psk,msg,tag))return;memcpy(cNonce,n,16);strcpy(cHex,b);deriveSession();snprintf(msg,sizeof(msg),"A3|%s|%s|%s|%s",FIELD_ID,CENTRAL_ID,fHex,cHex);RelinkAuth::tag(psk,msg,out);snprintf(p,sizeof(p),"A3|%s|%s|%s",fHex,cHex,out);strncpy(authRetryFrame,p,sizeof(authRetryFrame)-1);esp_now_send(centralMAC,(uint8_t*)p,strlen(p));authState=3;authLastSend=millis();return;}
 if(!strcmp(type,"A4")&&authState==3&&tag&&!strcmp(a,sessionId)){snprintf(msg,sizeof(msg),"A4|%s|%s|%s",FIELD_ID,CENTRAL_ID,sessionId);if(!RelinkAuth::verify(psk,msg,tag))return;snprintf(msg,sizeof(msg),"A5|%s|%s|%s",FIELD_ID,CENTRAL_ID,sessionId);RelinkAuth::tag(psk,msg,out);snprintf(p,sizeof(p),"A5|%s|%s",sessionId,out);strncpy(authRetryFrame,p,sizeof(authRetryFrame)-1);esp_now_send(centralMAC,(uint8_t*)p,strlen(p));authState=5;authLastSend=millis();return;}
 if(!strcmp(type,"A6")&&authState==5&&tag&&!strcmp(a,sessionId)){snprintf(msg,sizeof(msg),"A6|%s|%s|%s",FIELD_ID,CENTRAL_ID,sessionId);if(!RelinkAuth::verify(psk,msg,tag))return;authState=6;lastValidAckMs=millis();Serial.println("AUTH:ESTABLISHED");}
}
#if ESP_ARDUINO_VERSION_MAJOR >= 3
static void onReceive(const esp_now_recv_info_t *info,const uint8_t *data,int len){const uint8_t *mac=info->src_addr;
#else
static void onReceive(const uint8_t *mac,const uint8_t *data,int len){
#endif
 if(memcmp(mac,centralMAC,6)!=0||len<=0||len>=250)return;char text[251];memcpy(text,data,len);text[len]=0;if(text[0]=='A'&&text[1]>='1'&&text[1]<='6'){handleAuth(text);return;}if(authState!=6)return;
 if(!strncmp(text,"DA|",3)){char *save=nullptr,*kind=strtok_r(text,"|",&save),*sid=strtok_r(nullptr,"|",&save),*key=strtok_r(nullptr,"|",&save),*seq=strtok_r(nullptr,"|",&save),*digest=strtok_r(nullptr,"|",&save),*tag=strtok_r(nullptr,"|",&save),*receipt=strtok_r(nullptr,"|",&save);if(kind&&sid&&key&&seq&&digest&&tag&&receipt&&!strcmp(sid,sessionId)&&isHexString(key,32)&&isHexString(digest,32)&&isHexString(tag,32)&&isHexString(receipt,32)){char msg[180];snprintf(msg,sizeof(msg),"DA|%s|%s|%s|%s",sid,key,seq,digest);if(RelinkAuth::verify128(sessionKey,msg,tag)&&deliveryReceiptQueue){DeliveryReceipt r={};snprintf(r.line,sizeof(r.line),"CENTRAL_ACK|%s|%s|%s|%s",key,seq,digest,receipt);xQueueSend(deliveryReceiptQueue,&r,0);}}return;}
 unsigned seq,attempt;char sid[33],tag[65],msg[128],expected[64];int parsed=sscanf(text,"ACK | HELLO | SEQ: %u|%32[0-9a-f]|%u|%64[0-9a-f]",&seq,sid,&attempt,tag);if(parsed!=4){Serial.println("AUTH:ACK_REJECT_PARSE");return;}if(strcmp(sid,sessionId)){Serial.println("AUTH:ACK_REJECT_SESSION");return;}if(seq!=sequence||attempt!=retransmissions){Serial.println("AUTH:ACK_REJECT_SEQUENCE");return;}snprintf(msg,sizeof(msg),"ACK|%s|%u|%u",sessionId,seq,attempt);if(!RelinkAuth::verify(sessionKey,msg,tag)){Serial.println("AUTH:ACK_REJECT_HMAC");return;}snprintf(expected,sizeof(expected),"ACK | HELLO | SEQ: %lu",(unsigned long)seq);if(strncmp(text,expected,strlen(expected))){Serial.println("AUTH:ACK_REJECT_BODY");return;}
 AckMessage ack={};strncpy(ack.text,expected,sizeof(ack.text)-1);ack.receivedUs=micros();
#if ESP_ARDUINO_VERSION_MAJOR >= 3
 if(info->rx_ctrl){ack.rssiDbm=info->rx_ctrl->rssi;ack.rssiValid=true;}
#endif
 if(!probeActive||ackFrameAccepted){Serial.println("AUTH:ACK_REJECT_REPLAY");return;}
 if(!ackQueue||xQueueSend(ackQueue,&ack,0)!=pdTRUE){Serial.println("AUTH:ACK_REJECT_QUEUE");return;}
 ackFrameAccepted=true;lastValidAckMs=millis();static uint32_t lastAckReport=0;if((uint32_t)(millis()-lastAckReport)>=1000){Serial.printf("AUTH:ACK_VERIFIED:%u:%u\n",seq,attempt);lastAckReport=millis();}
}
static void sendCurrentProbe(bool isRetransmission){if(isRetransmission&&retransmissions<MAX_RETRANSMISSIONS)++retransmissions;if(authState!=6)return;char m[128],tag[65];snprintf(m,sizeof(m),"H|%s|%lu|%u",sessionId,(unsigned long)sequence,retransmissions);RelinkAuth::tag(sessionKey,m,tag);snprintf(probeMessage,sizeof(probeMessage),"H|%s|%lu|%u|%s",sessionId,(unsigned long)sequence,retransmissions,tag);esp_now_send(centralMAC,(const uint8_t*)probeMessage,strlen(probeMessage));}
static void authTick(){uint32_t now=millis();if(authState==6&&(uint32_t)(now-lastValidAckMs)>=3000){authState=0;Serial.println("AUTH:LINK_TIMEOUT");}if(authState==0){sendAuth1();return;}if(authState!=6&&(uint32_t)(now-authLastSend)>=500){if(authRetryFrame[0])esp_now_send(centralMAC,(const uint8_t*)authRetryFrame,strlen(authRetryFrame));authLastSend=now;}}

static void startProbe() {
  if (!sequenceAllocator.take(sequence, [](uint32_t reserved) {
        return nvs_set_u32(sequenceStore, "reserved", reserved) == ESP_OK && nvs_commit(sequenceStore) == ESP_OK;
      })) { ready=false; Serial.println("FIELD_ERROR:sequence_storage_or_exhaustion; transmission stopped"); return; }
  currentSample={}; ackSeen=false; ackFrameAccepted=false; retryIssued=false; retransmissions=0;
  snprintf(expectedAck, sizeof(expectedAck), "ACK | HELLO | SEQ: %lu",
           static_cast<unsigned long>(sequence));
  probeStartedUs=micros(); probeActive=true; sendCurrentProbe(false);
}

static void appendCompletedProbe() {
  currentSample.retransmissions = retransmissions;
  window[windowNext] = currentSample;
  windowNext = (windowNext + 1) % WINDOW_PROBES;
  if (windowCount < WINDOW_PROBES)
    ++windowCount;
  probeActive = false;

  // The training data starts after a complete 10-probe (5-second) window.
  if (windowCount == WINDOW_PROBES) {
    double rssiSum = 0.0;
    double rttSum = 0.0;
    uint8_t rssiCount = 0;
    uint8_t successCount = 0;
    uint8_t failedCount = 0;
    uint8_t retrySum = 0;

    for (uint8_t i = 0; i < WINDOW_PROBES; ++i) {
      const ProbeSample &sample = window[i];
      retrySum += sample.retransmissions;
      if (!sample.success) {
        ++failedCount;
        continue;
      }
      ++successCount;
      rttSum += sample.rttMs;
      if (sample.rssiValid) {
        ++rssiCount;
        rssiSum += sample.rssiDbm;
      }
    }

    const double rssiMean = rssiCount ? rssiSum / rssiCount : 0.0;
    const double rttMean = successCount ? rttSum / successCount : 0.0;
    double rssiSquaredDiff = 0.0;
    double rttSquaredDiff = 0.0;
    for (uint8_t i = 0; i < WINDOW_PROBES; ++i) {
      const ProbeSample &sample = window[i];
      if (sample.success) {
        const double rttDiff = sample.rttMs - rttMean;
        rttSquaredDiff += rttDiff * rttDiff;
        if (sample.rssiValid) {
          const double rssiDiff = sample.rssiDbm - rssiMean;
          rssiSquaredDiff += rssiDiff * rssiDiff;
        }
      }
    }

    const double per = static_cast<double>(failedCount) / WINDOW_PROBES;
    const double retryRate = static_cast<double>(retrySum) / WINDOW_PROBES;
    uint8_t missingMask = 0;
    if (!rssiCount) missingMask |= (1u << 0) | (1u << 1);
    if (!successCount) missingMask |= (1u << 4) | (1u << 5);

    // Preserve the CSV on USB for inspection. Never send a row containing NA
    // to the model; send actual PER/retry counts and a missing-field mask.
    Serial.print(rssiCount ? String(rssiMean, 5) : String("NA"));
    Serial.print(',');
    Serial.print(rssiCount ? String(sqrt(rssiSquaredDiff / rssiCount), 5)
                           : String("NA"));
    Serial.print(',');
    Serial.print(per, 5);
    Serial.print(',');
    Serial.print(retryRate, 5);
    Serial.print(',');
    Serial.print(successCount ? String(rttMean, 5) : String("NA"));
    Serial.print(',');
    Serial.println(successCount
                       ? String(sqrt(rttSquaredDiff / successCount), 5)
                       : String("NA"));

    char frame[192];
    if (missingMask) {
      snprintf(frame, sizeof(frame), "OUTAGE,%lu,%.5f,%.5f,%u\n",
               static_cast<unsigned long>(sequence), per, retryRate, missingMask);
    } else {
      snprintf(frame, sizeof(frame), "RF,%lu,%.5f,%.5f,%.5f,%.5f,%.5f,%.5f\n",
               static_cast<unsigned long>(sequence), rssiMean,
               sqrt(rssiSquaredDiff / rssiCount), per, retryRate, rttMean,
               sqrt(rttSquaredDiff / successCount));
    }
    NxpUart.print(frame);
    Serial.print("UART_TX:");
    Serial.print(frame);
  }
}

static void pollNxpReplies() {
  while (NxpUart.available()) {
    const char c = static_cast<char>(NxpUart.read());
    if (c == '\n') {
      if (!nxpReplyDiscard && nxpReplyUsed) {
        nxpReply[nxpReplyUsed] = '\0';
        Serial.print("NXP:");
        Serial.println(nxpReply);
      }
      nxpReplyUsed = 0;
      nxpReplyDiscard = false;
      continue;
    }
    if (c == '\r') continue;
    if (c < ' ' || c > '~' || nxpReplyUsed >= sizeof(nxpReply)-1) {
      nxpReplyDiscard = true;
      continue;
    }
    if (!nxpReplyDiscard)
      nxpReply[nxpReplyUsed++] = c;
  }
}

void setup() {
  Serial.begin(115200);
  if(!RelinkAuth::key(psk)){Serial.println("AUTH_KEY_ERROR");return;}
  NxpUart.begin(115200, SERIAL_8N1, NXP_UART_RX_GPIO, NXP_UART_TX_GPIO);
  Serial.println("NXP UART2: 115200 8-N-1; ESP32 RX=GPIO16 TX=GPIO17");

  // Initial commissioning must verify the previous sequence is below kInitial.
  // Never erase this namespace during upgrades. Missing NVS after commissioning
  // requires deliberate reprovisioning; do not silently restore an old backup.
  uint32_t reserved = SequenceAllocator::kInitial;
  esp_err_t storageStatus = nvs_open("relink_seq", NVS_READWRITE, &sequenceStore);
  if (storageStatus == ESP_OK) {
    storageStatus = nvs_get_u32(sequenceStore, "reserved", &reserved);
    if (storageStatus == ESP_ERR_NVS_NOT_FOUND) storageStatus = ESP_OK;
  }
  if (storageStatus != ESP_OK || !sequenceAllocator.begin(reserved)) {
    Serial.println("FIELD_ERROR:sequence_storage_invalid; transmission stopped");
    return;
  }

  WiFi.mode(WIFI_STA);
  WiFi.disconnect();
  delay(100);
  esp_wifi_set_channel(6, WIFI_SECOND_CHAN_NONE);

  ackQueue = xQueueCreate(10, sizeof(AckMessage));
  deliveryReceiptQueue=xQueueCreate(8,sizeof(DeliveryReceipt));
  if (ackQueue == nullptr || deliveryReceiptQueue==nullptr || esp_now_init() != ESP_OK)
    return;

  esp_now_peer_info_t peer = {};
  memcpy(peer.peer_addr, centralMAC, 6);
  peer.channel = 6;
  peer.encrypt = false;
  if (esp_now_add_peer(&peer) != ESP_OK)
    return;

  esp_now_register_recv_cb(onReceive);
  ready = true;
  sendAuth1();
  Serial.println("rssi_dbm,rssi_std_db,per,retry_rate,rtt_ms,jitter_ms");
  nextProbeAtMs = millis();
}

void loop() {
  pollNxpReplies();
  pollUsbCommands();
  authTick();
  if(authState==6&&(uint32_t)(millis()-lastAuthStateReport)>=1000){lastAuthStateReport=millis();Serial.println("AUTH:STATE:UP");}
  if (!ready) {
    delay(10);
    return;
  }

  AckMessage ack;
  while (xQueueReceive(ackQueue, &ack, 0) == pdTRUE) {
    if (probeActive && !ackSeen && strcmp(ack.text, expectedAck) == 0) {
      ackSeen = true;
      currentSample.success = true;
      currentSample.rssiValid = ack.rssiValid;
      currentSample.rssiDbm = ack.rssiDbm;
      currentSample.rttMs = (ack.receivedUs - probeStartedUs) / 1000.0f;
    }
  }
  DeliveryReceipt receipt;
  while(xQueueReceive(deliveryReceiptQueue,&receipt,0)==pdTRUE)Serial.println(receipt.line);

  const uint32_t nowMs = millis();
  if (probeActive && !ackSeen && !retryIssued &&
      static_cast<uint32_t>(micros() - probeStartedUs) >=
          RETRY_AFTER_MS * 1000UL) {
    retryIssued = true;
    sendCurrentProbe(true);
  }

  if (static_cast<int32_t>(nowMs - nextProbeAtMs) >= 0) {
    if (probeActive)
      appendCompletedProbe();
    nextProbeAtMs += PROBE_INTERVAL_MS;
    startProbe();
  }

  delay(1);
}
