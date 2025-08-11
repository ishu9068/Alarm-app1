const express = require("express");
const http = require("http");
const socketIO = require("socket.io");
const schedule = require("node-schedule");
const path = require("path");
const fs = require("fs");

const DATA_FILE = path.join(__dirname, "alarms.json");

const app = express();
const server = http.createServer(app);
const io = socketIO(server);
app.use(express.static(path.join(__dirname, "public")));
app.use(express.json());

const alarmsByClient = Object.create(null);
const clientsSockets = Object.create(null);

function getNextAlarmDate(timeStr) {
  const [hours = 0, minutes = 0] = timeStr.split(":").map(Number);
  const now = new Date();
  const alarmDate = new Date(now);
  alarmDate.setHours(hours, minutes, 0, 0);
  if (alarmDate <= now) {
    alarmDate.setDate(alarmDate.getDate() + 1);
  }
  return alarmDate;
}

function safeAlarmsForClient(clientId) {
  return (alarmsByClient[clientId] || []).map((a) => ({
    id: a.id,
    time: a.time,
    active: a.active,
    ringing: !!a.ringing,
  }));
}

function saveAlarmsToFile() {
  const dataToSave = {};
  for (const clientId in alarmsByClient) {
    dataToSave[clientId] = safeAlarmsForClient(clientId);
  }
  fs.writeFileSync(DATA_FILE, JSON.stringify(dataToSave, null, 2));
}

function loadAlarmsFromFile() {
  if (!fs.existsSync(DATA_FILE)) return;
  try {
    const data = JSON.parse(fs.readFileSync(DATA_FILE, "utf-8"));
    for (const clientId in data) {
      alarmsByClient[clientId] = data[clientId].map((a) => ({
        ...a,
        job: null,
        timeoutId: null,
        ringing: false,
      }));
      for (const alarm of alarmsByClient[clientId]) {
        if (alarm.active) {
          scheduleAlarmForClient(clientId, alarm);
        }
      }
    }
  } catch (error) {
    console.error("Error reading alarms.json:", error);
  }
}

function scheduleAlarmForClient(clientId, alarm) {
  if (alarm.job) {
    try {
      alarm.job.cancel();
    } catch {}
    alarm.job = null;
  }

  const alarmDate = getNextAlarmDate(alarm.time);

  alarm.job = schedule.scheduleJob(alarmDate, () => {
    const alarmList = alarmsByClient[clientId] || [];
    const a = alarmList.find((x) => x.id === alarm.id);
    if (!a || !a.active) return;

    a.ringing = true;

    io.to(clientId).emit("ringAlarm", { id: a.id, time: a.time });

    a.timeoutId = setTimeout(() => {
      a.ringing = false;
      a.active = false;
      a.timeoutId = null;
      try {
        if (a.job) a.job.cancel();
      } catch {}
      a.job = null;
      saveAlarmsToFile();
      io.to(clientId).emit("stopSound", { id: a.id });
      io.to(clientId).emit("alarmsUpdated", safeAlarmsForClient(clientId));
    }, 60 * 1000);

    saveAlarmsToFile();
  });
}

io.on("connection", (socket) => {
  socket.on("registerClient", (clientId) => {
    if (!clientId) return;
    socket.join(clientId);

    if (!alarmsByClient[clientId]) alarmsByClient[clientId] = [];
    socket.emit("alarmsUpdated", safeAlarmsForClient(clientId));

    socket.clientId = clientId;
  });

  socket.on("addAlarm", (time) => {
    const clientId = socket.clientId;
    if (!clientId) return;

    const timeStr = typeof time === "string" ? time : time.time ?? String(time);

    // Duplicate check
    const exists = alarmsByClient[clientId]?.some((a) => a.time === timeStr);
    if (exists) {
      socket.emit("alarmError", `Alarm for ${timeStr} already exists`);
      return;
    }

    const id = Date.now() + Math.floor(Math.random() * 1000);
    const alarm = {
      id,
      time: timeStr,
      active: true,
      ringing: false,
      job: null,
      timeoutId: null,
    };

    alarmsByClient[clientId].push(alarm);
    scheduleAlarmForClient(clientId, alarm);
    saveAlarmsToFile();
    io.to(clientId).emit("alarmsUpdated", safeAlarmsForClient(clientId));
  });

  socket.on("toggleAlarm", (id) => {
    const clientId = socket.clientId;
    if (!clientId) return;

    const alarm = alarmsByClient[clientId]?.find((a) => a.id === id);
    if (!alarm) return;

    alarm.active = !alarm.active;

    if (alarm.active) {
      scheduleAlarmForClient(clientId, alarm);
    } else {
      try {
        if (alarm.job) alarm.job.cancel();
      } catch {}
      alarm.job = null;
      if (alarm.timeoutId) {
        clearTimeout(alarm.timeoutId);
        alarm.timeoutId = null;
        alarm.ringing = false;
      }
    }

    saveAlarmsToFile();
    io.to(clientId).emit("alarmsUpdated", safeAlarmsForClient(clientId));
  });

  socket.on("deleteAlarm", (id) => {
    const clientId = socket.clientId;
    if (!clientId) return;

    const idx = alarmsByClient[clientId]?.findIndex((a) => a.id === id);
    if (idx === -1 || idx === undefined) return;

    const alarm = alarmsByClient[clientId][idx];
    try {
      if (alarm.job) alarm.job.cancel();
    } catch {}
    if (alarm.timeoutId) clearTimeout(alarm.timeoutId);

    alarmsByClient[clientId].splice(idx, 1);
    saveAlarmsToFile();
    io.to(clientId).emit("alarmsUpdated", safeAlarmsForClient(clientId));
  });

  socket.on("stopAlarmManual", (id) => {
    const clientId = socket.clientId;
    if (!clientId) return;

    const alarm = alarmsByClient[clientId]?.find((a) => a.id === id);
    if (!alarm) return;

    if (alarm.timeoutId) clearTimeout(alarm.timeoutId);

    alarm.ringing = false;
    alarm.active = false;

    try {
      if (alarm.job) alarm.job.cancel();
    } catch {}
    alarm.job = null;

    saveAlarmsToFile();
    io.to(clientId).emit("stopSound", { id: alarm.id });
    io.to(clientId).emit("alarmsUpdated", safeAlarmsForClient(clientId));
  });
});

loadAlarmsFromFile();
server.listen(9000, () => {
  console.log(`Server running on http://localhost:9000`);
});
