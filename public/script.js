(() => {
  const socket = io();

  function showMessage(text, type = "success") {
    const msgEl = document.getElementById("message");
    msgEl.textContent = text;
    msgEl.className = `message ${type}`;
    msgEl.style.display = "block";
    setTimeout(() => { msgEl.style.display = "none"; }, 3000);
  }

  // Generate or get clientId
  function getClientId() {
    let id = localStorage.getItem("alarmClientId");
    if (!id) {
      id = "c_" + Date.now() + "_" + Math.floor(Math.random() * 100000);
      localStorage.setItem("alarmClientId", id);
    }
    return id;
  }
  const clientId = getClientId();

  socket.on("connect", () => {
    socket.emit("registerClient", clientId);
  });

  const currentTimeEl = document.getElementById("currentTime");
  const alarmListEl = document.getElementById("alarmList");
  const alarmTimeInput = document.getElementById("alarmTime");
  const addAlarmBtn = document.getElementById("addAlarmBtn");
  const alarmSound = document.getElementById("alarmSound");
  const stopBtn = document.getElementById("stopBtn");

  let currentRingingAlarmId = null;
  let localAutoStopTimer = null;

  function updateClock() {
    const now = new Date();
    const hours = String(now.getHours()).padStart(2, "0");
    const minutes = String(now.getMinutes()).padStart(2, "0");
    const seconds = String(now.getSeconds()).padStart(2, "0");
    currentTimeEl.textContent = `${hours}:${minutes}:${seconds}`;
  }
  setInterval(updateClock, 1000);
  updateClock();

  addAlarmBtn.addEventListener("click", () => {
    const timeVal = alarmTimeInput.value; // "HH:MM"
    if (!timeVal) {
      showMessage("Please select a time first", "error");
      return;
    }
    socket.emit("addAlarm", timeVal);
    alarmTimeInput.value = "";
  });

  socket.on("alarmsUpdated", (alarms) => {
    renderAlarmList(alarms);
  });

  socket.on("alarmError", (msg) => {
    showMessage(msg, "error");
  });

  function renderAlarmList(alarms) {
    alarmListEl.innerHTML = "";
    if (!alarms || alarms.length === 0) {
      const p = document.createElement("p");
      p.textContent = "No alarms set ⏰";
      alarmListEl.appendChild(p);
      return;
    }

    alarms.forEach((alarm) => {
      const li = document.createElement("li");
      li.className = "alarm-item";

      const timeSpan = document.createElement("span");
      timeSpan.textContent = alarm.time;

      const controls = document.createElement("div");
      controls.className = "controls";

      const toggleBtn = document.createElement("button");
      toggleBtn.className = "toggle-btn";
      toggleBtn.textContent = alarm.active ? "ON" : "OFF";
      if (!alarm.active) toggleBtn.classList.add("off");
      toggleBtn.onclick = () => socket.emit("toggleAlarm", alarm.id);

      const deleteBtn = document.createElement("button");
      deleteBtn.className = "delete-btn";
      deleteBtn.textContent = "Delete";
      deleteBtn.onclick = () => {
        if (currentRingingAlarmId === alarm.id) {
          stopLocalSound();
        }
        socket.emit("deleteAlarm", alarm.id);
      }

      controls.appendChild(toggleBtn);
      controls.appendChild(deleteBtn);

      li.appendChild(timeSpan);
      li.appendChild(controls);

      alarmListEl.appendChild(li);
    });
  }

  socket.on("ringAlarm", ({ id }) => {
    try {
      alarmSound.loop = true;
      alarmSound.currentTime = 0;
      alert("alert");
      alarmSound.play().catch(() => {});
    } catch {}

    currentRingingAlarmId = id;
    stopBtn.style.display = "inline-block";

    if (localAutoStopTimer) clearTimeout(localAutoStopTimer);
    localAutoStopTimer = setTimeout(() => {
      stopLocalSound();
    }, 60 * 1000);
  });

  socket.on("stopSound", () => {
    stopLocalSound();
  });

  stopBtn.addEventListener("click", () => {
    if (currentRingingAlarmId) {
      socket.emit("stopAlarmManual", currentRingingAlarmId);
    }
  });

  function stopLocalSound() {
    try {
      alarmSound.pause();
      alarmSound.currentTime = 0;
    } catch {}
    stopBtn.style.display = "none";
    currentRingingAlarmId = null;
    if (localAutoStopTimer) {
      clearTimeout(localAutoStopTimer);
      localAutoStopTimer = null;
    }
  }
})();
