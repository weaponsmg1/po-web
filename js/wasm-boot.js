const statusEl = document.getElementById("wasm-status");
const playCachedBtn = document.getElementById("play-cached");
const downloadSiteBtn = document.getElementById("download-site");
const dockToggleBtn = document.getElementById("dock-toggle");
const sideDock = document.getElementById("side-dock");
const optFps = document.getElementById("opt-fps");
const optFs = document.getElementById("opt-fs");
const optTouch = document.getElementById("opt-touch");
const optSens = document.getElementById("opt-sens");
const optSensVal = document.getElementById("opt-sens-val");
const optBtnSize = document.getElementById("opt-btn-size");
const optBtnSizeVal = document.getElementById("opt-btn-size-val");
const redownloadBtn = document.getElementById("redownload-site");
const clearCacheBtn = document.getElementById("clear-cache");
const exportSavesBtn = document.getElementById("export-saves");
const importSavesBtn = document.getElementById("import-saves");
const importSavesInput = document.getElementById("import-saves-file");
const progressWrap = document.getElementById("progress-wrap");
const progressFill = document.getElementById("progress-fill");
const menu = document.getElementById("wasm-menu");
const canvas = document.getElementById("canvas");
const fpsCounter = document.getElementById("fps-counter");

const touchHud = document.getElementById("touch-hud");
const touchGameplay = document.getElementById("touch-gameplay");
const touchStick = document.getElementById("touch-stick");
const touchKnob = document.getElementById("touch-knob");
const touchFsBtn = document.getElementById("touch-fs");
const touchInvBtn = document.getElementById("touch-inv");
const touchEscBtn = document.getElementById("touch-esc");
const touchLightBtn = document.getElementById("touch-light");
const touchHolsterBtn = document.getElementById("touch-holster");
const touchRunBtn = document.getElementById("touch-run");
const touchRotBtn = document.getElementById("touch-rot");
const touchCrouchBtn = document.getElementById("touch-crouch");
const touchJumpBtn = document.getElementById("touch-jump");
const touchHitBtn = document.getElementById("touch-hit");
const touchLmbBtn = document.getElementById("touch-lmb");
const touchRmbBtn = document.getElementById("touch-rmb");
const touchSlotBtns = Array.from(document.querySelectorAll(".touch-slot"));

const gameKeys = new Set(["Escape", "Tab", "Enter", " ", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "w", "a", "s", "d", "W", "A", "S", "D", "q", "e", "Q", "E", "f", "g", "F", "G", "n", "p", "N", "P", "x", "X", "r", "R", "Shift", "Control"]);

const isTouchDevice = ("ontouchstart" in window) || (navigator.maxTouchPoints > 0) || (window.matchMedia && window.matchMedia("(pointer: coarse)").matches);

const SETTINGS_KEY = "penumbra-web-settings";
const DB_NAME = "penumbra-overture-gamedata";
const DB_VERSION = 1;
const USER_DB_NAME = "/user";
const USER_DB_VERSION = 21;
const FETCH_CONCURRENCY = isTouchDevice ? 6 : 12;
const CACHE_BATCH_FILES = isTouchDevice ? 30 : 80;
const CACHE_BATCH_BYTES = (isTouchDevice ? 4 : 12) * 1024 * 1024;

let engineReady = false;
let busy = false;
let cachedMeta = null;
let remoteSource = null;
let savedFilesCount = 0;
let crouchActive = false;
let runActive = false;
let rotActive = false;
let activeFS = null;
let syncInFlight = false;
let fpsRafId = null;
let gameRunning = false;
let exitingGame = false;
const nativeRAF = window.requestAnimationFrame.bind(window);
const nativeCancelRAF = window.cancelAnimationFrame.bind(window);

function loadSettings() {
  const defaults = {
    showFps: false,
    autoFullscreen: isTouchDevice,
    touchControls: isTouchDevice,
    sensitivity: 1.65,
    buttonScale: 1
  };
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    return {
      showFps: typeof parsed.showFps === "boolean" ? parsed.showFps : defaults.showFps,
      autoFullscreen: typeof parsed.autoFullscreen === "boolean" ? parsed.autoFullscreen : defaults.autoFullscreen,
      touchControls: typeof parsed.touchControls === "boolean" ? parsed.touchControls : defaults.touchControls,
      sensitivity: typeof parsed.sensitivity === "number" && parsed.sensitivity >= 0.5 && parsed.sensitivity <= 4 ? parsed.sensitivity : defaults.sensitivity,
      buttonScale: typeof parsed.buttonScale === "number" && parsed.buttonScale >= 0.7 && parsed.buttonScale <= 1.45 ? parsed.buttonScale : defaults.buttonScale
    };
  } catch (err) {
    return defaults;
  }
}

const settings = loadSettings();

function saveSettings() {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch (err) {
  }
}

function isTouchModeActive() {
  return !!settings.touchControls;
}

function syncSettingsUi() {
  optFps.checked = settings.showFps;
  optFs.checked = settings.autoFullscreen;
  optTouch.checked = settings.touchControls;
  optSens.value = String(settings.sensitivity);
  optSensVal.textContent = settings.sensitivity.toFixed(2) + "x";
  if (optBtnSize && optBtnSizeVal) {
    optBtnSize.value = String(settings.buttonScale);
    optBtnSizeVal.textContent = Math.round(settings.buttonScale * 100) + "%";
  }
  if (touchHud) {
    touchHud.style.setProperty("--touch-scale", String(settings.buttonScale));
  }
}

function updateFpsLoop() {
  const active = canvas.classList.contains("active") && settings.showFps;
  fpsCounter.hidden = !active;
  if (!active) {
    if (fpsRafId !== null) {
      nativeCancelRAF(fpsRafId);
      fpsRafId = null;
    }
    return;
  }
  if (fpsRafId !== null) return;
  let frames = 0;
  let last = performance.now();
  const tick = (now) => {
    if (!canvas.classList.contains("active") || !settings.showFps) {
      fpsRafId = null;
      fpsCounter.hidden = true;
      return;
    }
    frames++;
    const delta = now - last;
    if (delta >= 500) {
      const fps = Math.round((frames * 1000) / delta);
      fpsCounter.textContent = fps + " FPS";
      frames = 0;
      last = now;
    }
    fpsRafId = nativeRAF(tick);
  };
  fpsRafId = nativeRAF(tick);
}

function setStatus(text) {
  statusEl.textContent = text;
}

let lastProgressRatio = -1;

function setProgress(ratio, reset) {
  if (ratio == null || Number.isNaN(ratio)) {
    lastProgressRatio = -1;
    progressWrap.hidden = true;
    progressFill.style.transform = "scaleX(0)";
    return;
  }
  let clamped = Math.max(0, Math.min(1, ratio));
  if (!reset && lastProgressRatio >= 0) {
    clamped = Math.max(lastProgressRatio, clamped);
  }
  lastProgressRatio = clamped;
  progressWrap.hidden = false;
  progressFill.style.transform = "scaleX(" + clamped.toFixed(4) + ")";
}

