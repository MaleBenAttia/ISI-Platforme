// ===== VARIABLES GLOBALES =====
let isRaceActive = false;
let raceStartTime = null;
let timerInterval = null;
let eventSource = null;
let resetPending = false;

const elStatusText = document.getElementById('main-status-text');
const elLogContainer = document.getElementById('log-container');
const elConnStatus = document.getElementById('connection-status');
const elStatusDot = document.getElementById('status-dot');

// ===== LOGS =====
function addLog(msg, type = 'info') {
    const entry = document.createElement('div');
    entry.className = 'log-entry';
    const time = new Date().toLocaleTimeString('fr-FR');
    let color = '#0f0', icon = 'info-circle';
    if (type === 'success') { color = '#2ed573'; icon = 'check-circle'; }
    if (type === 'error')   { color = '#ff4757'; icon = 'exclamation-triangle'; }
    if (type === 'tx')      { color = '#ff9ff3'; icon = 'upload'; }
    if (type === 'rx')      { color = '#00d2d3'; icon = 'download'; }
    entry.innerHTML = `<span style="color:#888">[${time}]</span> <i class="fas fa-${icon}" style="color:${color}; width:18px;"></i> <span style="color:#eee;">${msg}</span>`;
    elLogContainer.appendChild(entry);
    elLogContainer.scrollTop = elLogContainer.scrollHeight;
}

function updateConnectionStatus(connected) {
    elConnStatus.textContent = connected ? '✅ CONNECTÉ' : '❌ DÉCONNECTÉ';
    elStatusDot.className = connected ? 'status-dot connected' : 'status-dot';
}

// ===== TIMER =====
function startTimer() {
    if (timerInterval) return;
    timerInterval = setInterval(() => {
        if (isRaceActive && raceStartTime) {
            const elapsed = (Date.now() - raceStartTime) / 1000;
            document.getElementById('val-total').textContent = Math.floor(elapsed * 1000);
        }
    }, 100);
}

function stopTimer() {
    clearInterval(timerInterval);
    timerInterval = null;
}

// ===== RÉINITIALISATION =====
async function autoResetSystem() {
    if (resetPending) return;
    resetPending = true;
    try {
        const res = await fetch('/api/reset', { method: 'POST' });
        if (res.ok) {
            document.getElementById('val-t1').textContent = '-- ms';
            document.getElementById('val-t2').textContent = '-- ms';
            document.getElementById('val-t3').textContent = '-- ms';
            document.getElementById('val-total').textContent = '0';
            document.querySelectorAll('.lap-item').forEach(el => el.classList.remove('active', 'finished'));
            isRaceActive = false;
            raceStartTime = null;
            stopTimer();
            const btnStart = document.getElementById('btnStart');
            btnStart.disabled = false;
            btnStart.innerHTML = '<i class="fas fa-play"></i> START';
            document.getElementById('btnDq').disabled = true;
            elStatusText.textContent = '🎮 PRÊT À DÉMARRER';
            elStatusText.style.color = '#ffd700';
            moveKart(0);
            addLog('🔄 Réinitialisation terminée', 'success');
        }
    } catch (e) {
        addLog('Erreur reset', 'error');
    } finally {
        resetPending = false;
    }
}

// ===== TRAITEMENT SSE =====
function processData(data) {
    // Mise à jour des tours en temps réel (tableau principal)
    if (data.t1 > 0) updateLap('t1', data.t1);
    if (data.t2 > 0) updateLap('t2', data.t2);
    if (data.t3 > 0) updateLap('t3', data.t3);
    
    // Mise à jour du timer principal si total > 0
    if (data.total > 0) {
        document.getElementById('val-total').textContent = data.total;
    }

    // FIN DE COURSE
    if (data.fin == 1) {
        if (isRaceActive || data.total > 0) {
            stopTimer();
            isRaceActive = false;
            document.getElementById('btnStart').disabled = false;
            document.getElementById('btnStart').innerHTML = '<i class="fas fa-play"></i> START';
            document.getElementById('btnDq').disabled = true;

            if (data.disqualified == 1) {
                elStatusText.textContent = '❌ DISQUALIFIÉ';
                elStatusText.style.color = '#e67e22';
                
                // ✅ CORRECTION : Met à jour la modal même si déjà ouverte
                if (document.getElementById('dq-modal').style.display !== 'flex') {
                    showDefeatModal({
                        current_lap: data.y,
                        total_time: data.total,
                        lap_times: { t1: data.t1, t2: data.t2, t3: data.t3 }
                    });
                } else {
                    // Modal déjà ouverte → mise à jour directe
                    document.getElementById('dq-total').textContent = data.total || 0;
                    document.getElementById('dq-t1').textContent = data.t1 || 0;
                    document.getElementById('dq-t2').textContent = data.t2 || 0;
                    document.getElementById('dq-t3').textContent = data.t3 || 0;
                    document.getElementById('dq-lap').textContent = data.y || 0;
                    addLog(`⏱️ Temps final reçu: ${data.total} ms`, 'rx');
                }
                addLog('Course terminée : DISQUALIFICATION', 'error');
            } else {
                elStatusText.textContent = '🏆 VICTOIRE !';
                elStatusText.style.color = '#ffd700';
                showVictoryModal({ t1: data.t1, t2: data.t2, t3: data.t3, total: data.total });
                addLog(`Course terminée : TEMPS TOTAL ${data.total} ms`, 'success');
            }
            
            // Reset auto après 3 secondes (laisser le temps de voir)
            setTimeout(() => autoResetSystem(), 3000);
        }
        return;
    }

    // Gestion des tours actifs
    if (data.y >= 1 && data.y <= 3) {
        if (!isRaceActive) {
            isRaceActive = true;
            raceStartTime = Date.now();
            startTimer();
            addLog('🚦 Course démarrée !', 'success');
        }
        document.querySelectorAll('.lap-item').forEach(el => el.classList.remove('active'));
        const activeRow = document.getElementById(`row-t${data.y}`);
        if (activeRow) activeRow.classList.add('active');
        elStatusText.textContent = `🏁 TOUR ${data.y} EN COURS`;
        moveKart(data.y);
    } else if (data.y === 0 && !isRaceActive) {
        elStatusText.textContent = '🎮 PRÊT À DÉMARRER';
        moveKart(0);
    }
}

