const MODEL_URL = new URL("./tm-my-audio-model/", document.baseURI);
const CONFIDENCE_THRESHOLD = 0.8;
const MAX_HISTORY_ITEMS = 6;

const elements = {
  startButton: document.getElementById("btnIniciar"),
  stopButton: document.getElementById("btnDetener"),
  systemStatus: document.getElementById("estadoSistema"),
  statusLabel: document.getElementById("statusLabel"),
  statusDot: document.getElementById("statusDot"),
  listenHint: document.getElementById("listenHint"),
  liveTag: document.getElementById("liveTag"),
  probabilities: document.getElementById("probabilidades"),
  history: document.getElementById("historial"),
  historyCount: document.getElementById("historyCount"),
  deviceCard: document.querySelector(".device-card"),
  deviceState: document.getElementById("deviceState"),
  deviceIndicator: document.getElementById("deviceIndicator"),
  lightIcon: document.getElementById("foco")
};

let recognizer = null;
let lastCommand = "";
let historyTotal = 0;

function setStatus(message, state, hint) {
  document.body.classList.toggle("is-listening", state === "listening");
  elements.systemStatus.textContent = message;
  elements.statusLabel.textContent = state === "listening"
    ? "Micrófono activo"
    : state === "error"
      ? "Revisar conexión"
      : state === "loading"
        ? "Preparando"
        : "Sistema listo";
  elements.liveTag.lastChild.textContent = state === "listening" ? " ESCUCHANDO" : " EN ESPERA";
  elements.listenHint.textContent = hint || "";
  elements.listenHint.classList.toggle("is-error", state === "error");
  elements.startButton.disabled = state === "loading" || state === "listening";
  elements.stopButton.disabled = state !== "listening";
  elements.statusDot.setAttribute("aria-label", state === "listening" ? "Micrófono activo" : "Sistema en espera");
}

function describeError(error) {
  if (error && error.name === "NotAllowedError") {
    return "Permiso denegado. Habilita el micrófono en los permisos del navegador y vuelve a intentarlo.";
  }
  if (error && error.name === "NotFoundError") {
    return "No se encontró un micrófono conectado a este dispositivo.";
  }
  if (error && error.name === "NotReadableError") {
    return "El micrófono está ocupado por otra aplicación. Ciérrala e inténtalo de nuevo.";
  }
  if (error && error.name === "SecurityError") {
    return "El navegador bloqueó el micrófono. Abre la página con HTTPS o desde localhost.";
  }
  return error && error.message
    ? `No se pudo iniciar el reconocimiento: ${error.message}`
    : "No se pudo iniciar el reconocimiento. Revisa el micrófono y vuelve a intentarlo.";
}

async function createRecognizer() {
  if (typeof speechCommands === "undefined") {
    throw new Error("No se pudo cargar TensorFlow.js. Comprueba tu conexión a internet y recarga la página.");
  }

  const modelUrl = new URL("model.json", MODEL_URL).href;
  const metadataUrl = new URL("metadata.json", MODEL_URL).href;
  const instance = speechCommands.create("BROWSER_FFT", undefined, modelUrl, metadataUrl);
  await instance.ensureModelLoaded();
  return instance;
}

function renderProbabilities(labels, scores) {
  const fragment = document.createDocumentFragment();

  labels.forEach((label, index) => {
    const rawScore = Number(scores[index]) || 0;
    const percentage = Math.max(0, Math.min(100, rawScore * 100));
    const row = document.createElement("div");
    const name = document.createElement("span");
    const track = document.createElement("span");
    const fill = document.createElement("span");
    const value = document.createElement("span");

    row.className = "probability-row";
    name.className = "probability-label";
    name.textContent = label;
    track.className = "probability-track";
    fill.className = "probability-fill";
    fill.style.width = `${percentage}%`;
    track.append(fill);
    value.className = "probability-value";
    value.textContent = `${percentage.toFixed(1)}%`;
    row.append(name, track, value);
    fragment.append(row);
  });

  elements.probabilities.replaceChildren(fragment);
}