function formatMB(bytes) {
  return (bytes / 1048576).toFixed(bytes >= 104857600 ? 0 : 1) + " MB";
}

function setBusy(state) {
  busy = state;
  playCachedBtn.disabled = state;
  downloadSiteBtn.disabled = state;
  if (state) {
    redownloadBtn.disabled = true;
    clearCacheBtn.disabled = true;
    exportSavesBtn.disabled = true;
    importSavesBtn.disabled = true;
  } else {
    refreshMenuState();
  }
}

function syncTouchMode() {
  if (!touchHud || !touchGameplay) return;
  const active = canvas.classList.contains("active");
  touchHud.hidden = !(isTouchModeActive() && active);
  touchGameplay.classList.toggle("menu-mode", !window.__penumbraWantPointerLock);
}

function refreshMenuState() {
  const hasCache = !!(cachedMeta && cachedMeta.complete && cachedMeta.count > 0);
  const hasRemote = !!(remoteSource && remoteSource.files && remoteSource.files.length > 0);

  playCachedBtn.hidden = !hasCache;
  downloadSiteBtn.hidden = hasCache || !hasRemote;
  redownloadBtn.disabled = busy || !hasRemote;
  clearCacheBtn.disabled = busy || !hasCache;
  exportSavesBtn.disabled = busy || savedFilesCount === 0;
  importSavesBtn.disabled = busy;

  if (hasCache) {
    const label = playCachedBtn.querySelector(".action-label");
    label.textContent = "Play";
  }

  if (hasRemote && !hasCache) {
    const label = downloadSiteBtn.querySelector(".action-label");
    const sizeText = remoteSource.bytes ? " (" + formatMB(remoteSource.bytes) + ")" : "";
    label.textContent = "Download & Play" + sizeText;
  }

  if (!busy && engineReady) {
    if (hasCache) setStatus("Ready to play.");
    else if (hasRemote) setStatus("Ready to download game files.");
    else setStatus("Site resources manifest resources/index.json is missing.");
  }
}

function fitCanvas() {
  canvas.style.width = "100vw";
  canvas.style.height = "100dvh";
}

function focusCanvas() {
  fitCanvas();
  canvas.focus({ preventScroll: true });
}

const nativeExitFullscreen = document.exitFullscreen ? document.exitFullscreen.bind(document) : null;
const nativeWebkitExitFullscreen = document.webkitExitFullscreen ? document.webkitExitFullscreen.bind(document) : null;
let allowFullscreenExit = false;

if (nativeExitFullscreen) {
  document.exitFullscreen = function () {
    if (!allowFullscreenExit && (gameRunning || busy)) {
      return Promise.resolve();
    }
    return nativeExitFullscreen();
  };
}
if (nativeWebkitExitFullscreen) {
  document.webkitExitFullscreen = function () {
    if (!allowFullscreenExit && (gameRunning || busy)) {
      return;
    }
    return nativeWebkitExitFullscreen();
  };
}

function exitFullscreenExplicit() {
  allowFullscreenExit = true;
  const finish = () => {
    allowFullscreenExit = false;
  };
  try {
    if (document.fullscreenElement && nativeExitFullscreen) {
      const p = nativeExitFullscreen();
      if (p && typeof p.finally === "function") p.finally(finish);
      else finish();
      return;
    }
    if (document.webkitFullscreenElement && nativeWebkitExitFullscreen) {
      nativeWebkitExitFullscreen();
    }
  } catch (err) {
  }
  finish();
}

function lockLandscapeIfTouch() {
  if (!isTouchModeActive()) return;
  if (screen.orientation && typeof screen.orientation.lock === "function") {
    screen.orientation.lock("landscape").catch(() => {});
  }
}

function tryEnterFullscreen() {
  const el = document.documentElement;
  const req = el.requestFullscreen || el.webkitRequestFullscreen;
  if (req && !document.fullscreenElement && !document.webkitFullscreenElement) {
    try {
      const p = req.call(el, { navigationUI: "hide" });
      if (p && typeof p.then === "function") {
        p.then(() => {
          lockLandscapeIfTouch();
          fitCanvas();
        }).catch(() => { });
      } else {
        lockLandscapeIfTouch();
        fitCanvas();
      }
    } catch (err) {
      try {
        const p2 = req.call(el);
        if (p2 && typeof p2.then === "function") {
          p2.then(() => {
            lockLandscapeIfTouch();
            fitCanvas();
          }).catch(() => {});
        }
      } catch (err2) {
      }
    }
  } else if (document.fullscreenElement || document.webkitFullscreenElement) {
    lockLandscapeIfTouch();
  }
}

document.addEventListener("fullscreenchange", () => {
  if (document.fullscreenElement) {
    lockLandscapeIfTouch();
  }
  fitCanvas();
});

function toggleFullscreen() {
  if (document.fullscreenElement || document.webkitFullscreenElement) {
    exitFullscreenExplicit();
    return;
  }
  tryEnterFullscreen();
}

function setPointerLock(want) {
  window.__penumbraWantPointerLock = !!want;
  syncTouchMode();
  if (isTouchModeActive()) {
    if (document.pointerLockElement) document.exitPointerLock();
    return;
  }
  if (!want) {
    if (document.pointerLockElement) document.exitPointerLock();
    return;
  }
  if (document.pointerLockElement === canvas) return;
  const request = canvas.requestPointerLock || canvas.webkitRequestPointerLock;
  if (!request) return;
  try {
    const result = request.call(canvas);
    if (result && typeof result.catch === "function") result.catch(() => { });
  } catch (err) {
  }
}

function setVirtualKey(input, code, down) {
  if (down) {
    if (!input.down[code]) input.pressed[code] = true;
    input.down[code] = true;
  } else {
    input.down[code] = false;
  }
}

function pulseVirtualKey(input, code) {
  input.pressed[code] = true;
  input.down[code] = true;
  setTimeout(() => {
    input.down[code] = false;
  }, 90);
}

