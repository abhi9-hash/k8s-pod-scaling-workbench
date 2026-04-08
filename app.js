const state = {
  targetCpu: 65,
  minReplicas: 2,
  maxReplicas: 12,
  scaleDownWindow: 10,
  cpuPerRequest: 0.88,
  replicas: 2,
  incomingLoad: 120,
  desiredReplicas: 2,
  cooldownTicks: 0,
  running: true,
  pattern: "manual",
  tick: 0,
  timeline: [],
  eventLines: [],
  logClock: 0,
};

const nodes = {
  incomingLoad: document.querySelector("#incomingLoad"),
  replicaCount: document.querySelector("#replicaCount"),
  avgCpu: document.querySelector("#avgCpu"),
  requestsPerPod: document.querySelector("#requestsPerPod"),
  scaleDecision: document.querySelector("#scaleDecision"),
  desiredReplicas: document.querySelector("#desiredReplicas"),
  cooldownTimer: document.querySelector("#cooldownTimer"),
  explanationText: document.querySelector("#explanationText"),
  podsContainer: document.querySelector("#podsContainer"),
  timelineChart: document.querySelector("#timelineChart"),
  terminalLog: document.querySelector("#terminalLog"),
  loadSlider: document.querySelector("#loadSlider"),
  loadSliderValue: document.querySelector("#loadSliderValue"),
  toggleSimulation: document.querySelector("#toggleSimulation"),
  resetSimulation: document.querySelector("#resetSimulation"),
  presetButtons: document.querySelectorAll(".preset"),
};

const ctx = nodes.timelineChart.getContext("2d");

function timestamp() {
  const hours = String(Math.floor(state.logClock / 3600) % 24).padStart(2, "0");
  const minutes = String(Math.floor(state.logClock / 60) % 60).padStart(2, "0");
  const seconds = String(state.logClock % 60).padStart(2, "0");
  return `${hours}:${minutes}:${seconds}`;
}

function appendLog(tag, detail) {
  state.eventLines.push({ time: timestamp(), tag, detail });
  if (state.eventLines.length > 12) {
    state.eventLines.shift();
  }
}

function padCell(value, width) {
  return String(value).padEnd(width, " ");
}

function hpaStatusLine() {
  return [
    padCell("api-hpa", 12),
    padCell("Deployment/api", 19),
    padCell(`${Math.round(state.currentCpu)}%/${state.targetCpu}%`, 12),
    padCell(state.minReplicas, 8),
    padCell(state.maxReplicas, 8),
    padCell(state.replicas, 9),
    "6m",
  ].join(" ");
}

function deploymentStatusLine() {
  return [
    padCell("api", 12),
    padCell(`${state.replicas}/${state.replicas}`, 10),
    padCell(state.replicas, 9),
    padCell(state.replicas, 11),
    "6m",
  ].join(" ");
}

function podStatusLines() {
  return Array.from({ length: state.replicas }, (_, index) => {
    return [
      padCell(`api-${1000 + index}`, 17),
      padCell("1/1", 8),
      padCell("Running", 12),
      padCell("0", 9),
      "2m",
    ].join(" ");
  });
}

