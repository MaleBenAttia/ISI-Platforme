import time
import json
from flask import Flask, render_template, request, jsonify, Response
from threading import Thread, Lock
import paho.mqtt.client as mqtt
from paho.mqtt.client import CallbackAPIVersion

app = Flask(__name__, template_folder='templates', static_folder='static')

# --- CONFIGURATION ---
BROKER_IP = "172.20.10.5"
BROKER_PORT = 1883

# --- ÉTAT GLOBAL ---
race_state = {
    "y": 0,
    "t1": 0, "t2": 0, "t3": 0,
    "total": 0,
    "fin": 0,
    "disqualified": 0,
    "seq": 0
}

race_state_lock = Lock()

# --- GESTION MQTT ---
def on_connect(client, userdata, flags, reason_code, properties):
    print(f"[MQTT] Connecté | reason_code={reason_code}")
    if reason_code == 0:
        client.subscribe("robot/#")
        print(f"[MQTT] Abonné au topic 'robot/#'")

def on_message(client, userdata, msg):
    global race_state
    try:
        payload = msg.payload.decode('utf-8')
        topic = msg.topic
        print(f"[MQTT] Reçu | {topic} = {payload}")
        
        with race_state_lock:
            if topic == "robot/y":
                race_state["y"] = int(payload)
            elif topic == "robot/t1":
                race_state["t1"] = int(payload)
            elif topic == "robot/t2":
                race_state["t2"] = int(payload)
            elif topic == "robot/t3":
                race_state["t3"] = int(payload)
            elif topic == "robot/TempTot":
                val = int(payload)
                # ✅ CORRECTION : Accepter si course en cours OU disqualifié
                if race_state["fin"] == 0 or race_state["disqualified"] == 1:
                    race_state["total"] = val
                    print(f"[STATE] Total mis à jour: {val}")
                else:
                    print(f"[STATE] Total ignoré (fin normal sans disq)")
            elif topic == "robot/FIN":
                race_state["fin"] = int(payload)
            
            race_state["seq"] += 1
            print(f"[STATE] {race_state}")
    except Exception as e:
        print(f"⚠️ Erreur MQTT: {e}")

mqtt_client = mqtt.Client(callback_api_version=CallbackAPIVersion.VERSION2, client_id="Flask_Backend")
mqtt_client.on_connect = on_connect
mqtt_client.on_message = on_message

def start_mqtt():
    try:
        mqtt_client.connect(BROKER_IP, BROKER_PORT, 60)
        mqtt_client.loop_start()
        print("🚀 MQTT démarré")
    except Exception as e:
        print(f"❌ Erreur connexion MQTT: {e}")

# --- ROUTES ---
@app.route('/')
def index():
    return render_template('index.html')

@app.route('/api/start', methods=['POST'])
def launch_race():
    try:
        mqtt_client.publish("robot/Demande", "1", retain=True)
        return jsonify({"success": True})
    except Exception as e:
        return jsonify({"success": False, "error": str(e)})

@app.route('/api/disqualify', methods=['POST'])
def disqualify():
    print(f"[HTTP] POST /api/disqualify")
    try:
        with race_state_lock:
            # Copie l'état actuel (avant réception du temps final)
            current_state = race_state.copy()
            race_state["disqualified"] = 1
            race_state["fin"] = 1
            race_state["seq"] += 1
            
        mqtt_client.publish("robot/discalifier", "1", retain=True)
        print("📤 Disqualification envoyée")
        
        # Retourne l'état actuel (sera mis à jour par SSE quand le robot répondra)
        return jsonify({
            "success": True,
            "current_lap": current_state["y"],
            "total_time": current_state["total"],  # Peut être 0 si robot pas encore répondu
            "lap_times": {
                "t1": current_state["t1"],
                "t2": current_state["t2"],
                "t3": current_state["t3"]
            }
        })
    except Exception as e:
        print(f"[ERROR] /api/disqualify: {e}")
        return jsonify({"success": False, "error": str(e)})

@app.route('/api/reset', methods=['POST'])
def reset():
    print(f"[HTTP] POST /api/reset")
    try:
        topics = ["robot/y", "robot/t1", "robot/t2", "robot/t3", "robot/TempTot", "robot/FIN", "robot/Demande", "robot/discalifier"]
        for t in topics:
            mqtt_client.publish(t, "0", retain=True)
            
        with race_state_lock:
            global race_state
            print(f"[RESET] Avant: {race_state}")
            for key in list(race_state.keys()):
                if key != "seq":
                    race_state[key] = 0
            race_state["seq"] += 1
            print(f"[RESET] Après: {race_state}")
            
        return jsonify({"success": True})
    except Exception as e:
        return jsonify({"success": False, "error": str(e)})

@app.route('/stream')
def stream():
    def event_stream():
        last_seq = -1
        while True:
            with race_state_lock:
                seq = race_state["seq"]
                data = json.dumps(race_state.copy())
            if seq != last_seq:
                yield f"data: {data}\n\n"
                last_seq = seq
            time.sleep(0.05)
    return Response(event_stream(), mimetype="text/event-stream")

if __name__ == '__main__':
    Thread(target=start_mqtt, daemon=True).start()
    app.run(host='0.0.0.0', port=5000, debug=False, threaded=True)