function bindTouchControls(input) {
  let stickPointerId = null;
  let stickCenterX = 0;
  let stickCenterY = 0;
  let stickMaxR = 44;

  const updateStickKeys = (nx, ny) => {
    const dead = 0.2;
    setVirtualKey(input, "KeyW", ny < -dead);
    setVirtualKey(input, "KeyS", ny > dead);
    setVirtualKey(input, "KeyA", nx < -dead);
    setVirtualKey(input, "KeyD", nx > dead);
  };

  const resetStick = () => {
    stickPointerId = null;
    touchKnob.style.transform = "translate3d(0, 0, 0)";
    updateStickKeys(0, 0);
  };

  const moveStick = (event) => {
    let dx = event.clientX - stickCenterX;
    let dy = event.clientY - stickCenterY;
    const dist = Math.hypot(dx, dy);
    if (dist > stickMaxR) {
      dx = (dx / dist) * stickMaxR;
      dy = (dy / dist) * stickMaxR;
    }
    touchKnob.style.transform = "translate3d(" + dx.toFixed(1) + "px, " + dy.toFixed(1) + "px, 0)";
    updateStickKeys(dx / stickMaxR, dy / stickMaxR);
  };

  touchStick.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    if (stickPointerId !== null) return;
    const rect = touchStick.getBoundingClientRect();
    stickCenterX = rect.left + rect.width / 2;
    stickCenterY = rect.top + rect.height / 2;
    stickMaxR = rect.width * 0.36;
    stickPointerId = event.pointerId;
    try {
      touchStick.setPointerCapture(event.pointerId);
    } catch (err) {
    }
    moveStick(event);
  });

  touchStick.addEventListener("pointermove", (event) => {
    if (event.pointerId !== stickPointerId) return;
    event.preventDefault();
    moveStick(event);
  });

  const endStick = (event) => {
    if (event.pointerId !== stickPointerId) return;
    event.preventDefault();
    resetStick();
  };
  touchStick.addEventListener("pointerup", endStick);
  touchStick.addEventListener("pointercancel", endStick);

  let lookPointerId = null;
  let lastLookX = 0;
  let lastLookY = 0;
  let menuPointerId = null;
  let menuDownSent = false;
  let menuDownTimer = null;
  let menuUpTimer = null;

  const updatePointerAbs = (event) => {
    const rect = canvas.getBoundingClientRect();
    input.absX = event.clientX - rect.left;
    input.absY = event.clientY - rect.top;
    input.viewW = rect.width || 1;
    input.viewH = rect.height || 1;
  };

  canvas.addEventListener("pointerdown", (event) => {
    if (!canvas.classList.contains("active")) return;
    if (!isTouchModeActive() && event.pointerType !== "touch") return;
    event.preventDefault();
    focusCanvas();
    if (!window.__penumbraWantPointerLock) {
      if (menuDownTimer) {
        clearTimeout(menuDownTimer);
        menuDownTimer = null;
      }
      if (menuUpTimer) {
        clearTimeout(menuUpTimer);
        menuUpTimer = null;
      }
      menuPointerId = event.pointerId;
      menuDownSent = false;
      updatePointerAbs(event);
      try {
        canvas.setPointerCapture(event.pointerId);
      } catch (err) {
      }
      menuDownTimer = setTimeout(() => {
        menuDownTimer = null;
        menuDownSent = true;
        input.buttonQueue.push({ mask: 1, down: true });
      }, 35);
      return;
    }
    if (lookPointerId === null) {
      lookPointerId = event.pointerId;
      lastLookX = event.clientX;
      lastLookY = event.clientY;
      try {
        canvas.setPointerCapture(event.pointerId);
      } catch (err) {
      }
    }
  });

  canvas.addEventListener("pointermove", (event) => {
    if (!canvas.classList.contains("active")) return;
    if (event.pointerId === menuPointerId) {
      event.preventDefault();
      updatePointerAbs(event);
      return;
    }
    if (event.pointerId === lookPointerId) {
      event.preventDefault();
      const dx = (event.clientX - lastLookX) * settings.sensitivity;
      const dy = (event.clientY - lastLookY) * settings.sensitivity;
      lastLookX = event.clientX;
      lastLookY = event.clientY;
      input.dx += dx;
      input.dy += dy;
    }
  });

  const endCanvasPointer = (event) => {
    if (event.pointerId === menuPointerId) {
      event.preventDefault();
      updatePointerAbs(event);
      menuPointerId = null;
      if (menuDownSent) {
        input.buttonQueue.push({ mask: 1, down: false });
        menuDownSent = false;
      } else {
        if (menuDownTimer) {
          clearTimeout(menuDownTimer);
          menuDownTimer = null;
        }
        menuDownTimer = setTimeout(() => {
          menuDownTimer = null;
          input.buttonQueue.push({ mask: 1, down: true });
          menuUpTimer = setTimeout(() => {
            menuUpTimer = null;
            input.buttonQueue.push({ mask: 1, down: false });
          }, 45);
        }, 35);
      }
    }
    if (event.pointerId === lookPointerId) {
      event.preventDefault();
      lookPointerId = null;
    }
  };
  canvas.addEventListener("pointerup", endCanvasPointer);
  canvas.addEventListener("pointercancel", endCanvasPointer);

  const bindHoldKey = (el, code) => {
    let pid = null;
    el.addEventListener("pointerdown", (event) => {
      event.preventDefault();
      pid = event.pointerId;
      try {
        el.setPointerCapture(pid);
      } catch (err) {
      }
      el.classList.add("active");
      setVirtualKey(input, code, true);
    });
    const release = (event) => {
      if (event.pointerId !== pid) return;
      event.preventDefault();
      pid = null;
      el.classList.remove("active");
      setVirtualKey(input, code, false);
    };
    el.addEventListener("pointerup", release);
    el.addEventListener("pointercancel", release);
  };

  const bindTapKey = (el, code) => {
    let pid = null;
    el.addEventListener("pointerdown", (event) => {
      event.preventDefault();
      pid = event.pointerId;
      el.classList.add("active");
      pulseVirtualKey(input, code);
    });
    const release = (event) => {
      if (event.pointerId !== pid) return;
      event.preventDefault();
      pid = null;
      el.classList.remove("active");
    };
    el.addEventListener("pointerup", release);
    el.addEventListener("pointercancel", release);
  };

  let grabPointerId = null;
  let grabLastX = 0;
  let grabLastY = 0;

  touchLmbBtn.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    grabPointerId = event.pointerId;
    grabLastX = event.clientX;
    grabLastY = event.clientY;
    try {
      touchLmbBtn.setPointerCapture(grabPointerId);
    } catch (err) {
    }
    touchLmbBtn.classList.add("active");
    input.buttonQueue.push({ mask: 1, down: true });
  });

  touchLmbBtn.addEventListener("pointermove", (event) => {
    if (event.pointerId !== grabPointerId) return;
    event.preventDefault();
    const dx = (event.clientX - grabLastX) * settings.sensitivity;
    const dy = (event.clientY - grabLastY) * settings.sensitivity;
    grabLastX = event.clientX;
    grabLastY = event.clientY;
    input.dx += dx;
    input.dy += dy;
  });

  const endGrab = (event) => {
    if (event.pointerId !== grabPointerId) return;
    event.preventDefault();
    grabPointerId = null;
    touchLmbBtn.classList.remove("active");
    input.buttonQueue.push({ mask: 1, down: false });
  };
  touchLmbBtn.addEventListener("pointerup", endGrab);
  touchLmbBtn.addEventListener("pointercancel", endGrab);

  let rmbPointerId = null;
  touchRmbBtn.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    rmbPointerId = event.pointerId;
    try {
      touchRmbBtn.setPointerCapture(rmbPointerId);
    } catch (err) {
    }
    touchRmbBtn.classList.add("active");
    input.buttonQueue.push({ mask: 4, down: true });
  });
  const endRmb = (event) => {
    if (event.pointerId !== rmbPointerId) return;
    event.preventDefault();
    rmbPointerId = null;
    touchRmbBtn.classList.remove("active");
    input.buttonQueue.push({ mask: 4, down: false });
  };
  touchRmbBtn.addEventListener("pointerup", endRmb);
  touchRmbBtn.addEventListener("pointercancel", endRmb);

  touchCrouchBtn.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    crouchActive = !crouchActive;
    touchCrouchBtn.classList.toggle("active", crouchActive);
    setVirtualKey(input, "ControlLeft", crouchActive);
  });

  touchRunBtn.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    runActive = !runActive;
    touchRunBtn.classList.toggle("active", runActive);
    setVirtualKey(input, "ShiftLeft", runActive);
  });

  touchRotBtn.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    rotActive = !rotActive;
    touchRotBtn.classList.toggle("active", rotActive);
    setVirtualKey(input, "KeyR", rotActive);
  });

  bindHoldKey(touchJumpBtn, "Space");
  bindTapKey(touchLightBtn, "KeyF");
  if (touchHolsterBtn) bindTapKey(touchHolsterBtn, "KeyX");
  bindTapKey(touchInvBtn, "Tab");
  bindTapKey(touchEscBtn, "Escape");

  for (const btn of touchSlotBtns) {
    const code = btn.getAttribute("data-slot");
    if (code) bindTapKey(btn, code);
  }

  if (touchHitBtn) {
    let hitPointerId = null;
    let hitStartTime = 0;
    let hitTimers = [];

    const clearHitTimers = () => {
      for (const id of hitTimers) clearTimeout(id);
      hitTimers = [];
    };

    const executeSwing = () => {
      input.dx -= 60;
      hitTimers.push(setTimeout(() => {
        input.dx -= 60;
      }, 35));
      hitTimers.push(setTimeout(() => {
        input.buttonQueue.push({ mask: 1, down: false });
        touchHitBtn.classList.remove("active");
      }, 150));
    };

    touchHitBtn.addEventListener("pointerdown", (event) => {
      event.preventDefault();
      if (hitPointerId !== null) return;
      clearHitTimers();
      hitPointerId = event.pointerId;
      hitStartTime = performance.now();
      try {
        touchHitBtn.setPointerCapture(hitPointerId);
      } catch (err) {
      }
      touchHitBtn.classList.add("active");
      input.buttonQueue.push({ mask: 1, down: true });
      hitTimers.push(setTimeout(() => {
        input.dx += 45;
      }, 35));
      hitTimers.push(setTimeout(() => {
        input.dx += 45;
      }, 75));
    });

    const endHit = (event) => {
      if (event.pointerId !== hitPointerId) return;
      event.preventDefault();
      hitPointerId = null;
      const elapsed = performance.now() - hitStartTime;
      const waitMs = Math.max(0, 440 - elapsed);
      if (waitMs > 0) {
        hitTimers.push(setTimeout(executeSwing, waitMs));
      } else {
        executeSwing();
      }
    };

    touchHitBtn.addEventListener("pointerup", endHit);
    touchHitBtn.addEventListener("pointercancel", endHit);
  }

  touchFsBtn.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    toggleFullscreen();
  });
}