function normalizeCommand(command) {
  return command.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

function handleRecognition(result, labels) {
  const scores = Array.from(result.scores);
  renderProbabilities(labels, scores);

  const bestIndex = scores.indexOf(Math.max(...scores));
  const confidence = scores[bestIndex];
  if (confidence < CONFIDENCE_THRESHOLD) {
    lastCommand = "";
    return;
  }

  const command = labels[bestIndex];
  const normalized = normalizeCommand(command);
  if (normalized.includes("ruido")) {
    lastCommand = "";
    return;
  }
  if (normalized === lastCommand) {
    return;
  }

  if (normalized.includes("encender")) {
    setLightState("on", `Encendida · ${Math.round(confidence * 100)}%`);
    addHistory("Luz encendida", confidence);
  } else if (normalized.includes("apagar")) {
    setLightState("off", `Apagada · ${Math.round(confidence * 100)}%`);
    addHistory("Luz apagada", confidence);
  } else if (normalized.includes("alerta")) {
    setLightState("alert", `Modo alerta · ${Math.round(confidence * 100)}%`);
    addHistory("Modo alerta", confidence);
  } else {
    return;
  }

  lastCommand = normalized;
}

function setLightState(state, label) {
  elements.deviceCard.classList.toggle("is-on", state === "on");
  elements.deviceCard.classList.toggle("is-alert", state === "alert");
  elements.deviceState.textContent = label;
  elements.lightIcon.textContent = state === "alert" ? "!" : "☼";
  elements.deviceIndicator.setAttribute("aria-label", label);
}

function addHistory(command, confidence) {
  const emptyMessage = elements.history.querySelector(".history-empty");
  if (emptyMessage) {
    emptyMessage.remove();
  }

  const entry = document.createElement("li");
  const time = document.createElement("time");
  const label = document.createElement("span");
  const score = document.createElement("span");

  entry.className = "history-entry";
  time.className = "history-time";
  time.textContent = new Date().toLocaleTimeString("es", {
    hour: "2-digit",
    minute: "2-digit"
  });
  label.textContent = command;
  score.className = "history-confidence";
  score.textContent = `${Math.round(confidence * 100)}%`;
  entry.append(time, label, score);
  elements.history.prepend(entry);

  while (elements.history.children.length > MAX_HISTORY_ITEMS) {
    elements.history.lastElementChild.remove();
  }

  historyTotal += 1;
  elements.historyCount.textContent = String(historyTotal).padStart(2, "0");
}

async function startListening() {
  if (window.location.protocol === "file:") {
    setStatus(
      "Abre el proyecto desde un servidor local",
      "error",
      "Usa Live Server o localhost: los modelos y el micrófono requieren un origen seguro."
    );
    return;
  }
  if (!window.isSecureContext) {
    setStatus(
      "El navegador requiere una conexión segura",
      "error",
      "Abre la página con HTTPS o desde localhost para habilitar el micrófono."
    );
    return;
  }
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    setStatus(
      "Micrófono no disponible",
      "error",
      "Este navegador no permite acceso al micrófono. Prueba con un navegador actualizado."
    );
    return;
  }

  setStatus("Solicitando acceso al micrófono...", "loading", "Acepta el permiso en la ventana del navegador");

  try {
    const permissionStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    permissionStream.getTracks().forEach(track => track.stop());

    if (!recognizer) {
      setStatus("Cargando modelo de voz...", "loading", "La primera carga puede tardar unos segundos");
      recognizer = await createRecognizer();
    }

    const labels = recognizer.wordLabels();
    await recognizer.listen(
      result => handleRecognition(result, labels),
      {
        includeSpectrogram: false,
        probabilityThreshold: 0.75,
        invokeCallbackOnNoiseAndUnknown: true,
        overlapFactor: 0.5
      }
    );

    lastCommand = "";
    setStatus("Escuchando comandos", "listening", "Di “encender”, “apagar” o “alerta”");
  } catch (error) {
    console.error("Error al iniciar el reconocimiento de voz:", error);
    if (recognizer && recognizer.isListening()) {
      recognizer.stopListening();
    }
    setStatus("No se pudo iniciar el micrófono", "error", describeError(error));
  }
}

function stopListening() {
  if (recognizer && recognizer.isListening()) {
    recognizer.stopListening();
  }
  lastCommand = "";
  setStatus("Micrófono detenido", "idle", "Activa el micrófono cuando quieras continuar");
}

elements.startButton.addEventListener("click", startListening);
elements.stopButton.addEventListener("click", stopListening);