function renderLogs() {
  const hpaHeader = "NAME         REFERENCE           TARGETS      MINPODS  MAXPODS  REPLICAS  AGE";
  const deployHeader = "NAME         READY      UP-TO-DATE AVAILABLE   AGE";
  const podHeader = "NAME              READY    STATUS       RESTARTS  AGE";
  const eventHeader = "LAST SEEN   TYPE      REASON              OBJECT                MESSAGE";
  const eventRows = state.eventLines
    .map((line) => {
      return `${padCell(line.time, 11)} ${padCell(line.tag, 9)} ${padCell(line.detail.reason, 19)} ${padCell(line.detail.object, 21)} ${line.detail.message}`;
    })
    .join("\n");

  nodes.terminalLog.innerHTML = `
    <div class="terminal-block">
      <div class="terminal-line terminal-command">$ kubectl get hpa api-hpa -w</div>
      <div class="terminal-line terminal-dim">${hpaHeader}</div>
      <div class="terminal-line">${hpaStatusLine()}</div>
    </div>
    <div class="terminal-block">
      <div class="terminal-line terminal-command">$ kubectl get deployment api</div>
      <div class="terminal-line terminal-dim">${deployHeader}</div>
      <div class="terminal-line">${deploymentStatusLine()}</div>
    </div>
    <div class="terminal-block">
      <div class="terminal-line terminal-command">$ kubectl get pods -l app=api</div>
      <div class="terminal-line terminal-dim">${podHeader}</div>
      ${podStatusLines().map((line) => `<div class="terminal-line">${line}</div>`).join("")}
    </div>
    <div class="terminal-block">
      <div class="terminal-line terminal-command">$ kubectl get events --sort-by=.lastTimestamp</div>
      <div class="terminal-line terminal-dim">${eventHeader}</div>
      <div class="terminal-line terminal-event">${eventRows}</div>
    </div>
  `;
  nodes.terminalLog.scrollTop = nodes.terminalLog.scrollHeight;
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function formatPods(count) {
  return `${count} pod${count === 1 ? "" : "s"}`;
}

function computePatternLoad() {
  const t = state.tick;
  switch (state.pattern) {
    case "manual":
      return state.incomingLoad;
    case "burst":
      return 120 + Math.max(0, Math.sin(t / 3.2)) * 260 + ((t % 22) < 4 ? 90 : 0);
    case "spiky":
      return 90 + Math.abs(Math.sin(t / 2.4)) * 220 + ((t % 13) === 0 ? 120 : 0);
    case "cooldown":
      return Math.max(40, 360 - t * 7.5);
    default:
      return 120 + Math.sin(t / 7) * 18;
  }
}

function computeCpuPerPod(loadPerPod) {
  return clamp(loadPerPod * state.cpuPerRequest, 8, 100);
}

function computeDesiredReplicas(avgCpu) {
  const rawDesired = Math.ceil(state.replicas * (avgCpu / state.targetCpu));
  return clamp(rawDesired, state.minReplicas, state.maxReplicas);
}

function updateScaling(avgCpu) {
  const desiredReplicas = computeDesiredReplicas(avgCpu);
  state.desiredReplicas = desiredReplicas;
  state.currentCpu = avgCpu;
  appendLog(
    "Normal",
    {
      reason: "SuccessfulRescale",
      object: "horizontalpodautoscaler/api-hpa",
      message: `calculated desired replicas ${desiredReplicas} from cpu average ${Math.round(avgCpu)}%`,
    },
  );

  if (desiredReplicas > state.replicas) {
    const step = Math.min(2, desiredReplicas - state.replicas);
    const previousReplicas = state.replicas;
    state.replicas += step;
    state.cooldownTicks = state.scaleDownWindow;
    appendLog(
      "Normal",
      {
        reason: "ScalingReplicaSet",
        object: "deployment/api",
        message: `scaled from ${previousReplicas} to ${state.replicas} replicas after load increased`,
      },
    );
    for (let index = previousReplicas + 1; index <= state.replicas; index += 1) {
      appendLog("Normal", {
        reason: "Scheduled",
        object: `pod/api-${1000 + index - 1}`,
        message: "successfully assigned pod to worker node and attached to service",
      });
    }
    return `Scale up by ${step}`;
  }

  if (desiredReplicas < state.replicas) {
    state.cooldownTicks = Math.max(0, state.cooldownTicks - 1);
    if (state.cooldownTicks === 0) {
      const removedPod = state.replicas;
      state.replicas -= 1;
      state.cooldownTicks = state.scaleDownWindow;
      appendLog(
        "Normal",
        {
          reason: "ScalingReplicaSet",
          object: "deployment/api",
          message: `scaled from ${state.replicas + 1} to ${state.replicas} replicas after sustained lower cpu`,
        },
      );
      appendLog("Normal", {
        reason: "Killing",
        object: `pod/api-${1000 + removedPod - 1}`,
        message: "stopping container api because replica count was reduced",
      });
      return "Scale down by 1";
    }
    appendLog(
      "Normal",
      {
        reason: "ScaleDownStabilized",
        object: "horizontalpodautoscaler/api-hpa",
        message: `holding scale down for ${state.cooldownTicks}s to avoid replica flapping`,
      },
    );
    return "Waiting to scale down";
  }

  state.cooldownTicks = Math.max(0, state.cooldownTicks - 1);
  appendLog("Normal", {
    reason: "DesiredWithinRange",
    object: "horizontalpodautoscaler/api-hpa",
    message: "current replicas already satisfy the observed cpu load",
  });
  return "Hold";
}

function explanationFor(avgCpu, loadPerPod, decision) {
  if (decision.startsWith("Scale up")) {
    return `Traffic climbed to ${Math.round(state.incomingLoad)} req/s, pushing each pod to roughly ${Math.round(loadPerPod)} req/s and ${Math.round(avgCpu)}% CPU. The HPA adds replicas so each pod handles less work.`;
  }

  if (decision === "Waiting to scale down") {
    return `Load is down and average CPU is ${Math.round(avgCpu)}%, which is below the ${state.targetCpu}% target. The autoscaler is holding extra pods during the stabilization window to avoid rapid scale flapping.`;
  }

  if (decision === "Scale down by 1") {
    return `Low traffic stayed stable long enough, so one pod was removed. The remaining pods still have enough headroom to serve the current API demand.`;
  }

  return `Traffic is balanced across ${state.replicas} pods. Each pod handles about ${Math.round(loadPerPod)} req/s and runs near ${Math.round(avgCpu)}% CPU, so the deployment stays steady.`;
}

function renderPods(avgCpu, loadPerPod) {
  nodes.podsContainer.innerHTML = "";
  for (let index = 0; index < state.replicas; index += 1) {
    const pod = document.createElement("article");
    pod.className = "pod-card";
    const variance = ((index % 3) - 1) * 6;
    const podCpu = clamp(avgCpu + variance, 5, 100);
    const podLoad = clamp(loadPerPod + variance * 0.8, 1, 999);
    pod.style.setProperty("--cpu-height", `${podCpu}%`);
    pod.innerHTML = `
      <span>pod-${index + 1}</span>
      <strong>${Math.round(podCpu)}% CPU</strong>
      <p>${Math.round(podLoad)} req/s handled</p>
    `;
    nodes.podsContainer.appendChild(pod);
  }
}

function pushTimeline(avgCpu) {
  state.timeline.push({
    load: state.incomingLoad,
    cpu: avgCpu,
    replicas: state.replicas,
  });
  if (state.timeline.length > 60) {
    state.timeline.shift();
  }
}

function drawLine(values, maxValue, color, offset = 0, scale = 1) {
  if (values.length < 2) {
    return;
  }

  const { width, height } = nodes.timelineChart;
  const xStep = width / (values.length - 1);
  ctx.beginPath();
  values.forEach((value, index) => {
    const x = index * xStep;
    const normalized = (value * scale + offset) / maxValue;
    const y = height - normalized * (height - 32) - 16;
    if (index === 0) {
      ctx.moveTo(x, y);
    } else {
      ctx.lineTo(x, y);
    }
  });
  ctx.strokeStyle = color;
  ctx.lineWidth = 3;
  ctx.stroke();
}

function renderTimeline() {
  const { width, height } = nodes.timelineChart;
  ctx.clearRect(0, 0, width, height);

  ctx.strokeStyle = "rgba(77, 61, 42, 0.12)";
  ctx.lineWidth = 1;
  for (let row = 1; row < 5; row += 1) {
    const y = (height / 5) * row;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }

  const loadValues = state.timeline.map((entry) => entry.load);
  const cpuValues = state.timeline.map((entry) => entry.cpu);
  const replicaValues = state.timeline.map((entry) => entry.replicas * 35);

  drawLine(loadValues, 520, "#e36414");
  drawLine(cpuValues, 100, "#0f766e");
  drawLine(replicaValues, 420, "#355070");

  ctx.fillStyle = "#675d52";
  ctx.font = '14px "Avenir Next"';
  ctx.fillText("load", 16, 24);
  ctx.fillText("cpu", 72, 24);
  ctx.fillText("replicas", 118, 24);
}

function render() {
  const preScaleLoadPerPod = state.incomingLoad / state.replicas;
  const preScaleAvgCpu = computeCpuPerPod(preScaleLoadPerPod);
  const decision = updateScaling(preScaleAvgCpu);
  const loadPerPod = state.incomingLoad / state.replicas;
  const avgCpu = computeCpuPerPod(loadPerPod);
  const explanation = explanationFor(preScaleAvgCpu, preScaleLoadPerPod, decision);

  pushTimeline(avgCpu);

  nodes.incomingLoad.textContent = `${Math.round(state.incomingLoad)} req/s`;
  nodes.replicaCount.textContent = formatPods(state.replicas);
  nodes.avgCpu.textContent = `${Math.round(avgCpu)}%`;
  nodes.requestsPerPod.textContent = `${Math.round(loadPerPod)} req/s`;
  nodes.scaleDecision.textContent = decision;
  nodes.desiredReplicas.textContent = String(state.desiredReplicas);
  nodes.cooldownTimer.textContent = state.cooldownTicks > 0 ? `${state.cooldownTicks}s` : "Ready";
  nodes.explanationText.textContent = explanation;
  nodes.loadSliderValue.textContent = `${Math.round(state.incomingLoad)} req/s`;
  nodes.loadSlider.value = String(Math.round(state.incomingLoad));

  renderPods(avgCpu, loadPerPod);
  renderTimeline();
  renderLogs();
}

function step() {
  if (state.running) {
    state.tick += 1;
    state.logClock += 1;
    state.incomingLoad = clamp(computePatternLoad(), 20, 520);
    render();
  }
}

function resetState() {
  state.replicas = 2;
  state.incomingLoad = 120;
  state.desiredReplicas = 2;
  state.cooldownTicks = 0;
  state.currentCpu = 53;
  state.pattern = "manual";
  state.tick = 0;
  state.timeline = [];
  state.eventLines = [];
  state.logClock = 0;
  appendLog("Normal", {
    reason: "ScalingActive",
    object: "horizontalpodautoscaler/api-hpa",
    message: "scaling is active because cpu requests are within observable range",
  });
  appendLog("Normal", {
    reason: "Available",
    object: "deployment/api",
    message: "deployment has minimum availability with 2 ready replicas",
  });
  appendLog("Normal", {
    reason: "Registered",
    object: "service/api",
    message: "service endpoints updated for running api pods",
  });
  nodes.toggleSimulation.textContent = "Pause";
  state.running = true;
  render();
}

nodes.loadSlider.addEventListener("input", (event) => {
  state.pattern = "manual";
  state.incomingLoad = Number(event.target.value);
  appendLog("Normal", {
    reason: "TrafficShift",
    object: "service/api",
    message: `incoming request rate adjusted to ${state.incomingLoad} req/s`,
  });
  render();
});

nodes.toggleSimulation.addEventListener("click", () => {
  state.running = !state.running;
  nodes.toggleSimulation.textContent = state.running ? "Pause" : "Resume";
  appendLog("Normal", {
    reason: "WatchState",
    object: "kubectl/watch",
    message: state.running ? "watch stream resumed" : "watch stream paused",
  });
  renderLogs();
});

nodes.resetSimulation.addEventListener("click", resetState);

nodes.presetButtons.forEach((button) => {
  button.addEventListener("click", () => {
    state.pattern = button.dataset.pattern;
    state.tick = 0;
    appendLog("Normal", {
      reason: "TrafficProfile",
      object: "service/api",
      message: `traffic pattern changed to ${state.pattern}`,
    });
    renderLogs();
  });
});

resetState();
window.setInterval(step, 1000);