function bindCanvasInput() {
  const input = {
    down: Object.create(null),
    pressed: Object.create(null),
    dx: 0,
    dy: 0,
    absX: 0,
    absY: 0,
    viewW: 1,
    viewH: 1,
    buttons: 0,
    buttonQueue: []
  };
  window.__penumbraInput = input;
  window.__penumbraWantPointerLock = false;
  window.__penumbraSetPointerLock = setPointerLock;
  const lockIfNeeded = () => {
    focusCanvas();
    if (!isTouchModeActive() && window.__penumbraWantPointerLock) setPointerLock(true);
  };
  canvas.addEventListener("pointerdown", (event) => {
    if (event.pointerType === "touch" || isTouchModeActive()) return;
    lockIfNeeded();
  });
  canvas.addEventListener("mousedown", () => {
    if (isTouchModeActive()) return;
    lockIfNeeded();
  });
  window.addEventListener("keydown", (event) => {
    if (!canvas.classList.contains("active")) return;
    if (event.code === "ControlLeft" || event.code === "ControlRight") {
      event.preventDefault();
      return;
    }
    if (event.code === "KeyC") {
      event.preventDefault();
      if (!event.repeat) {
        crouchActive = !crouchActive;
        if (touchCrouchBtn) touchCrouchBtn.classList.toggle("active", crouchActive);
        setVirtualKey(input, "ControlLeft", crouchActive);
      }
      return;
    }
    if (!input.down[event.code]) input.pressed[event.code] = true;
    input.down[event.code] = true;
    if (gameKeys.has(event.key) || event.code === "Escape" || event.code.startsWith("Key") || event.code.startsWith("Digit") || event.code.startsWith("Arrow") || event.code === "Space" || event.code === "ShiftLeft" || event.code === "ShiftRight") event.preventDefault();
  });
  window.addEventListener("keyup", (event) => {
    if (event.code === "ControlLeft" || event.code === "ControlRight" || event.code === "KeyC") {
      return;
    }
    input.down[event.code] = false;
  });
  window.addEventListener("beforeunload", (event) => {
    if (!gameRunning) return;
    event.preventDefault();
    event.returnValue = "";
  });
  const updateAbs = (event) => {
    const rect = canvas.getBoundingClientRect();
    input.absX = event.clientX - rect.left;
    input.absY = event.clientY - rect.top;
    input.viewW = rect.width || 1;
    input.viewH = rect.height || 1;
  };
  window.addEventListener("mousemove", (event) => {
    if (!canvas.classList.contains("active") || isTouchModeActive()) return;
    updateAbs(event);
    input.dx += event.movementX || 0;
    input.dy += event.movementY || 0;
  });
  canvas.addEventListener("mousedown", (event) => {
    if (isTouchModeActive()) return;
    updateAbs(event);
    input.buttonQueue.push({ mask: 1 << event.button, down: true });
  });
  window.addEventListener("mouseup", (event) => {
    if (isTouchModeActive()) return;
    input.buttonQueue.push({ mask: 1 << event.button, down: false });
  });
  window.addEventListener("blur", () => {
    input.down = Object.create(null);
    crouchActive = false;
    runActive = false;
    rotActive = false;
    if (touchCrouchBtn) touchCrouchBtn.classList.remove("active");
    if (touchRunBtn) touchRunBtn.classList.remove("active");
    if (touchRotBtn) touchRotBtn.classList.remove("active");
    for (const mask of [1, 2, 4]) input.buttonQueue.push({ mask, down: false });
  });
  canvas.addEventListener("contextmenu", (event) => event.preventDefault());
  window.addEventListener("resize", fitCanvas);
  bindTouchControls(input);
}