function updateLap(id, val) {
    const el = document.getElementById(`val-${id}`);
    const row = document.getElementById(`row-${id}`);
    if (el && el.textContent !== val + ' ms') {
        el.textContent = val + ' ms';
        if (row) {
            row.classList.add('finished');
            row.classList.remove('active');
        }
        addLog(`Tour ${id.slice(1)} : ${val} ms`, 'rx');
    }
}

// ===== MODALS =====
function showDefeatModal(data) {
    document.getElementById('dq-lap').textContent = data.current_lap || 0;
    document.getElementById('dq-total').textContent = data.total_time || 0;
    document.getElementById('dq-t1').textContent = data.lap_times.t1 || 0;
    document.getElementById('dq-t2').textContent = data.lap_times.t2 || 0;
    document.getElementById('dq-t3').textContent = data.lap_times.t3 || 0;
    document.getElementById('dq-modal').style.display = 'flex';
}

function showVictoryModal(lapData) {
    document.getElementById('victory-t1').textContent = lapData.t1 || 0;
    document.getElementById('victory-t2').textContent = lapData.t2 || 0;
    document.getElementById('victory-t3').textContent = lapData.t3 || 0;
    document.getElementById('final-time-display').textContent = lapData.total || 0;
    document.getElementById('victory-modal').style.display = 'flex';
}

function closeModals() {
    document.getElementById('dq-modal').style.display = 'none';
    document.getElementById('victory-modal').style.display = 'none';
}

// ===== ACTIONS =====
async function sendStart() {
    const btn = document.getElementById('btnStart');
    if (btn.disabled || isRaceActive) return;
    btn.disabled = true;
    btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> ENVOI...';
    document.getElementById('btnDq').disabled = false;
    try {
        const res = await fetch('/api/start', { method: 'POST' });
        if (res.ok) {
            addLog('Ordre START envoyé', 'tx');
            btn.innerHTML = '<i class="fas fa-play"></i> EN COURS...';
        } else {
            throw new Error('Erreur');
        }
    } catch (e) {
        addLog('Erreur START', 'error');
        btn.disabled = false;
        btn.innerHTML = '<i class="fas fa-play"></i> START';
        document.getElementById('btnDq').disabled = true;
    }
}

async function sendDq() {
    const btn = document.getElementById('btnDq');
    if (btn.disabled) return;
    btn.disabled = true;
    isRaceActive = false;
    stopTimer();
    document.getElementById('btnStart').disabled = false;
    document.getElementById('btnStart').innerHTML = '<i class="fas fa-play"></i> START';
    addLog('❌ Disqualification demandée', 'tx');
    
    try {
        const resp = await fetch('/api/disqualify', { method: 'POST' });
        const result = await resp.json();
        if (result.success) {
            // Ouvre la modal immédiatement (avec les données actuelles, souvent 0 ou partiel)
            showDefeatModal({
                current_lap: result.current_lap,
                total_time: result.total_time,
                lap_times: result.lap_times
            });
            // Le SSE mettra à jour avec le vrai temps du robot quelques ms après
        }
    } catch (e) {
        addLog('Erreur disqualification', 'error');
    }
}

async function resetAll() {
    await autoResetSystem();
}

// ===== ANIMATION =====
function moveKart(lap) {
    const path = document.querySelector('#raceTrack path');
    if (!path) return;
    const len = path.getTotalLength();
    let progress = 0.05;
    if (lap === 1) progress = 0.18;
    else if (lap === 2) progress = 0.48;
    else if (lap === 3) progress = 0.78;
    const point = path.getPointAtLength(len * progress);
    const kart = document.getElementById('robotKart');
    if (kart) kart.setAttribute('transform', `translate(${point.x}, ${point.y})`);
}

// ===== SSE =====
function connectSSE() {
    if (eventSource) eventSource.close();
    eventSource = new EventSource('/stream');
    eventSource.onmessage = (e) => {
        try {
            const data = JSON.parse(e.data);
            processData(data);
            updateConnectionStatus(true);
        } catch (err) { console.error(err); }
    };
    eventSource.onerror = () => {
        updateConnectionStatus(false);
        setTimeout(connectSSE, 2000);
    };
    addLog('Flux temps réel connecté', 'success');
}

// ===== INIT =====
document.addEventListener('DOMContentLoaded', () => {
    connectSSE();
    moveKart(0);
});
