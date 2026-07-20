(function(){

  /* ================= HARDCODED DEMO DATA ================= */
  const customers = [
    { id:'CUST-001', name:'Ananya Rao',    lat:13.0418, lng:80.2341, area:'T Nagar' },
    { id:'CUST-002', name:'Vikram Shah',   lat:13.0850, lng:80.2101, area:'Anna Nagar' },
    { id:'CUST-003', name:'Fatima Sheikh', lat:13.0339, lng:80.2619, area:'Mylapore' },
    { id:'CUST-004', name:'Rohan Mehta',   lat:13.0012, lng:80.2565, area:'Adyar' },
    { id:'CUST-005', name:'Priya Nair',    lat:12.9791, lng:80.2183, area:'Velachery' },
  ];

  const drivers = [
    { id:'DRV-101', name:'Suresh Kumar', device:'DEV-A1F0', target:'CUST-001', lat:13.0418+0.00004, lng:80.2341+0.00002, signal:'strong' },
    { id:'DRV-102', name:'Meena Iyer',   device:'DEV-B2K7', target:'CUST-002', lat:13.0850+0.00030, lng:80.2101+0.00020, signal:'medium' },
    { id:'DRV-103', name:'Arjun Das',    device:'DEV-A1F0', target:'CUST-003', lat:13.0339+0.00003, lng:80.2619-0.00002, signal:'strong' }, 
    { id:'DRV-104', name:'Kavya Reddy',  device:'DEV-C3Q2', target:'CUST-004', lat:13.0012+0.00006, lng:80.2565+0.00003, signal:'medium' },
    { id:'DRV-105', name:'Imran Ali',    device:'DEV-D4M9', target:'CUST-005', lat:12.9791+0.00012, lng:80.2183-0.00006, signal:'weak' },
  ];

  const RTO_REASONS = [
    'Customer not at home',
    'Unreachable on phone',
    'No specific instructions',
    'Incorrect or incomplete address',
    'Cash on Delivery (COD) refusal',
    'Lack of exact change',
    'Missed time window — customer cancelled',
  ];

  const SIGNAL_ACCURACY = {
    strong: { label:'Strong', min:2,  max:5  },
    medium: { label:'Medium', min:8,  max:16 },
    weak:   { label:'Weak',   min:22, max:45 },
  };

  const DIST_THRESHOLD = 14; 
  const custById = Object.fromEntries(customers.map(c=>[c.id,c]));
  const driverById = Object.fromEntries(drivers.map(d=>[d.id,d]));

  /* ================= INDEXEDDB PERSISTENCE LAYER ================= */
  const DB_NAME = 'ATADB';
  const DB_VERSION = 1;
  let db;

  function initDB(){
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onerror = () => reject(req.error);
      req.onsuccess = e => { db = e.target.result; resolve(db); };
      req.onupgradeneeded = e => {
        const database = e.target.result;
        if(!database.objectStoreNames.contains('events')){
          const s = database.createObjectStore('events', { keyPath:'eventId' });
          s.createIndex('driver_id','driver_id',{unique:false});
          s.createIndex('customer_id','customer_id',{unique:false});
          s.createIndex('device_id','device_id',{unique:false});
        }
        if(!database.objectStoreNames.contains('tickets')){
          const t = database.createObjectStore('tickets', { keyPath:'ticketId' });
          t.createIndex('customer_id','customer_id',{unique:false});
          t.createIndex('driver_id','driver_id',{unique:false});
        }
      };
    });
  }

  function dbPut(store, record){
    return new Promise((resolve,reject)=>{
      const tx = db.transaction(store,'readwrite');
      tx.objectStore(store).put(record);
      tx.oncomplete = ()=>resolve();
      tx.onerror = ()=>reject(tx.error);
    });
  }

  function dbGetAll(store){
    return new Promise((resolve)=>{
      const tx = db.transaction(store,'readonly');
      const req = tx.objectStore(store).getAll();
      req.onsuccess = ()=>resolve(req.result||[]);
      req.onerror = ()=>resolve([]);
    });
  }

  let allEvents = [];
  let allTickets = [];

  function uid(prefix){ return prefix+'_'+Date.now().toString(36)+'_'+Math.random().toString(36).slice(2,7); }

  /* ================= GEOSPATIAL HAVERSINE METRICS ================= */
  function haversineMeters(lat1, lon1, lat2, lon2){
    const R = 6371000;
    const toRad = d => d * Math.PI / 180;
    const dLat = toRad(lat2-lat1), dLon = toRad(lon2-lon1);
    const a = Math.sin(dLat/2)**2 + Math.cos(toRad(lat1))*Math.cos(toRad(lat2))*Math.sin(dLon/2)**2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
  }

  /* ================= SYSTEM CLOCK INTEGRATION ================= */
  function tickClock(){
    const now = new Date();
    document.getElementById('clockTime').textContent = now.toLocaleTimeString('en-IN', { hour12:false });
    document.getElementById('clockDate').textContent = now.toLocaleDateString('en-IN', { weekday:'short', day:'2-digit', month:'short', year:'numeric' });
  }
  tickClock(); setInterval(tickClock, 1000);

  /* ================= NAVIGATION TABS MANAGEMENT ================= */
  document.querySelectorAll('.tab-btn').forEach(btn=>{
    btn.addEventListener('click', ()=>{
      document.querySelectorAll('.tab-btn').forEach(b=>b.classList.remove('active'));
      document.querySelectorAll('.view').forEach(v=>v.classList.remove('active'));
      btn.classList.add('active');
      document.getElementById('view-'+btn.dataset.tab).classList.add('active');
      if(btn.dataset.tab==='driver'){ setTimeout(()=>map.invalidateSize(), 80); }
      if(btn.dataset.tab==='exec'){ renderExecutiveConsole(); }
      if(btn.dataset.tab==='customer'){ renderOrderStatus(); renderMyTickets(); }
    });
  });

  /* ================= LEAFLET MAP INSTANTIATION ================= */
  const avgLat = customers.reduce((s,c)=>s+c.lat,0)/customers.length;
  const avgLng = customers.reduce((s,c)=>s+c.lng,0)/customers.length;
  const map = L.map('map', { zoomControl:true, attributionControl:false }).setView([avgLat, avgLng], 12);
  L.tileLayer('https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png', { maxZoom:19 }).addTo(map);

  const custMarkers = {}, drvMarkers = {}, lines = {};

  customers.forEach((c,i)=>{
    const icon = L.divIcon({ className:'', html:`<div class="cust-marker"><span>${i+1}</span></div>`, iconSize:[26,26], iconAnchor:[13,24] });
    const m = L.marker([c.lat,c.lng],{icon,zIndexOffset:100}).addTo(map);
    m.bindPopup(`<b>${c.id}</b><br>${c.name}<br>${c.area}`);
    custMarkers[c.id] = m;
  });

  drivers.forEach(d=>{
    const icon = L.divIcon({ className:'', html:`<div class="drv-marker" id="pin-${d.id}">${d.id.slice(-3)}</div>`, iconSize:[30,30], iconAnchor:[15,15] });
    const m = L.marker([d.lat,d.lng],{icon,draggable:true,zIndexOffset:200}).addTo(map);
    m.bindPopup(`<b>${d.id}</b><br>${d.name}<br>Device ${d.device}`);
    m.on('drag', e=>{ const pos=e.target.getLatLng(); d.lat=pos.lat; d.lng=pos.lng; updateCoordsDisplay(d.id); });
    drvMarkers[d.id] = m;
    const c = custById[d.target];
    lines[d.id] = L.polyline([[d.lat,d.lng],[c.lat,c.lng]], { color:'#f5a742', weight:1.4, opacity:0.5, dashArray:'4,5' }).addTo(map);
  });

  function refreshLine(driverId){
    const d = driverById[driverId], c = custById[d.target];
    lines[driverId].setLatLngs([[d.lat,d.lng],[c.lat,c.lng]]);
  }
  function setPinClass(driverId, cls){
    const el = document.getElementById(`pin-${driverId}`);
    if(!el) return;
    el.classList.remove('delivered','rto');
    if(cls) el.classList.add(cls);
  }
  function updateCoordsDisplay(driverId){
    const d = driverById[driverId];
    const el = document.getElementById(`coords-${driverId}`);
    if(el) el.textContent = `${d.lat.toFixed(5)}, ${d.lng.toFixed(5)}`;
    refreshLine(driverId);
  }

  /* ================= DRIVER DATA PROCESSING MODULES ================= */
  function lastEventForCustomer(custId){
    const evs = allEvents.filter(e=>e.customer_id===custId).sort((a,b)=>b.timestamp-a.timestamp);
    return evs[0] || null;
  }

  function renderCustomers(){
    const el = document.getElementById('customerList');
    el.innerHTML = customers.map(c=>{
      const last = lastEventForCustomer(c.id);
      const status = last ? last.type.toLowerCase() : 'pending';
      const label = last ? (last.type==='RTO' ? 'RTO' : 'delivered') : 'pending';
      return `
      <div class="card">
        <div class="card-top">
          <div><div class="card-id">${c.id}</div><div class="card-name">${c.name}</div></div>
          <span class="status-pill ${status}">${label}</span>
        </div>
        <div class="card-coords">${c.lat.toFixed(5)}, ${c.lng.toFixed(5)} · ${c.area}</div>
      </div>`;
    }).join('');
  }

  function renderDrivers(){
    const el = document.getElementById('driverList');
    el.innerHTML = drivers.map(d=>`
      <div class="card" id="card-${d.id}">
        <div class="card-top">
          <div><div class="card-id">${d.id}</div><div class="card-name">${d.name}</div></div>
        </div>
        <div class="card-coords" id="coords-${d.id}">${d.lat.toFixed(5)}, ${d.lng.toFixed(5)}</div>
        <div class="assigned-label">
          Acting on:
          <select class="target-select" data-driver="${d.id}">
            ${customers.map(c=>`<option value="${c.id}" ${d.target===c.id?'selected':''}>${c.id} — ${c.name}</option>`).join('')}
          </select>
        </div>
        <div class="device-tag">Device: ${d.device}</div>
        <div class="deliver-row">
          <select class="signal-select" data-driver="${d.id}">
            <option value="strong" ${d.signal==='strong'?'selected':''}>GPS: Strong</option>
            <option value="medium" ${d.signal==='medium'?'selected':''}>GPS: Medium</option>
            <option value="weak" ${d.signal==='weak'?'selected':''}>GPS: Weak</option>
          </select>
          <button class="btn btn-cyan" data-driver="${d.id}" id="btn-delivered-${d.id}">Confirm delivered</button>
        </div>
        <div class="rto-row">
          <select class="rto-select" data-driver="${d.id}" id="rto-select-${d.id}">
            <option value="">RTO reason…</option>
            ${RTO_REASONS.map(r=>`<option value="${r}">${r}</option>`).join('')}
          </select>
          <button class="btn btn-red" data-driver="${d.id}" id="btn-rto-${d.id}" disabled>Confirm RTO</button>
        </div>
      </div>
    `).join('');

    el.querySelectorAll('.target-select').forEach(sel=>{
      sel.addEventListener('change', e=>{
        driverById[e.target.dataset.driver].target = e.target.value;
        refreshLine(e.target.dataset.driver);
      });
    });
    el.querySelectorAll('.signal-select').forEach(sel=>{
      sel.addEventListener('change', e=>{ driverById[e.target.dataset.driver].signal = e.target.value; });
    });
    el.querySelectorAll('.rto-select').forEach(sel=>{
      sel.addEventListener('change', e=>{
        document.getElementById('btn-rto-'+e.target.dataset.driver).disabled = !e.target.value;
      });
    });
    el.querySelectorAll('[id^="btn-delivered-"]').forEach(btn=>{
      btn.addEventListener('click', e=>recordEvent(e.target.dataset.driver, 'DELIVERED', null));
    });
    el.querySelectorAll('[id^="btn-rto-"]').forEach(btn=>{
      btn.addEventListener('click', e=>{
        const driverId = e.target.dataset.driver;
        const reason = document.getElementById('rto-select-'+driverId).value;
        if(!reason) return;
        recordEvent(driverId, 'RTO', reason);
      });
    });
  }

  async function recordEvent(driverId, type, rtoReason){
    const d = driverById[driverId];
    const c = custById[d.target];
    const distance = haversineMeters(d.lat, d.lng, c.lat, c.lng);
    const acc = SIGNAL_ACCURACY[d.signal];
    const gpsAccuracy = +(acc.min + Math.random()*(acc.max-acc.min)).toFixed(1);

    const record = {
      eventId: uid('ev'),
      timestamp: Date.now(),
      type,
      rto_reason: rtoReason,
      driver_id: driverId,
      customer_id: c.id,
      device_id: d.device,
      lat: d.lat, lng: d.lng,
      distance_meters: +distance.toFixed(2),
      gps_signal: acc.label,
      gps_accuracy_meters: gpsAccuracy,
    };
    await dbPut('events', record);
    allEvents.push(record);

    setPinClass(driverId, type==='DELIVERED' ? 'delivered' : 'rto');
    renderCustomers();
    renderEventLog();
  }

  function renderEventLog(){
    const el = document.getElementById('eventLog');
    if(allEvents.length===0){ el.innerHTML = '<div class="empty-log">No delivery activity yet.</div>'; return; }
    const sorted = [...allEvents].sort((a,b)=>b.timestamp-a.timestamp).slice(0,25);
    el.innerHTML = sorted.map(r=>{
      const time = new Date(r.timestamp).toLocaleTimeString('en-IN',{hour12:false});
      const detail = r.type==='RTO' ? `${r.driver_id} → ${r.customer_id} · ${r.rto_reason}` : `${r.driver_id} → ${r.customer_id} · ${r.distance_meters}m from address`;
      return `<div class="event-row"><span class="ev-badge ${r.type}">${r.type}</span><span class="ev-detail">${detail}</span><span class="ev-time">${time}</span></div>`;
    }).join('');
  }

  /* ================= CUSTOMER CONCERN WORKFLOW PIPELINE ================= */
  function initCustomerLogin(){
    const sel = document.getElementById('customerLoginSelect');
    sel.innerHTML = customers.map(c=>`<option value="${c.id}">${c.id} — ${c.name}</option>`).join('');
    sel.addEventListener('change', ()=>{ renderOrderStatus(); renderMyTickets(); clearTicketForm(); });
    
    document.getElementById('submitTicketBtn').addEventListener('click', handleTicketSubmission);
  }

  function clearTicketForm() {
    document.getElementById('chkNotReceived').checked = false;
    document.getElementById('chkNoContact').checked = false;
    document.getElementById('ticketNote').value = '';
    const msg = document.getElementById('ticketMsg');
    msg.style.display = 'none';
    msg.textContent = '';
  }

  function renderOrderStatus(){
    const custId = document.getElementById('customerLoginSelect').value;
    const c = custById[custId];
    const last = lastEventForCustomer(custId);
    const card = document.getElementById('orderStatusCard');
    let statusHtml;
    if(!last){
      statusHtml = `<span class="status-pill pending">pending</span> <span style="color:var(--text-muted);font-size:12.5px;">No delivery attempt recorded yet.</span>`;
    } else {
      const time = new Date(last.timestamp).toLocaleString('en-IN',{hour12:false});
      if(last.type==='DELIVERED'){
        statusHtml = `<span class="status-pill delivered">delivered</span> <span style="color:var(--text-muted);font-size:12.5px;">Marked delivered at ${time}.</span>`;
      } else {
        statusHtml = `<span class="status-pill rto">rto</span> <span style="color:var(--text-muted);font-size:12.5px;">Returned to origin at ${time} — reason: "${last.rto_reason}".</span>`;
      }
    }
    card.innerHTML = `
      <div class="card-id">${c.id}</div>
      <div class="card-name" style="font-size:16px;">${c.name}'s order</div>
      <div class="status-line">${statusHtml}</div>
    `;
  }

  function renderMyTickets(){
    const custId = document.getElementById('customerLoginSelect').value;
    const mine = allTickets.filter(t=>t.customer_id===custId).sort((a,b)=>b.timestamp-a.timestamp);
    const el = document.getElementById('myTickets');
    if(mine.length===0){ el.innerHTML=''; return; }
    el.innerHTML = `<div class="panel-title" style="margin-top:16px;">Your concerns</div>` + mine.map(t=>{
      const time = new Date(t.timestamp).toLocaleTimeString('en-IN',{hour12:false});
      // Modified: Removed structural text indicating tracking review states next to the ID metric
      return `<div class="ticket-mini"><span>ID: ${t.ticketId.slice(-5).toUpperCase()}</span><span>${time}</span></div>`;
    }).join('');
  }

  async function handleTicketSubmission() {
    const custId = document.getElementById('customerLoginSelect').value;
    const chkNotReceived = document.getElementById('chkNotReceived').checked;
    const chkNoContact = document.getElementById('chkNoContact').checked;
    const note = document.getElementById('ticketNote').value.trim();
    const submitBtn = document.getElementById('submitTicketBtn');
    const msg = document.getElementById('ticketMsg');

    if (!chkNotReceived && !chkNoContact && !note) {
      alert("Please check a baseline condition or supply notes regarding your dispute.");
      return;
    }

    submitBtn.disabled = true;
    msg.style.display = 'block';
    msg.style.background = 'var(--panel-alt)';
    msg.style.color = 'var(--text-muted)';
    msg.innerHTML = `<span class="spinner"></span> Auditing incident logs via Gemini AI Risk Engine...`;

    const lastEvent = lastEventForCustomer(custId);
    const relatedDriverId = lastEvent ? lastEvent.driver_id : 'UNKNOWN';

    const historicalDriverEvents = allEvents.filter(e => e.driver_id === relatedDriverId);
    const totalHistorical = historicalDriverEvents.length;
    
    const deviceId = lastEvent ? lastEvent.device_id : 'NONE';
    const sharedDeviceEvents = allEvents.filter(e => e.device_id === deviceId && e.driver_id !== relatedDriverId);

    const factors = {
      ticket_type: "UNREACHABLE_CLAIM_DISPUTE",
      customer_id: custId,
      driver_id: relatedDriverId,
      reported_distance_meters: lastEvent ? lastEvent.distance_meters : 9999,
      distance_threshold_meters: DIST_THRESHOLD,
      telemetry_signal_accuracy: lastEvent ? lastEvent.gps_signal : 'UNKNOWN',
      reported_gps_accuracy_meters: lastEvent ? lastEvent.gps_accuracy_meters : 0,
      driver_reported_outcome: lastEvent ? lastEvent.type : 'NONE',
      driver_rto_reason: lastEvent ? lastEvent.rto_reason : 'NONE',
      customer_checked_not_delivered: chkNotReceived,
      customer_checked_no_contact_attempted: chkNoContact,
      customer_additional_complaint_text: note,
      total_driver_historical_events: totalHistorical,
      device_id: deviceId,
      device_shared_with_other_drivers_count: sharedDeviceEvents.length
    };

    const aiAuditResult = await callCognitiveAuditEngine(factors);

    const ticketRecord = {
      ticketId: uid('tk'),
      timestamp: Date.now(),
      customer_id: custId,
      driver_id: relatedDriverId,
      complaint: `Not Received: ${chkNotReceived} | No Contact: ${chkNoContact} | Notes: ${note || 'None'}`,
      factors: factors,
      ai_verdict: aiAuditResult.verdict,
      ai_confidence: aiAuditResult.confidence,
      ai_reasoning: aiAuditResult.reasoning
    };

    await dbPut('tickets', ticketRecord);
    allTickets.push(ticketRecord);

    msg.style.background = 'var(--cyan-dim)';
    msg.style.color = 'var(--cyan)';
    msg.textContent = "Concern filed securely. Your incident ticket has been routed to our Operations Team.";
    
    submitBtn.disabled = false;
    renderMyTickets();
    renderExecutiveConsole();
  }

  /* ================= COGNITIVE RISK AUDIT ROUTINE (GEMINI LIVE API) ================= */
  async function callCognitiveAuditEngine(factors) {
    const GEMINI_API_KEY = window.CONFIG?.GEMINI_API_KEY || "";
    
    const systemInstruction = `You are the executive risk analytics system evaluating driver fraud claims for Velmo Delivery Operations.
Analyze the provided transaction metrics, telemetry distance, and historical flag profiles against the customer's complaint logs.
CRITICAL EVALUATION SYSTEM:
- Focus heavily on "reported_distance_meters" vs "distance_threshold_meters" (14m). If distance is high, it implies the driver never went near the site.
- Flag hardware profile spoofing if "device_shared_with_other_drivers_count" is greater than zero.
- Synthesize all telemetry and output an operational fraud risk verdict profile.

Return strictly valid JSON matching this exact structure:
{"verdict":"FRAUD_CONFIRMED"|"SUSPICIOUS_CLAIM"|"DISMISS_CLAIM","confidence": integer,"reasoning":"Provide a precise operational statement summarizing telemetric conflicts and historical anomalies in maximum 40 words."}`;

    try {
      const promptContextText = `Analyze this live dispute context: ${JSON.stringify(factors)}`;
      const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash:generateContent?key=${GEMINI_API_KEY}`;
      
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: promptContextText }] }],
          systemInstruction: { parts: [{ text: systemInstruction }] },
          generationConfig: { responseMimeType: "application/json" }
        })
      });

      if (!response.ok) throw new Error(`Gateway Error Status: ${response.status}`);
      
      const data = await response.json();
      const cleanJsonText = data.candidates[0].content.parts[0].text.trim();
      return JSON.parse(cleanJsonText);

    } catch(e) {
      console.warn("API Layer Bypass: Reverting immediately to safe local rule validation engine.", e);
      
      let verdict = "SUSPICIOUS_CLAIM";
      let confidence = 70;
      let reasoning = "Local Fallback Engine: High telemetric variance detected alongside proximity validation alert constraints.";

      if (factors.reported_distance_meters > (factors.distance_threshold_meters * 4)) {
        verdict = "FRAUD_CONFIRMED";
        confidence = 90;
        reasoning = `Local Audit: Distance variance (${factors.reported_distance_meters}m) is far outside operational boundary limit threshold.`;
      } else if (factors.reported_distance_meters <= factors.distance_threshold_meters) {
        verdict = "DISMISS_CLAIM";
        confidence = 85;
        reasoning = "Local Audit: Proximity metrics verified driver presence at delivery destination location mapping bounds.";
      }

      return { verdict, confidence, reasoning };
    }
  }

  /* ================= EXECUTIVE AUDIT LEDGER CONSOLE ================= */
  function renderExecutiveConsole(){
    const el = document.getElementById('execList');
    const countEl = document.getElementById('execCount');
    
    
    const openCases = [...allTickets].sort((a, b) => b.timestamp - a.timestamp);
    
    countEl.textContent = `${openCases.length} open cases pending resolution`;

    if(openCases.length === 0){
      el.innerHTML = `<div class="empty-exec">No telemetry fraud alerts open. Use the Driver App to trigger far-away claims and submit a customer concern to run the live flow.</div>`;
      return;
    }

    el.innerHTML = openCases.map(t => {
      const time = new Date(t.timestamp).toLocaleString('en-IN', { hour12: false });
      const c = custById[t.customer_id];
      const d = driverById[t.driver_id] || { name: 'Unknown Driver', device: 'N/A' };
      const badgeStyle = t.ai_verdict === 'FRAUD_CONFIRMED' ? 'var(--red)' : (t.ai_verdict === 'DISMISS_CLAIM' ? 'var(--cyan)' : 'var(--amber)');
      
      return `
        <div class="ticket-card" style="border-left-color: ${badgeStyle}">
          <div class="ticket-card-top">
            <div class="ticket-title" style="color: ${badgeStyle}">
              <span class="badge-dot" style="background:${badgeStyle}"></span>
              ${t.ai_verdict.replace('_', ' ')}
            </div>
            <div class="ticket-meta">${time} · Case: ${t.ticketId.toUpperCase()}</div>
          </div>
          <div class="ticket-complaint">
            <b>Customer Disputed Record:</b> ${t.complaint}
          </div>
          <div class="ticket-body">
            <div class="ai-evidence">
              <span class="k" style="font-family:'JetBrains Mono',monospace; font-size:11px; color:var(--text-dim);">SYSTEM AUDIT EVIDENCE MATRIX:</span>
              <p style="margin:6px 0;">AI Engine Assessment Confidence: <span class="conf" style="color:${badgeStyle}">${t.ai_confidence}%</span></p>
              <p style="margin:4px 0; font-style: italic; color:var(--text-muted);">"${t.ai_reasoning}"</p>
              
              <div class="factor-grid">
                <div class="factor"><span class="k">Offset Distance</span><span class="v bad">${t.factors.reported_distance_meters}m</span></div>
                <div class="factor"><span class="k">GPS Accuracy</span><span class="v warn">${t.factors.reported_gps_accuracy_meters}m (${t.factors.telemetry_signal_accuracy})</span></div>
                <div class="factor"><span class="k">Device ID</span><span class="v">${t.factors.device_id}</span></div>
                <div class="factor"><span class="k">Hardware Sharing</span><span class="v ${t.factors.device_shared_with_other_drivers_count > 0 ? 'bad':'good'}">${t.factors.device_shared_with_other_drivers_count} Overlaps</span></div>
              </div>
            </div>
            <div class="exec-action-box" style="display:flex; flex-direction:column; justify-content:flex-end; align-items:flex-end; gap:4px;">
               <div style="font-family:'JetBrains Mono',monospace; font-size:10px; color:var(--text-dim); text-align:right;">
                 Assigned: ${d.name} (${t.driver_id})<br>Target: ${c.name} (${t.customer_id})
               </div>
               <!-- Action buttons block successfully purged from execution space -->
            </div>
          </div>
        </div>
      `;
    }).join('');
  }

  /* ================= RUNTIME LIFECYCLE INITIALIZATION ================= */
  initDB().then(async () => {
    allEvents = await dbGetAll('events');
    allTickets = await dbGetAll('tickets');
    
    renderCustomers();
    renderDrivers();
    renderEventLog();
    initCustomerLogin();
  }).catch(err => {
    console.error("Database lifecycle failed to mount:", err);
  });

})();