function openUserDb() {
  if (!window.indexedDB) return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(USER_DB_NAME, USER_DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        const store = db.objectStoreNames.contains("FILE_DATA")
          ? req.transaction.objectStore("FILE_DATA")
          : db.createObjectStore("FILE_DATA");
        if (!store.indexNames.contains("timestamp")) {
          store.createIndex("timestamp", "timestamp", { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch (err) {
      resolve(null);
    }
  });
}

function readAllUserEntries(db) {
  if (!db || !db.objectStoreNames.contains("FILE_DATA")) return Promise.resolve([]);
  return new Promise((resolve, reject) => {
    const out = [];
    const tx = db.transaction("FILE_DATA", "readonly");
    const req = tx.objectStore("FILE_DATA").openCursor();
    req.onsuccess = () => {
      const cursor = req.result;
      if (!cursor) {
        resolve(out);
        return;
      }
      out.push({ key: String(cursor.key), value: cursor.value });
      cursor.continue();
    };
    req.onerror = () => reject(req.error || new Error("Failed to read saves"));
  });
}

function bytesToBase64(bytes) {
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

function base64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function refreshSavesCount() {
  const db = await openUserDb();
  if (!db) {
    savedFilesCount = 0;
    return;
  }
  try {
    const entries = await readAllUserEntries(db);
    savedFilesCount = entries.filter((e) => e.value && e.value.contents).length;
  } catch (err) {
    savedFilesCount = 0;
  } finally {
    db.close();
  }
}

async function exportSaves() {
  const db = await openUserDb();
  if (!db) throw new Error("Browser storage is unavailable");
  try {
    const entries = await readAllUserEntries(db);
    if (entries.length === 0) throw new Error("No saves found to export");
    const serialized = entries.map(({ key, value }) => {
      const item = {
        key,
        mode: value.mode,
        timestamp: value.timestamp ? new Date(value.timestamp).getTime() : Date.now()
      };
      if (value.contents) {
        const bytes = value.contents instanceof Uint8Array ? value.contents : new Uint8Array(value.contents);
        item.contents = bytesToBase64(bytes);
      }
      if (value.link) item.link = value.link;
      return item;
    });
    const payload = JSON.stringify({
      app: "penumbra-overture",
      version: 1,
      exportedAt: Date.now(),
      entries: serialized
    });
    const blob = new Blob([payload], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "penumbra-overture-saves.json";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return serialized.filter((e) => e.contents).length;
  } finally {
    db.close();
  }
}

async function importSavesFromFile(file) {
  const text = await file.text();
  const data = JSON.parse(text);
  if (!data || data.app !== "penumbra-overture" || !Array.isArray(data.entries)) {
    throw new Error("Invalid save backup file");
  }
  const db = await openUserDb();
  if (!db) throw new Error("Browser storage is unavailable");
  try {
    await new Promise((resolve, reject) => {
      const tx = db.transaction("FILE_DATA", "readwrite");
      const store = tx.objectStore("FILE_DATA");
      store.clear();
      for (const item of data.entries) {
        if (!item || typeof item.key !== "string" || !item.key.startsWith("/user")) continue;
        const record = {
          timestamp: new Date(item.timestamp || Date.now()),
          mode: item.mode
        };
        if (typeof item.contents === "string") record.contents = base64ToBytes(item.contents);
        if (typeof item.link === "string") record.link = item.link;
        store.put(record, item.key);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error("Failed to import saves"));
    });
    await refreshSavesCount();
    return savedFilesCount;
  } finally {
    db.close();
  }
}

function handleGameExit() {
  if (exitingGame) return;
  exitingGame = true;
  gameRunning = false;
  if (document.pointerLockElement) {
    try {
      document.exitPointerLock();
    } catch (err) {
    }
  }
  if (document.fullscreenElement || document.webkitFullscreenElement) {
    exitFullscreenExplicit();
  }
  const done = () => {
    location.reload();
  };
  const fallbackTimer = setTimeout(done, 800);
  if (activeFS) {
    try {
      activeFS.syncfs(false, () => {
        clearTimeout(fallbackTimer);
        done();
      });
      return;
    } catch (err) {
    }
  }
  clearTimeout(fallbackTimer);
  done();
}

function installExitWatcher() {
  let scheduledNext = false;
  window.requestAnimationFrame = (cb) => {
    scheduledNext = true;
    return nativeRAF((ts) => {
      if (!gameRunning) {
        cb(ts);
        return;
      }
      scheduledNext = false;
      cb(ts);
      if (gameRunning && !scheduledNext) handleGameExit();
    });
  };
}

function flushUserSaves() {
  if (!activeFS || syncInFlight) return;
  syncInFlight = true;
  try {
    activeFS.syncfs(false, () => {
      syncInFlight = false;
    });
  } catch (err) {
    syncInFlight = false;
  }
}

function openCacheDb() {
  if (!window.indexedDB) return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains("files")) db.createObjectStore("files");
        if (!db.objectStoreNames.contains("meta")) db.createObjectStore("meta");
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch (err) {
      resolve(null);
    }
  });
}

function requestPersistentStorage() {
  if (navigator.storage && typeof navigator.storage.persist === "function") {
    navigator.storage.persist().catch(() => { });
  }
}

function getCacheMeta(db) {
  if (!db) return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const tx = db.transaction("meta", "readonly");
      const req = tx.objectStore("meta").get("info");
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    } catch (err) {
      resolve(null);
    }
  });
}

function clearCacheDb(db) {
  if (!db) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(["files", "meta"], "readwrite");
    tx.objectStore("files").clear();
    tx.objectStore("meta").clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error("Failed to clear browser cache"));
  });
}

function getCacheKeys(db) {
  if (!db) return Promise.resolve([]);
  return new Promise((resolve) => {
    try {
      const tx = db.transaction("files", "readonly");
      const req = tx.objectStore("files").getAllKeys();
      req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result.map(String) : []);
      req.onerror = () => resolve([]);
    } catch (err) {
      resolve([]);
    }
  });
}

function putCacheBatch(db, entries, partialMeta) {
  return new Promise((resolve, reject) => {
    const stores = partialMeta ? ["files", "meta"] : ["files"];
    const tx = db.transaction(stores, "readwrite");
    const store = tx.objectStore("files");
    for (const entry of entries) store.put(entry.data, entry.rel);
    if (partialMeta) tx.objectStore("meta").put(partialMeta, "info");
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error("Failed to write browser cache"));
    tx.onabort = () => reject(tx.error || new Error("Not enough browser storage space"));
  });
}

function setCacheMeta(db, info) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction("meta", "readwrite");
    tx.objectStore("meta").put(info, "info");
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error("Failed to save cache metadata"));
  });
}

function mountFromCacheDb(db, FS, totalHint) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction("files", "readonly");
    const store = tx.objectStore("files");
    const req = store.openCursor();
    let count = 0;
    let wroteCfg = false;
    req.onsuccess = () => {
      const cursor = req.result;
      if (!cursor) {
        if (!wroteCfg) {
          reject(new Error("resources.cfg is missing from cache"));
          return;
        }
        resolve(count);
        return;
      }
      const rel = String(cursor.key);
      const val = cursor.value;
      const bytes = val instanceof Uint8Array ? val : new Uint8Array(val);
      writeFile(FS, "/gamedata/" + rel, bytes);
      if (rel.toLowerCase() === "resources.cfg") wroteCfg = true;
      count++;
      if (count % 150 === 0) {
        if (totalHint > 0) setProgress(count / totalHint);
        setStatus("Loading files from cache: " + count + (totalHint > 0 ? " / " + totalHint : ""));
      }
      cursor.continue();
    };
    req.onerror = () => reject(req.error || new Error("Failed to read browser cache"));
  });
}

function mkdirp(FS, dir) {
  const parts = dir.split("/").filter(Boolean);
  let cur = "";
  for (const part of parts) {
    cur += "/" + part;
    if (!FS.analyzePath(cur).exists) FS.mkdir(cur);
  }
}

function writeFile(FS, path, data) {
  const slash = path.lastIndexOf("/");
  if (slash > 0) mkdirp(FS, path.slice(0, slash));
  FS.writeFile(path, data);
}

function normalizeRel(raw) {
  let rel = String(raw || "").replace(/\\/g, "/").replace(/^\/+/, "");
  const lower = rel.toLowerCase();
  if (lower.includes("/redist/")) rel = rel.slice(lower.indexOf("/redist/") + 8);
  else if (lower.startsWith("redist/")) rel = rel.slice(7);
  else if (lower.startsWith("penumbra overture/redist/")) rel = rel.slice("penumbra overture/redist/".length);
  else if (lower.startsWith("penumbra overture/")) rel = rel.slice("penumbra overture/".length);
  else if (lower.includes("/resources/")) rel = rel.slice(lower.indexOf("/resources/") + 11);
  else if (lower.startsWith("resources/")) rel = rel.slice(10);
  if (!rel || rel.endsWith("/") || rel === "index.json") return "";
  return rel;
}

function encodeRelPath(rel) {
  return rel.split("/").map((part) => encodeURIComponent(part)).join("/");
}

async function mountCore(FS) {
  let basePrefix = "";
  let indexRes = await fetch("core/programs/Ambient_Color_fp.frag");
  if (!indexRes.ok) {
    basePrefix = "vendor/NakedPenumbra/";
    indexRes = await fetch(basePrefix + "core/programs/Ambient_Color_fp.frag");
  }
  if (!indexRes.ok) throw new Error("Engine core/ shaders not found");
  const names = [];
  const listing = await fetch("wasm-core-index.json");
  if (listing.ok) {
    const arr = await listing.json();
    names.push(...arr);
  } else {
    names.push(
      "core/programs/Ambient_Color_fp.frag",
      "core/textures/PointLight2D.bmp"
    );
  }
  for (const rel of names) {
    const res = await fetch(basePrefix + rel);
    if (!res.ok) continue;
    writeFile(FS, "/gamedata/" + rel, new Uint8Array(await res.arrayBuffer()));
  }
  if (!FS.analyzePath("/gamedata/core/textures/PointLight2D.bmp").exists) {
    throw new Error("Failed to copy core/textures/PointLight2D.bmp");
  }
}

async function bootEngine(mountFn) {
  setStatus("Starting game...");
  const factory = window.PenumbraOverture;
  if (typeof factory !== "function") throw new Error("Missing PenumbraOverture.js. Build WASM first.");
  window.__penumbraLog = [];
  const pushLog = (text) => {
    window.__penumbraLog.push(String(text));
    if (window.__penumbraLog.length > 400) window.__penumbraLog.shift();
  };
  const module = await factory({
    canvas,
    locateFile: (path) => "wasm-dist/" + path + "?v=scripts1",
    onExit: () => {
      if (gameRunning) handleGameExit();
    },
    preRun: [
      (mod) => {
        mod.ENV.PENUMBRA_GAME_DATA_DIR = "/gamedata";
        mod.ENV.PENUMBRA_USER_DATA_DIR = "/user";
      }
    ],
    print: (text) => {
      pushLog(text);
      console.log(text);
    },
    printErr: (text) => {
      pushLog(text);
      console.error(text);
    }
  });
  const FS = module.FS;
  activeFS = FS;
  requestPersistentStorage();
  mkdirp(FS, "/gamedata");
  mkdirp(FS, "/user");
  try {
    FS.mount(module.IDBFS, { autoPersist: true }, "/user");
    await new Promise((resolve, reject) => {
      FS.syncfs(true, (err) => (err ? reject(err) : resolve()));
    });
  } catch (err) {
    console.warn(err);
  }
  setInterval(flushUserSaves, 10000);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flushUserSaves();
  });
  window.addEventListener("pagehide", flushUserSaves);
  window.addEventListener("beforeunload", flushUserSaves);
  const count = await mountFn(FS);
  await mountCore(FS);
  module.ENV.PENUMBRA_GAME_DATA_DIR = "/gamedata";
  module.ENV.PENUMBRA_USER_DATA_DIR = "/user";
  FS.chdir("/gamedata");
  window.__penumbraFs = {
    cwd: FS.cwd(),
    cfg: FS.analyzePath("/gamedata/resources.cfg").exists,
    light: FS.analyzePath("/gamedata/core/textures/PointLight2D.bmp").exists,
    shader: FS.analyzePath("/gamedata/core/programs/Ambient_Color_fp.frag").exists
  };
  setProgress(1);
  setStatus("Launching, files: " + count);
  menu.hidden = true;
  canvas.classList.add("active");
  syncTouchMode();
  updateFpsLoop();
  focusCanvas();
  try {
    gameRunning = true;
    module.callMain([]);
    focusCanvas();
  } catch (err) {
    gameRunning = false;
    const tail = (window.__penumbraLog || []).slice(-30).join("\n");
    throw new Error(String(err && err.message ? err.message : err) + "\n" + JSON.stringify(window.__penumbraFs) + "\n" + tail);
  }
}

async function startFromCache() {
  setBusy(true);
  setProgress(0, true);
  if (settings.autoFullscreen) tryEnterFullscreen();
  try {
    const db = await openCacheDb();
    if (!db) throw new Error("Browser cache is unavailable");
    const meta = await getCacheMeta(db);
    if (!meta || !meta.complete) {
      db.close();
      throw new Error("Browser cache is empty or incomplete");
    }
    cachedMeta = meta;
    await bootEngine(async (FS) => {
      try {
        return await mountFromCacheDb(db, FS, meta.count);
      } finally {
        db.close();
      }
    });
  } catch (err) {
    menu.hidden = false;
    canvas.classList.remove("active");
    syncTouchMode();
    updateFpsLoop();
    setProgress(null);
    setBusy(false);
    setStatus(String(err && err.message ? err.message : err));
  }
}

async function fetchWithRetry(url, rel, maxRetries = 3) {
  let lastErr = null;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 25000);
    try {
      const res = await fetch(url, { signal: controller.signal });
      if (!res.ok) throw new Error("Failed to download " + rel + " (" + res.status + ")");
      const buf = await res.arrayBuffer();
      clearTimeout(timer);
      return new Uint8Array(buf);
    } catch (err) {
      clearTimeout(timer);
      lastErr = err;
      if (attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
      }
    }
  }
  throw lastErr || new Error("Failed to download " + rel);
}

async function downloadRemoteToCache(remote, forceClean) {
  requestPersistentStorage();
  const db = await openCacheDb();
  let useCache = !!db;
  let existingKeys = new Set();
  let resumedBytes = 0;

  if (useCache) {
    if (forceClean) {
      try {
        await clearCacheDb(db);
      } catch (err) {
        useCache = false;
      }
    } else {
      try {
        const [meta, keys] = await Promise.all([getCacheMeta(db), getCacheKeys(db)]);
        if (keys.length > 0 && (!meta || !meta.source || meta.source === remote.baseUrl)) {
          existingKeys = new Set(keys);
          if (meta && typeof meta.bytes === "number" && meta.bytes > 0) {
            resumedBytes = Math.min(meta.bytes, remote.bytes || meta.bytes);
          }
        } else if (keys.length > 0) {
          await clearCacheDb(db);
        }
      } catch (err) {
        useCache = false;
      }
    }
  }

  const fileList = remote.files;
  const total = fileList.length;
  const totalBytesHint = remote.bytes || 0;
  let nextIndex = 0;
  let doneCount = 0;
  let doneBytes = resumedBytes;
  let flushedCount = existingKeys.size;
  let flushedBytes = resumedBytes;
  let wroteCfg = existingKeys.has("resources.cfg");
  let pendingBatch = [];
  let pendingBytes = 0;
  let pendingFlushes = 0;
  let flushChain = Promise.resolve();
  const memoryFallback = [];

  const toDownload = [];
  for (let i = 0; i < total; i++) {
    const rel = normalizeRel(fileList[i]);
    if (!rel) {
      doneCount++;
      continue;
    }
    if (existingKeys.has(rel)) {
      if (rel.toLowerCase() === "resources.cfg") wroteCfg = true;
      doneCount++;
      continue;
    }
    toDownload.push(rel);
  }

  if (existingKeys.size > 0 && doneBytes === 0 && totalBytesHint > 0) {
    doneBytes = Math.round((doneCount / total) * totalBytesHint);
    flushedBytes = doneBytes;
  }

  let lastUiUpdate = 0;
  function updateDownloadUi(force) {
    const now = performance.now();
    if (!force && now - lastUiUpdate < 80) return;
    lastUiUpdate = now;
    const ratio = totalBytesHint > 0 ? Math.min(1, doneBytes / totalBytesHint) : (total > 0 ? doneCount / total : 1);
    const pct = Math.min(100, Math.round(ratio * 100));
    const sizeLabel = totalBytesHint > 0
      ? formatMB(Math.min(doneBytes, totalBytesHint)) + " / " + formatMB(totalBytesHint)
      : formatMB(doneBytes);
    setProgress(ratio);
    setStatus("Downloading: " + pct + "% · " + doneCount + "/" + total + " (" + sizeLabel + ")");
  }

  if (doneCount > 0) {
    const initialRatio = totalBytesHint > 0 ? Math.min(1, doneBytes / totalBytesHint) : doneCount / total;
    setProgress(initialRatio, true);
    updateDownloadUi(true);
  }

  function queueFlush(force) {
    if (!force && pendingBatch.length < CACHE_BATCH_FILES && pendingBytes < CACHE_BATCH_BYTES) return;
    if (pendingBatch.length === 0) return;
    const chunk = pendingBatch;
    const chunkBytes = pendingBytes;
    pendingBatch = [];
    pendingBytes = 0;
    if (!useCache) {
      for (const item of chunk) memoryFallback.push(item);
      return;
    }
    flushedCount += chunk.length;
    flushedBytes += chunkBytes;
    const partialMeta = {
      count: flushedCount,
      bytes: flushedBytes,
      source: remote.baseUrl,
      updatedAt: Date.now(),
      complete: false
    };
    pendingFlushes++;
    flushChain = flushChain.then(async () => {
      try {
        if (!useCache) {
          for (const item of chunk) memoryFallback.push(item);
          return;
        }
        await putCacheBatch(db, chunk, partialMeta);
      } catch (err) {
        useCache = false;
        try {
          await clearCacheDb(db);
        } catch (e) {
        }
        for (const item of chunk) memoryFallback.push(item);
      } finally {
        pendingFlushes--;
      }
    });
  }

  async function worker() {
    while (true) {
      const idx = nextIndex++;
      if (idx >= toDownload.length) return;
      const rel = toDownload[idx];
      const url = remote.baseUrl + encodeRelPath(rel);
      const data = await fetchWithRetry(url, rel);
      if (rel.toLowerCase() === "resources.cfg") wroteCfg = true;
      doneCount++;
      doneBytes += data.byteLength;
      pendingBatch.push({ rel, data });
      pendingBytes += data.byteLength;
      queueFlush(false);
      updateDownloadUi(doneCount === total);
      if (pendingFlushes >= 2) {
        await flushChain;
      }
    }
  }

  const workers = [];
  const workerCount = Math.min(FETCH_CONCURRENCY, toDownload.length);
  for (let i = 0; i < workerCount; i++) workers.push(worker());
  await Promise.all(workers);
  updateDownloadUi(true);
  setStatus("Saving game files to browser cache...");
  queueFlush(true);
  await flushChain;

  if (!wroteCfg) {
    if (db) {
      try {
        await clearCacheDb(db);
      } catch (e) {
      }
      db.close();
    }
    throw new Error("resources.cfg is missing in resources/");
  }

  if (useCache && memoryFallback.length === 0) {
    const info = {
      count: doneCount,
      bytes: totalBytesHint > 0 ? totalBytesHint : doneBytes,
      source: remote.baseUrl,
      updatedAt: Date.now(),
      complete: true
    };
    await setCacheMeta(db, info);
    cachedMeta = info;
    db.close();
    return { cached: true, files: null };
  }

  if (db) db.close();
  return { cached: false, files: memoryFallback };
}

async function startFromRemote(remote, forceClean) {
  setBusy(true);
  setProgress(0, true);
  if (settings.autoFullscreen) tryEnterFullscreen();
  setStatus(forceClean ? "Preparing fresh download..." : "Preparing download from site...");
  try {
    const result = await downloadRemoteToCache(remote, !!forceClean);
    if (result.cached) {
      setProgress(0, true);
      const db = await openCacheDb();
      await bootEngine(async (FS) => {
        try {
          return await mountFromCacheDb(db, FS, cachedMeta.count);
        } finally {
          db.close();
        }
      });
      return;
    }
    setProgress(0, true);
    await bootEngine(async (FS) => {
      let count = 0;
      const total = result.files.length;
      for (const item of result.files) {
        writeFile(FS, "/gamedata/" + item.rel, item.data);
        count++;
        if (count % 150 === 0) {
          setProgress(count / total);
          setStatus("Mounting game files: " + count + " / " + total);
        }
      }
      return count;
    });
  } catch (err) {
    menu.hidden = false;
    canvas.classList.remove("active");
    syncTouchMode();
    updateFpsLoop();
    setProgress(null);
    setBusy(false);
    refreshMenuState();
    setStatus(String(err && err.message ? err.message : err));
  }
}

async function probeRemoteResources() {
  const params = new URLSearchParams(location.search);
  const custom = params.get("source");
  let baseUrl = "resources/";
  if (custom) {
    baseUrl = custom.endsWith("/") ? custom : custom + "/";
  }
  try {
    const res = await fetch(baseUrl + "index.json", { cache: "no-cache" });
    if (!res.ok) return null;
    const data = await res.json();
    if (Array.isArray(data) && data.length > 0) {
      return { baseUrl, files: data, count: data.length, bytes: 0 };
    }
    if (data && Array.isArray(data.files) && data.files.length > 0) {
      return {
        baseUrl,
        files: data.files,
        count: data.count || data.files.length,
        bytes: data.bytes || 0
      };
    }
    return null;
  } catch (err) {
    return null;
  }
}

function setDockOpen(open) {
  sideDock.hidden = !open;
  dockToggleBtn.classList.toggle("open", open);
  dockToggleBtn.setAttribute("aria-expanded", open ? "true" : "false");
}

dockToggleBtn.addEventListener("click", (event) => {
  event.stopPropagation();
  setDockOpen(sideDock.hidden);
});

sideDock.addEventListener("click", (event) => {
  event.stopPropagation();
});

document.addEventListener("click", () => {
  if (!sideDock.hidden) setDockOpen(false);
});

window.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !sideDock.hidden && !canvas.classList.contains("active")) {
    setDockOpen(false);
  }
});

optFps.addEventListener("change", () => {
  settings.showFps = optFps.checked;
  saveSettings();
  updateFpsLoop();
});

optFs.addEventListener("change", () => {
  settings.autoFullscreen = optFs.checked;
  saveSettings();
});

optTouch.addEventListener("change", () => {
  settings.touchControls = optTouch.checked;
  saveSettings();
  syncTouchMode();
});

optSens.addEventListener("input", () => {
  settings.sensitivity = Number(optSens.value) || 1.65;
  optSensVal.textContent = settings.sensitivity.toFixed(2) + "x";
  saveSettings();
});

if (optBtnSize && optBtnSizeVal) {
  optBtnSize.addEventListener("input", () => {
    settings.buttonScale = Number(optBtnSize.value) || 1;
    optBtnSizeVal.textContent = Math.round(settings.buttonScale * 100) + "%";
    if (touchHud) touchHud.style.setProperty("--touch-scale", String(settings.buttonScale));
    saveSettings();
  });
}

playCachedBtn.addEventListener("click", () => {
  if (busy || !engineReady) return;
  startFromCache();
});

downloadSiteBtn.addEventListener("click", () => {
  if (busy || !engineReady || !remoteSource) return;
  startFromRemote(remoteSource, false);
});

redownloadBtn.addEventListener("click", () => {
  if (busy || !engineReady || !remoteSource) return;
  startFromRemote(remoteSource, true);
});

clearCacheBtn.addEventListener("click", async () => {
  if (busy) return;
  setBusy(true);
  try {
    const db = await openCacheDb();
    if (db) {
      await clearCacheDb(db);
      db.close();
    }
    cachedMeta = null;
    setBusy(false);
    refreshMenuState();
    setStatus("Game files deleted from browser. Your saves were kept.");
  } catch (err) {
    setBusy(false);
    refreshMenuState();
    setStatus(String(err && err.message ? err.message : err));
  }
});

exportSavesBtn.addEventListener("click", async () => {
  if (busy) return;
  setBusy(true);
  try {
    const count = await exportSaves();
    setBusy(false);
    setStatus("Exported " + count + " save/config files.");
  } catch (err) {
    setBusy(false);
    setStatus(String(err && err.message ? err.message : err));
  }
});

importSavesBtn.addEventListener("click", () => {
  if (busy) return;
  importSavesInput.value = "";
  importSavesInput.click();
});

importSavesInput.addEventListener("change", async () => {
  const file = importSavesInput.files && importSavesInput.files[0];
  if (!file || busy) return;
  setBusy(true);
  try {
    const count = await importSavesFromFile(file);
    setBusy(false);
    refreshMenuState();
    setStatus("Imported " + count + " save/config files.");
  } catch (err) {
    setBusy(false);
    setStatus(String(err && err.message ? err.message : err));
  }
});

async function initState() {
  syncSettingsUi();
  const [db, remote] = await Promise.all([openCacheDb(), probeRemoteResources(), refreshSavesCount()]);
  if (db) {
    cachedMeta = await getCacheMeta(db);
    db.close();
  }
  remoteSource = remote;
  refreshMenuState();
}

function lockPageTitle() {
  const target = "Penumbra Web";
  document.title = target;
  const titleEl = document.querySelector("title");
  if (!titleEl || !window.MutationObserver) return;
  const observer = new MutationObserver(() => {
    if (document.title !== target) document.title = target;
  });
  observer.observe(titleEl, { childList: true, characterData: true, subtree: true });
}

installExitWatcher();
lockPageTitle();
bindCanvasInput();
initState();

const script = document.createElement("script");
script.src = "wasm-dist/PenumbraOverture.js?v=scripts1";
script.onload = () => {
  engineReady = true;
  refreshMenuState();
};
script.onerror = () => setStatus("Missing wasm-dist/PenumbraOverture.js. Build WASM first.");
document.body.appendChild(script);
